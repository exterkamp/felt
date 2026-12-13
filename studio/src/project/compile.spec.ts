import { describe, expect, it } from 'vitest';
import { type Card, buildDeck } from '@exterkamp/felt/core';
import { cardHelpers } from '../runtime/helpers';
import { compileScene, describeProblem, ruleBody } from './compile';
import { autoLayout, flowGraph, link, mayGo, scriptCall, unlink } from './flow';
import { definedHooks } from './hooks';
import { blackjack, crazyEights, klondike } from './examples';
import { chipTricks } from './example-chip-tricks';
import { ACCEPTS_PRESETS, CANTAKE_PRESETS } from './presets';
import {
  ALL_RANKS, ALL_SUITS, DECK_PRESETS, type SceneDoc, nameProblem, newDeck, newProject, pageNameProblem, projectProblems, readProject, removeReferences, sceneDeck,
  templateParts,
  zoneNameProblem,
} from './project';

const card = (id: string, faceUp = true): Card => ({ ...buildDeck().find((c) => c.id === id)!, faceUp });
const zone = (cards: Card[]) => ({ topCard: cards[cards.length - 1], size: cards.length, empty: !cards.length });

/** Compiles a scene and runs its script with the card helpers and stand-in zones. */
function run(scene: SceneDoc) {
  const compiled = compileScene(scene);
  if (!compiled.ok) throw new Error(compiled.problems.map((p) => p.message).join('; '));
  const zones = Object.fromEntries(scene.zones.map((z) => [z.id, z.repeat > 1 ? [] : {}]));
  return compiled.scene.run({ ...cardHelpers }, zones);
}

describe('ruleBody', () => {
  it('wraps an expression in a return, and leaves statements alone', () => {
    expect(ruleBody('cards.length === 1')).toBe('return (cards.length === 1\n);');
    expect(ruleBody('  ')).toBe('');
    const body = 'if (!top) return true;\nreturn false;';
    expect(ruleBody(body)).toBe(body);
  });
  it('lets a comment lead an expression', () => {
    expect(new Function(ruleBody('// why\nfalse'))()).toBe(false);
  });
});

describe('compileScene', () => {
  it('hands back the hooks the script declares', () => {
    const scene = newProject('t').scenes[0];
    scene.script = 'function setup() { return 1 }\nconst onTap = () => 2;';
    const { hooks } = run(scene);
    expect(hooks.setup?.()).toBe(1);
    expect(hooks.onTap?.()).toBe(2);
    expect(hooks.isWon).toBeUndefined();
  });

  it('reports a syntax error against its part and line', () => {
    const scene = newProject('t').scenes[0];
    scene.script = 'function setup() {\n  const x = ;\n}';
    scene.zones[0].accepts = 'cards.length ===';
    const result = compileScene(scene);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.problems.map((p) => [p.part, p.zone, p.line])).toEqual([
      ['script', undefined, 2], ['accepts', 'stock', 1],
    ]);
  });

  it('says so when a script declares a zone\'s name again', () => {
    const scene = newProject('t').scenes[0];
    scene.script = 'const stock = 1;';
    const result = compileScene(scene);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems[0].message).toMatch(/stock/);
  });

  it('lets a rule call a helper the script declares', () => {
    const scene = newProject('t').scenes[0];
    scene.script = 'function big(c) { return rank(c) > 10 }';
    scene.zones[0].accepts = 'big(cards[0])';
    const { rules } = run(scene);
    expect(rules['stock'].accepts!([card('hearts-K')])).toBe(true);
    expect(rules['stock'].accepts!([card('hearts-2')])).toBe(false);
  });
});

describe('zone names', () => {
  it('must be identifiers no script already uses', () => {
    const scene = newProject('t').scenes[0];
    expect(zoneNameProblem('waste', scene)).toBeUndefined();
    expect(zoneNameProblem('stock', scene)).toMatch(/already/);
    expect(zoneNameProblem('2col', scene)).toBeDefined();
    expect(zoneNameProblem('move', scene)).toMatch(/means something/);
    expect(zoneNameProblem('class', scene)).toBeDefined();
  });
});

