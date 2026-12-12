import {
  newBuild,
  EMPTY_SCENE, type LabelDoc, PROJECT_FORMAT, type PageDoc, type ProjectDoc, type SceneDoc, type WidgetDoc, type ZoneDoc, newDeck, newId, newLabel, newZone,
  styleKindOf, type OptionDoc,
} from './project.js';
import { PARTICLE_PRESETS, particleFrom } from './particles.js';
import type { StatDoc } from './stats.js';
import { type SpotDoc, type StepDoc, type TutorialDoc, newStep } from './tutorial.js';
import { DEFAULT_STYLE, feltTheme } from './ui-theme.js';

// Example projects: whole games made in the studio, nothing outside it.
// Opening one makes the viewer a copy to change.

/** A label: words (the default), a shape or a picture, painted on the felt. */
const mark = (overrides: Partial<LabelDoc> & Pick<LabelDoc, 'x' | 'y'>): LabelDoc => ({
  ...newLabel(overrides.kind ?? 'text', overrides.x, overrides.y), ...overrides,
});
/** A widget on the screen over the game. */
const stat = (name: string, title: string, event: string, measure: StatDoc['measure'], field = '', where = { field: '', value: '' }): StatDoc =>
  ({ id: newId('st'), name, title, event, measure, field, where });

const widget = (overrides: Partial<WidgetDoc> & Pick<WidgetDoc, 'name' | 'kind' | 'dock'>): WidgetDoc => ({
  id: newId('w'), text: '', value: '', style: DEFAULT_STYLE[styleKindOf(overrides.kind)], accent: '', option: '', stats: [], columns: 'both', onRise: '', onFall: '', action: '', script: '', ...overrides,
});
/** A page of the game's screens. */
const page = (name: string, backdrop: PageDoc['backdrop'], widgets: WidgetDoc[], color = '#0d2b20'): PageDoc => ({
  id: newId('g'), name, backdrop, color, widgets, links: [], script: '',
});

/** A tutorial's step: what it says, what it lights, what it waits for. */
const step = (overrides: Partial<StepDoc>): StepDoc => ({ ...newStep(newId('st')), ...overrides });
/** What a step lights: a zone (a copy of it, or every copy), a card wherever it is, a button. */
const lit = {
  zone: (zone: string, index = -1): SpotDoc => ({ zone, index, card: '', button: '' }),
  card: (card: string): SpotDoc => ({ zone: '', index: -1, card, button: '' }),
  button: (button: string): SpotDoc => ({ zone: '', index: -1, card: '', button }),
};

const zone = (overrides: Partial<ZoneDoc> & Pick<ZoneDoc, 'id' | 'kind' | 'x' | 'y'>): ZoneDoc => ({
  ...newZone(EMPTY_SCENE, overrides.kind, overrides.x, overrides.y), ...overrides,
});

const KLONDIKE_SCRIPT = `// Klondike. Deal seven columns; turn the stock one card at a time.
// The zones' own rules (accepts, canTake) say where cards may go, and the
// stock and the columns have scripts of their own - select one, and look
// in its Rules and Script sections.

async function setup() {
  state.moves = 0;
  state.passes = 0;
  // The stock already holds the deck, shuffled (World Settings › Deck).
  // One card to each column from the left, then again from the second...
  const landed = [];
  let n = 0;
  for (let row = 0; row < 7; row++) {
    for (let col = row; col < 7; col++) {
      landed.push(move(stock.top, column[col], { delay: n++ * 40, duration: 260, arc: 12, pop: false }));
    }
  }
  await Promise.all(landed);
  // ...and the last card of each turned up.
  await Promise.all(column.map((c) => flip(c.top, true)));
  score();
}

/** A time in ms as m:ss - for the statistics the menus show. Nothing yet, a dash. */
function clock(ms) {
  if (ms === undefined) return '-';
  const s = Math.round(ms / 1000);
  return \`\${Math.floor(s / 60)}:\${String(s % 60).padStart(2, '0')}\`;
}

/** How many cards are home - the screen's Home stat shows it ({home()}). */
function home() {
  return foundation.reduce((n, f) => n + f.size, 0);
}

function score() {
  if (!state.moves) say('Build down in alternating colours, and up by suit on the foundations.');
  else say(home() > 40 ? 'Nearly there.' : '');
}

function onTap(card, zone) {
  // A face-up card on top of anything: up to a foundation, if one takes it.
  // (The stock's own script handles taps on the stock, and stops them here.)
  if (!card || !zone || card.id !== zone.topCard?.id || !card.faceUp) return;
  const to = firstAccepting(foundation, card, zone);
  if (to) move(card, to, { arc: 14 });
}

function onMove({ to }) {
  if (to !== stock) state.moves++;
  score();
}

function isWon() {
  return foundation.every((f) => f.size === 13);
}

// The won page opens once this is done: the confetti is seen first.
async function onWin() {
  say(\`Solved in \${state.moves} moves.\`);
  await burst({ x: 245, y: 600 }, 'confetti');
}

// The player changed an option: Draw takes effect at the next turn of the stock; Hand
// turns the table round by itself (the scene is mirrored by it - World Settings › Table).
function onOption({ name, value }) {
  if (name === 'draw') say(value === '3' ? 'Turning three at a time.' : 'Turning one at a time.');
}
`;

const STOCK_SCRIPT = `// Tap the stock: turn one - or three, by the player's Draw option - onto the waste;
// once it is empty, the waste back over.
function onTap() {
  if (self.top) {
    // Three turned as one packet: the stock's top card lands first, under the other two.
    const turned = self.cards.slice(-Number(options.draw)).reverse();
    move(turned, waste, { arc: 8, duration: 200 });
  } else if (waste.size) {
    state.passes++;
    move([...waste.cards].reverse(), self, { arc: 0, duration: 200 });
  }
  return true; // handled: the scene's onTap need not look
}
`;

const FOUNDATION_SCRIPT = `// A card home: the foundation lights up, and a whole suit home says so.
// The Home stat floats its own "+1" (its On Rise, in the theme's Gain float).
function onEnter({ to, by }) {
  if (by === 'deal') return;
  glow(to, 'flash');
  burst(to, 'sparkle');
  if (to.size === 13) banner(\`\${to.topCard.suit[0].toUpperCase()}\${to.topCard.suit.slice(1)} complete!\`, 'notice');
}
`;

const COLUMN_SCRIPT = `// A column whose last face-up card has gone turns up the one under it.
// One script for all seven copies: \`from\` is the copy the cards left.
function onLeave({ from }) {
  if (from.topCard && !from.topCard.faceUp) flip(from.top, true);
}
`;

