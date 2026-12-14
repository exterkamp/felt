import { describe, expect, it } from 'vitest';
import { crazyEights, hotStreak, klondike, prism } from '../project/examples';
import { compileScene } from '../project/compile';
import { type Layout, arrange, cardText, parseCard, parseCards, readTutorial, tutorialProblems } from '../project/tutorial';
import { readProject } from '../project/project';
import { tutorialDeal } from './tutorial-run';

// Tutorials: cards as people write them, a deal arranged after setup, and
// the examples' tutorials naming only what is there.

const c = (id: string, faceUp = false) => {
  const m = /^(10|[2-9AJQK])([shdc])$/.exec(id)!;
  const suit = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' }[m[2]]!;
  return { id: `d/${suit}-${m[1]}`, suit, rank: m[1], faceUp };
};
const ids = (l: Layout) => Object.fromEntries(Object.entries(l).map(([k, v]) => [k, v.map((x) => `${x.rank}${x.suit[0]}${x.faceUp ? '+' : '-'}`).join(' ')]));

describe('cards as written', () => {
  it('reads ranks and suits every way a person writes them', () => {
    expect(parseCard('K♠')).toMatchObject({ rank: 'K', suit: 'spades', faceUp: undefined });
    expect(parseCard('10h-')).toMatchObject({ rank: '10', suit: 'hearts', faceUp: false });
    expect(parseCard('qd+')).toMatchObject({ rank: 'Q', suit: 'diamonds', faceUp: true });
    expect(parseCard('T♣')).toMatchObject({ rank: '10' });
    expect(parseCard('11s')).toMatch(/not a card/);
    expect(parseCards('A♠, 2♥  bogus').problems).toHaveLength(1);
    expect(cardText({ rank: '7', suit: 'hearts', faceUp: false }, true)).toBe('7♥-');
  });
});

describe('arranging the deal', () => {
  const dealt: Layout = {
    stock: [c('2s'), c('3s'), c('Kh')],
    'column-0': [c('As', true)],
    'column-1': [c('4d'), c('5d', true)],
  };

  it('swaps each card asked for into its place, the place keeping its facing', () => {
    const { layout, problems } = arrange(dealt, [{ zone: 'column-1', cards: parseCards('Kh 2s').cards }]);
    expect(problems).toEqual([]);
    expect(ids(layout)).toEqual({ stock: '5d- 3s- 4d-', 'column-0': 'As+', 'column-1': 'Kh- 2s+' });
  });

  it('a facing written turns it', () => {
    expect(ids(arrange(dealt, [{ zone: 'column-0', cards: parseCards('Kh-').cards }]).layout)['column-0']).toBe('Kh-');
  });

  it('past the end, a card is moved on top: the zone grows, where it came from shrinks', () => {
    const { layout } = arrange(dealt, [{ zone: 'column-0', cards: parseCards('As 3s').cards }]);
    expect(ids(layout)).toMatchObject({ stock: '2s- Kh-', 'column-0': 'As+ 3s+' });
  });

  it('a card asked for twice, or not in the deck, is said', () => {
    expect(arrange(dealt, [{ zone: 'column-0', cards: parseCards('Qc').cards }]).problems[0]).toMatch(/no Q♣/);
    expect(arrange(dealt, [{ zone: 'nowhere', cards: [] }]).problems[0]).toMatch(/no zone nowhere/);
  });

  it('a whole table, every card named once, is that table exactly', () => {
    const { layout } = arrange(dealt, [
      { zone: 'stock', cards: parseCards('Kh- 2s-').cards },
      { zone: 'column-0', cards: parseCards('5d+ 4d- 3s+ As+').cards },
    ]);
    expect(ids(layout)).toEqual({ stock: 'Kh- 2s-', 'column-0': '5d+ 4d- 3s+ As+', 'column-1': '' });
  });
});

describe('the examples\' tutorials', () => {
  for (const make of [klondike, crazyEights, prism, hotStreak]) {
    const project = make();
    const scene = project.scenes[0];
    it(`${project.name}: name only what is there, compile, and read back as they were`, () => {
      expect(scene.tutorials.length).toBe(1);
      expect(tutorialProblems(scene)).toEqual([]);
      expect(compileScene(scene, project.pages).ok).toBe(true);
      const again = readProject(JSON.parse(JSON.stringify(project)));
      expect(again.scenes[0].tutorials).toEqual(scene.tutorials);
      expect(readTutorial(JSON.parse(JSON.stringify(scene.tutorials[0])), 'x')).toEqual(scene.tutorials[0]);
    });
  }

  it("Klondike's deal names its columns' copies by the table's ids", () => {
    const scene = klondike().scenes[0];
    expect(tutorialDeal(scene, scene.tutorials[0]).map((d) => d.zone)).toEqual(['column-0', 'column-1', 'column-2', 'column-3']);
  });

  it("a step's script is compiled in the scene's scope", () => {
    const project = crazyEights();
    const made = compileScene(project.scenes[0], project.pages);
    if (!made.ok) throw new Error('did not compile');
    expect(made.scene).toBeTruthy();
  });

  it('a step whose script does not parse is a problem, said against the step', () => {
    const project = klondike();
    project.scenes[0].tutorials[0].steps[1].script = 'await (';
    const made = compileScene(project.scenes[0], project.pages);
    expect(made.ok).toBe(false);
    if (!made.ok) expect(made.problems[0]).toMatchObject({ part: 'step', name: 'howToPlay · step 2' });
  });

  it('a step naming a zone that is not there is a problem', () => {
    const scene = klondike().scenes[0];
    scene.tutorials[0].steps[2].to = 'nowhere';
    expect(tutorialProblems(scene).join(' ')).toMatch(/nowhere/);
  });
});