describe('Klondike, as made in the studio', () => {
  const scene = klondike().scenes[0];
  const { hooks, rules } = run(scene);
  const accepts = (id: string, cards: Card[], on: Card[]) => rules[id].accepts!(cards, zone(on), undefined, 0, zone(on).topCard);
  const canTake = (id: string, cards: Card[]) => rules[id].canTake!(cards, zone([]), 0, undefined);

  it('compiles, with every hook a game needs', () => {
    expect(Object.keys(hooks).filter((k) => hooks[k as keyof typeof hooks])).toEqual(['setup', 'onTap', 'onMove', 'isWon', 'onWin', 'onOption']);
    expect(scene.zones.map((z) => `${z.id}×${z.repeat}`)).toEqual(['stock×1', 'waste×1', 'foundation×4', 'column×7']);
  });

  it('builds foundations up by suit from the ace', () => {
    expect(accepts('foundation', [card('hearts-A')], [])).toBe(true);
    expect(accepts('foundation', [card('hearts-2')], [])).toBe(false);
    expect(accepts('foundation', [card('hearts-2')], [card('hearts-A')])).toBe(true);
    expect(accepts('foundation', [card('spades-2')], [card('hearts-A')])).toBe(false);
    expect(accepts('foundation', [card('hearts-2'), card('hearts-3')], [card('hearts-A')])).toBe(false);
  });

  it('builds columns down in alternating colours, a king on an empty one', () => {
    expect(accepts('column', [card('spades-K')], [])).toBe(true);
    expect(accepts('column', [card('spades-Q')], [])).toBe(false);
    expect(accepts('column', [card('spades-9')], [card('hearts-10')])).toBe(true);
    expect(accepts('column', [card('clubs-9')], [card('spades-10')])).toBe(false);
    expect(accepts('column', [card('spades-8')], [card('hearts-10')])).toBe(false);
    expect(accepts('column', [card('spades-9')], [card('hearts-10', false)])).toBe(false);
  });

  it('lets a face-up run in sequence be picked up, and nothing else', () => {
    expect(canTake('column', [card('hearts-10'), card('spades-9'), card('diamonds-8')])).toBe(true);
    expect(canTake('column', [card('hearts-10'), card('diamonds-9')])).toBe(false);
    expect(canTake('column', [card('hearts-10', false)])).toBe(false);
  });

  it('never takes a card onto the waste', () => {
    expect(accepts('waste', [card('hearts-A')], [])).toBe(false);
  });

  it('survives a trip through a project file', () => {
    const project = klondike();
    expect(readProject(JSON.parse(JSON.stringify(project)))).toEqual(project);
  });
});

describe('rule helpers', () => {
  const { follows, inSequence } = cardHelpers;
  it('follow by rank and suit', () => {
    expect(follows(card('hearts-6'), card('spades-7'), { by: 'down', suit: 'alternate' })).toBe(true);
    expect(follows(card('clubs-6'), card('spades-7'), { by: 'down', suit: 'alternate' })).toBe(false);
    expect(follows(card('spades-8'), card('spades-7'), { by: 'up', suit: 'same' })).toBe(true);
    expect(follows(card('spades-A'), card('spades-K'), { by: 'up' })).toBe(false);
    expect(follows(card('spades-A'), card('spades-K'), { by: 'up', wrap: true })).toBe(true);
    expect(follows(card('hearts-6'), card('spades-6'), { by: 'same' })).toBe(true);
  });
  it('see a face-up run in sequence', () => {
    const run = [card('spades-9'), card('hearts-8'), card('clubs-7')];
    expect(inSequence(run, { suit: 'alternate' })).toBe(true);
    expect(inSequence([card('spades-9', false), card('hearts-8')], { suit: 'alternate' })).toBe(false);
  });
});