export function klondike(): ProjectDoc {
  const now = Date.now();
  const tableId = newId('s');
  const lessonId = newId('tu');
  // The game's screens: a main menu it opens on, the rules, a pause menu, and the page for a win.
  const rules = page('rules', 'dim', [
    widget({ name: 'title', kind: 'text', style: 'title', dock: 'center', text: 'How to play' }),
    widget({ name: 'body', kind: 'text', style: 'body', dock: 'center',
      text: 'Build the seven columns down in alternating colours. Tap the stock to turn a card. Move every card up to the foundations, ace to king by suit.' }),
    widget({ name: 'back', kind: 'button', style: 'primary', dock: 'center', text: 'Back', action: 'close' }),
  ]);
  // Numbers over the events every game records: this game's (stats.x) and every game's (allTime.x).
  const kStats: StatDoc[] = [
    stat('played', 'Games played', 'game', 'count'),
    stat('wins', 'Games won', 'won', 'count'),
    stat('time', 'Time to win', 'won', 'last', 'duration'),
    stat('fastest', 'Fastest win', 'won', 'min', 'duration'),
    stat('fewestMoves', 'Fewest moves to win', 'won', 'min', 'moves'),
    stat('dragged', 'Cards dragged', 'move', 'sum', 'count', { field: 'by', value: 'drag' }),
    stat('tapped', 'Cards sent home by a tap', 'move', 'count', '', { field: 'by', value: 'tap' }),
    stat('pickups', 'Cards picked up', 'pickup', 'sum', 'count'),
    stat('refused', 'Drops refused', 'refuse', 'count'),
    stat('flips', 'Cards turned up', 'flip', 'count'),
    stat('undos', 'Undos', 'undo', 'count'),
    stat('passes', 'Passes through the stock', 'state', 'count', '', { field: 'key', value: 'passes' }),
  ];
  const statId = (name: string) => kStats.find((x) => x.name === name)!.id;
  // A page of them: the record, every game and this one.
  const records = page('records', 'solid', [
    widget({ name: 'title', kind: 'text', style: 'title', dock: 'center', text: 'Statistics' }),
    widget({ name: 'table', kind: 'statboard', style: 'body', dock: 'center', text: 'Your record', columns: 'both',
      stats: ['played', 'wins', 'fastest', 'fewestMoves', 'time', 'dragged', 'tapped', 'pickups', 'refused', 'flips', 'undos', 'passes'].map(statId) }),
    widget({ name: 'back', kind: 'button', style: 'primary', dock: 'center', text: 'Done', action: 'close' }),
  ]);
  // The player's options, kept on their device: the stock turns one or three, and which hand it is under.
  const draw: OptionDoc = { id: newId('o'), name: 'draw', title: 'Draw', initial: '1',
    choices: [{ value: '1', title: 'One card' }, { value: '3', title: 'Three cards' }] };
  const hand: OptionDoc = { id: newId('o'), name: 'hand', title: 'Hand', initial: 'left',
    choices: [{ value: 'left', title: 'Stock on the left' }, { value: 'right', title: 'Stock on the right' }] };
  const settings = page('settings', 'solid', [
    widget({ name: 'title', kind: 'text', style: 'title', dock: 'center', text: 'Options' }),
    widget({ name: 'draw', kind: 'choice', style: 'secondary', dock: 'center', text: 'Draw', option: draw.id }),
    widget({ name: 'hand', kind: 'choice', style: 'secondary', dock: 'center', text: 'Hand', option: hand.id }),
    widget({ name: 'back', kind: 'button', style: 'primary', dock: 'center', text: 'Done', action: 'close' }),
  ]);
  const mainMenu = page('mainMenu', 'solid', [
    widget({ name: 'title', kind: 'text', style: 'title', dock: 'center', text: 'KLONDIKE' }),
    widget({ name: 'play', kind: 'button', style: 'primary', dock: 'center', text: 'Play', action: `scene:${tableId}` }),
    widget({ name: 'tutorial', kind: 'button', style: 'secondary', dock: 'center', text: 'Show Me How', action: `tutorial:${lessonId}` }),
    widget({ name: 'howTo', kind: 'button', style: 'secondary', dock: 'center', text: 'Rules', action: `show:${rules.id}` }),
    widget({ name: 'settings', kind: 'button', style: 'secondary', dock: 'center', text: 'Options', action: `show:${settings.id}` }),
    widget({ name: 'statistics', kind: 'button', style: 'secondary', dock: 'center', text: 'Statistics', action: `show:${records.id}` }),
    widget({ name: 'record', kind: 'text', style: 'note', dock: 'center', text: '{allTime.played} played · {allTime.wins} won · fastest {clock(allTime.fastest)}' }),
    widget({ name: 'credit', kind: 'text', style: 'note', dock: 'bottom', text: 'Made in felt studio' }),
  ]);
  const paused = page('paused', 'dim', [
    widget({ name: 'title', kind: 'text', style: 'title', dock: 'center', text: 'Paused' }),
    widget({ name: 'moves', kind: 'stat', style: 'stat', dock: 'center', text: 'Moves so far', value: '{state.moves ?? 0}' }),
    widget({ name: 'resume', kind: 'button', style: 'primary', dock: 'center', text: 'Resume', action: 'close' }),
    widget({ name: 'settings', kind: 'button', style: 'secondary', dock: 'center', text: 'Options', action: `show:${settings.id}` }),
    widget({ name: 'statistics', kind: 'button', style: 'secondary', dock: 'center', text: 'Statistics', action: `show:${records.id}` }),
    widget({ name: 'again', kind: 'button', style: 'secondary', dock: 'center', text: 'New Game', action: `scene:${tableId}` }),
    widget({ name: 'quit', kind: 'button', style: 'secondary', dock: 'center', text: 'Main Menu', action: `show:${mainMenu.id}` }),
  ]);
  const won = page('won', 'dim', [
    widget({ name: 'title', kind: 'text', style: 'title', dock: 'center', text: 'Solved!' }),
    widget({ name: 'moves', kind: 'stat', style: 'stat', accent: '#7fd18b', dock: 'center', text: 'Moves', value: '{state.moves}' }),
    widget({ name: 'time', kind: 'stat', style: 'stat', dock: 'center', text: 'Time', value: '{clock(stats.time)}' }),
    widget({ name: 'record', kind: 'text', style: 'note', dock: 'center', text: '{stats.undos} undos · best ever {clock(allTime.fastest)}' }),
    widget({ name: 'again', kind: 'button', style: 'primary', dock: 'center', text: 'Play Again', action: `scene:${tableId}` }),
    widget({ name: 'quit', kind: 'button', style: 'secondary', dock: 'center', text: 'Main Menu', action: `show:${mainMenu.id}` }),
  ]);
  // How to play, shown on the table: a deal from a seed, with the cards each lesson needs put where it needs them.
  const lesson: TutorialDoc = {
    id: lessonId, name: 'howToPlay', title: 'How to play Klondike', seed: 7,
    arrange: [
      { zone: 'column', index: 0, cards: 'A♣' },
      { zone: 'column', index: 1, cards: '9♦ 7♥' },
      { zone: 'column', index: 2, cards: 'Q♣ J♦ 8♠' },
      { zone: 'column', index: 3, cards: '4♠ 5♦ 6♣ K♥' },
    ],
    steps: [
      step({ title: 'Klondike', text: 'Get every card up onto the four foundations: each suit, from ace to king.' }),
      step({ title: 'The foundations', text: 'Each one starts with an ace and climbs by suit - A, 2, 3 and on up to K.', spots: [lit.zone('foundation')], shape: 'rect' }),
      step({ title: 'Aces go up', text: 'An ace can always go home.', hint: 'Drag the A♣ up to a foundation - or just tap it.',
        spots: [lit.card('A♣'), lit.zone('foundation')], until: 'move', from: 'column', fromIndex: 0, to: 'foundation', card: 'A♣' }),
      step({ title: 'The columns', text: 'Build the seven columns down, a rank at a time, red on black and black on red.', spots: [lit.zone('column')], shape: 'rect' }),
      step({ title: 'Red on black', text: 'A red 7 goes on a black 8.', hint: 'Drag the 7♥ onto the 8♠.',
        spots: [lit.card('7♥'), lit.card('8♠')], until: 'move', from: 'column', fromIndex: 1, to: 'column', toIndex: 2, card: '7♥' }),
      step({ title: 'Turned up', text: 'Once nothing covers a face-down card, it turns up by itself - and can be played.', spots: [lit.zone('column', 1)], shape: 'rect' }),
      step({ title: 'Kings in the gaps', text: 'An empty column takes only a king.', hint: 'Drag the K♥ into the empty column.',
        spots: [lit.card('K♥'), lit.zone('column', 0)], until: 'move', from: 'column', fromIndex: 3, to: 'column', toIndex: 0, card: 'K♥' }),
      step({ title: 'The stock', text: 'Stuck? Turn a card from the stock onto the waste.', hint: 'Tap the stock.', spots: [lit.zone('stock')], until: 'tap', to: 'stock' }),
      step({ title: 'The waste', text: 'Its top card plays like any other. When the stock runs out, tap it again to turn the waste back over.',
        spots: [lit.zone('waste'), lit.zone('stock')] }),
      step({ title: 'Over to you', text: 'That is all of it. A fresh deal is next - good luck!' }),
    ],
  };
  const scene = {
    id: tableId,
    name: 'Table',
    board: { width: 490, height: 720, background: '#13463a' },
    zones: [
      zone({ id: 'stock', kind: 'pile', x: 35, y: 72, facing: 'down', drag: 'none', label: 'Stock', script: STOCK_SCRIPT }),
      // The last three turned show, fanned: in Draw Three all three can be read, the top one played.
      zone({ id: 'waste', kind: 'pile', x: 105, y: 72, facing: 'up', drag: 'top', accepts: 'false', fan: 'right', step: 16, fanLast: 3 }),
      zone({
        id: 'foundation', kind: 'pile', x: 245, y: 72, repeat: 4, gapX: 70, gapY: 0, facing: 'up', drag: 'top', script: FOUNDATION_SCRIPT,
        accepts: '// One card: an ace on an empty foundation, else the next rank of its suit.\n'
          + "cards.length === 1 && (top\n  ? follows(cards[0], top, { by: 'up', suit: 'same' })\n  : rank(cards[0]) === 1)",
      }),
      zone({
        id: 'column', kind: 'pile', x: 35, y: 190, repeat: 7, gapX: 70, gapY: 0, facing: 'keep', drag: 'run',
        // The columns stay put when the table is mirrored for the right hand: only the stock, waste and foundations swap sides.
        fan: 'down', step: 24, maxSpread: 460, mirrors: false, script: COLUMN_SCRIPT,
        accepts: '// One rank down in the other colour; only a king on an empty column.\n'
          + "top\n  ? top.faceUp && follows(cards[0], top, { by: 'down', suit: 'alternate' })\n  : rank(cards[0]) === 13",
        canTake: '// Any face-up run, as long as it is itself in sequence.\n'
          + "inSequence(cards, { by: 'down', suit: 'alternate' })",
      }),
    ],
    labels: [
      // A frame round the foundations, and the game's name, curved, at the foot of the table.
      mark({ kind: 'shape', x: 350, y: 72, width: 274, height: 100, radius: 10, stroke: 1.5, dashed: true, color: '#2a6b57' }),
      mark({ x: 245, y: 700, text: 'KLONDIKE', size: 15, arc: -520, spacing: 0.3, color: '#2a6b57' }),
    ],
    buttons: [],
    hudLayout: 'around' as const,
    wonPage: won.id,
    firstSeat: '', phases: [],
    viewer: 'turn',
    links: [],
    // Stock on the right: the whole table, mirrored, for the right hand.
    mirror: { option: hand.id, value: 'right' },
    hud: [
      widget({ name: 'moves', kind: 'stat', style: 'stat', dock: 'top-left', text: 'Moves', value: '{state.moves ?? 0}' }),
      widget({ name: 'homeCount', kind: 'stat', style: 'stat', accent: '#7fd18b', dock: 'top-left', text: 'Home', value: '{home()} / 52', onRise: 'gain', onFall: 'loss' }),
      widget({ name: 'passes', kind: 'stat', style: 'stat', accent: '#9cc7ff', dock: 'top-right', text: 'Passes', value: '{state.passes ?? 0}' }),
      widget({ name: 'undo', kind: 'button', style: 'compact', dock: 'top-right', text: 'Undo', action: 'undo' }),
      widget({ name: 'menu', kind: 'button', style: 'compact', dock: 'top-right', text: 'Menu', action: `show:${paused.id}` }),
    ],
    seats: [],
    decks: [{ ...newDeck(), startsIn: 'stock' }],
    tutorials: [lesson],
    script: KLONDIKE_SCRIPT,
  };
  return { format: PROJECT_FORMAT, id: newId('p'), name: 'Klondike', created: now, updated: now, start: scene.id, scenes: [scene],
    pages: [mainMenu, rules, settings, records, paused, won], startPage: mainMenu.id, flow: {}, build: newBuild('Klondike'), theme: feltTheme(),
    options: [draw, hand],
    stats: kStats,
    particles: [particleFrom(PARTICLE_PRESETS.find((p) => p.name === 'confetti')!, [], newId('fx')),
      particleFrom(PARTICLE_PRESETS.find((p) => p.name === 'sparkle')!, [], newId('fx'))] };
}

