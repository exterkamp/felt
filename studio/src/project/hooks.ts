// What can be scripted, and the hooks each kind of thing has.
//
// The scene has a script; so can every zone, label, button and seat. An
// object's script sees what the scene's does - the API, every named thing,
// the scene script's own helpers and `state` - and `self`, the object it
// belongs to. Its hooks run first; the scene's matching hook runs after,
// unless the object's returned `true` (handled).

export type ObjectKind = 'zone' | 'label' | 'button' | 'seat' | 'deck' | 'widget' | 'page';
export type ScriptOwner = 'scene' | ObjectKind;

export interface HookDoc {
  name: string;
  params: string;
  /** One line: when it runs. */
  doc: string;
  /** The body of the stub the editor writes. */
  stub: string;
}

export const SCENE_HOOKS: HookDoc[] = [
  { name: 'setup', params: '', doc: 'Deal. Runs when the game starts and on New Game, after the deck is put in its zone. May be async.', stub: '' },
  { name: 'onTap', params: 'card, zone', doc: 'A tap anywhere: after the zone\'s own onTap. card is undefined for an empty place.', stub: '' },
  { name: 'onPress', params: 'button', doc: 'A button was pressed: after the button\'s own onPress.', stub: '' },
  { name: 'onMove', params: '{ cards, from, to, by }', doc: 'Cards moved (a drag, a tap, the script): after the zones\' onLeave and onEnter.', stub: '' },
  { name: 'onTurn', params: 'seat', doc: 'A seat\'s turn begins: after the seat\'s own onTurn (and after onRound, when a round begins with it).', stub: '' },
  { name: 'onTurnEnd', params: 'seat', doc: 'A seat\'s turn is over - nextTurn() was called: after the seat\'s own onTurnEnd, before the next turn begins. whoseTurn() is still the seat. Part of the turn: undone with it.', stub: '' },
  { name: 'onRound', params: 'round', doc: 'A round begins (2, 3, ...): the turn has come round to the first seat again - or been passed over it. Before that turn\'s onTurn.', stub: '' },
  { name: 'onPhase', params: 'phase, seat', doc: 'The turn went on to another of its phases (World Settings › Turns): turns.nextPhase() or turns.setPhase(name). Not told for the first phase: each turn starts there.', stub: '' },
  { name: 'isWon', params: '', doc: 'Checked after every move. Return true when the game is won.', stub: '' },
  { name: 'onWin', params: '', doc: 'Called once the game is won. The won page (or banner) shows when it is done: await an effect - await burst(...) - to have it seen first.', stub: '' },
  { name: 'onLose', params: '', doc: 'Called once the game is lost (a script called lose()). The banner shows when it is done.', stub: '' },
  { name: 'onEvent', params: 'event', doc: 'Every event recorded - a move, a flip, an undo, a score: event.type and its fields (the Statistics tab lists them). Recorded, not undone.', stub: '' },
  { name: 'onOption', params: '{ name, value }', doc: 'The player changed an option (a choice on a page, or setOption). options.name is already the new value.', stub: '' },
  { name: 'onChips', params: '{ from, to, value }', doc: 'A player moved chips by hand (chips.drag): from one stack to another, by their names, worth value. The stacks\' values are already new.', stub: '' },
  { name: 'onLayout', params: '{ name }', doc: 'The table was laid out again for the screen (World Settings › Layouts): a phone turned, a window resized. Zones, marks, widgets and anything stacked at a point have moved already; move what the script put anywhere else. name is the layout\'s, or \'\' for the scene\'s own.', stub: '' },
];