describe('the scene model', () => {
  it('reads only what a file says: a scene has the decks it lists, and fields not there are the editor\'s defaults', () => {
    const raw = JSON.parse(JSON.stringify(newProject('Plain')));
    delete raw.scenes[0].decks; delete raw.scenes[0].seats; delete raw.scenes[0].buttons;
    const read = readProject(raw).scenes[0];
    expect(read.decks).toEqual([]);
    expect(read.seats).toEqual([]);
    expect(read.buttons).toEqual([]);
  });
  it('reads a format-1 file\'s empty accepts as it meant it - anything - and keeps a current file\'s empty rule empty: nothing', () => {
    const raw = JSON.parse(JSON.stringify(crazyEights()));
    const old = readProject({ ...raw, format: 1 }).scenes[0];
    expect(old.zones.find((z) => z.id === 'westHand')!.accepts).toBe('true');
    expect(old.zones.find((z) => z.id === 'discard')!.accepts).toBe('cards.length === 1 && playable(cards[0])');
    expect(readProject(raw).scenes[0].zones.find((z) => z.id === 'westHand')!.accepts).toBe('');
  });
  it('gives zones, named labels, buttons and seats one namespace', () => {
    const scene = crazyEights().scenes[0];
    expect(nameProblem('you', scene)).toMatch(/seat/);
    expect(nameProblem('draw', scene)).toMatch(/button/);
    expect(nameProblem('suitNow', scene)).toMatch(/label/);
    expect(nameProblem('whoseTurn', scene)).toMatch(/already means/);
    expect(nameProblem('dealer', scene)).toBeUndefined();
  });
  it('builds decks of any size, every card its own id, named for its deck', () => {
    const two = sceneDeck({ ...newDeck(), id: 'shoe', packs: 2 });
    expect(two).toHaveLength(104);
    expect(new Set(two.map((c) => c.id)).size).toBe(104);
    expect(two[0]).toEqual({ suit: 'spades', rank: 'A', id: 'shoe/spades-A', faceUp: false, deck: 'shoe', value: 1, color: 'black' });
    expect(two[52].id).toBe('shoe/spades-A~2');
    expect(sceneDeck({ ...newDeck(), ranks: DECK_PRESETS[1].ranks })).toHaveLength(32);
  });
  it('refuses a project with a reference to nothing - and says every one', () => {
    const raw = JSON.parse(JSON.stringify(klondike()));
    raw.startPage = 'nope';
    raw.pages[0].widgets[1].action = 'scene:gone';
    raw.scenes[0].decks[0].startsIn = 'column';
    expect(() => readProject(raw)).toThrow(/page the game opens on[\s\S]*plays a scene that is not there[\s\S]*starts in "column", which has copies/);
    // An action that is no action at all is none.
    const odd = JSON.parse(JSON.stringify(klondike()));
    odd.pages[0].widgets[1].action = 'newGame';
    expect(readProject(odd).pages[0].widgets[1].action).toBe('');
  });
  it('takes away every reference to a page as it goes, and says what each was', () => {
    const p = klondike();
    const main = p.pages.find((x) => x.name === 'mainMenu')!;
    p.pages = p.pages.filter((x) => x !== main);
    const said = removeReferences(p, main.id);
    expect(projectProblems(p)).toEqual([]);
    expect(said).toEqual([
      'the page "paused"\'s button "Main Menu" now does nothing',
      'the page "won"\'s button "Main Menu" now does nothing',
      'the game no longer opens on it: it deals the start scene',
    ]);
  });
  it('gives each new deck a free name and its own back', () => {
    const scene = newProject('x').scenes[0];
    const second = newDeck(scene);
    expect(scene.decks[0].id).toBe('pack');
    expect(second.id).toBe('deck2');
    expect(second.back).not.toBe(scene.decks[0].back);
    expect(nameProblem('pack', scene)).toMatch(/deck/);
  });
  it('lets a script use a seat, a button and a named label by name', () => {
    const scene = crazyEights().scenes[0];
    const compiled = compileScene(scene);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    const ran = compiled.scene.run({ ...cardHelpers }, {});
    expect(Object.keys(ran.hooks).filter((k) => ran.hooks[k as keyof typeof ran.hooks]))
      .toEqual(['setup', 'onMove', 'isWon', 'onWin', 'onTurn', 'onTurnEnd', 'onPhase']);
  });
});

describe('rule presets', () => {
  it('all compile', () => {
    for (const p of [...ACCEPTS_PRESETS, ...CANTAKE_PRESETS]) {
      const scene = { ...newProject('x').scenes[0] };
      scene.zones = [{ ...scene.zones[0], accepts: p.code, canTake: p.code }];
      expect(compileScene(scene).ok, p.title).toBe(true);
    }
  });
});

describe('object scripts', () => {
  const scene = (): SceneDoc => {
    const s = { ...newProject('x').scenes[0] };
    s.script = 'function helper(n) { return n * 2; }';
    s.zones = [{ ...s.zones[0], script: 'function onTap(card) { return helper(self.n); }\nfunction onEnter() {}' }];
    s.buttons = [{ id: 'b1', name: 'go', text: 'Go', x: 0, y: 0, width: 50, height: 20, color: '#fff', script: 'function onPress() { return "pressed " + self.text; }' }];
    return s;
  };

  it('gives each object its own hooks, with self, and the scene script\'s helpers', () => {
    const compiled = compileScene(scene());
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    const ran = compiled.scene.run({ ...cardHelpers }, {}, { 'zone:stock': { n: 21 }, 'button:b1': { text: 'Go' } });
    expect(ran.objects['zone:stock'].onTap!()).toBe(42);
    expect(typeof ran.objects['zone:stock'].onEnter).toBe('function');
    expect(ran.objects['zone:stock'].onLeave).toBeUndefined();
    expect(ran.objects['button:b1'].onPress!()).toBe('pressed Go');
    // An object's onTap is not the scene's.
    expect(ran.hooks.onTap).toBeUndefined();
  });

  it('never hands an object the scene\'s own hook of that name - in scope there, but not the object\'s', () => {
    const s = scene();
    s.script = 'function onTap() { return "scene"; }\nfunction onLeave() {}';
    const compiled = compileScene(s);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    const ran = compiled.scene.run({ ...cardHelpers }, {}, { 'zone:stock': { n: 21 }, 'button:b1': { text: 'Go' } });
    expect(ran.hooks.onTap!()).toBe('scene');
    // The zone declares its own onTap (it wins) but no onLeave: the scene's function of that name is not its.
    expect(ran.objects['zone:stock'].onLeave).toBeUndefined();
    expect(ran.objects['button:b1'].onTap).toBeUndefined();
  });

  it('reports a syntax error against the object and its line', () => {
    const s = scene();
    s.buttons[0].script = 'function onPress() {\n  say(\n}';
    const compiled = compileScene(s);
    expect(compiled.ok).toBe(false);
    if (compiled.ok) return;
    expect(compiled.problems[0]).toMatchObject({ part: 'object', object: 'button:b1', name: 'go', line: 3 });
    expect(describeProblem(compiled.problems[0])).toMatch(/^go · script, line 3:/);
  });

  it('keeps going when one object\'s script throws as it starts', () => {
    const s = scene();
    s.buttons[0].script = 'throw new Error("boom");';
    const compiled = compileScene(s);
    if (!compiled.ok) throw new Error('should compile');
    const failed: string[] = [];
    const ran = compiled.scene.run({ ...cardHelpers }, {}, { 'zone:stock': { n: 1 } }, (key) => failed.push(key));
    expect(failed).toEqual(['button:b1']);
    expect(ran.objects['zone:stock'].onTap!()).toBe(2);
  });

  it('lets two objects declare the same names', () => {
    const s = scene();
    s.buttons[0].script = 'const n = 1;\nfunction onPress() { return n; }';
    s.zones[0].script = 'const n = 2;\nfunction onTap() { return n; }';
    const compiled = compileScene(s);
    expect(compiled.ok).toBe(true);
  });

  it('finds the hooks a script defines', () => {
    expect(definedHooks('async function aiTurn() {}\nfunction onTurn(){}\nfunction other() {}', 'seat')).toEqual(['onTurn', 'aiTurn']);
    expect(definedHooks('// function onPress() is not here', 'button')).toEqual([]);
  });

  it('runs in both examples', () => {
    for (const p of [klondike(), crazyEights(), blackjack(), chipTricks()]) {
      const compiled = compileScene(p.scenes[0]);
      expect(compiled.ok, p.name).toBe(true);
    }
    const eights = crazyEights().scenes[0];
    expect(definedHooks(eights.seats[1].script, 'seat')).toEqual(['onTurn', 'aiTurn']);
    expect(definedHooks(eights.zones.find((z) => z.id === 'discard')!.script, 'zone')).toEqual(['onEnter']);
  });

  it('survives a project file', () => {
    const p = crazyEights();
    const back = readProject(JSON.parse(JSON.stringify(p)));
    expect(back.scenes[0].seats[1].script).toBe(p.scenes[0].seats[1].script);
    expect(back.scenes[0].buttons[0].script).toBe(p.scenes[0].buttons[0].script);
  });
});

