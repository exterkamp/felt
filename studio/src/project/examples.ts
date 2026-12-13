import {
  newBuild,
  type DeckDoc, EMPTY_SCENE, type LabelDoc, PROJECT_FORMAT, type PageDoc, type ProjectDoc, type SceneDoc, type WidgetDoc, type ZoneDoc, newDeck, newId, newLabel, newZone,
  styleKindOf, type OptionDoc,
} from './project.js';
import { newChips } from './chips.js';
import { chipTricks } from './example-chip-tricks.js';
import { type ExtraDoc, type FaceDoc, type RankDoc, faceKey, newFace } from './deck.js';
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
  return { format: PROJECT_FORMAT, chips: newChips(), animations: [], id: newId('p'), name: 'Klondike', created: now, updated: now, start: scene.id, scenes: [scene],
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
  return { format: PROJECT_FORMAT, chips: newChips(), animations: [], id: newId('p'), name: 'Crazy Eights', created: now, updated: now, start: scene.id, scenes: [scene], pages: [], startPage: '', flow: {}, build: newBuild('Crazy Eights'), theme: feltTheme(), options: [], particles: [], stats };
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
  return { format: PROJECT_FORMAT, chips: newChips(), animations: [], id: newId('p'), name: 'Blackjack', created: now, updated: now, start: scene.id, scenes: [scene], pages: [], startPage: '', flow: {}, build: newBuild('Blackjack'), theme: feltTheme(), options: [], stats: [],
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
    format: PROJECT_FORMAT, chips: newChips(), animations: [], id: newId('p'), name: 'Go Fish', created: now, updated: now, start: scene.id, scenes: [scene], pages: [], startPage: '',
    flow: {}, build: newBuild('Go Fish'), theme: feltTheme(), options: [], stats,
    particles: [particleFrom(PARTICLE_PRESETS.find((p) => p.name === 'sparkle')!, [], newId('fx')),
      particleFrom(PARTICLE_PRESETS.find((p) => p.name === 'confetti')!, [], newId('fx'))],
  };
}