export const OBJECT_HOOKS: Record<ObjectKind, HookDoc[]> = {
  zone: [
    {
      name: 'onTap', params: 'card, zone',
      doc: 'A card in it, or its empty place, was tapped. zone is which copy, for a zone with copies.',
      stub: '  // card: the card tapped, or undefined for the empty place. Return true to stop the scene\'s onTap.\n',
    },
    {
      name: 'onEnter', params: '{ cards, from, to, by }',
      doc: 'Cards arrived in it - by a drag (by: \'drag\'), a tap, or the script (\'api\').',
      stub: '  // cards: what arrived; from: the zone they left.\n',
    },
    {
      name: 'onLeave', params: '{ cards, from, to, by }',
      doc: 'Cards left it.',
      stub: '  // cards: what left; to: the zone they went to.\n',
    },
  ],
  label: [
    { name: 'onTap', params: '', doc: 'The label was tapped.', stub: '  self.color = \'#f2c230\';\n' },
  ],
  button: [
    {
      name: 'onPress', params: '',
      doc: 'The button was pressed. Return true to stop the scene\'s onPress.',
      stub: '  say(`${self.text} pressed`);\n',
    },
  ],
  seat: [
    { name: 'onTurn', params: '', doc: 'Its turn begins - before the scene\'s onTurn(seat).', stub: '' },
    { name: 'onTurnEnd', params: '', doc: 'Its turn is over - before the scene\'s onTurnEnd(seat).', stub: '' },
    { name: 'onPhase', params: 'phase', doc: 'Its turn went on to another phase - before the scene\'s onPhase(phase, seat).', stub: '' },
    {
      name: 'aiTurn', params: '',
      doc: 'A computer seat\'s turn: make its moves (await them), then nextTurn(). One undo step. A computer seat must have one: it is how it plays.',
      stub: '  // Play for this seat: self.zones are the zones it owns.\n  nextTurn();\n',
    },
  ],
  widget: [
    {
      name: 'onPress', params: '',
      doc: 'It was pressed (a button) or tapped. Return true to stop the scene\'s onPress.',
      stub: '  // self.text, self.value, self.visible, self.enabled change it.\n',
    },
  ],
  page: [
    { name: 'onShow', params: '', doc: 'It has just opened - fill it in: self.items.title.text = ...', stub: '' },
    { name: 'onHide', params: '', doc: 'It has just closed.', stub: '' },
  ],
  deck: [
    {
      name: 'onEmpty', params: 'zone',
      doc: 'The zone it starts in has just given up its last card - time to reshuffle, or spawn a fresh shoe.',
      stub: '  // e.g. a new shoe: zone.put(self.fresh()), or the discards back: move(shuffle(discard.cards), zone)\n',
    },
  ],
};

export function hooksOf(owner: ScriptOwner): HookDoc[] {
  return owner === 'scene' ? SCENE_HOOKS : OBJECT_HOOKS[owner];
}

/** What `self` is in a kind of object's script. */
export const SELF_DOC: Record<ObjectKind, string> = {
  zone: 'the zone (a list of them, for a zone with copies)',
  label: 'the label: .text, .color, .visible',
  button: 'the button: .text, .enabled, .visible',
  seat: 'the seat: .title, .ai, .index, .zones',
  deck: 'the deck: .cards(), .fresh(), .home, .inPlay',
  page: 'the page: .open, .show(), .hide(), .items (its widgets, by name)',
  widget: 'the widget: .text, .value, .visible, .enabled (setting one fixes it; null goes back to its template)',
};

/** A hook's empty function, for the editor to add to a script. */
export function hookStub(hook: HookDoc): string {
  const isAsync = hook.name === 'aiTurn' || hook.name === 'setup';
  return `${isAsync ? 'async ' : ''}function ${hook.name}(${hook.params}) {\n${hook.stub || '  \n'}}\n`;
}

/** The hooks a script defines, by a quick look (for the editor's lists; the compiler is the real judge). */
export function definedHooks(script: string, owner: ScriptOwner): string[] {
  // A function declared at the start of a line, not one mentioned in a comment.
  return hooksOf(owner).map((h) => h.name)
    .filter((name) => new RegExp(`^[ \\t]*(?:async[ \\t]+)?function[ \\t]+${name}[ \\t]*\\(`, 'm').test(script));
}