describe('the screen and the felt', () => {
  it('splits a template into words and {expressions}', () => {
    expect(templateParts('Moves {state.moves} of {max()}')).toEqual([
      { text: 'Moves ' }, { expr: 'state.moves' }, { text: ' of ' }, { expr: 'max()' },
    ]);
    expect(templateParts('plain')).toEqual([{ text: 'plain' }]);
  });

  it('compiles a widget\'s templates into functions that see the scene script', () => {
    const scene = { ...newProject('x').scenes[0] };
    scene.script = 'function twice(n) { return n * 2; }';
    scene.hud = [{ id: 'w1', name: 'score', kind: 'stat', dock: 'top', text: 'Score', value: '{twice(state.n)} pts', style: 'stat', accent: '', option: '', stats: [], columns: 'both', onRise: '', onFall: '', action: '', script: '' }];
    const compiled = compileScene(scene);
    if (!compiled.ok) throw new Error(compiled.problems.map((p) => p.message).join());
    const state = { n: 21 };
    const ran = compiled.scene.run({ ...cardHelpers, state }, {});
    expect(ran.binds['widget:w1:value']()).toBe('42 pts');
    expect(ran.binds['widget:w1:text']).toBeUndefined(); // plain words need no function
    state.n = 1.236;
    expect(ran.binds['widget:w1:value']()).toBe('2.47 pts'); // numbers shown to two places
  });

  it('reports a broken template against its widget', () => {
    const scene = { ...newProject('x').scenes[0] };
    scene.hud = [{ id: 'w1', name: 'score', kind: 'stat', dock: 'top', text: 'Score', value: '{state.n +}', style: 'stat', accent: '', option: '', stats: [], columns: 'both', onRise: '', onFall: '', action: '', script: '' }];
    const compiled = compileScene(scene);
    expect(compiled.ok).toBe(false);
    if (compiled.ok) return;
    expect(compiled.problems[0]).toMatchObject({ part: 'object', object: 'widget:w1', name: 'score' });
    expect(compiled.problems[0].message).toMatch(/^its value, \{state\.n \+\}/);
  });

  it('reads an old label as words, with every new field filled in', () => {
    const raw = JSON.parse(JSON.stringify(newProject('Old')));
    raw.scenes[0].labels = [{ id: 'l1', text: 'HELLO', x: 10, y: 20, size: 18, color: '#fff' }];
    delete raw.scenes[0].hud;
    delete raw.scenes[0].hudLayout;
    const scene = readProject(raw).scenes[0];
    expect(scene.labels[0]).toMatchObject({ kind: 'text', text: 'HELLO', size: 18, angle: 0, opacity: 1, arc: 0, font: 'display', script: '' });
    expect(scene.hud).toEqual([]);
    expect(scene.hudLayout).toBe('around');
  });

  it('gives screen widgets names in the shared namespace', () => {
    const scene = blackjack().scenes[0];
    expect(nameProblem('hit', scene)).toMatch(/screen widget/);
    expect(scene.hud.filter((w) => w.kind === 'button').map((w) => w.name)).toEqual(['hit', 'stand', 'again']);
  });
});