const EIGHTS_SCRIPT = `// Crazy Eights: you against two computers, West and East. Match the top
// card of the discard pile by suit or by rank; an eight goes on anything and
// names the suit to follow. A queen skips the next player; an ace turns the
// direction of play round. Can't go? Draw one - and play it, or Pass. First
// to empty their hand wins.
//
// The turn order is turns: turns.skip() for a queen, turns.reverse() for an
// ace, turns.round on the screen. A turn has two phases (World Settings ›
// Turns): play, and drew - you have drawn a card you could play, and the
// Draw button is Pass.
//
// This is the scene's script: the deal and what everything shares. The
// rest is on the objects - the discard pile (what a card played means),
// the stock and the buttons (drawing, picking a suit), and the computers'
// seats (how they play). Select one and open its script.

const MARK = { spades: '♠', hearts: '♥', diamonds: '♦', clubs: '♣' };
const face = (c) => c.card ?? c;
/** A seat's hand: the zone it owns. */
const handOf = (seat) => seat.zones[0];

/** May this card go on the discard pile now? (The discard's accepts rule asks this too.) */
function playable(card) {
  const c = face(card);
  const top = discard.topCard;
  return !state.choosing && (!top || c.rank === '8' || c.suit === state.suit || c.rank === top.rank);
}

/** Tells the table which suit is wanted, and how many cards each computer has. */
function show() {
  suitNow.text = state.suit ? \`Play \${MARK[state.suit]} \${state.suit} or \${discard.topCard?.rank ?? ''}\` : '';
  westCount.text = \`\${west.title} · \${westHand.size}\`;
  eastCount.text = \`\${east.title} · \${eastHand.size}\`;
}

/** Shows or hides the four suit buttons, after an eight. */
function choosing(on) {
  state.choosing = on;
  for (const b of [pickSpades, pickHearts, pickDiamonds, pickClubs]) b.visible = on;
}

/** You named a suit (a suit button's onPress). */
function pickSuit(suit) {
  if (!state.choosing) return;
  state.suit = suit;
  choosing(false);
  show();
  nextTurn();
}

/** The turn passes after a card is played: past the next player for a queen, the other way round for an ace. */
function passAfter(card, at) {
  if (card.rank === 'Q') {
    const skipped = turns.next;
    float(\`\${skipped.title} skipped!\`, handOf(skipped), 'loss');
    record('skip', { seat: skipped.id });
    turns.skip();
    return;
  }
  if (card.rank === 'A') {
    turns.reverse();
    float(turns.direction === 1 ? 'Reverse! ↻' : 'Reverse! ↺', at, 'gain');
    record('reverse', { direction: turns.direction });
  }
  nextTurn();
}

async function setup() {
  choosing(false);
  // Seven each, one at a time, starting with you.
  let n = 0;
  const landed = [];
  for (let i = 0; i < 7; i++) {
    for (const hand of [mine, westHand, eastHand]) landed.push(move(stock.top, hand, { delay: n++ * 40, duration: 260 }));
  }
  await Promise.all(landed);
  // Turn up the first discard - not an eight.
  const first = [...stock.cards].reverse().find((c) => face(c).rank !== '8');
  await move(first, discard, { arc: 12 });
  state.suit = face(first).suit;
  show();
}

function onTurn(seat) {
  // Each seat's own onTurn has said whose turn it is; this is for everyone. Every turn starts in its play phase.
  draw.text = 'Draw';
  draw.enabled = seat === you;
}

/** Drawn a card you could play: the Draw button is Pass. */
function onPhase(phase, seat) {
  if (seat === you && phase === 'drew') {
    say('You drew one you can play: play a card, or Pass.');
    draw.text = 'Pass';
    draw.enabled = true;
  }
}

/** A turn over with one card left: everyone is told. */
function onTurnEnd(seat) {
  const hand = handOf(seat);
  if (hand.size === 1) float('Last card!', hand, 'gain');
}

/** Puts the discard pile (all but its top) back as the stock, when the stock runs out. */
async function refill() {
  if (stock.size || discard.size < 2) return;
  await move(shuffle(discard.cards.slice(0, -1)), stock, { duration: 200 });
}

async function drawFor(hand) {
  await refill();
  if (!stock.top) return undefined;
  const card = stock.top;
  await move(card, hand, { arc: 10 });
  return card;
}

/** Draw (or, having drawn a card you could play, Pass) - from the Draw button or the stock. */
async function drawForYou() {
  if (whoseTurn() !== you || state.choosing) return;
  if (turns.phase === 'drew') { nextTurn(); return; }
  draw.enabled = false;
  const card = await drawFor(mine);
  if (card && playable(card)) turns.nextPhase();
  else nextTurn();
}

function favouriteSuit(hand) {
  const count = {};
  for (const c of hand.cards) count[face(c).suit] = (count[face(c).suit] ?? 0) + 1;
  return Object.keys(count).sort((a, b) => count[b] - count[a])[0] ?? 'spades';
}

function onMove() {
  show();
}

function isWon() {
  return mine.empty;
}

function onWin() {
  if (mine.empty) say('You went out first!');
}
`;