// #region Prism: a shedding game on a deck of its own
const PRISM_SCRIPT = `// Prism: you against two computers, West and East, with a deck of its own
// (Outliner › Decks › prism): four colours - coral ●, amber ▲, teal ■,
// violet ◆ - each 0 to 9, Skip, Turn and +2, and the Wild and +4 that go on
// anything. Match the top card's colour or its number (or its action). Skip
// passes over the next player; Turn turns the play round; +2 makes the next
// player draw two and lose their turn. A Wild names the colour to follow;
// a +4 names it too, and the next player draws four and loses their turn.
// Down to two cards on your turn? Press Last card! before you play - forget,
// and you draw two. First to empty their hand wins.
//
// Every card is the deck's: card.suit is its colour ('coral'), '' for the
// wilds; card.rank is '0'-'9', 'Skip', 'Turn', '+2', 'Wild' or '+4'.
//
// This is the scene's script: the deal and what everything shares. What a
// card played does is the discard pile's script; how the computers play is
// on their seats.

const COLOURS = ['coral', 'amber', 'teal', 'violet'];
const MARK = { coral: '●', amber: '▲', teal: '■', violet: '◆' };
const face = (c) => c.card ?? c;
const handOf = (seat) => seat.zones[0];
const isWild = (c) => face(c).suit === '';
/** What a card played has still to do - a +2's cards drawn, the turn passed - for a computer to wait on. */
let effect = Promise.resolve();

/** May this card go on the discard pile now? (The discard's accepts rule asks this too.) */
function playable(card) {
  const c = face(card);
  const top = discard.topCard;
  if (state.choosing) return false;
  if (!top || isWild(c)) return true;
  return c.suit === state.colour || c.rank === top.rank;
}

/** Tells the table which colour is wanted, how many cards the computers have, and whether you may call. */
function show() {
  const top = discard.topCard;
  const by = top && !isWild(top) ? \` or \${top.rank}\` : '';
  colourNow.text = state.colour ? \`Play \${MARK[state.colour]} \${state.colour}\${by}\` : '';
  colourNow.color = { coral: '#ff8a7a', amber: '#f7c948', teal: '#3cc9bd', violet: '#b48af0' }[state.colour] ?? '#f3e3b0';
  westCount.text = \`\${west.title} · \${westHand.size}\`;
  eastCount.text = \`\${east.title} · \${eastHand.size}\`;
  callLast.visible = whoseTurn() === you && mine.size === 2 && !state.called && !state.choosing;
}

/** Shows or hides the four colour buttons, after a wild of yours. */
function choosing(on) {
  state.choosing = on;
  for (const b of [pickCoral, pickAmber, pickTeal, pickViolet]) b.visible = on;
  show();
}

/** You named a colour (a colour button's onPress): the wild's work goes on. */
function pickColour(colour) {
  if (!state.choosing) return;
  state.colour = colour;
  choosing(false);
  effect = passAfter(discard.topCard, discard);
}

async function drawFor(hand, n = 1) {
  const drawn = [];
  for (let i = 0; i < n; i++) {
    if (!stock.size && discard.size > 1) await move(shuffle(discard.cards.slice(0, -1)), stock, { duration: 200 });
    if (!stock.top) break;
    const card = stock.top;
    drawn.push(card);
    await move(card, hand, { arc: 10, duration: 220 });
  }
  return drawn;
}

/**
 * The turn passes after a card is played: Skip past the next player, Turn
 * the other way round, +2 and +4 the next player drawing and passed over.
 */
async function passAfter(card, at) {
  const c = face(card);
  if (c.rank === 'Skip') {
    const skipped = turns.next;
    float(\`\${skipped.title} skipped!\`, handOf(skipped), 'loss');
    record('skip', { seat: skipped.id });
    turns.skip();
    return;
  }
  if (c.rank === 'Turn') {
    turns.reverse();
    float(turns.direction === 1 ? 'Turn! ↻' : 'Turn! ↺', at, 'gain');
    record('turn', { direction: turns.direction });
    nextTurn();
    return;
  }
  if (c.rank === '+2' || c.rank === '+4') {
    const victim = turns.next;
    const n = c.rank === '+2' ? 2 : 4;
    float(\`\${victim.title} +\${n}\`, handOf(victim), 'loss');
    record('drawn', { seat: victim.id, count: n });
    await drawFor(handOf(victim), n);
    show();
    turns.skip();
    return;
  }
  nextTurn();
}

/** What the discard's onEnter starts: the colour set, a wild's colour asked for, and the turn passed. */
function played(card, from, to) {
  effect = (async () => {
    const c = face(card);
    const seat = from.owner;
    if (!isWild(c)) state.colour = c.suit;
    if (mine.empty) return; // isWon() sees it
    if (from.empty) { lose(\`\${seat.title} went out first. Better luck next time!\`); return; }
    // One card left: called, or caught.
    if (from.size === 1) {
      if (seat === you && !state.called) {
        float('Forgot to call! +2', mine, 'loss');
        record('caught', {});
        await drawFor(mine, 2);
      } else {
        float('Last card!', from, 'gain');
      }
    }
    if (isWild(c)) {
      float(c.rank === '+4' ? 'Wild +4!' : 'Wild!', to, 'gain');
      if (seat === you) {
        choosing(true);
        say('A wild! Pick the colour to follow.');
        return;
      }
      state.colour = favouriteColour(from);
      float(\`\${MARK[state.colour]} \${state.colour}\`, to, 'gain');
    }
    show();
    await passAfter(c, to);
  })();
  return effect;
}

/** Resolves when the last card played has done all it does. */
function settled() {
  return effect;
}

function favouriteColour(hand) {
  const count = {};
  for (const c of hand.cards) if (!isWild(c)) count[face(c).suit] = (count[face(c).suit] ?? 0) + 1;
  return Object.keys(count).sort((a, b) => count[b] - count[a])[0] ?? COLOURS[0];
}

async function setup() {
  choosing(false);
  state.called = false;
  let n = 0;
  const landed = [];
  for (let i = 0; i < 7; i++) {
    for (const hand of [mine, westHand, eastHand]) landed.push(move(stock.top, hand, { delay: n++ * 40, duration: 260 }));
  }
  await Promise.all(landed);
  // Turn up the first discard: a number, not an action or a wild.
  const first = [...stock.cards].reverse().find((c) => rank(c) <= 9 && !isWild(c));
  await move(first, discard, { arc: 12 });
  state.colour = face(first).suit;
  show();
}

function onTurn(seat) {
  draw.text = 'Draw';
  draw.enabled = seat === you;
  if (seat === you) state.called = false;
  show();
}

/** Drawn a card you could play: the Draw button is Pass. */
function onPhase(phase, seat) {
  if (seat === you && phase === 'drew') {
    say('You drew one you can play: play it, or Pass.');
    draw.text = 'Pass';
    draw.enabled = true;
  }
}

/** Draw (or, having drawn a card you could play, Pass) - from the Draw button or the stock. */
async function drawForYou() {
  if (whoseTurn() !== you || state.choosing) return;
  if (turns.phase === 'drew') { nextTurn(); return; }
  draw.enabled = false;
  const [card] = await drawFor(mine);
  show();
  if (card && playable(card)) turns.nextPhase();
  else nextTurn();
}

/** You call it: Last card! */
function callIt() {
  if (whoseTurn() !== you || mine.size !== 2) return;
  state.called = true;
  float('Last card!', mine, 'gain');
  record('called', {});
  show();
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

const PRISM_DISCARD_SCRIPT = `// The discard pile: a card landing here is played - its colour to follow,
// its action done, the turn passed (the scene's played()).
function onEnter({ cards, from, to }) {
  return played(cards[0], from, to);
}
`;

const PRISM_STOCK_SCRIPT = `// Tapping the stock draws, the same as the Draw button.
function onTap() {
  drawForYou();
  return true;
}
`;

const PRISM_COMPUTER_SCRIPT = `// A computer's brain - West's and East's alike. Hit the next player hardest
// when they are nearly out (+2, Skip); else follow with a number of the
// colour; else an action; a wild only when nothing else goes. Can't go?
// Draw one - and play it, if it can.
function onTurn() {
  say(\`\${self.title} is thinking…\`);
}

async function aiTurn() {
  const hand = handOf(self);
  const can = hand.cards.filter(playable);
  const plain = can.filter((c) => !isWild(c));
  const action = plain.filter((c) => rank(c) > 9);
  const number = plain.filter((c) => rank(c) <= 9).sort((a, b) => rank(b) - rank(a));
  const nextIsLow = handOf(turns.next).size <= 2;
  let card = (nextIsLow ? action[0] : undefined) ?? number[0] ?? action[0] ?? can.find(isWild);
  if (!card) {
    [card] = await drawFor(hand);
    await wait(300);
    if (!card || !playable(card)) { say(\`\${self.title} drew a card.\`); nextTurn(); return; }
  }
  await move(card, discard, { arc: 16, duration: 320 });
  // The discard's onEnter plays it: wait till it has done everything.
  await settled();
}
`;

/** The colours, as the deck draws and names them. */
const PRISM_COLOURS = [
  { id: 'coral', symbol: '●', ink: '#e8503f', button: '#ffb3a8' },
  { id: 'amber', symbol: '▲', ink: '#e09a00', button: '#ffe08a' },
  { id: 'teal', symbol: '■', ink: '#0f9488', button: '#9fe3dc' },
  { id: 'violet', symbol: '◆', ink: '#7b45c9', button: '#d4bdf5' },
];

const svgUrl = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`;

/** The back: a prism, the four colours fanned out of it, on night blue. */
const PRISM_BACK = svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="250" height="350" viewBox="0 0 250 350">
<rect width="250" height="350" fill="#1b1430"/>
<rect x="12" y="12" width="226" height="326" rx="14" fill="none" stroke="#f3e3b0" stroke-width="4"/>
<g transform="translate(125 175)">
<path d="M-90 -20 L-18 -6" stroke="#f3e3b0" stroke-width="7" stroke-linecap="round"/>
<path d="M14 -10 L100 -64 L100 -30 Z" fill="#e8503f"/>
<path d="M16 -4 L100 -24 L100 6 Z" fill="#e09a00"/>
<path d="M16 2 L100 12 L100 42 Z" fill="#0f9488"/>
<path d="M14 8 L100 48 L100 82 Z" fill="#7b45c9"/>
<path d="M0 -58 L50 34 L-50 34 Z" fill="#2c2350" stroke="#f3e3b0" stroke-width="5" stroke-linejoin="round"/>
</g>
</svg>`);

/** A wild's face: the four colours turning round a ring. */
const PRISM_WILD = svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="250" height="350" viewBox="0 0 250 350">
<rect width="250" height="350" fill="#1b1430"/>
<g transform="translate(125 175) rotate(-20)">
<path d="M0 0 L0 -110 A80 110 0 0 1 80 0 Z" fill="#e8503f"/>
<path d="M0 0 L80 0 A80 110 0 0 1 0 110 Z" fill="#e09a00"/>
<path d="M0 0 L0 110 A80 110 0 0 1 -80 0 Z" fill="#0f9488"/>
<path d="M0 0 L-80 0 A80 110 0 0 1 0 -110 Z" fill="#7b45c9"/>
<ellipse rx="80" ry="110" fill="none" stroke="#fdfaf2" stroke-width="6"/>
</g>
</svg>`);

/** Prism's lettering: a heavy sans, the corners' face. */
const PRISM_LETTERING = { font: 'sans', weight: 'heavy' } as const;

/** Prism's deck: four colours of 0-9, Skip, Turn and +2 (one 0, two of the rest), and four each of Wild and +4: 108. */
function prismDeck(): DeckDoc {
  const ranks: RankDoc[] = [
    { id: '0', value: 0 }, { id: '1', value: 1 },
    { id: 'Skip', value: 20 }, { id: 'Turn', value: 20 }, { id: '+2', value: 20 },
  ];
  const numbers = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
  const actions = [{ rank: 'Skip', title: 'SKIP', index: 'S' }, { rank: 'Turn', title: 'TURN', index: 'T' }, { rank: '+2', title: '+2', index: '+2' }];
  const counts: Record<string, number> = {};
  const faces: Record<string, FaceDoc> = {};
  for (const c of PRISM_COLOURS) {
    for (const r of [...numbers, ...actions.map((a) => a.rank)]) if (r !== '0') counts[faceKey(c.id, r)] = 2;
    // A number big in the middle ({rank}: each its own), its colour's shape in the corner; an action's word across it.
    for (const r of numbers) faces[faceKey(c.id, r)] = { ...newFace('words'), title: '{rank}', fit: 'art', ...PRISM_LETTERING, size: 0.78 };
    for (const a of actions) faces[faceKey(c.id, a.rank)] = { ...newFace('words'), title: a.title, index: a.index, fit: 'art', ...PRISM_LETTERING, size: 0.5 };
  }
  counts[faceKey('', 'Wild')] = 4;
  counts[faceKey('', '+4')] = 4;
  faces[faceKey('', 'Wild')] = { ...newFace('picture'), image: PRISM_WILD, fit: 'art', title: 'WILD', index: 'W', ink: '#1b1430', ...PRISM_LETTERING, size: 0.4 };
  faces[faceKey('', '+4')] = { ...newFace('picture'), image: PRISM_WILD, fit: 'art', title: '+4', index: '+4', ink: '#1b1430', ...PRISM_LETTERING, size: 0.6 };
  return {
    ...newDeck(), id: 'prism', startsIn: 'stock', theme: 'casino', back: '#1b1430', backImage: PRISM_BACK, faceStyle: 'standard', paper: '#fdfaf2',
    suits: PRISM_COLOURS.map((c) => c.id), ranks: ['2', '3', '4', '5', '6', '7', '8', '9', ...ranks.map((r) => r.id)],
    customSuits: PRISM_COLOURS.map((c) => ({ id: c.id, symbol: c.symbol, image: '', color: 'none' as const, ink: c.ink })),
    customRanks: ranks,
    extras: [{ rank: 'Wild', suit: '', color: 'none', value: 50 }, { rank: '+4', suit: '', color: 'none', value: 50 }],
    counts, faces,
  };
}

/** Prism, you against two computers: a deck all its own - colours, actions, wilds - and a Last card! to call. */
export function prism(): ProjectDoc {
  const now = Date.now();
  const pick = (c: typeof PRISM_COLOURS[number], x: number) => ({
    id: newId('b'), name: `pick${c.id[0].toUpperCase()}${c.id.slice(1)}`, text: `${c.symbol} ${c.id[0].toUpperCase()}${c.id.slice(1)}`, x, y: 470, width: 84, height: 34, color: c.button,
    script: `function onPress() {\n  pickColour('${c.id}');\n}\n`,
  });
  const computerHand = (id: string, owner: string, x: number, rotation: number) => zone({ id, kind: 'hand', x, y: 330, facing: 'up', drag: 'none', rotation,
    step: 7, maxSpread: 48, radius: 320, owner, hidden: true });
  const scene: SceneDoc = {
    id: newId('s'),
    name: 'Table',
    board: { width: 480, height: 720, background: '#2a1f45' },
    zones: [
      computerHand('westHand', 'west', 36, 90),
      computerHand('eastHand', 'east', 444, -90),
      zone({ id: 'stock', kind: 'pile', x: 180, y: 330, facing: 'down', drag: 'none', label: 'Draw', script: PRISM_STOCK_SCRIPT }),
      zone({ id: 'discard', kind: 'pile', x: 300, y: 330, facing: 'up', drag: 'none', accepts: 'cards.length === 1 && playable(cards[0])', script: PRISM_DISCARD_SCRIPT }),
      zone({ id: 'mine', kind: 'hand', x: 240, y: 640, facing: 'up', drag: 'any', step: 8, maxSpread: 80, radius: 320, owner: 'you' }),
    ],
    labels: [
      mark({ kind: 'shape', shape: 'ellipse', x: 240, y: 330, width: 300, height: 170, stroke: 2, color: '#4a3a75' }),
      mark({ name: 'westCount', x: 52, y: 128, text: 'West', size: 12, color: '#f7c948' }),
      mark({ name: 'eastCount', x: 428, y: 128, text: 'East', size: 12, color: '#3cc9bd' }),
      mark({ name: 'colourNow', x: 240, y: 410, text: '', size: 14, color: '#f3e3b0' }),
      mark({ x: 240, y: 232, text: 'PRISM', size: 15, color: '#5d4b91', spacing: 0.35 }),
    ],
    hudLayout: 'around' as const,
    wonPage: '',
    firstSeat: 'you',
    phases: ['play', 'drew'],
    viewer: 'you',
    links: [],
    mirror: { option: '', value: '' },
    hud: [
      widget({ name: 'stockLeft', kind: 'stat', style: 'stat', accent: '#b48af0', dock: 'top-left', text: 'Stock', value: '{stock.size}' }),
      widget({ name: 'roundNow', kind: 'stat', style: 'stat', accent: '#f3e3b0', dock: 'top-left', text: 'Round', value: '{turns.round}' }),
      widget({ name: 'turnNow', kind: 'text', style: 'note', dock: 'top-right', text: '{turns.direction === 1 ? \'↻\' : \'↺\'} {whoseTurn()?.title ?? \'\'}' }),
    ],
    buttons: [
      {
        id: newId('b'), name: 'draw', text: 'Draw', x: 190, y: 525, width: 96, height: 32, color: '#cfead0',
        script: '// Draw a card - or, once you have drawn one you could play, Pass.\nfunction onPress() {\n  drawForYou();\n}\n',
      },
      {
        id: newId('b'), name: 'callLast', text: 'Last card!', x: 300, y: 525, width: 110, height: 32, color: '#ffd166',
        script: '// Down to two on your turn: call it before you play, or draw two.\nfunction onPress() {\n  callIt();\n}\n',
      },
      ...PRISM_COLOURS.map((c, i) => pick(c, 90 + i * 100)),
    ],
    seats: [
      { id: 'you', title: 'You', kind: 'human', color: '#f3e3b0', script: "function onTurn() {\n  say('Your turn: drag a card onto the pile, or Draw.');\n}\n" },
      { id: 'west', title: 'West', kind: 'ai', color: '#f7c948', script: PRISM_COMPUTER_SCRIPT },
      { id: 'east', title: 'East', kind: 'ai', color: '#3cc9bd', script: PRISM_COMPUTER_SCRIPT },
    ],
    decks: [prismDeck()],
    tutorials: [{
      id: newId('tu'), name: 'howToPlay', title: 'How to play Prism', seed: 3,
      arrange: [
        { zone: 'discard', index: 0, cards: '5|teal' },
        { zone: 'mine', index: 0, cards: '5|coral 2|teal Skip|amber +2|violet Wild| 8|amber 0|violet' },
      ],
      steps: [
        // The deal set the colour from the card it turned up; the tutorial put another there.
        step({ title: 'Prism', text: 'Be the first to play every card in your hand.', script: 'state.colour = discard.topCard.suit;\nshow();' }),
        step({ title: 'Follow the pile', text: 'Play onto the pile a card of its colour - or of its number.', spots: [lit.zone('discard')] }),
        step({ title: 'Match the number', text: 'Your coral 5 matches the teal 5 - and then coral is wanted.', hint: 'Drag the coral 5 onto the pile.',
          spots: [lit.card('5|coral'), lit.zone('discard')], until: 'move', from: 'mine', to: 'discard', card: '5|coral' }),
        step({ title: 'Actions', text: 'Skip passes over the next player. Turn turns the play round. +2: the next player draws two, and loses their turn.' }),
        step({ title: 'Wilds', text: 'A Wild goes on anything, and you name the colour to follow. A +4 does too - and the next player draws four.',
          spots: [lit.zone('mine')] }),
        step({ title: 'Can\'t go?', text: 'Draw a card instead. If it plays, play it - or Pass.', spots: [lit.button('draw'), lit.zone('stock')], shape: 'rect' }),
        step({ title: 'Last card!', text: 'Down to two cards on your turn? Press Last card! before you play - forget, and you draw two. Over to you: a fresh deal is next.' }),
      ],
    }],
    script: PRISM_SCRIPT,
  };
  const stats = [
    stat('skips', 'Players skipped', 'record:skip', 'count'),
    stat('turnsRound', 'Turns round', 'record:turn', 'count'),
    stat('caught', 'Forgot to call', 'record:caught', 'count'),
    stat('called', 'Last cards called', 'record:called', 'count'),
  ];
  return { format: PROJECT_FORMAT, chips: newChips(), animations: [], id: newId('p'), name: 'Prism', created: now, updated: now, start: scene.id, scenes: [scene], pages: [], startPage: '', flow: {}, build: newBuild('Prism'), theme: feltTheme(), options: [], particles: [], stats };
}
// #endregion

// #region Hot Streak: press your luck on a deck of numbers
const STREAK_SCRIPT = `// Hot Streak: you against West and East, on a deck all its own
// (Outliner › Decks › streak): the numbers 0 to 12, as many of each as it
// says (one 12 ... twelve 12s), the bonuses +2 to +10 and ×2, and three
// each of Lock, Rush and Shield. First to 200 wins.
//
// On your turn, Flip a card onto your line - or Stay, and bank what your line
// is worth. Flip a number already in your line and you bust: nothing this
// round. Seven different numbers and the round ends at once, with 15 more.
// A Lock stops a player where they are (they bank); a Rush makes a player flip
// three in a row; a Shield saves you from one bust. Lock and Rush go on
// anyone still in - you choose who.
//
// Every card is the deck's: card.rank is '0'-'12', '+2'-'+10', 'x2', 'Lock',
// 'Rush' or 'Shield', and rank(card) is a number's worth.

const TARGET = 200;
const face = (c) => c.card ?? c;
const lineOf = (seat) => seat.zones[0];
const isNumber = (c) => /^\\d+$/.test(face(c).rank);
const isBonus = (c) => /^\\+\\d+$/.test(face(c).rank) || face(c).rank === 'x2';
const numbersIn = (seat) => lineOf(seat).cards.filter(isNumber).map((c) => face(c).rank);
const active = (seat) => state.status[seat.id] === 'in';

/** What a line is worth: its numbers (doubled by a ×2), its bonuses, and 15 for seven different numbers. */
function worth(seat) {
  if (state.status[seat.id] === 'bust') return 0;
  const cards = lineOf(seat).cards.map(face);
  let sum = cards.filter(isNumber).reduce((n, c) => n + rank(c), 0);
  if (cards.some((c) => c.rank === 'x2')) sum *= 2;
  sum += cards.filter((c) => /^\\+\\d+$/.test(c.rank)).reduce((n, c) => n + Number(c.rank.slice(1)), 0);
  if (new Set(cards.filter(isNumber).map((c) => c.rank)).size >= 7) sum += 15;
  return sum;
}

const WORDS = { in: '', stayed: 'banked', locked: 'locked', bust: 'BUST' };
function show() {
  for (const [seat, label] of [[you, myScore], [west, westScore], [east, eastScore]]) {
    const how = WORDS[state.status[seat.id]] ?? '';
    const shield = state.shield[seat.id] ? ' · shield' : '';
    label.text = \`\${seat.title} · \${state.totals[seat.id]} + \${worth(seat)}\${how ? ' · ' + how : ''}\${shield}\`;
    label.color = state.status[seat.id] === 'bust' ? '#ff8a7a' : whoseTurn() === seat ? '#ffd166' : '#d8e6ea';
  }
  const mine = whoseTurn() === you && active(you) && !state.choosing && !state.busy;
  flipButton.visible = stayButton.visible = mine;
  const picking = state.choosing && state.choosing.by === 'you';
  for (const [b, seat] of [[aimYou, you], [aimWest, west], [aimEast, east]]) {
    b.visible = !!picking;
    b.enabled = !!picking && active(seat);
  }
  if (picking) say(\`\${state.choosing.action}! Who gets it? (Anyone still in - you too.)\`);
}

async function setup() {
  state.totals = { you: 0, west: 0, east: 0 };
  state.round = 1;
  state.starter = 0;
  newRound();
}

function newRound() {
  state.status = { you: 'in', west: 'in', east: 'in' };
  state.shield = { you: false, west: false, east: false };
  state.choosing = null;
  state.busy = false;
  state.over = false;
  show();
}

/** The top of the stock, the discard shuffled back under it when it runs out. */
async function drawTop() {
  if (!stock.size && discard.size) await move(shuffle(discard.cards), stock, { duration: 200 });
  return stock.top;
}

/**
 * Flips one card onto a seat's line and does what it says. Answers 'wait'
 * when you have to choose who a Lock or Rush goes to, 'end' when the round
 * is over, else 'ok'. In a Rush, a Lock or Rush flipped is lost.
 */
async function flipFor(seat, inRush = false) {
  const card = await drawTop();
  if (!card) return 'ok';
  await move(card, lineOf(seat), { arc: 14, duration: 260 });
  const c = face(card);
  if (isNumber(c)) {
    const dupes = lineOf(seat).cards.filter((x) => isNumber(x) && face(x).rank === c.rank);
    if (dupes.length > 1) {
      if (state.shield[seat.id]) {
        const shield = lineOf(seat).cards.find((x) => face(x).rank === 'Shield');
        state.shield[seat.id] = false;
        float('Shielded!', lineOf(seat), 'gain');
        record('shielded', { seat: seat.id });
        await move([card, shield].filter(Boolean), discard, { duration: 240 });
      } else {
        state.status[seat.id] = 'bust';
        float('Bust!', lineOf(seat), 'loss');
        record('bust', { seat: seat.id, number: c.rank });
      }
    } else if (new Set(numbersIn(seat)).size >= 7) {
      float('Hot streak! +15', lineOf(seat), 'gain');
      record('streak', { seat: seat.id });
      show();
      await endRound();
      return 'end';
    }
  } else if (c.rank === 'Shield') {
    if (!state.shield[seat.id]) state.shield[seat.id] = true;
    else {
      // One is all a player may hold: the second goes to someone still in without one - or away.
      const to = seats.find((s) => s !== seat && active(s) && !state.shield[s.id]);
      if (to) { state.shield[to.id] = true; float(\`Shield to \${to.title}\`, lineOf(to), 'gain'); await move(card, lineOf(to), { arc: 14 }); }
      else await move(card, discard);
    }
  } else if (c.rank === 'Lock' || c.rank === 'Rush') {
    if (inRush) {
      float(\`\${c.rank} lost in the rush\`, lineOf(seat), 'loss');
      await move(card, discard);
    } else if (seat === you) {
      state.choosing = { action: c.rank, by: 'you' };
      show();
      return 'wait';
    } else {
      await act(c.rank, aimFor(seat, c.rank), card);
      if (state.over) return 'end';
    }
  }
  show();
  return 'ok';
}

/** A Lock or a Rush, on the seat chosen. */
async function act(action, target, card) {
  if (card) await move(card, discard, { duration: 220 });
  if (action === 'Lock') {
    state.status[target.id] = 'locked';
    float(\`\${target.title} locked: \${worth(target)}\`, lineOf(target), 'loss');
    record('lock', { seat: target.id });
  } else {
    float(\`\${target.title}: Rush!\`, lineOf(target), 'gain');
    record('rush', { seat: target.id });
    for (let i = 0; i < 3 && active(target) && !state.over; i++) {
      await wait(250);
      if ((await flipFor(target, true)) === 'end') return;
    }
  }
  show();
}

/** You chose who the Lock or Rush goes to (a target button's onPress). */
async function aim(seat) {
  if (!state.choosing || !active(seat)) return;
  const action = state.choosing.action;
  state.choosing = null;
  const card = lineOf(you).cards.find((x) => face(x).rank === action);
  state.busy = true;
  show();
  await act(action, seat, card);
  state.busy = false;
  if (!state.over) await passOn();
}

/** The turn goes to the next player still in - or, with none, the round ends. */
async function passOn() {
  show();
  if (state.over) return;
  for (let k = 1; k <= seats.length; k++) {
    const next = turns.after(k);
    if (next && active(next)) { nextTurn(next); return; }
  }
  await endRound();
}

/** Scores the lines, clears the table, and deals the next round - or ends the game at 200. */
async function endRound() {
  if (state.over) return;
  state.over = true;
  for (const seat of seats) state.totals[seat.id] += worth(seat);
  record('round', { you: worth(you), west: worth(west), east: worth(east) });
  show();
  const best = [...seats].sort((a, b) => state.totals[b.id] - state.totals[a.id])[0];
  if (state.totals[best.id] >= TARGET) {
    if (best === you) { state.winner = 'you'; say(\`You win with \${state.totals.you}!\`); }
    else { lose(\`\${best.title} wins with \${state.totals[best.id]}. Better luck next time!\`); return; }
  }
  await wait(1400);
  await move(seats.flatMap((s) => lineOf(s).cards), discard, { duration: 260 });
  if (state.winner) return;
  state.round++;
  state.starter = (state.starter + 1) % seats.length;
  newRound();
  say(\`Round \${state.round}: \${seats[state.starter].title} starts.\`);
  nextTurn(seats[state.starter]);
}

function onTurn(seat) {
  // A computer out of the round passes in its own aiTurn; you, here.
  if (!seat.ai && !active(seat)) { passOn(); return; }
  show();
}

/** Flip (the button). */
async function flipForYou() {
  if (whoseTurn() !== you || !active(you) || state.choosing || state.busy) return;
  state.busy = true;
  show();
  const how = await flipFor(you);
  state.busy = false;
  if (how === 'wait') { show(); return; }
  if (how !== 'end') await passOn();
}

/** Stay (the button): bank the line. */
function stayForYou() {
  if (whoseTurn() !== you || !active(you) || state.choosing || state.busy) return;
  state.status.you = 'stayed';
  float(\`Banked \${worth(you)}\`, lineOf(you), 'gain');
  passOn();
}

/** The chance the next card busts this seat: how many of the stock's numbers its line has already. */
function risk(seat) {
  if (state.shield[seat.id] || !stock.size) return 0;
  const mine = new Set(numbersIn(seat));
  return stock.cards.filter((c) => isNumber(c) && mine.has(face(c).rank)).length / stock.size;
}

/** Who a computer aims a Lock or a Rush at: the leader still in for a Lock (itself, with a good line and none else in), the biggest line for a Rush. */
function aimFor(seat, action) {
  const others = seats.filter((s) => s !== seat && active(s));
  if (!others.length) return seat;
  const by = (f) => [...others].sort((a, b) => f(b) - f(a))[0];
  return action === 'Lock' ? by((s) => state.totals[s.id] + worth(s)) : by((s) => worth(s));
}

function isWon() {
  return state.winner === 'you';
}
`;

const STREAK_COMPUTER_SCRIPT = `// A computer's nerve - West's and East's alike: flip while the chance of a
// bust is small and the line still small; stay when either grows - or when
// what it has banks the game.
function onTurn() {
  if (active(self)) say(\`\${self.title} is thinking…\`);
}

async function aiTurn() {
  if (!active(self)) { await passOn(); return; }
  const line = worth(self);
  const p = risk(self);
  const wins = state.totals[self.id] + line >= TARGET;
  const stop = wins || p >= 0.32 || (line >= 30 && p > 0.18) || (line >= 45 && p > 0.08);
  if (stop && line > 0) {
    state.status[self.id] = 'stayed';
    float(\`Banked \${line}\`, lineOf(self), 'gain');
    record('stay', { seat: self.id, worth: line });
    await passOn();
    return;
  }
  const how = await flipFor(self);
  if (how !== 'end') await passOn();
}
`;

/** Each number's ink: cool to hot, 0 to 12. */
const STREAK_INKS = ['#5b6b7a', '#3a7ca5', '#2a9d8f', '#3f9b4f', '#7a9a2f', '#b08d10', '#d08a14', '#e07a1f', '#e0652a', '#d94f33', '#c73a45', '#b02a5b', '#8e2a7a'];

const STREAK_BACK = svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="250" height="350" viewBox="0 0 250 350">
<rect width="250" height="350" fill="#2b1116"/>
<rect x="12" y="12" width="226" height="326" rx="14" fill="none" stroke="#ffd166" stroke-width="4"/>
<g transform="translate(125 180)">
<path d="M-6 -120 C 40 -70 70 -30 50 30 C 40 70 10 100 -20 110 C 10 70 0 40 -25 20 C -20 60 -50 80 -60 60 C -80 20 -60 -30 -30 -60 C -20 -30 -5 -20 0 -40 C 10 -70 0 -100 -6 -120 Z" fill="#e0652a"/>
<path d="M0 -60 C 25 -30 35 0 22 35 C 15 55 0 70 -12 75 C 0 50 -5 30 -18 20 C -15 45 -30 50 -35 38 C -42 10 -25 -20 -10 -35 C -5 -15 5 -20 6 -32 C 8 -45 4 -52 0 -60 Z" fill="#ffd166"/>
</g>
<text x="125" y="318" text-anchor="middle" font-family="Arial, sans-serif" font-weight="900" font-size="22" letter-spacing="6" fill="#ffd166">STREAK</text>
</svg>`);

/** An action card's ground: a colour, with its own pattern. */
const streakAction = (fill: string, mark: string) => svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="250" height="350" viewBox="0 0 250 350">
<rect width="250" height="350" fill="${fill}"/>
<g fill="none" stroke="#ffffff" stroke-opacity="0.22" stroke-width="10">${mark}</g>
</svg>`);
const STREAK_LOCK = streakAction('#2f5fb8', '<rect x="70" y="150" width="110" height="90" rx="10"/><path d="M90 150 V115 a35 35 0 0 1 70 0 V150"/>');
const STREAK_RUSH = streakAction('#d1561c', '<path d="M40 110 L120 175 L40 240"/><path d="M110 110 L190 175 L110 240"/>');
const STREAK_SHIELD = streakAction('#24875a', '<path d="M125 90 L195 115 V175 C195 225 160 255 125 270 C90 255 55 225 55 175 V115 Z"/>');

/** Hot Streak's deck: 0-12 (as many of each as it says; one 0), +2 to +10 and ×2, and three each of Lock, Rush and Shield: 94. */
function streakDeck(): DeckDoc {
  const extras: ExtraDoc[] = [];
  const counts: Record<string, number> = {};
  const faces: Record<string, FaceDoc> = {};
  const add = (rank: string, value: number, count: number, f: FaceDoc) => {
    extras.push({ rank, suit: '', color: 'none', value });
    if (count !== 1) counts[faceKey('', rank)] = count;
    faces[faceKey('', rank)] = f;
  };
  const lettering = { font: 'sans', weight: 'heavy' } as const;
  for (let n = 0; n <= 12; n++) {
    add(String(n), n, Math.max(1, n), { ...newFace('words'), title: '{rank}', fit: 'art', ...lettering, size: n >= 10 ? 0.62 : 0.8, ink: STREAK_INKS[n] });
  }
  for (const n of [2, 4, 6, 8, 10]) add(`+${n}`, n, 1, { ...newFace('words'), title: `+${n}`, fit: 'art', ...lettering, size: 0.55, ink: '#b8860b' });
  add('x2', 0, 1, { ...newFace('words'), title: '×2', index: '×2', fit: 'art', ...lettering, size: 0.6, ink: '#b8860b' });
  const action = (rank: string, image: string, index: string) =>
    add(rank, 0, 3, { ...newFace('picture'), image, fit: 'cover', title: rank.toUpperCase(), index, ink: '#ffffff', ...lettering, size: 0.32 });
  action('Lock', STREAK_LOCK, 'L');
  action('Rush', STREAK_RUSH, 'R');
  action('Shield', STREAK_SHIELD, 'S');
  return {
    ...newDeck(), id: 'streak', startsIn: 'stock', theme: 'casino', back: '#2b1116', backImage: STREAK_BACK, faceStyle: 'standard', paper: '#fffaf0',
    ranks: [], suits: [], extras, counts, faces,
  };
}

/**
 * The tutorial's deck, stacked: what each flips, in turn - You, West, East.
 * You 8, ×2, Shield, 8 (shielded), Lock; West 3, 12, 3 (bust); East 5, 4, 6, 9.
 */
const STREAK_STACK = `const order = ['8', '3', '5', 'x2', '12', '4', 'Shield', '3', '6', '8', '9', 'Lock'];
const picked = [];
for (const r of order) picked.push(stock.cards.find((c) => face(c).rank === r && !picked.includes(c)));
// Off the stock, then back on in order: the first to be flipped on top.
await move(picked, discard, { duration: 0 });
await move([...picked].reverse(), stock, { duration: 0 });
show();`;

/** Hot Streak, you against two computers: press your luck on a deck of numbers. */
export function hotStreak(): ProjectDoc {
  const now = Date.now();
  const lessonId = newId('tu');
  const line = (id: string, owner: string, y: number) => zone({ id, kind: 'pile', x: 58, y, facing: 'up', drag: 'none', fan: 'right', step: 44, maxSpread: 370, owner, outline: false });
  const aimButton = (name: string, text: string, x: number, seat: string) => ({
    id: newId('b'), name, text, x, y: 528, width: 92, height: 30, color: '#ffd166', script: `function onPress() {\n  return aim(${seat});\n}\n`,
  });
  const scene: SceneDoc = {
    id: newId('s'),
    name: 'Table',
    board: { width: 480, height: 720, background: '#123b4a' },
    zones: [
      line('westLine', 'west', 150),
      line('eastLine', 'east', 290),
      zone({ id: 'stock', kind: 'pile', x: 150, y: 452, facing: 'down', drag: 'none', label: 'Deck' }),
      zone({ id: 'discard', kind: 'pile', x: 250, y: 452, facing: 'up', drag: 'none', label: 'Discard' }),
      line('mine', 'you', 620),
    ],
    labels: [
      mark({ name: 'westScore', x: 240, y: 88, text: 'West', size: 13, color: '#d8e6ea' }),
      mark({ name: 'eastScore', x: 240, y: 228, text: 'East', size: 13, color: '#d8e6ea' }),
      mark({ name: 'myScore', x: 240, y: 558, text: 'You', size: 13, color: '#d8e6ea' }),
      mark({ x: 240, y: 360, text: 'HOT STREAK', size: 13, color: '#2f6b80', spacing: 0.3 }),
    ],
    hudLayout: 'around' as const,
    wonPage: '',
    firstSeat: 'you',
    phases: [],
    viewer: 'you',
    links: [],
    mirror: { option: '', value: '' },
    hud: [
      widget({ name: 'roundNow', kind: 'stat', style: 'stat', accent: '#ffd166', dock: 'top-left', text: 'Round', value: '{state.round}' }),
      widget({ name: 'toWin', kind: 'stat', style: 'stat', accent: '#9fe3dc', dock: 'top-left', text: 'To win', value: '200' }),
      widget({ name: 'turnNow', kind: 'text', style: 'note', dock: 'top-right', text: '{whoseTurn()?.title ?? \'\'}' }),
      widget({ name: 'howTo', kind: 'button', style: 'compact', dock: 'top-right', text: 'How to play', action: `tutorial:${lessonId}` }),
    ],
    buttons: [
      { id: newId('b'), name: 'flipButton', text: 'Flip', x: 360, y: 432, width: 92, height: 34, color: '#ffd166',
        script: '// Flip a card onto your line.\nfunction onPress() {\n  return flipForYou();\n}\n' },
      { id: newId('b'), name: 'stayButton', text: 'Stay', x: 360, y: 474, width: 92, height: 34, color: '#cfead0',
        script: '// Stop, and bank what your line is worth.\nfunction onPress() {\n  stayForYou();\n}\n' },
      aimButton('aimYou', 'You', 140, 'you'), aimButton('aimWest', 'West', 240, 'west'), aimButton('aimEast', 'East', 340, 'east'),
    ],
    seats: [
      { id: 'you', title: 'You', kind: 'human', color: '#ffd166', script: "function onTurn() {\n  if (active(you)) say('Your turn: Flip a card, or Stay and bank your line.');\n}\n" },
      { id: 'west', title: 'West', kind: 'ai', color: '#9fe3dc', script: STREAK_COMPUTER_SCRIPT },
      { id: 'east', title: 'East', kind: 'ai', color: '#f4a7b9', script: STREAK_COMPUTER_SCRIPT },
    ],
    decks: [streakDeck()],
    tutorials: [{
      id: lessonId, name: 'howToPlay', title: 'How to play Hot Streak', seed: 5, arrange: [],
      steps: [
        // The deck is stacked: what each player flips, in turn, You - West - East.
        step({ title: 'Hot Streak', text: 'Flip cards onto your line, one a turn, and bank what it is worth before your luck runs out. First to 200 wins.',
          script: STREAK_STACK }),
        step({ title: 'Flip', text: 'Your line starts empty. Flip a card onto it: a number is worth what it says.', hint: 'Press Flip.',
          spots: [lit.button('flipButton')], shape: 'rect', until: 'press', to: 'flipButton' }),
        step({ title: 'An 8', text: 'Your line is worth 8. Now West and East flip, in turn.', spots: [lit.zone('mine')], until: 'wait', ms: 1600 }),
        step({ title: 'Their turns', text: 'Each player flips one card a turn - or stays.', spots: [lit.zone('westLine'), lit.zone('eastLine')], until: 'turn' }),
        step({ title: 'Bonuses', text: 'Not every card is a number. Flip again.', hint: 'Press Flip.',
          spots: [lit.button('flipButton')], shape: 'rect', until: 'press', to: 'flipButton' }),
        step({ title: '×2', text: 'A ×2 doubles your numbers: your 8 is 16 now. The +2 to +10 cards add on top, after it.', spots: [lit.zone('mine')] }),
        step({ title: 'Their turns', text: 'West and East flip again.', spots: [lit.zone('westLine'), lit.zone('eastLine')], until: 'turn' }),
        step({ title: 'Another', text: 'The more numbers in your line, the likelier the next card is one of them. Flip once more.', hint: 'Press Flip.',
          spots: [lit.button('flipButton')], shape: 'rect', until: 'press', to: 'flipButton' }),
        step({ title: 'A Shield', text: 'A Shield saves you from one bust. Keep it in your line.', spots: [lit.zone('mine')] }),
        step({ title: 'Watch West', text: 'West has a 3 already...', spots: [lit.zone('westLine')], until: 'turn' }),
        step({ title: 'Bust!', text: 'West flipped a second 3 and busts: nothing this round, and out of it. A number your line has already busts you.',
          spots: [lit.zone('westLine')] }),
        step({ title: 'Your Shield', text: 'Brave it: flip again.', hint: 'Press Flip.',
          spots: [lit.button('flipButton')], shape: 'rect', until: 'press', to: 'flipButton' }),
        step({ title: 'Shielded!', text: 'Another 8 - a bust, but the Shield took it, and both went to the discard. Your line is still 16.',
          spots: [lit.zone('mine'), lit.zone('discard')] }),
        step({ title: 'East', text: 'West is out, so it is East and you now.', spots: [lit.zone('eastLine')], until: 'turn' }),
        step({ title: 'Action cards', text: 'East has a big line. Flip - see what comes.', hint: 'Press Flip.',
          spots: [lit.button('flipButton')], shape: 'rect', until: 'press', to: 'flipButton' }),
        step({ title: 'A Lock', text: 'A Lock stops a player still in where they are: they bank their line now, and flip no more. You choose who - you too.',
          hint: 'Lock East.', spots: [lit.button('aimYou'), lit.button('aimWest'), lit.button('aimEast')], shape: 'rect', until: 'press', to: 'aimEast' }),
        step({ title: 'Locked', text: 'East banks 24 and is out of the round. A Rush is the Lock\'s twin: whoever gets it must flip three in a row.', spots: [lit.zone('eastLine')] }),
        step({ title: 'Stay', text: 'Only you are in. Flip again and you might bust; Stay and your 16 is banked.', hint: 'Press Stay.',
          spots: [lit.button('stayButton')], shape: 'rect', until: 'press', to: 'stayButton' }),
        step({ title: 'The round', text: 'With everyone out, the round is scored: West 0, East 24, you 16. Seven different numbers in a line - a hot streak - ends it at once, with 15 more. Over to you!' }),
      ],
    }],
    script: STREAK_SCRIPT,
  };
  const stats = [
    stat('busts', 'Busts', 'record:bust', 'count'),
    stat('streaks', 'Hot streaks', 'record:streak', 'count'),
    stat('rounds', 'Rounds', 'record:round', 'count'),
  ];
  return { format: PROJECT_FORMAT, chips: newChips(), animations: [], id: newId('p'), name: 'Hot Streak', created: now, updated: now, start: scene.id, scenes: [scene], pages: [], startPage: '', flow: {}, build: newBuild('Hot Streak'), theme: feltTheme(), options: [], particles: [], stats };
}
// #endregion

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
  {
    id: 'prism', name: 'Prism',
    blurb: 'A deck all its own - four colours, Skip, Turn, +2, wilds - against two computers. Call Last card! or draw two.', make: prism,
  },
  {
    id: 'hot-streak', name: 'Hot Streak',
    blurb: 'Press your luck on a deck of numbers - as many 12s as twelve - against two computers that count the deck. Flip or stay; a repeat busts.', make: hotStreak,
  },
  {
    id: 'chip-tricks', name: 'Chip Tricks',
    blurb: 'Canned animations: three players fidget with their chips while they wait, and buttons play helix, juggle, edge spin and more on yours.', make: chipTricks,
  },
];