describe('pages', () => {
  it('compile with every scene: their scripts see the scene, their templates too, and pages are names', () => {
    const p = klondike();
    const compiled = compileScene(p.scenes[0], p.pages);
    if (!compiled.ok) throw new Error(compiled.problems.map(describeProblem).join('; '));
    const won = p.pages.find((x) => x.name === 'won')!;
    const moves = won.widgets.find((w) => w.name === 'moves')!;
    const state = { moves: 87 };
    const ran = compiled.scene.run({ ...cardHelpers, state }, {}, {});
    expect(ran.binds[`widget:${moves.id}:value`]()).toBe('87');
  });

  it('give a page script its self and its hooks', () => {
    const p = newProject('x');
    p.pages = [{ id: 'g1', name: 'menu', backdrop: 'dim', color: '#000', widgets: [], links: [], script: 'function onShow() { return self.name + "!"; }' }];
    const compiled = compileScene(p.scenes[0], p.pages);
    if (!compiled.ok) throw new Error('should compile');
    const ran = compiled.scene.run({ ...cardHelpers }, {}, { 'page:g1': { name: 'menu' } });
    expect(ran.objects['page:g1'].onShow!()).toBe('menu!');
  });

  it('keep their names free in every scene', () => {
    const p = klondike();
    expect(pageNameProblem('stock', p)).toMatch(/zone called "stock" in the scene "Table"/);
    expect(pageNameProblem('won', p, p.pages.find((x) => x.name === 'won'))).toBeUndefined();
    expect(pageNameProblem('rules', p)).toMatch(/page called "rules"/);
    expect(nameProblem('mainMenu', p.scenes[0], undefined, 'A zone', p.pages)).toMatch(/page/);
  });

  it('are read from a file as they were written', () => {
    const p = klondike();
    const back = readProject(JSON.parse(JSON.stringify(p)));
    expect(back.pages.map((x) => x.name)).toEqual(['mainMenu', 'rules', 'settings', 'records', 'paused', 'won']);
    expect(back.startPage).toBe(p.startPage);
    expect(back.scenes[0].wonPage).toBe(p.scenes[0].wonPage);
    const old = JSON.parse(JSON.stringify(newProject('Old')));
    delete old.pages; delete old.startPage;
    expect(readProject(old)).toMatchObject({ pages: [], startPage: '' });
  });

  it('give Klondike a main menu it opens on, and a page for the win', () => {
    const p = klondike();
    expect(p.pages.find((x) => x.id === p.startPage)?.name).toBe('mainMenu');
    expect(p.pages.find((x) => x.id === p.scenes[0].wonPage)?.name).toBe('won');
    const menu = p.pages.find((x) => x.name === 'mainMenu')!;
    // Its Play names the scene it plays.
    expect(menu.widgets.filter((w) => w.kind === 'button').map((w) => w.action)).toEqual([`scene:${p.scenes[0].id}`, `tutorial:${p.scenes[0].tutorials[0].id}`, `show:${p.pages[1].id}`, `show:${p.pages[2].id}`, `show:${p.pages[3].id}`]);
  });
});