const DISCARD_SCRIPT = `// The discard pile. Whatever lands here sets the suit to follow, and
// passes the turn (passAfter: a queen skips, an ace reverses) - unless it is
// an eight, whose player names a suit first.
function onEnter({ cards, from, to }) {
  const card = cards[0];
  const seat = from.owner;
  state.suit = card.suit;
  if (mine.empty) return; // isWon() sees it
  if (from.empty) { lose(\`\${seat.title} went out first. Better luck next time!\`); return; }
  if (card.rank === '8') {
    float('Wild!', to, 'gain');
    if (seat === you) {
      choosing(true);
      say('An eight! Pick the suit to follow.');
      return;
    }
    state.suit = favouriteSuit(from);
  }
  show();
  passAfter(card, to);
}
`;

const STOCK_EIGHTS_SCRIPT = `// Tapping the stock draws, the same as the Draw button.
function onTap() {
  drawForYou();
  return true;
}
`;

const COMPUTER_SCRIPT = `// A computer's brain - West's and East's alike: play something that isn't an
// eight if it can (a queen or an ace first, to make trouble), an eight if it
// must, else draw one - and play that, if it can.
function onTurn() {
  say(\`\${self.title} is thinking…\`);
}

async function aiTurn() {
  const hand = handOf(self);
  const plain = hand.cards.filter((c) => playable(c) && face(c).rank !== '8');
  let card = plain.find((c) => face(c).rank === 'Q' || face(c).rank === 'A') ?? plain[0] ?? hand.cards.find(playable);
  if (!card) {
    card = await drawFor(hand);
    await wait(300);
    if (!card || !playable(card)) { say(\`\${self.title} drew a card.\`); nextTurn(); return; }
  }
  // The discard's onEnter passes the turn on.
  await move(card, discard, { arc: 16, duration: 320 });
}
`;

/** Crazy Eights, you against two computers: three seats, hidden hands, skips and reverses, turn phases, buttons, live labels. */
export function crazyEights(): ProjectDoc {
  const now = Date.now();
  const pick = (suit: string, text: string, x: number) => ({
    id: newId('b'), name: `pick${suit[0].toUpperCase()}${suit.slice(1)}`, text, x, y: 470, width: 76, height: 34, color: '#f3e3b0',
    script: `function onPress() {\n  pickSuit('${suit}');\n}\n`,
  });
  // A computer sits at a side of the table, its cards fanned down that edge and pointing at the middle.
  const computerHand = (id: string, owner: string, x: number, rotation: number) => zone({ id, kind: 'hand', x, y: 330, facing: 'up', drag: 'none', rotation,
    step: 7, maxSpread: 48, radius: 320, owner, hidden: true });
  const scene: SceneDoc = {
    id: newId('s'),
    name: 'Table',
    board: { width: 480, height: 720, background: '#1d3f5e' },
    zones: [
      computerHand('westHand', 'west', 36, 90),
      computerHand('eastHand', 'east', 444, -90),
      zone({ id: 'stock', kind: 'pile', x: 180, y: 330, facing: 'down', drag: 'none', label: 'Stock', script: STOCK_EIGHTS_SCRIPT }),
      zone({ id: 'discard', kind: 'pile', x: 300, y: 330, facing: 'up', drag: 'none', accepts: 'cards.length === 1 && playable(cards[0])',
        script: DISCARD_SCRIPT }),
      zone({ id: 'mine', kind: 'hand', x: 240, y: 640, facing: 'up', drag: 'any', step: 8, maxSpread: 80, radius: 320, owner: 'you' }),
    ],
    labels: [
      mark({ kind: 'shape', shape: 'ellipse', x: 240, y: 330, width: 300, height: 170, stroke: 2, color: '#2c5578' }),
      mark({ name: 'westCount', x: 52, y: 128, text: 'West', size: 12, color: '#e0a36b' }),
      mark({ name: 'eastCount', x: 428, y: 128, text: 'East', size: 12, color: '#c9a0e8' }),
      mark({ name: 'suitNow', x: 240, y: 410, text: '', size: 14, color: '#f3e3b0' }),
      mark({ x: 240, y: 232, text: 'CRAZY EIGHTS', size: 13, color: '#3d6a8f', spacing: 0.2 }),
    ],
    hudLayout: 'around' as const,
    wonPage: '',
    // You start, then West (on the left), then East (on the right) - clockwise round the table, as dealt. The screen is always
    // yours: the computers' hands stay hidden from you, whoever's turn it is.
    firstSeat: 'you',
    phases: ['play', 'drew'],
    viewer: 'you',
    links: [],
    mirror: { option: '', value: '' },
    hud: [
      widget({ name: 'stockLeft', kind: 'stat', style: 'stat', accent: '#9cc7ff', dock: 'top-left', text: 'Stock', value: '{stock.size}' }),
      widget({ name: 'roundNow', kind: 'stat', style: 'stat', accent: '#f3e3b0', dock: 'top-left', text: 'Round', value: '{turns.round}' }),
      widget({ name: 'turnNow', kind: 'text', style: 'note', dock: 'top-right', text: '{turns.direction === 1 ? \'↻\' : \'↺\'} {whoseTurn()?.title ?? \'\'}' }),
    ],
    buttons: [
      {
        id: newId('b'), name: 'draw', text: 'Draw', x: 240, y: 525, width: 96, height: 32, color: '#cfead0',
        script: '// Draw a card - or, once you have drawn one you could play, Pass.\nfunction onPress() {\n  drawForYou();\n}\n',
      },
      pick('spades', '♠ Spades', 99), pick('hearts', '♥ Hearts', 193), pick('diamonds', '♦ Diamonds', 287), pick('clubs', '♣ Clubs', 381),
    ],
    seats: [
      { id: 'you', title: 'You', kind: 'human', color: '#4f9dde', script: "function onTurn() {\n  say('Your turn: drag a card onto the pile, or Draw.');\n}\n" },
      { id: 'west', title: 'West', kind: 'ai', color: '#e0874a', script: COMPUTER_SCRIPT },
      { id: 'east', title: 'East', kind: 'ai', color: '#b07fd8', script: COMPUTER_SCRIPT },
    ],
    decks: [{ ...newDeck(), startsIn: 'stock', back: '#1f3f7a' }],
    tutorials: [{
      id: newId('tu'), name: 'howToPlay', title: 'How to play Crazy Eights', seed: 8,
      // Every hand chosen, so the computers' turns go as the steps say: West and East each have just one card they can play.
      arrange: [
        { zone: 'discard', index: 0, cards: '7♠' },
        { zone: 'mine', index: 0, cards: '7♥ 8♣ Q♠ 10♠ K♦ 5♣ 9♠' },
        { zone: 'westHand', index: 0, cards: '2♣ 4♣ 9♦ J♣ K♥ 6♣ 5♠' },
        { zone: 'eastHand', index: 0, cards: '2♦ 4♦ 3♥ 6♦ 9♣ J♠ 10♣' },
      ],
      steps: [
        // The deal set the suit to follow from the card it turned up; the tutorial put another there.
        step({ title: 'Crazy Eights', text: 'Be the first to play every card in your hand.', script: 'state.suit = discard.topCard.suit;\nshow();' }),
        step({ title: 'Follow the pile', text: 'Play onto the discard pile a card of its suit - or of its rank.', spots: [lit.zone('discard')] }),
        step({ title: 'Match the rank', text: 'Your 7♥ matches the 7♠ - and then hearts are wanted.', hint: 'Drag the 7♥ onto the pile.',
          spots: [lit.card('7♥'), lit.zone('discard')], until: 'move', from: 'mine', to: 'discard', card: '7♥' }),
        step({ title: 'Their turns', text: 'West plays, then East: each has to follow hearts, or a king.', spots: [lit.zone('westHand'), lit.zone('eastHand'), lit.zone('discard')], until: 'turn' }),
        step({ title: 'Eights are wild', text: 'Nothing of yours follows the 3♥ - but an eight goes on anything.', hint: 'Drag the 8♣ onto the pile.',
          spots: [lit.card('8♣'), lit.zone('discard')], until: 'move', from: 'mine', to: 'discard', card: '8♣' }),
        step({ title: 'Name the suit', text: 'Whoever plays an eight says which suit comes next.', hint: 'Pick spades.',
          spots: [lit.button('pickSpades')], shape: 'rect', until: 'press', to: 'pickSpades' }),
        step({ title: 'Spades now', text: 'West and East follow spades.', spots: [lit.zone('westHand'), lit.zone('eastHand'), lit.zone('discard')], until: 'turn' }),
        step({ title: 'Can\'t go?', text: 'Draw a card instead. If it plays, play it - or Pass.', spots: [lit.button('draw'), lit.zone('stock')], shape: 'rect' }),
        step({ title: 'Queens and aces', text: 'A queen skips the next player. An ace turns play round. Over to you - a fresh deal is next.' }),
      ],
    }],
    script: EIGHTS_SCRIPT,
  };
  const stats = [
    { id: newId('st'), name: 'skips', title: 'Players skipped', event: 'record:skip', measure: 'count' as const, field: '', where: { field: '', value: '' } },
    { id: newId('st'), name: 'reverses', title: 'Reverses', event: 'record:reverse', measure: 'count' as const, field: '', where: { field: '', value: '' } },
    { id: newId('st'), name: 'rounds', title: 'Rounds', event: 'round', measure: 'max' as const, field: 'round', where: { field: '', value: '' } },
  ];
  return { format: PROJECT_FORMAT, id: newId('p'), name: 'Crazy Eights', created: now, updated: now, start: scene.id, scenes: [scene], pages: [], startPage: '', flow: {}, build: newBuild('Crazy Eights'), theme: feltTheme(), options: [], particles: [], stats };
}