describe('the flow graph', () => {
  const named = (p: ReturnType<typeof klondike>) => (id: string) => id === 'start' ? 'start' : p.pages.find((x) => x.id === id)?.name ?? p.scenes.find((s) => s.id === id)?.name;

  it('draws Klondike: start, six pages and its table, and every way between them', () => {
    const p = klondike();
    const g = flowGraph(p);
    const name = named(p);
    expect(g.nodes.map((n) => name(n.id))).toEqual(['start', 'mainMenu', 'rules', 'settings', 'records', 'paused', 'won', 'Table']);
    expect(g.edges.map((e) => `${name(e.from)} -${e.kind}-> ${name(e.to)}`).sort()).toEqual([
      'Table -action-> paused', 'Table -won-> won',
      'mainMenu -action-> rules', 'mainMenu -action-> Table', 'mainMenu -action-> Table', 'mainMenu -action-> settings', 'mainMenu -action-> records',
      'paused -action-> mainMenu', 'paused -action-> Table', 'paused -action-> settings', 'paused -action-> records',
      'start -start-> mainMenu',
      'won -action-> mainMenu', 'won -action-> Table',
    ].sort());
    // A page's buttons are its ports, each with what it does.
    expect(g.nodes.find((n) => name(n.id) === 'paused')!.ports.map((x) => `${x.label}: ${x.note}`))
      .toEqual(['Resume: closes the page', 'Options: → settings', 'Statistics: → records', 'New Game: ▶ Table', 'Main Menu: → mainMenu', '+ script link: ']);
  });

  it('lays it out in columns by steps from the start', () => {
    const p = klondike();
    const at = autoLayout(flowGraph(p));
    const col = (name: string) => at[p.pages.find((x) => x.name === name)?.id ?? p.scenes.find((s) => s.name === name)!.id].x;
    expect(at['start'].x).toBeLessThan(col('mainMenu'));
    expect(col('rules')).toBe(col('Table'));
    expect(col('paused')).toBeGreaterThan(col('Table'));
  });

  it('makes links as they are drawn: a button to a page shows it; to a scene, plays it - dealt afresh', () => {
    const p = klondike();
    p.scenes.push({ ...p.scenes[0], id: 's2', name: 'Bonus', hud: [], wonPage: '' });
    const rules = p.pages.find((x) => x.name === 'rules')!;
    const back = rules.widgets.find((w) => w.name === 'back')!;
    expect(link(p, `widget:${back.id}`, p.pages[0].id)).toBe(true);
    expect(back.action).toBe(`show:${p.pages[0].id}`);
    expect(link(p, `widget:${back.id}`, p.scenes[0].id)).toBe(true);
    expect(back.action).toBe(`scene:${p.scenes[0].id}`);
    expect(link(p, `widget:${back.id}`, 's2')).toBe(true);
    expect(back.action).toBe('scene:s2');
    // A win leads to a page, not a scene.
    expect(link(p, `won:${p.scenes[0].id}`, 's2')).toBe(false);
    expect(link(p, 'start', 's2')).toBe(true);
    expect(p).toMatchObject({ startPage: '', start: 's2' });
    unlink(p, `widget:${back.id}`);
    expect(back.action).toBe('');
    unlink(p, `won:${p.scenes[0].id}`);
    expect(p.scenes[0].wonPage).toBe('');
  });

  it('draws script links as they are declared, and lets a script go only along them', () => {
    const p = klondike();
    const table = p.scenes[0];
    const rules = p.pages.find((x) => x.name === 'rules')!;
    const won = p.pages.find((x) => x.name === 'won')!;
    expect(mayGo(p, table.id, [], rules.id)).toBe(false);
    // Linked from the table's "+ script link" port: a script link, drawn, and the way is open.
    expect(link(p, `add:${table.id}`, rules.id)).toBe(true);
    expect(link(p, `add:${table.id}`, rules.id)).toBe(true); // the same again is no new link
    expect(table.links).toHaveLength(1);
    const g = flowGraph(p);
    expect(g.edges.filter((e) => e.kind === 'script').map((e) => e.label)).toEqual(['showPage(rules)']);
    expect(g.nodes.find((n) => n.id === table.id)!.ports.map((x) => x.label)).toEqual(['When won', 'Undo', 'Menu', 'showPage(rules)', '+ script link']);
    expect(mayGo(p, table.id, [], rules.id)).toBe(true);
    // From a page, only while it is open.
    expect(mayGo(p, table.id, [], table.id)).toBe(false);
    link(p, `add:${won.id}`, table.id);
    expect(mayGo(p, table.id, [], table.id)).toBe(false);
    expect(mayGo(p, table.id, [won.id], table.id)).toBe(true);
    expect(scriptCall(p, table.id)).toBe("goto('Table')");
    // Unlinked, gone - and the way shut again.
    unlink(p, `link:${table.links[0].id}`);
    expect(table.links).toEqual([]);
    expect(mayGo(p, table.id, [], rules.id)).toBe(false);
  });
});

describe('the UI theme', () => {
  it('names every widget\'s style: a missing one, or one of another kind, is a problem', async () => {
    const { klondike } = await import('./examples');
    const { projectProblems } = await import('./project');
    const p = klondike();
    expect(projectProblems(p)).toEqual([]);
    p.scenes[0].hud[0].style = 'gone';
    p.pages[0].widgets[0].style = 'primary';
    const problems = projectProblems(p);
    expect(problems.some((x) => x.includes('a style that is not in the theme'))).toBe(true);
    expect(problems.some((x) => x.includes('drawn in the button style "Primary"'))).toBe(true);
  });

  it('draws a style from the theme, the widget\'s own colour over it', async () => {
    const { feltTheme, styleDeclarations } = await import('./ui-theme');
    const t = feltTheme();
    const primary = t.styles.find((s) => s.id === 'primary')!;
    expect(styleDeclarations(t, primary).box['background']).toBe('#f2c230');
    expect(styleDeclarations(t, primary, '#ff0000').box['background']).toBe('#ff0000');
    expect(styleDeclarations(t, primary).box['border-radius']).toBe('8px');
    t.radius = 3;
    expect(styleDeclarations(t, primary).box['border-radius']).toBe('3px');
  });

  it('reads a saved theme back the same, and a missing one as Felt', async () => {
    const { readTheme, casinoTheme, feltTheme } = await import('./ui-theme');
    expect(readTheme(JSON.parse(JSON.stringify(casinoTheme())))).toEqual(casinoTheme());
    expect(readTheme(undefined)).toEqual(feltTheme());
  });
});