const BLACKJACK_SCRIPT = `// Blackjack against the dealer, from a six-pack shoe: three red-backed
// packs and three blue (Outliner › Decks - both start in the shoe, and are
// shuffled together). Get closer to 21 than the dealer without going over;
// the dealer draws to 16 and stands on 17. When the shoe runs low, the used
// cards are taken out of play and a fresh shoe is spawned.
//
// The screen's buttons (Outliner › Screen) call hitMe(), standUp() and
// dealHand() here; its stats show the record and the shoe by themselves.

const value = (c) => Math.min(rank(c), 10) + (rank(c) === 1 ? 10 : 0);

/** A hand's best total, counting only the cards turned up: aces are 11 until that would bust. */
function total(zone) {
  let sum = 0;
  let aces = 0;
  for (const c of zone.cards) {
    if (!c.card.faceUp) continue;
    sum += value(c);
    if (rank(c) === 1) aces++;
  }
  while (sum > 21 && aces) { sum -= 10; aces--; }
  return sum;
}

function show() {
  playerTotal.text = player.size ? \`You · \${total(player)}\` : '';
  dealerTotal.text = dealer.size ? \`Dealer · \${total(dealer)}\` : '';
}

/** While a hand is on: Hit and Stand. Between hands: Deal. While cards fly: nothing. */
function playing(on) {
  hit.enabled = on;
  stand.enabled = on;
  again.enabled = !on;
}
function busy() {
  hit.enabled = stand.enabled = again.enabled = false;
}

async function setup() {
  state.won = 0;
  state.lost = 0;
  state.pushed = 0;
  await dealHand();
}

/** A fresh shoe: the used cards leave the table, and six new packs are spawned. */
async function newShoe() {
  say('A fresh shoe…');
  await destroy([...tray.cards, ...shoe.cards]);
  shoe.put(shuffle([...red.fresh(), ...blue.fresh()]));
  show();
}

async function dealHand() {
  busy();
  if (player.size || dealer.size) await move([...player.cards, ...dealer.cards], tray, { duration: 220 });
  if (shoe.size < 20) await newShoe();
  // Two each; the dealer's second face down.
  await move(shoe.top, player);
  await move(shoe.top, dealer);
  await flip(dealer.top, true);
  await move(shoe.top, player);
  await move(shoe.top, dealer);
  show();
  if (total(player) === 21) { await standUp(); return; }
  playing(true);
  say('Hit or stand?');
}

async function hitMe() {
  busy();
  await move(shoe.top, player);
  show();
  if (total(player) > 21) await standUp();
  else playing(true);
}

/** The dealer turns the hole card, draws to 17, and the hand is settled. */
async function standUp() {
  busy(); // not till the hand is settled
  await flip(dealer.cards[1], true);
  show();
  const mine = total(player);
  if (mine <= 21) {
    while (total(dealer) < 17) {
      await wait(250);
      await move(shoe.top, dealer);
      await flip(dealer.top, true);
      show();
    }
  }
  const theirs = total(dealer);
  // The record's stats float their own "+1" (On Rise); the hand's end is a call-out over the table.
  if (mine > 21) { state.lost++; say(\`Bust with \${mine}.\`); banner('Bust!', 'callout'); }
  else if (theirs > 21 || mine > theirs) { state.won++; say(\`You win, \${mine} to \${theirs}.\`); banner('You win!', 'callout'); glow(player, 'flash'); burst(player, 'coins'); }
  else if (mine === theirs) { state.pushed++; say(\`Push at \${mine}.\`); banner('Push', 'notice'); }
  else { state.lost++; say(\`Dealer wins, \${theirs} to \${mine}.\`); banner('Dealer wins', 'notice'); }
  show();
  again.enabled = true;
}
`;

/** Blackjack: two decks with their own backs in one shoe, spawned fresh when it runs low. */
export function blackjack(): ProjectDoc {
  const now = Date.now();
  const button = (name: string, text: string, call: string, style = 'primary') => widget({
    name, kind: 'button', style, dock: 'bottom', text, script: `function onPress() {\n  ${call}();\n}\n`,
  });
  const gold = '#d4a93c';
  const scene: SceneDoc = {
    id: newId('s'),
    name: 'Table',
    board: { width: 480, height: 720, background: '#14532d' },
    zones: [
      zone({ id: 'shoe', kind: 'pile', x: 420, y: 80, facing: 'down', drag: 'none', label: 'Shoe' }),
      zone({ id: 'tray', kind: 'pile', x: 60, y: 80, facing: 'down', drag: 'none', label: 'Discards' }),
      zone({ id: 'dealer', kind: 'pile', x: 150, y: 225, facing: 'keep', drag: 'none', fan: 'right', step: 34, outline: false }),
      zone({ id: 'player', kind: 'pile', x: 150, y: 505, facing: 'up', drag: 'none', fan: 'right', step: 34, outline: false }),
    ],
    // A casino layout: the rules printed round the table in curves, the insurance band, a betting circle.
    labels: [
      mark({ x: 240, y: 330, text: 'BLACKJACK PAYS 3 TO 2', size: 17, arc: -360, spacing: 0.12, bold: true, color: gold }),
      mark({ x: 240, y: 357, text: 'DEALER MUST STAND ON 17 AND DRAW TO 16', size: 10.5, arc: -380, spacing: 0.08, color: '#e9dcb4' }),
      mark({ kind: 'shape', shape: 'rect', x: 240, y: 396, width: 330, height: 26, radius: 13, stroke: 1.5, color: gold }),
      mark({ x: 240, y: 397, text: 'INSURANCE PAYS 2 TO 1', size: 10, spacing: 0.2, color: gold }),
      mark({ kind: 'shape', shape: 'ellipse', x: 240, y: 615, width: 64, height: 64, stroke: 2, color: '#e9dcb4', opacity: 0.6 }),
      mark({ kind: 'shape', shape: 'line', x: 240, y: 140, width: 420, stroke: 1, color: '#2f7a4f' }),
      mark({ name: 'dealerTotal', x: 240, y: 163, text: '', size: 14, color: '#f3e3b0' }),
      mark({ name: 'playerTotal', x: 240, y: 442, text: '', size: 14, color: '#f3e3b0' }),
    ],
    buttons: [],
    hudLayout: 'around' as const,
    wonPage: '',
    firstSeat: '', phases: [],
    viewer: 'turn',
    links: [],
    mirror: { option: '', value: '' },
    hud: [
      widget({ name: 'wins', kind: 'stat', style: 'stat', accent: '#7fd18b', dock: 'top-left', text: 'Won', value: '{state.won ?? 0}', onRise: 'gain' }),
      widget({ name: 'losses', kind: 'stat', style: 'stat', accent: '#ff8a80', dock: 'top-left', text: 'Lost', value: '{state.lost ?? 0}', onRise: 'loss' }),
      widget({ name: 'pushes', kind: 'stat', style: 'stat', accent: '#e9dcb4', dock: 'top-left', text: 'Push', value: '{state.pushed ?? 0}', onRise: 'gain' }),
      widget({ name: 'shoeLeft', kind: 'stat', style: 'stat', accent: '#9cc7ff', dock: 'top-right', text: 'Shoe', value: '{shoe.size}' }),
      button('hit', 'Hit', 'hitMe'), button('stand', 'Stand', 'standUp'), button('again', 'Deal', 'dealHand', 'secondary'),
    ],
    seats: [],
    decks: [
      {
        ...newDeck(), id: 'red', packs: 3, startsIn: 'shoe', back: '#8b1e2d', theme: 'casino',
        script: '// Should the shoe ever run dry mid-hand, a fresh one.\nfunction onEmpty(zone) {\n  newShoe();\n}\n',
      },
      { ...newDeck(), id: 'blue', packs: 3, startsIn: 'shoe', back: '#1e3f8b', theme: 'casino' },
    ],
    tutorials: [],
    script: BLACKJACK_SCRIPT,
  };
  return { format: PROJECT_FORMAT, id: newId('p'), name: 'Blackjack', created: now, updated: now, start: scene.id, scenes: [scene], pages: [], startPage: '', flow: {}, build: newBuild('Blackjack'), theme: feltTheme(), options: [], stats: [],
    particles: [particleFrom(PARTICLE_PRESETS.find((p) => p.name === 'coins')!, [], newId('fx'))] };
}