describe('effects', () => {
  it('a stat floats its change in a float style: one of another kind, or missing, is a problem', async () => {
    const { klondike } = await import('./examples');
    const { projectProblems } = await import('./project');
    const p = klondike();
    const home = p.scenes[0].hud.find((w) => w.name === 'homeCount')!;
    expect(home.onRise).toBe('gain');
    expect(projectProblems(p)).toEqual([]);
    home.onRise = 'primary';
    home.onFall = 'gone';
    const problems = projectProblems(p);
    expect(problems.some((x) => x.includes('"Primary", a button style, not a float'))).toBe(true);
    expect(problems.some((x) => x.includes('floats its fall in a style that is not in the theme'))).toBe(true);
  });

  it('a style is used by what names it: a widget, a stat\'s change, a script that quotes it', async () => {
    const { klondike, blackjack } = await import('./examples');
    const { styleUsers } = await import('./ui-theme');
    expect(styleUsers(klondike(), 'flash')).toEqual(['Table.foundation (script)']);
    expect(styleUsers(klondike(), 'gain')).toContain('Table.homeCount (its change)');
    expect(styleUsers(blackjack(), 'callout').some((x) => x.includes('(script)'))).toBe(true);
    expect(styleUsers(klondike(), 'nothing-uses-me')).toEqual([]);
  });

  it('every preset has the same effect styles, so a theme change keeps what scripts name', async () => {
    const { THEME_PRESETS } = await import('./ui-theme');
    const ids = (t: { styles: { id: string; kind: string }[] }) => t.styles.filter((s) => ['float', 'banner', 'glow'].includes(s.kind)).map((s) => s.id);
    for (const preset of THEME_PRESETS) expect(ids(preset.make())).toEqual(['gain', 'loss', 'callout', 'notice', 'flash']);
  });
});

describe('player options and a mirrored table', () => {
  it('Klondike declares its options, and a table mirrored by one', async () => {
    const { klondike } = await import('./examples');
    const { projectProblems } = await import('./project');
    const p = klondike();
    expect(p.options.map((o) => `${o.name}:${o.choices.map((c) => c.value).join('/')}:${o.initial}`)).toEqual(['draw:1/3:1', 'hand:left/right:left']);
    expect(p.scenes[0].mirror).toEqual({ option: p.options[1].id, value: 'right' });
    expect(projectProblems(p)).toEqual([]);
  });

  it('mirrors left for right - repeats run the other way, fans turn round - and twice is as it was', async () => {
    const { klondike } = await import('./examples');
    const { instanceAt, mirrorScene } = await import('./project');
    const scene = klondike().scenes[0];
    const before = structuredClone(scene);
    mirrorScene(scene);
    const at = (id: string, i = 0) => instanceAt(scene.zones.find((z) => z.id === id)!, i).x;
    // The columns are declared to stay put: only the stock, waste and foundations swap sides.
    expect([at('stock'), at('waste'), at('column', 0), at('column', 6), at('foundation', 0), at('foundation', 3)]).toEqual([455, 385, 35, 455, 245, 35]);
    expect(scene.zones.find((z) => z.id === 'waste')!.fan).toBe('left');
    mirrorScene(scene);
    expect(scene).toEqual(before);
  });

  it('an option is a name scripts can use, with two choices or more, starting as one of them', async () => {
    const { klondike } = await import('./examples');
    const { projectProblems } = await import('./project');
    const p = klondike();
    p.options[0].initial = '2';
    p.options[1].name = 'my hand';
    p.options[1].choices = [{ value: 'left', title: 'L' }];
    p.scenes[0].mirror.value = 'right';
    const problems = projectProblems(p).join('\n');
    expect(problems).toContain('what it starts as is not one of its choices');
    expect(problems).toContain('its name must be a name scripts can use');
    expect(problems).toContain('it needs two choices at least');
    expect(problems).toContain('which is not one of its choices');
  });

  it('a choice sets an option that is there', async () => {
    const { klondike } = await import('./examples');
    const { projectProblems } = await import('./project');
    const p = klondike();
    p.pages.find((g) => g.name === 'settings')!.widgets[1].option = 'gone';
    expect(projectProblems(p).join('\n')).toContain('the choice "draw" sets an option that is not there');
  });
});

describe('particle effects', () => {
  it('are read back within their bounds, and named once each', async () => {
    const { readParticle, particleProblems, PARTICLE_PRESETS, particleFrom } = await import('./particles');
    const fx = readParticle({ name: 'x', count: 9999, drag: 4, alpha: [2, -1], shape: 'nonsense' }, 'fx1');
    expect([fx.count, fx.drag, fx.alpha, fx.shape]).toEqual([400, 0.99, [1, 0], 'dot']);
    const a = particleFrom(PARTICLE_PRESETS[0], [], 'a');
    const b = particleFrom(PARTICLE_PRESETS[0], [a.name], 'b');
    expect([a.name, b.name]).toEqual(['confetti', 'confetti2']);
    expect(particleProblems([a, { ...b, name: 'confetti' }])).toEqual(['Two particle effects are named "confetti".']);
  });
});

describe('statistics', () => {
  const ev = (type: string, fields: Record<string, unknown> = {}, at = 0) => ({ type, at, ...fields });
  const game1 = [ev('game'), ev('move', { by: 'drag', count: 1 }), ev('move', { by: 'tap', count: 1 }), ev('move', { by: 'drag', count: 3 }), ev('undo', { steps: 1 }),
    ev('won', { duration: 90_000, moves: 3 }), ev('record', { name: 'bonus', points: 5 })];
  const game2 = [ev('game'), ev('move', { by: 'drag', count: 2 }), ev('won', { duration: 60_000, moves: 1 })];
  const game3 = [ev('game'), ev('move', { by: 'api', count: 1 })];

  it('measure one game: a count, narrowed by a field; a sum of a number; a script\'s own events', async () => {
    const { measure, newStat } = await import('./stats');
    const s = (over: object) => ({ ...newStat('x', 'x'), ...over });
    expect(measure(s({ event: 'move', where: { field: 'by', value: 'drag' } }), game1)).toBe(2);
    expect(measure(s({ event: 'move', measure: 'sum', field: 'count', where: { field: 'by', value: 'drag' } }), game1)).toBe(4);
    expect(measure(s({ event: 'record:bonus', measure: 'sum', field: 'points' }), game1)).toBe(5);
    expect(measure(s({ event: 'won', measure: 'min', field: 'duration' }), game3)).toBeUndefined();
  });

  it('across every game: counts added, the least of the leasts', async () => {
    const { across, newStat, showStat } = await import('./stats');
    const played = { ...newStat('played', 'a'), event: 'game' };
    const fastest = { ...newStat('fastest', 'b'), event: 'won', measure: 'min' as const, field: 'duration' };
    expect(across(played, [game1, game2, game3])).toBe(3);
    expect(across(fastest, [game1, game2, game3])).toBe(60_000);
    expect(showStat(fastest, 60_000)).toBe('1:00');
  });

  it('are declared over events that are, measuring numbers they have', async () => {
    const { statProblems, newStat } = await import('./stats');
    const problems = statProblems([
      { ...newStat('a', '1'), event: 'nonsense' },
      { ...newStat('b', '2'), event: 'move', measure: 'sum', field: 'by' },
      { ...newStat('c', '3'), event: 'won', measure: 'max', field: '' },
      { ...newStat('c', '4'), event: 'move', where: { field: 'colour', value: 'red' } },
    ]).join('\n');
    expect(problems).toContain('"nonsense", which is no kind of event');
    expect(problems).toContain('"by" is not a number of a move event');
    expect(problems).toContain('a max needs a field to measure');
    expect(problems).toContain('Two statistics are named "c"');
    expect(problems).toContain('a move event has no field "colour"');
  });

  it('Klondike declares its statistics, and shows them on its menus', async () => {
    const { klondike } = await import('./examples');
    const { projectProblems } = await import('./project');
    const p = klondike();
    expect(p.stats.map((s) => s.name)).toEqual(['played', 'wins', 'time', 'fastest', 'fewestMoves', 'dragged', 'tapped', 'pickups', 'refused', 'flips', 'undos', 'passes']);
    expect(projectProblems(p)).toEqual([]);
    expect(p.pages.find((g) => g.name === 'mainMenu')!.widgets.some((w) => w.text.includes('{allTime.played}'))).toBe(true);
  });
});

describe('a statistics table', () => {
  it('shows the statistics it names, which must be there', async () => {
    const { klondike } = await import('./examples');
    const { projectProblems } = await import('./project');
    const p = klondike();
    const table = p.pages.find((g) => g.name === 'records')!.widgets.find((w) => w.kind === 'statboard')!;
    expect(table.stats.map((id) => p.stats.find((s) => s.id === id)!.name).slice(0, 3)).toEqual(['played', 'wins', 'fastest']);
    expect(projectProblems(p)).toEqual([]);
    table.stats.push('gone');
    expect(projectProblems(p).join('\n')).toContain('the statistics table "table" shows a statistic that is not there');
  });
});

describe('Go Fish', () => {
  it('is two seats taking turns - you first, the computer by its own aiTurn - with nothing wrong with it', async () => {
    const { goFish } = await import('./examples');
    const { projectProblems } = await import('./project');
    const p = goFish();
    expect(projectProblems(p)).toEqual([]);
    const scene = p.scenes[0];
    expect(scene.seats.map((s) => `${s.id}:${s.kind}`)).toEqual(['you:human', 'computer:ai']);
    expect([scene.firstSeat, scene.viewer]).toEqual(['you', 'you']);
    expect(definedHooks(scene.seats[1].script, 'seat')).toEqual(expect.arrayContaining(['aiTurn', 'onTurn']));
    const compiled = compileScene(scene, p.pages);
    expect(compiled.ok).toBe(true);
  });
});