const FISH_SCRIPT = `// Go Fish: you against the computer. On your turn, tap a card in your hand
// to ask for that rank. If the computer has any, it hands them all over and
// you go again. If not - "Go fish!" - you draw from the pond: draw the rank you
// asked for and you go again, else the turn passes. Four of a rank is a book,
// laid down at once. When every book is made, whoever has more wins.
//
// The turns are the seats' (World Settings › Turns): you, then the computer,
// whose own script (select its seat) is how it plays. When it asks you for a
// rank you hold, the turn is yours to answer: flick (or drag) each of those
// cards over to its hand - its zone's script hears them arrive.

const ORDER = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const face = (c) => c.card ?? c;
const handOf = (seat) => (seat === you ? mine : theirs);
const booksOf = (seat) => (seat === you ? myBooks : theirBooks);
const otherThan = (seat) => (seat === you ? computer : you);
const plural = (rank) => ({ A: 'aces', J: 'jacks', Q: 'queens', K: 'kings', 6: 'sixes' })[rank] ?? \`\${rank}s\`;

/** How many books a pile of them holds - the screen shows it ({books(myBooks)}). */
function books(zone) {
  return zone.size / 4;
}

/** Where a card of this rank goes in a hand kept in order. */
function slot(hand, rank) {
  const at = hand.cards.findIndex((c) => ORDER.indexOf(face(c).rank) > ORDER.indexOf(rank));
  return at < 0 ? hand.size : at;
}

/** Cards into a hand, each to its place in the order. */
async function give(cards, hand) {
  for (const c of cards) await move(c, hand, { index: slot(hand, face(c).rank), arc: 14, duration: 220 });
}

function show() {
  theirInfo.text = \`\${computer.title} · \${theirs.size} card\${theirs.size === 1 ? '' : 's'}\`;
  askLine.text = state.asked ?? '';
}

async function setup() {
  state.youAsked = [];
  state.asked = '';
  state.owed = null;
  // Seven each, from the pond, one at a time - each to its place in its hand.
  const landed = [];
  let n = 0;
  for (let i = 0; i < 7; i++) {
    for (const hand of [mine, theirs]) {
      landed.push(move(pond.top, hand, { index: slot(hand, face(pond.top).rank), delay: n++ * 60, duration: 240 }));
    }
  }
  await Promise.all(landed);
  await layBooks(you);
  await layBooks(computer);
  show();
}

/** Lays down every book - four of a rank - in a seat's hand. */
async function layBooks(seat) {
  const hand = handOf(seat);
  for (const rank of ORDER) {
    const four = hand.cards.filter((c) => face(c).rank === rank);
    if (four.length < 4) continue;
    await move(four, booksOf(seat), { arc: 18, duration: 320 });
    state.youAsked = state.youAsked.filter((r) => r !== rank);
    record('book', { seat: seat.id, rank });
    if (seat === you) {
      banner(\`A book of \${plural(rank)}!\`, 'notice');
      burst(myBooks, 'sparkle');
    } else {
      banner(\`\${computer.title} made a book of \${plural(rank)}\`, 'notice');
    }
  }
}

/** A hand that has run out draws one, if the pond has any. */
async function refill(seat) {
  if (!handOf(seat).size && pond.size) await give([pond.top], handOf(seat));
}

/** What the screen says of the turn ({turnLine()}): whose it is - or that the game is over. */
function turnLine() {
  if (over()) return 'Game over';
  if (state.owed) return \`Give \${computer.title} your \${plural(state.owed)}\`;
  return whoseTurn() === you ? 'Your turn' : \`\${computer.title} is playing\`;
}

/** Every book made. */
function over() {
  return myBooks.size + theirBooks.size === 52;
}

function finish() {
  const a = books(myBooks);
  const b = books(theirBooks);
  if (a > b) win(\`You win, \${a} books to \${b}!\`);
  else lose(\`\${computer.title} wins, \${b} books to \${a}.\`);
}

/**
 * One ask: a seat asks the other for a rank. Answers whether that seat goes again - or, when the computer has
 * asked you for a rank you hold, 'owed': it is yours to hand them over (the computer's hand hears them come).
 */
async function ask(seat, rank) {
  const other = otherThan(seat);
  const to = handOf(seat);
  const got = handOf(other).cards.filter((c) => face(c).rank === rank);
  state.asked = \`\${seat.title} asked for \${plural(rank)}\`;
  // The computer remembers what you ask for: you have some.
  if (seat === you && !state.youAsked.includes(rank)) state.youAsked = [...state.youAsked, rank];
  show();
  if (seat === computer && got.length) {
    state.owed = rank;
    record('ask', { seat: seat.id, rank, got: got.length });
    banner(\`\${computer.title}: any \${plural(rank)}?\`, 'notice');
    glow(theirs, 'flash');
    return 'owed';
  }
  let again = false;
  if (got.length) {
    say(\`\${other.title} \${other === you ? 'hand' : 'hands'} over \${got.length} \${got.length === 1 ? rank : plural(rank)}.\`);
    if (seat === computer) state.youAsked = state.youAsked.filter((r) => r !== rank);
    float(\`+\${got.length}\`, seat === you ? mine : theirs, seat === you ? 'gain' : 'loss');
    await give(got, to);
    record('ask', { seat: seat.id, rank, got: got.length });
    again = true;
  } else {
    banner('Go fish!', 'callout');
    record('ask', { seat: seat.id, rank, got: 0 });
    await wait(500);
    if (pond.size) {
      const card = pond.top;
      await give([card], to);
      if (face(card).rank === rank) {
        record('wish', { seat: seat.id, rank });
        banner(seat === you ? 'You fished your wish!' : \`\${computer.title} fished its wish\`, 'notice');
        again = true;
      }
    }
  }
  await layBooks(seat);
  await refill(seat);
  await refill(other);
  show();
  return again && !over() && to.size > 0;
}

function onTurn(seat) {
  if (seat === you && state.owed) {
    const n = mine.cards.filter((c) => face(c).rank === state.owed).length;
    say(\`\${computer.title} asks for \${plural(state.owed)}: flick your \${n === 1 ? 'one' : n} over to its hand.\`);
    return;
  }
  if (seat === you) say(mine.size ? 'Your turn: tap a card to ask for its rank.' : 'You have no cards and the pond is empty.');
  // Nothing to ask with, and nothing to draw: the turn goes by.
  if (!handOf(seat).size && !pond.size && !over()) nextTurn();
}

// Your turn: a card tapped in your hand asks for its rank.
async function onTap(card, zone) {
  if (whoseTurn() !== you || zone !== mine || !card) return;
  if (state.owed) { say(\`Hand over your \${plural(state.owed)} first: flick them to \${computer.title}.\`); return; }
  const again = await ask(you, card.rank);
  if (over()) finish();
  else if (!again) nextTurn();
  else say('Go again: tap a card to ask for its rank.');
}

function onMove() {
  show();
}

async function onWin() {
  await burst({ x: 240, y: 600 }, 'confetti');
}
`;

const FISH_COMPUTER_SCRIPT = `// The computer's brain: ask for a rank you have been heard asking for (you
// have some), else the rank it holds most of - and again, as long as it may.
function onTurn() {
  say(\`\${self.title} is thinking…\`);
}

function choose() {
  const held = {};
  for (const c of theirs.cards) held[face(c).rank] = (held[face(c).rank] ?? 0) + 1;
  const ranks = Object.keys(held);
  const known = ranks.filter((r) => state.youAsked.includes(r));
  const pool = known.length ? known : ranks;
  return pool.sort((a, b) => held[b] - held[a] || random() - 0.5)[0];
}

async function aiTurn() {
  for (;;) {
    await wait(700);
    const rank = choose();
    if (!rank) break;
    say(\`\${self.title} asks: any \${plural(rank)}?\`);
    await wait(600);
    const again = await ask(self, rank);
    // You hold some: it is your turn to hand them over; its hand hears them come, and it goes again.
    if (again === 'owed') { nextTurn(you); return; }
    if (over()) { finish(); return; }
    if (!again) break;
  }
  nextTurn();
}
`;

const FISH_THEIRS_SCRIPT = `// The computer's hand. Asked-for cards you flick over land here (its accepts
// rule takes only those); with the last of them in, it lays any book and goes again.
async function onEnter({ from }) {
  if (from !== mine || !state.owed) return;
  const rank = state.owed;
  const left = mine.cards.filter((c) => face(c).rank === rank).length;
  if (left) { say(\`One more \${rank === 'A' ? 'ace' : rank} to give.\`); return; }
  state.owed = null;
  state.youAsked = state.youAsked.filter((r) => r !== rank);
  float('Thanks!', theirs, 'loss');
  await layBooks(computer);
  await refill(you);
  await refill(computer);
  show();
  if (over()) finish();
  else nextTurn(computer);
}
`;

/** Go Fish, you against the computer: turns that go round and round, asking, a computer that remembers, books, a loss. */
export function goFish(): ProjectDoc {
  const now = Date.now();
  const stats: StatDoc[] = [
    stat('played', 'Games played', 'game', 'count'),
    stat('wins', 'Games won', 'won', 'count'),
    stat('losses', 'Games lost', 'lost', 'count'),
    stat('booksMade', 'Books you made', 'record:book', 'count', '', { field: 'seat', value: 'you' }),
    stat('asks', 'Times you asked', 'record:ask', 'count', '', { field: 'seat', value: 'you' }),
    stat('cardsTaken', 'Cards you were handed', 'record:ask', 'sum', 'got', { field: 'seat', value: 'you' }),
    stat('cardsGiven', 'Cards you handed over', 'record:ask', 'sum', 'got', { field: 'seat', value: 'computer' }),
    stat('wishes', 'Wishes fished', 'record:wish', 'count', '', { field: 'seat', value: 'you' }),
    stat('fastest', 'Fastest win', 'won', 'min', 'duration'),
  ];
  const scene: SceneDoc = {
    id: newId('s'),
    name: 'Table',
    board: { width: 480, height: 720, background: '#164a5c' },
    zones: [
      // Flat arcs (a long radius, a narrow spread): a hand of a dozen cards and more stays on the table, every card in reach.
      zone({ id: 'theirs', kind: 'hand', x: 240, y: 100, facing: 'up', drag: 'none', rotation: 180, step: 5, maxSpread: 44, radius: 570,
        owner: 'computer', hidden: true, script: FISH_THEIRS_SCRIPT,
        accepts: '// Only what it asked for, from your hand, while you owe it.\nstate.owed && from === mine && cards.every((c) => c.rank === state.owed)' }),
      // Books laid down: each four squared, the books fanned - readable as books.
      zone({ id: 'theirBooks', kind: 'pile', x: 100, y: 215, facing: 'up', drag: 'none', accepts: 'false', fan: 'right', step: 30, fanEvery: 4, maxSpread: 300, label: "Computer's books" }),
      zone({ id: 'pond', kind: 'pile', x: 240, y: 365, facing: 'down', drag: 'none', accepts: 'false', label: 'Pond' }),
      zone({ id: 'myBooks', kind: 'pile', x: 100, y: 515, facing: 'up', drag: 'none', accepts: 'false', fan: 'right', step: 30, fanEvery: 4, maxSpread: 300, label: 'Your books' }),
      zone({ id: 'mine', kind: 'hand', x: 240, y: 625, facing: 'up', drag: 'any', step: 5, maxSpread: 44, radius: 570, owner: 'you',
        canTake: '// Only the rank the computer asked for, while you owe it: those you flick over.\n!!state.owed && cards.every((c) => c.rank === state.owed)' }),
    ],
    labels: [
      mark({ kind: 'shape', shape: 'ellipse', x: 240, y: 365, width: 210, height: 130, stroke: 2, dashed: true, color: '#2a6f86' }),
      mark({ name: 'theirInfo', x: 240, y: 175, text: 'Computer', size: 12, color: '#f0c27a' }),
      mark({ name: 'askLine', x: 240, y: 450, text: '', size: 13, color: '#d8eef5' }),
      mark({ x: 240, y: 290, text: 'GO FISH', size: 15, spacing: 0.3, color: '#2f7b93' }),
    ],
    hudLayout: 'around' as const,
    wonPage: '',
    // You go first, and the screen is always yours: the computer's hand stays hidden, whoever's turn it is.
    firstSeat: 'you', phases: [],
    viewer: 'you',
    links: [],
    mirror: { option: '', value: '' },
    hud: [
      widget({ name: 'myCount', kind: 'stat', style: 'stat', accent: '#7fd18b', dock: 'top-left', text: 'Your books', value: '{books(myBooks)}', onRise: 'gain' }),
      widget({ name: 'theirCount', kind: 'stat', style: 'stat', accent: '#ff8a80', dock: 'top-left', text: 'Computer', value: '{books(theirBooks)}', onRise: 'loss' }),
      widget({ name: 'pondLeft', kind: 'stat', style: 'stat', accent: '#9cc7ff', dock: 'top-right', text: 'Pond', value: '{pond.size}' }),
      widget({ name: 'turnNow', kind: 'text', style: 'note', dock: 'bottom', text: '{turnLine()}' }),
      widget({ name: 'undo', kind: 'button', style: 'compact', dock: 'top-right', text: 'Undo', action: 'undo' }),
    ],
    buttons: [],
    seats: [
      { id: 'you', title: 'You', kind: 'human', color: '#4f9dde', script: '' },
      { id: 'computer', title: 'Computer', kind: 'ai', color: '#e0a36b', script: FISH_COMPUTER_SCRIPT },
    ],
    decks: [{ ...newDeck(), startsIn: 'pond', back: '#1b5e73' }],
    tutorials: [],
    script: FISH_SCRIPT,
  };
  return {
    format: PROJECT_FORMAT, id: newId('p'), name: 'Go Fish', created: now, updated: now, start: scene.id, scenes: [scene], pages: [], startPage: '',
    flow: {}, build: newBuild('Go Fish'), theme: feltTheme(), options: [], stats,
    particles: [particleFrom(PARTICLE_PRESETS.find((p) => p.name === 'sparkle')!, [], newId('fx')),
      particleFrom(PARTICLE_PRESETS.find((p) => p.name === 'confetti')!, [], newId('fx'))],
  };
}

export const EXAMPLES: { id: string; name: string; blurb: string; make: () => ProjectDoc }[] = [
  { id: 'klondike', name: 'Klondike', blurb: 'Classic solitaire: 13 zones, their rules, and a 60-line script.', make: klondike },
  {
    id: 'crazy-eights', name: 'Crazy Eights',
    blurb: 'You against two computers: queens skip, aces reverse, a turn that draws then plays - seats, hidden hands, turn phases.', make: crazyEights,
  },
  {
    id: 'go-fish', name: 'Go Fish',
    blurb: 'Turns that go round: ask for a rank, go fish, make books - against a computer that remembers what you asked for.', make: goFish,
  },
  {
    id: 'blackjack', name: 'Blackjack',
    blurb: 'A six-pack shoe of red and blue decks, spawned fresh when it runs low.', make: blackjack,
  },
];
