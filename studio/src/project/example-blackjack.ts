import { CLIP_PRESETS, type ClipDoc, clipFromPreset } from './animations.js';
import { newChips } from './chips.js';
import { PARTICLE_PRESETS, particleFrom } from './particles.js';
import {
  EMPTY_SCENE, type LabelDoc, type OptionDoc, PROJECT_FORMAT, type PageDoc, type ProjectDoc, type SceneDoc, type WidgetDoc, type ZoneDoc,
  newBuild, newDeck, newId, newLabel, newZone,
} from './project.js';
import { type StatDoc } from './stats.js';
import { feltTheme } from './ui-theme.js';
import { LABEL_PLACE, type LayoutDoc, POINT_PLACE, type PointDoc, ZONE_PLACE } from './layouts.js';

// Blackjack at a full table: you and four computer players against the
// dealer, every bet in chips. A main bet and four side bets a seat - Perfect
// Pairs, 21+3, Lucky Ladies, Buster - insurance and even money, doubling,
// splitting to four hands, surrender. The computer players bet and play
// their own ways, and fidget with their chips (the Animations tab) while
// you think. Everything here is the project's: zones and marks on the felt,
// a screen of buttons, decks, chips, animations, and one script.

const W = 1280;
const H = 860;
const GOLD = '#e3c26b';
const CREAM = '#e9dcb4';
const FAINT = 'rgba(233, 220, 180, 0.55)';
const SIDES = ['pairs', 'plus3', 'ladies', 'buster'] as const;
const SIDE_CAPTION: Record<(typeof SIDES)[number], string> = { pairs: 'PAIRS', plus3: '21+3', ladies: 'LADIES', buster: 'BUSTER' };

interface Point { x: number; y: number }
interface SeatAt {
  /** How big this seat's cards, chips and circles are drawn: yours larger, nearest you. */
  near: number;
  hand: Point; result: Point; main: Point; ins: Point; splits: Point[]; bank: Point; toys: Point; name: Point;
  pairs: Point; plus3: Point; ladies: Point; buster: Point;
}

/** Where a seat is: which way it faces, how big it is drawn, its main bet's circle, its hand, its bank - and its toys, beside it or where said. */
interface SeatSpec { deg: number; k: number; main: Point; at: Point; bank: Point; name: Point; toys: 1 | -1 | Point }

/**
 * A layout of the whole table: the board, the dealer's things, the arcs of
 * words round the dealer, and each seat. The wide table and the upright
 * one (a phone held up) are each one of these, and the felt, zones and
 * points of both are made from them the same way - so the upright one is
 * the same things, moved and resized: a layout of the scene.
 */
interface Geo {
  board: { width: number; height: number };
  /** The table's middle: the dealer's place, every arc on the felt drawn round it. */
  hub: Point;
  /** The rings of the felt, out from the dealer. */
  ring: { pays: number; insIn: number; insOut: number; ins: number; rule: number };
  rack: Point; rackBox: { width: number; height: number };
  dealer: Point; dealerTotal: Point;
  shoe: Point; tray: Point;
  /** The table limits sign: its middle, and how big. */
  limits: Point; limitsScale: number;
  /** The side bets' pays in the corners: where each block's title is, and whether there is room to show them. */
  pays: Point[];
  paysShown: boolean;
  seats: SeatSpec[];
}

const round = (p: Point): Point => ({ x: Math.round(p.x), y: Math.round(p.y) });
/** A point so far from the middle, so many degrees round from straight ahead (left negative). */
const aroundOf = (hub: Point) => (deg: number, r: number): Point => {
  const a = (deg * Math.PI) / 180;
  return { x: hub.x + Math.sin(a) * r, y: hub.y + Math.cos(a) * r };
};
/** Your seat, drawn larger than the rest: your cards and chips, big enough to pick up and drag. */
const NEAR = 1.4;

/** The table as it was always laid out: wide, five seats round a half circle facing the dealer. */
function wideGeo(): Geo {
  const hub = { x: 640, y: 10 };
  const around = aroundOf(hub);
  return {
    board: { width: W, height: H }, hub,
    ring: { pays: 262, insIn: 288, insOut: 326, ins: 307, rule: 350 },
    rack: { x: 640, y: 96 }, rackBox: { width: 330, height: 84 },
    dealer: { x: 596, y: 184 }, dealerTotal: { x: 500, y: 184 },
    shoe: { x: 1190, y: 110 }, tray: { x: 90, y: 110 },
    limits: { x: 262, y: 68 }, limitsScale: 1,
    pays: [{ x: 130, y: 640 }, { x: 130, y: 740 }, { x: 1150, y: 620 }, { x: 1150, y: 744 }], paysShown: true,
    seats: [-50, -25, 0, 25, 50].map((deg) => {
      const you = deg === 0;
      const k = you ? NEAR : 1;
      // Your bank is sorted, a column a colour, laid out rightwards from its first: centred under your spots.
      const bank = you ? { x: hub.x - 2.5 * 40 * k * 1.12, y: 812 } : around(deg, 708);
      return {
        deg, k, main: around(deg, you ? 626 : 568), at: around(deg, you ? 462 : 428), bank,
        name: you ? { x: bank.x - 80, y: bank.y - 10 } : { x: bank.x, y: bank.y + 54 }, toys: deg > 0 ? 1 : -1,
      };
    }),
  };
}

/**
 * The table upright, for a phone held up: narrower and taller, the dealer
 * at the top, the four computer players down either side, drawn smaller,
 * and your seat across the bottom, larger still. The pays are on the
 * Paytables page; the felt has no room for them.
 */
function tallGeo(): Geo {
  // The middle high above the felt: the arcs round the dealer flatter, leaving the table below them for the seats.
  const hub = { x: 340, y: -120 };
  const YOU = 1.55;
  const THEM = 0.9;
  // Each computer seat: which way it faces (in toward the table's middle), where its bet is, its bank (its
  // columns run rightwards from there, below its spots) and its toys - all kept on the board's narrow width.
  // The two either side of you sit out wide, their side spots clear of your hand; their cards in front of them,
  // clear of the next seat's spots.
  const theirs: [number, Point, Point, Point, Point?][] = [
    [-50, { x: 128, y: 452 }, { x: 40, y: 572 }, { x: 34, y: 516 }],
    [-18, { x: 178, y: 612 }, { x: 150, y: 732 }, { x: 96, y: 702 }, { x: 258, y: 516 }],
    [18, { x: 502, y: 612 }, { x: 470, y: 732 }, { x: 610, y: 706 }, { x: 422, y: 516 }],
    [50, { x: 552, y: 452 }, { x: 560, y: 572 }, { x: 646, y: 516 }],
  ];
  const seat = ([deg, main, bank, toys, at]: [number, Point, Point, Point, Point?]): SeatSpec => {
    const a = (deg * Math.PI) / 180;
    const out = { x: Math.sin(a), y: Math.cos(a) };
    const back = (r: number) => ({ x: main.x + out.x * r, y: main.y + out.y * r });
    return { deg, k: THEM, main, at: at ?? back(-112 * THEM), bank, name: { x: bank.x + 30, y: bank.y + 40 }, toys };
  };
  const bank = { x: hub.x - 2.5 * 40 * YOU * 1.12, y: 1000 };
  const you: SeatSpec = { deg: 0, k: YOU, main: { x: hub.x, y: 832 }, at: { x: hub.x + 12, y: 664 }, bank, name: { x: bank.x - 62, y: bank.y - 10 }, toys: 1 };
  return {
    board: { width: 680, height: 1060 }, hub,
    ring: { pays: 390, insIn: 414, insOut: 448, ins: 431, rule: 474 },
    rack: { x: 340, y: 66 }, rackBox: { width: 290, height: 80 },
    dealer: { x: 296, y: 170 }, dealerTotal: { x: 340, y: 232 },
    shoe: { x: 626, y: 78 }, tray: { x: 54, y: 78 },
    limits: { x: 80, y: 252 }, limitsScale: 0.76,
    // Left off - the Paytables page has them - but kept on the board, beside your seat, to be found in the editor.
    pays: [{ x: 84, y: 880 }, { x: 84, y: 960 }, { x: 596, y: 880 }, { x: 596, y: 960 }], paysShown: false,
    seats: [seat(theirs[0]), seat(theirs[1]), you, seat(theirs[2]), seat(theirs[3])],
  };
}

/**
 * Where everything of each seat is. A seat's spots sit together as a casino
 * prints them - the main bet, Perfect Pairs and 21+3 either side of it,
 * Lucky Ladies and Buster just behind - and its bank behind those.
 */
function seatsAt(geo: Geo): SeatAt[] {
  const around = aroundOf(geo.hub);
  return geo.seats.map(({ deg, k, main, at, bank, name, toys }) => {
    const a = (deg * Math.PI) / 180;
    const out = { x: Math.sin(a), y: Math.cos(a) };
    const along = { x: Math.cos(a), y: -Math.sin(a) };
    const from = (p: Point, sideways: number, outward: number) =>
      round({ x: p.x + (along.x * sideways + out.x * outward) * k, y: p.y + (along.y * sideways + out.y * outward) * k });
    const hand = round({ x: at.x - 28 * k, y: at.y });
    const m = round(main);
    // Insurance goes on the band, a little toward the middle - clear of the cards.
    const toward = (Math.atan2(main.x - geo.hub.x, main.y - geo.hub.y) * 180) / Math.PI;
    return {
      near: k,
      // The hand's total just under its cards, whichever way the seat faces.
      hand, result: round({ x: at.x, y: at.y + 70 * k }), main: m,
      ins: round(around(toward * 0.8, geo.ring.ins)),
      splits: [1, 2, 3].map((n) => round({ x: hand.x - 64 * k, y: hand.y + n * 30 * k })),
      pairs: from(m, -66, -8), plus3: from(m, 66, -8), ladies: from(m, -40, 56), buster: from(m, 40, 56),
      // A computer player's toys go beside its bank.
      bank: round(bank), toys: typeof toys === 'number' ? from(round(bank), toys * 96, -14) : round(toys), name: round(name),
    };
  });
}

/** The scene's points, as a layout has them: where chips are stacked, and words floated over a seat. */
function pointsAt(geo: Geo): PointDoc[] {
  const out: PointDoc[] = [{ name: 'rack', ...geo.rack, scale: 1 }];
  seatsAt(geo).forEach((s, i) => {
    const k = s.near;
    const p = (name: string, at: Point) => out.push({ name: name + i, x: at.x, y: at.y, scale: k });
    p('bank', s.bank);
    // A computer player's toys; you have none.
    if (i !== 2) p('toys', s.toys);
    p('main', s.main);
    p('ins', s.ins);
    s.splits.forEach((at, n) => out.push({ name: 'split' + i + '_' + (n + 1), x: at.x, y: at.y, scale: k }));
    for (const side of SIDES) p(side, s[side]);
    p('talk', { x: s.result.x, y: s.result.y - 34 * k });
  });
  return out;
}

const SCRIPT = String.raw`// Blackjack at a full table: four computer players and you, against the
// dealer, from a six-pack shoe (Outliner › Decks: three red packs, three blue).
//
// Every bet is chips (the Chips tab), dragged by hand: bets open for the whole
// table at once, and you drag chips from your bank - sorted, a column a colour,
// drawn larger, nearest you - onto your spots, and back off them. Rebet puts
// last hand's bets down again; Deal closes betting. The big circle is
// the main bet (5 to 500); the four small ones are side bets (up to 100):
//   PAIRS   Perfect Pairs - your first two cards a pair.
//   21+3    your first two and the dealer's up card, as a poker hand.
//   LADIES  Lucky Ladies - your first two make 20.
//   BUST    Buster - the dealer busts; the more cards it took, the more it pays.
// Insurance (even money, on a blackjack) when the dealer shows an ace. Double
// on any first two; split pairs up to four hands - aces once, one card each;
// surrender a first two you do not like. Blackjack pays 3 to 2, the dealer
// stands on every 17. Paytables: the button at the top.
//
// The computer players bet and play their own ways - Mabel by the book,
// Rocco on every hunch and every side bet, Dot timidly, Gus by feel - and
// fidget with their chips (the Animations tab) while you think.

// #region rules - plain functions of cards { rank: 1-13, suit }, tested on their own
const valueOf = (c) => (c.rank === 1 ? 11 : Math.min(c.rank, 10));

/** A hand's best total, aces 11 until that would bust; soft while an ace still counts 11. */
function handTotal(cards) {
  let total = 0;
  let aces = 0;
  for (const c of cards) { total += valueOf(c); if (c.rank === 1) aces++; }
  while (total > 21 && aces) { total -= 10; aces--; }
  return { total: total, soft: aces > 0 };
}
const isNatural = (cards) => cards.length === 2 && handTotal(cards).total === 21;
const redSuit = (s) => s === 'hearts' || s === 'diamonds';

/** Perfect Pairs, on the first two cards: what it pays (to 1) and why, or null. */
function perfectPairs(a, b) {
  if (a.rank !== b.rank) return null;
  if (a.suit === b.suit) return { name: 'Perfect pair', pays: 25 };
  if (redSuit(a.suit) === redSuit(b.suit)) return { name: 'Coloured pair', pays: 12 };
  return { name: 'Mixed pair', pays: 6 };
}

/** 21+3: the first two cards and the dealer's up card, as a three-card poker hand. */
function twentyOnePlus3(a, b, up) {
  const cards = [a, b, up];
  const flush = cards.every((c) => c.suit === a.suit);
  const r = cards.map((c) => c.rank).sort((x, y) => x - y);
  const trips = r[0] === r[2];
  const straight = (r[1] === r[0] + 1 && r[2] === r[1] + 1) || (r[0] === 1 && r[1] === 12 && r[2] === 13);
  if (trips && flush) return { name: 'Suited trips', pays: 100 };
  if (straight && flush) return { name: 'Straight flush', pays: 40 };
  if (trips) return { name: 'Three of a kind', pays: 30 };
  if (straight) return { name: 'Straight', pays: 10 };
  if (flush) return { name: 'Flush', pays: 5 };
  return null;
}

/** Lucky Ladies: the first two make 20. Both queens of hearts, against a dealer blackjack, is the big one. */
function luckyLadies(a, b, dealerNatural) {
  if (handTotal([a, b]).total !== 20) return null;
  const queenOfHearts = (c) => c.rank === 12 && c.suit === 'hearts';
  if (queenOfHearts(a) && queenOfHearts(b)) {
    return dealerNatural ? { name: 'Queens of hearts and a dealer blackjack', pays: 1000 } : { name: 'Queens of hearts', pays: 125 };
  }
  if (a.rank === b.rank && a.suit === b.suit) return { name: 'Matched 20', pays: 19 };
  if (a.suit === b.suit) return { name: 'Suited 20', pays: 9 };
  return { name: 'Any 20', pays: 4 };
}

/** Buster: the dealer busts - paid by how many cards the dealer's hand took. */
function buster(dealer) {
  if (handTotal(dealer).total <= 21) return null;
  const n = dealer.length;
  const pays = n <= 3 ? 1 : n === 4 ? 2 : n === 5 ? 4 : n === 6 ? 15 : n === 7 ? 50 : 250;
  return { name: 'Dealer bust in ' + n + ' cards', pays: pays };
}

/**
 * Basic strategy - six decks, the dealer standing on soft 17, doubling after a split, late surrender:
 * 'hit', 'stand', 'double', 'split' or 'surrender', of what the hand may do (can: { double, split, surrender }).
 */
function basicStrategy(cards, up, can) {
  const u = valueOf(up);
  const { total, soft } = handTotal(cards);
  const pair = cards.length === 2 && cards[0].rank === cards[1].rank;
  const orDouble = (otherwise) => (can.double ? 'double' : otherwise);
  if (can.surrender && cards.length === 2 && !soft && !(pair && cards[0].rank === 8)) {
    if (total === 16 && u >= 9) return 'surrender';
    if (total === 15 && u === 10) return 'surrender';
  }
  if (pair && can.split) {
    const v = valueOf(cards[0]);
    if (v === 11 || v === 8) return 'split';
    if (v === 9 && u !== 7 && u <= 9) return 'split';
    if ((v === 7 || v === 3 || v === 2) && u <= 7) return 'split';
    if (v === 6 && u <= 6) return 'split';
    if (v === 4 && (u === 5 || u === 6)) return 'split';
  }
  if (soft) {
    if (total >= 19) return 'stand';
    if (total === 18) return u >= 3 && u <= 6 ? orDouble('stand') : u <= 8 ? 'stand' : 'hit';
    if (total === 17) return u >= 3 && u <= 6 ? orDouble('hit') : 'hit';
    if (total >= 15) return u >= 4 && u <= 6 ? orDouble('hit') : 'hit';
    if (total >= 13) return u >= 5 && u <= 6 ? orDouble('hit') : 'hit';
    return 'hit';
  }
  if (total >= 17) return 'stand';
  if (total >= 13) return u <= 6 ? 'stand' : 'hit';
  if (total === 12) return u >= 4 && u <= 6 ? 'stand' : 'hit';
  if (total === 11) return u <= 10 ? orDouble('hit') : 'hit';
  if (total === 10) return u <= 9 ? orDouble('hit') : 'hit';
  if (total === 9) return u >= 3 && u <= 6 ? orDouble('hit') : 'hit';
  return 'hit';
}

/** How each kind of player plays a hand: by the book, wild, timid, or by gut. */
function decide(style, cards, up, can) {
  const { total, soft } = handTotal(cards);
  const pair = cards.length === 2 && cards[0].rank === cards[1].rank;
  if (style === 'book') return basicStrategy(cards, up, can);
  if (style === 'wild') {
    if (pair && can.split) return 'split';
    if (can.double && ((total >= 9 && total <= 11) || (soft && total <= 18))) return 'double';
    return total < 17 ? 'hit' : 'stand';
  }
  if (style === 'timid') {
    if (pair && can.split && cards[0].rank === 1) return 'split';
    if (can.surrender && total === 16 && valueOf(up) >= 10) return 'surrender';
    return total < 12 || (soft && total < 17) ? 'hit' : 'stand';
  }
  if (pair && can.split && (cards[0].rank === 1 || cards[0].rank === 8)) return 'split';
  if (can.double && (total === 10 || total === 11)) return 'double';
  return total < 15 ? 'hit' : 'stand';
}
// #endregion

// --- the table ---------------------------------------------------------------------

const HUMAN = 2;
const PLAYERS = [
  { name: 'Mabel', style: 'book', bet: 25, sides: { pairs: 0.2 }, insure: false, tricks: ['twirl', 'tap', 'riffle'] },
  { name: 'Rocco', style: 'wild', bet: 50, sides: { pairs: 0.8, plus3: 0.8, ladies: 0.7, buster: 0.7 }, insure: true, tricks: ['riffle', 'flip', 'edgeSpin', 'cascade'] },
  { name: 'You', human: true },
  { name: 'Dot', style: 'timid', bet: 10, sides: { ladies: 0.3 }, insure: true, tricks: ['tap', 'twist'] },
  { name: 'Gus', style: 'gut', bet: 25, sides: { plus3: 0.5, buster: 0.4 }, insure: false, tricks: ['riffle', 'twirl', 'flip'] },
];
/** What each says, now and then - in a float of the theme's 'talk' style over their seat. */
const LINES = {
  Mabel: { win: ['As the book says.', 'Lovely.'], lose: ['The house edge, dear.'], bust: ['Hm. Unlucky.'], blackjack: ['There we are.'],
    double: ['Eleven. Of course I double.'], split: ['Always split eights, dear.'], side: ['Oh! Look at that.'] },
  Rocco: { win: ['Let it ride!', 'Who is hot? Rocco is hot!'], lose: ['Next hand, next hand.'], bust: ['One more card and it was perfect!', 'The cards hate me.'],
    blackjack: ['Pay the man!'], double: ['Double! Always double!'], split: ['Split them - I feel lucky.'], side: ['Told you the side bet was due!'] },
  Dot: { win: ['Oh my!', 'I never win!'], lose: ['I knew I should have stood.'], bust: ['Oh dear, oh dear.'], blackjack: ['Is that good?'],
    insure: ['Better safe, I always say.'], side: ['Goodness!'] },
  Gus: { win: ['Felt it in my bones.'], lose: ['Eh.'], bust: ['Gut was wrong.'], blackjack: ['Called it.'], double: ['Feels like a ten coming.'], side: ['Ha! Knew it.'] },
};
/** Where a stake starts: this, and everything won and lost in every game before - kept by the statistics. */
const START = 1000;
/** Your stake as the games kept have it: 1000, every hand won and lost, every buy-in, every fresh start. */
const stakeNow = () => START + (allTime.net ?? 0) + (allTime.boughtIn ?? 0) + (allTime.adjusted ?? 0);

/** Start fresh: your stake back to 1000 from the next deal - your record kept (the menu's Start Fresh). */
function startFresh() {
  record('adjust', { amount: START - stakeNow() });
}
/** The dealer's left first: the seat at the right of the screen. */
const ORDER = [4, 3, 2, 1, 0];
const SIDES = ['pairs', 'plus3', 'ladies', 'buster'];
const SPOT_NAME = { main: 'your main bet', pairs: 'Perfect Pairs', plus3: '21+3', ladies: 'Lucky Ladies', buster: 'Buster' };
/** The table's limits, from the player's options (the Options page): read at each round's bets. */
const LIMITS = {
  low: { min: 5, max: 500, side: 100, bank: 1 },
  high: { min: 25, max: 2500, side: 500, bank: 5 },
};
let MIN_BET = 5;
let MAX_BET = 500;
let MAX_SIDE = 100;
/** Who sits with you, from the options - read as a game starts. */
const COMPANY = { full: [0, 1, 3, 4], two: [1, 3], none: [] };
let seated = new Set([0, 1, 2, 3, 4]);
/** How fast the table plays: every wait and flight, times this. */
const pace = () => ({ slow: 1.6, normal: 1, fast: 0.55 })[options.speed] ?? 1;
const pause = (ms) => wait(Math.round(ms * pace()));
const flight = (ms) => ({ duration: Math.round(ms * pace()) });

function applyLimits() {
  const l = LIMITS[options.limits] ?? LIMITS.low;
  MIN_BET = l.min;
  MAX_BET = l.max;
  MAX_SIDE = l.side;
  SPOT_NAME.main = 'your main bet (' + MIN_BET + ' to ' + MAX_BET + ')';
  limitsSign.text = 'BETS ' + MIN_BET + ' TO ' + MAX_BET + '\nSIDE BETS TO ' + MAX_SIDE;
}
const RACK = [].concat(Array(10).fill(500), Array(20).fill(100), Array(30).fill(25), Array(30).fill(5), Array(20).fill(1));
const THEIR_BANK = [].concat(Array(2).fill(100), Array(8).fill(25), Array(20).fill(5));
const STALE = { stale: true };
/** The few chips a computer player plays with while waiting, beside its bank. */
const TOYS = [5, 5, 5, 5, 5, 5, 5, 5];

const hands = [hand0, hand1, hand2, hand3, hand4];
const results = [res0, res1, res2, res3, res4];
const names = [who0, who1, who2, who3, who4];
const GROUPS = { bet: [rebet, deal], play: [hit, stand, double, split, surrender], insure: [insure, noInsure] };

const cardOf = (c) => ({ rank: rank(c), suit: c.card.suit });
const cardsIn = (zone) => zone.cards.map(cardOf);
const worth = (name) => chips.get(name)?.value ?? 0;
const bankOf = (i) => 'bank' + i;
const betOf = (i, k) => (k === 0 ? 'main' + i : 'split' + i + '_' + k);
/** An amount as chips a player would hold: some big, more small. */
function chipsFor(amount) {
  const out = [];
  const take = (value, share) => {
    const n = Math.floor((amount * share) / value);
    for (let k = 0; k < n; k++) out.push(value);
    amount -= n * value;
  };
  take(500, 0.5); take(100, 0.5); take(25, 0.7); take(5, 1); take(1, 1);
  return out;
}
const spotsOf = (i) => ['main' + i, 'ins' + i, 'split' + i + '_1', 'split' + i + '_2', 'split' + i + '_3'].concat(SIDES.map((s) => s + i));

/** This deal's: a new game ends the old one's loop at its next step. */
let ticket = { live: false };
/** What the player's next press answers. */
let answer = null;
let lastBets = null;
let fidgets = [];
/** Each seat's hands this round - { zone, bet, done, split, splitAces, doubled, surrendered, natural } - or null, sitting out. */
let places = [];
let phase = 'idle';
/** Your bank when the round's bets opened: what the hand won or lost is measured from it. */
let handStart = 0;
/** Who has spoken this round: once each, at most. */
let spoke = new Set();

async function on(t, promise) {
  const value = await promise;
  if (!t.live) throw STALE;
  return value;
}

async function setup() {
  ticket.live = false;
  const t = (ticket = { live: true });
  press('quit');
  stopFidgets();
  // Your stake: where you left off, in every game before. A stake gone, a fresh one, bought in.
  await allTimeLoaded();
  if (!t.live) return;
  let stake = stakeNow();
  if (stake < 100) {
    record('buyin', { amount: START });
    stake += START;
  }
  chips.stack('rack', { at: 'rack', chips: RACK, perColumn: 22, messy: 0.2 });
  seated = new Set([HUMAN].concat(COMPANY[options.players] ?? COMPANY.full));
  applyLimits();
  const theirs = options.limits === 'high' ? THEIR_BANK.concat(THEIR_BANK, THEIR_BANK, THEIR_BANK, THEIR_BANK) : THEIR_BANK;
  PLAYERS.forEach((_, i) => {
    names[i].text = seated.has(i) ? PLAYERS[i].name : '';
    results[i].text = '';
    if (!seated.has(i)) return;
    // Each stack at its point (World Settings › Points), drawn at the point's size: yours larger, nearest you.
    // Yours sorted as a player keeps chips - a column a colour - so the top of each is one chip to drag.
    const own = i === HUMAN ? { sorted: true, perColumn: 12, messy: 0.15 } : { perColumn: 14, messy: 0.3 };
    chips.stack(bankOf(i), { at: bankOf(i), chips: i === HUMAN ? chipsFor(stake) : theirs, ...own });
    if (i !== HUMAN) chips.stack('toys' + i, { at: 'toys' + i, chips: TOYS, messy: 0.25 });
    for (const name of spotsOf(i)) chips.stack(name, { at: name, messy: 0.15 });
    names[i].color = '${CREAM}';
  });
  // Nothing moves by hand until bets open.
  chips.drag(false);
  dealerTotal.text = '';
  state.hand = 0;
  lastBets = null;
  tally();
  showButtons(null);
  void run(t);
}

async function run(t) {
  try {
    for (;;) await round(t);
  } catch (e) {
    if (e !== STALE) log('The table stopped: ' + (e && e.stack ? e.stack : e));
  }
}

// --- what the player presses ---------------------------------------------------------

/** Shows one group of buttons - bet, play or insure - and none of the others; those listed enabled (all, if none are). */
function showButtons(group, enabled) {
  for (const [name, list] of Object.entries(GROUPS)) {
    for (const b of list) {
      b.visible = name === group;
      b.enabled = name === group && (!enabled || enabled.includes(b));
    }
  }
}

/** Waits for the player: shows a group of buttons, says what to do, and answers what was pressed. */
function ask(t, group, enabled, prompt) {
  showButtons(group, enabled);
  if (prompt) say(prompt);
  return on(t, new Promise((resolve) => { answer = resolve; })).finally(() => showButtons(null));
}

/** A button's press: answers the question asked, if one is. */
function press(what) {
  const a = answer;
  answer = null;
  if (a) a(what);
}

/** Your stacks a hand may move chips between, while bets are open: your bank, your main bet and your side bets. */
const yourSpots = () => [bankOf(HUMAN), 'main' + HUMAN].concat(SIDES.map((s) => s + HUMAN));

/**
 * Chips you dragged: onto a spot, a bet - held to the table's limits, what is over going back; off a
 * spot into your bank, a bet taken back.
 */
function onChips({ to }) {
  if (phase !== 'bet') return;
  const spot = to === bankOf(HUMAN) ? null : to.slice(0, -1);
  if (spot && SPOT_NAME[spot]) {
    const most = spot === 'main' ? MAX_BET : MAX_SIDE;
    const over = worth(to) - most;
    if (over > 0) {
      say(cap(SPOT_NAME[spot]) + ' is at most ' + most + ': ' + over + ' back to your bank.');
      void chips.pay(to, bankOf(HUMAN), over).then(tally);
    } else say(cap(SPOT_NAME[spot]) + ': ' + worth(to) + '.');
  }
  tally();
}
const cap = (text) => text[0].toUpperCase() + text.slice(1);

function betAgain() {
  if (phase !== 'bet' || !lastBets) return;
  for (const [spot, amount] of Object.entries(lastBets)) {
    const want = amount - worth(spot + HUMAN);
    if (want > 0 && worth(bankOf(HUMAN)) >= want) void chips.pay(bankOf(HUMAN), spot + HUMAN, want).then(tally);
  }
}

function tally() {
  state.bank = worth(bankOf(HUMAN));
  state.inPlay = spotsOf(HUMAN).reduce((n, s) => n + worth(s), 0);
}

// --- fidgeting -------------------------------------------------------------------------

/** The computer players play with a few chips while they wait for you - each their own tricks (the Animations tab). */
function startFidgets() {
  stopFidgets();
  if (options.tricks === 'off') return;
  for (let i = 0; i < PLAYERS.length; i++) {
    if (i !== HUMAN && seated.has(i)) fidgets.push(fidget(chips.get('toys' + i), PLAYERS[i].tricks, { gap: [1400, 4600] }));
  }
}

/** A computer player says something - now and then, once a round at most. */
function talk(i, what, chance = 0.6) {
  const lines = LINES[PLAYERS[i].name]?.[what];
  if (options.talk === 'off' || !lines || spoke.has(i) || random() > chance) return;
  spoke.add(i);
  float(lines[Math.floor(random() * lines.length)], points['talk' + i], 'talk');
}
function stopFidgets() {
  for (const f of fidgets) f.stop();
  fidgets = [];
}

// --- a round ------------------------------------------------------------------------------

async function round(t) {
  state.hand++;
  phase = 'bet';
  spoke = new Set();
  places = PLAYERS.map(() => null);
  for (const r of results) r.text = '';
  dealerTotal.text = '';
  applyLimits();
  await topUp(t);
  handStart = worth(bankOf(HUMAN));
  // Bets open for everyone at once: the others bet as you do - and fidget once they have.
  let theyBet = false;
  const theirs = betsByComputers(t).then(() => { theyBet = true; startFidgets(); });
  // The table started again while they bet (Start Fresh mid-bet): their betting stops, and nothing waits on it to hear so.
  theirs.catch((e) => { if (e !== STALE) log('The table stopped: ' + (e && e.stack ? e.stack : e)); });
  // Your chips are yours to move while bets are open: bank to spot and back, set down by hand, never thrown.
  chips.drag(yourSpots(), { throw: false });
  await ask(t, 'bet', null, 'Bets open - drag chips from your bank onto the big circle, and onto side bets if you like. Then Deal.');
  chips.drag(false);
  if (!theyBet) say('Waiting for the table to finish betting…');
  await on(t, theirs);
  stopFidgets();
  phase = 'deal';
  await on(t, tidyBets());
  if (worth('main' + HUMAN)) lastBets = Object.fromEntries(['main'].concat(SIDES).map((s) => [s, worth(s + HUMAN)]).filter((x) => x[1] > 0));
  const playing = PLAYERS.map((_, i) => i).filter((i) => worth('main' + i) >= MIN_BET);
  if (!playing.length) { say('Nobody has bet. Place a bet and Deal.'); phase = 'idle'; return; }
  for (const i of playing) places[i] = { hands: [{ zone: hands[i][0], bet: betOf(i, 0), done: false }] };
  if (shoe.size < 80) await newShoe(t);

  // Two each, the dealer's left first; the dealer's second face down.
  for (let r = 0; r < 2; r++) {
    for (const i of ORDER) if (places[i]) await on(t, move(shoe.top, hands[i][0], flight(200)));
    await on(t, move(shoe.top, dealer, flight(200)));
    if (r === 0) await on(t, flip(dealer.top, true));
  }
  for (const i of playing) showHands(i);
  showDealer();
  const up = cardOf(dealer.cards[0]);

  // The side bets on the deal: Perfect Pairs and 21+3.
  await on(t, Promise.all(playing.map((i) => {
    const [a, b] = cardsIn(hands[i][0]);
    return Promise.all([side(i, 'pairs', perfectPairs(a, b)), side(i, 'plus3', twentyOnePlus3(a, b, up))]);
  })));

  // An ace showing: insurance - even money, to a blackjack.
  if (up.rank === 1) await insurance(t, playing);
  // The dealer peeks under an ace or a ten.
  const dealerNatural = isNatural(cardsIn(dealer));
  if (valueOf(up) >= 10 && dealerNatural) {
    await on(t, flip(dealer.cards[1], true));
    showDealer();
    say('Dealer blackjack.');
    banner('Dealer blackjack', 'notice');
    await on(t, Promise.all(playing.map((i) => {
      const [a, b] = cardsIn(hands[i][0]);
      const h = places[i].hands[0];
      h.done = true;
      h.outcome = isNatural(cardsIn(h.zone)) ? 'Push' : 'Lose';
      return Promise.all([
        worth('ins' + i) ? pay('ins' + i, worth('ins' + i) * 2) : null,
        side(i, 'ladies', luckyLadies(a, b, true)),
        side(i, 'buster', null),
        h.outcome === 'Lose' ? toHouse(h.bet) : null,
      ]);
    })));
    for (const i of playing) showHands(i);
    await endRound(t, playing);
    return;
  }
  if (valueOf(up) >= 10 || up.rank === 1) say('No dealer blackjack.');
  await on(t, Promise.all(playing.map((i) => (worth('ins' + i) ? toHouse('ins' + i) : null))));
  await on(t, Promise.all(playing.map((i) => {
    const [a, b] = cardsIn(hands[i][0]);
    return side(i, 'ladies', luckyLadies(a, b, false));
  })));

  // Blackjacks are paid at once, 3 to 2.
  await on(t, Promise.all(playing.map((i) => {
    const h = places[i].hands[0];
    if (!isNatural(cardsIn(h.zone))) return null;
    h.done = true;
    h.natural = true;
    h.outcome = 'Blackjack';
    if (i === HUMAN) { banner('Blackjack!', 'callout'); record('blackjack', {}); } else talk(i, 'blackjack', 0.9);
    return pay(h.bet, Math.floor(worth(h.bet) * 1.5));
  })));
  for (const i of playing) showHands(i);

  // Each seat plays, the dealer's left first; a split hand is played when its turn comes.
  for (const i of ORDER) {
    if (!places[i]) continue;
    for (let k = 0; k < places[i].hands.length; k++) await playHand(t, i, k, up);
    names[i].color = '${CREAM}';
  }

  // The dealer: the hole card, then to 17 - if anyone is still in it, or has bet the dealer busts.
  await on(t, flip(dealer.cards[1], true));
  showDealer();
  const anyone = playing.some((i) => places[i].hands.some((h) => !h.outcome) || worth('buster' + i));
  while (anyone && handTotal(cardsIn(dealer)).total < 17) {
    await on(t, pause(320));
    await on(t, move(shoe.top, dealer, flight(220)));
    await on(t, flip(dealer.top, true));
    showDealer();
  }
  await settle(t, playing);
  await endRound(t, playing);
}

/** The computer players' bets: their own amounts, and the side bets they cannot resist. */
async function betsByComputers(t) {
  for (const i of ORDER) {
    const p = PLAYERS[i];
    if (p.human || !seated.has(i)) continue;
    const bank = worth(bankOf(i));
    if (bank < MIN_BET) continue;
    // A moment to think, each - betting alongside you, not before you.
    await on(t, pause(300 + random() * 700));
    const swing = p.style === 'wild' ? [1, 1, 2, 3][Math.floor(random() * 4)] : random() < 0.2 ? 2 : 1;
    const main = Math.min(MAX_BET, Math.max(MIN_BET, Math.floor(Math.min(p.bet * swing, bank) / 5) * 5));
    await on(t, chips.pay(bankOf(i), 'main' + i, main));
    for (const s of SIDES) {
      const amount = p.style === 'wild' ? [5, 10, 25][Math.floor(random() * 3)] : 5;
      if (random() < (p.sides[s] ?? 0) && worth(bankOf(i)) >= amount) await on(t, chips.pay(bankOf(i), s + i, amount));
    }
    await on(t, pause(120));
  }
}

/** Bets that cannot stand go back: under the minimum (with their side bets), side bets with no main bet, over the most. */
function tidyBets() {
  const back = [];
  for (let i = 0; i < PLAYERS.length; i++) {
    const main = worth('main' + i);
    if (main && main < MIN_BET) back.push(chips.move('main' + i, bankOf(i)));
    for (const s of SIDES) if (worth(s + i) && main < MIN_BET) back.push(chips.move(s + i, bankOf(i)));
    if (main > MAX_BET) back.push(chips.pay('main' + i, bankOf(i), main - MAX_BET));
    for (const s of SIDES) if (worth(s + i) > MAX_SIDE) back.push(chips.pay(s + i, bankOf(i), worth(s + i) - MAX_SIDE));
  }
  if (worth('main' + HUMAN) && worth('main' + HUMAN) < MIN_BET) say('The least main bet is ' + MIN_BET + '.');
  return Promise.all(back).then(tally);
}

/** What the house takes goes into its rack - set in squarely, as a dealer racks chips: a tall column never topples. */
function toHouse(name) {
  return chips.move(name, 'rack', undefined, { settle: false });
}

/** The house's rack never runs dry: filled up when a payout would empty it. */
function pay(to, amount) {
  if (amount <= 0) return Promise.resolve();
  if (worth('rack') < amount + 500) chips.add('rack', { value: Math.ceil((amount + 2000) / 500) * 500 });
  return chips.pay('rack', to, amount);
}

/** A side bet settled: paid where it lies, or swept into the rack. */
function side(i, spot, won) {
  const name = spot + i;
  const amount = worth(name);
  if (!amount) return Promise.resolve();
  const at = points[name];
  if (!won) return toHouse(name);
  float('+' + amount * won.pays, at, 'gain');
  if (i === HUMAN) {
    say(won.name + ' - ' + SPOT_NAME[spot] + ' pays ' + won.pays + ' to 1.');
    record('side', { bet: spot, won: amount * won.pays, pays: won.pays });
  } else talk(i, 'side', 0.9);
  return pay(name, amount * won.pays);
}

async function insurance(t, playing) {
  for (const i of ORDER) {
    if (!places[i] || i === HUMAN) continue;
    const half = Math.floor(worth('main' + i) / 2);
    if (PLAYERS[i].insure && half && worth(bankOf(i)) >= half) {
      await on(t, chips.pay(bankOf(i), 'ins' + i, half));
      talk(i, 'insure', 0.8);
    }
  }
  if (!places[HUMAN]) return;
  const half = Math.floor(worth('main' + HUMAN) / 2);
  const even = isNatural(cardsIn(hands[HUMAN][0]));
  if (!half || worth(bankOf(HUMAN)) < half) return;
  insure.text = even ? 'Even money' : 'Insure ' + half;
  startFidgets();
  const yes = (await ask(t, 'insure', null, even ? 'The dealer shows an ace. Even money on your blackjack?' : 'The dealer shows an ace. Insurance, for ' + half + '? It pays 2 to 1.')) === 'insure';
  stopFidgets();
  if (yes) await on(t, chips.pay(bankOf(HUMAN), 'ins' + HUMAN, half));
  tally();
}

/** One hand of one seat, to its end: the player's, or the computer's way. */
async function playHand(t, i, k, up) {
  const place = places[i];
  const h = place.hands[k];
  names[i].color = '${GOLD}';
  // A hand split off gets its second card when its turn comes.
  if (h.zone.size < 2) { await on(t, move(shoe.top, h.zone, flight(200))); showHands(i); }
  if (h.done || h.splitAces) { h.done = true; return; }
  for (;;) {
    const cards = cardsIn(h.zone);
    const total = handTotal(cards).total;
    if (total >= 21) break;
    const two = cards.length === 2;
    const more = worth(bankOf(i)) >= worth(h.bet);
    const can = {
      double: two && more,
      split: two && cards[0].rank === cards[1].rank && more && place.hands.length < 4 && !(h.split && cards[0].rank === 1),
      surrender: two && place.hands.length === 1,
    };
    let choice;
    if (i === HUMAN) {
      const enabled = [hit, stand];
      if (can.double) enabled.push(double);
      if (can.split) enabled.push(split);
      if (can.surrender) enabled.push(surrender);
      startFidgets();
      const hint = options.hints === 'on' ? ' The book says: ' + basicStrategy(cards, up, can) + '.' : '';
      choice = await ask(t, 'play', enabled, (place.hands.length > 1 ? 'Hand ' + (k + 1) + ': ' : '') + total + ' against the dealer\'s ' + (up.rank === 1 ? 'ace' : valueOf(up)) + '.' + hint);
      stopFidgets();
    } else {
      await on(t, pause(420 + random() * 520));
      choice = decide(PLAYERS[i].style, cards, up, can);
      if (choice === 'double' || choice === 'split') talk(i, choice, 0.5);
    }
    if (choice === 'stand') break;
    if (choice === 'hit') { await on(t, move(shoe.top, h.zone, flight(220))); showHands(i); continue; }
    if (choice === 'double') {
      await on(t, chips.pay(bankOf(i), h.bet, worth(h.bet)));
      h.doubled = true;
      await on(t, move(shoe.top, h.zone, flight(220)));
      showHands(i);
      tally();
      break;
    }
    if (choice === 'surrender') { h.surrendered = true; break; }
    if (choice === 'split') {
      const n = place.hands.length;
      const aces = cards[0].rank === 1;
      const made = { zone: hands[i][n], bet: betOf(i, n), done: false, split: true, splitAces: aces };
      await on(t, chips.pay(bankOf(i), made.bet, worth(h.bet)));
      await on(t, move(h.zone.top, made.zone, flight(220)));
      h.split = true;
      h.splitAces = aces;
      place.hands.push(made);
      await on(t, move(shoe.top, h.zone, flight(220)));
      showHands(i);
      tally();
      if (aces) break;
    }
  }
  h.done = true;
  showHands(i);
  const final = handTotal(cardsIn(h.zone)).total;
  if (final > 21 || h.surrendered) await takeHand(t, i, h, final);
}

/** A bust or a surrender is settled on the spot, as at a casino: the bet swept to the rack (half of it, given up), the cards to the tray. */
async function takeHand(t, i, h, total) {
  h.outcome = h.surrendered ? 'Surrender' : 'Bust';
  h.total = total;
  showHands(i);
  if (i === HUMAN) banner(h.outcome, 'notice');
  else if (!h.surrendered) talk(i, 'bust', 0.6);
  await on(t, pause(h.surrendered ? 320 : 560));
  const bet = worth(h.bet);
  await on(t, Promise.all([
    h.surrendered ? chips.pay(h.bet, 'rack', Math.floor(bet / 2), { settle: false }).then(() => worth(h.bet) && chips.move(h.bet, bankOf(i))) : toHouse(h.bet),
    move([...h.zone.cards], tray, flight(260)),
  ]));
  tally();
}

/** Every hand against the dealer's. */
async function settle(t, playing) {
  const d = handTotal(cardsIn(dealer)).total;
  const busted = d > 21;
  await on(t, Promise.all(playing.map((i) => {
    const moves = [side(i, 'buster', buster(cardsIn(dealer)))];
    for (const h of places[i].hands) {
      // Blackjacks were paid, busts and surrenders taken, as they happened.
      if (h.outcome) continue;
      const total = handTotal(cardsIn(h.zone)).total;
      const bet = worth(h.bet);
      if (busted || total > d) { h.outcome = 'Win'; moves.push(pay(h.bet, bet)); }
      else if (total === d) h.outcome = 'Push';
      else { h.outcome = 'Lose'; moves.push(toHouse(h.bet)); }
    }
    return Promise.all(moves);
  })));
  for (const i of playing) {
    showHands(i);
    if (i === HUMAN) continue;
    const outcomes = places[i].hands.map((h) => h.outcome);
    talk(i, outcomes.includes('Win') ? 'win' : outcomes.includes('Lose') ? 'lose' : '', 0.45);
  }
  const mine = places[HUMAN];
  if (mine) {
    const outcomes = mine.hands.map((h) => h.outcome);
    if (outcomes.includes('Win') || outcomes.includes('Blackjack')) { banner(busted ? 'Dealer busts - you win!' : 'You win!', 'callout'); burst(points['main' + HUMAN], 'coins'); }
    else if (outcomes.every((o) => o === 'Push')) banner('Push', 'notice');
    // A hand that went bust or was given up had its banner then.
    else if (!outcomes.every((o) => o === 'Bust' || o === 'Surrender')) banner(outcomes.length > 1 ? outcomes.join(' · ') : outcomes[0], 'notice');
  }
}

/** The round over: winnings and bets home to their banks, the cards to the tray. */
async function endRound(t, playing) {
  await on(t, pause(1300));
  await on(t, Promise.all(PLAYERS.map((_, i) => Promise.all(spotsOf(i).filter((s) => worth(s)).map((s) => chips.move(s, bankOf(i)))))));
  const cards = [].concat(...hands.map((zs) => zs.flatMap((z) => z.cards)), dealer.cards);
  await on(t, move(cards, tray, flight(260)));
  // The dealer racks the house's chips: made up in the fewest, every one back in its column.
  chips.colorUp('rack');
  chips.squareUp('rack');
  // The hand, kept: what it won or lost - the statistics' net, your stake next time.
  if (places[HUMAN]) {
    const net = worth(bankOf(HUMAN)) - handStart;
    record('hand', { net: net, result: net > 0 ? 'win' : net < 0 ? 'lose' : 'push', hands: places[HUMAN].hands.length });
  }
  tally();
  phase = 'idle';
}

/** A computer player out of chips buys in again; so do you, at nothing. */
async function topUp(t) {
  for (let i = 0; i < PLAYERS.length; i++) {
    if (!seated.has(i) || worth(bankOf(i)) >= MIN_BET) continue;
    chips.add(bankOf(i), { chips: [].concat(Array(2).fill(100), Array(8).fill(25), Array(20).fill(5)) });
    if (i === HUMAN) record('buyin', { amount: 500 });
    results[i].text = i === HUMAN ? 'You buy in again: 500' : PLAYERS[i].name + ' buys in again';
    await on(t, pause(600));
  }
  tally();
}

/** A fresh shoe: the used cards leave the table, six new packs are shuffled in. */
async function newShoe(t) {
  say('A fresh shoe…');
  await on(t, destroy([...tray.cards, ...shoe.cards]));
  shoe.put(shuffle([...red.fresh(), ...blue.fresh()]));
}

/** An option changed on the Options page: felt at once where it can be, else from the next hand or game. */
function onOption({ name }) {
  if (name === 'limits') { if (phase === 'bet' || phase === 'idle') applyLimits(); say('The new limits are on from the next hand.'); }
  if (name === 'players') say('Who sits with you changes from the next game: Menu › New Game.');
  if (name === 'tricks') { if (options.tricks === 'off') stopFidgets(); }
}

// --- what the table says --------------------------------------------------------------------

function handText(h) {
  const cards = cardsIn(h.zone);
  // Taken already: the cards in the tray, the outcome still shown.
  if (!cards.length) return h.outcome ? h.outcome + (h.outcome === 'Bust' ? ' ' + h.total : '') : '';
  const { total, soft } = handTotal(cards);
  if (h.outcome) return h.outcome === 'Blackjack' ? 'Blackjack!' : h.outcome + (h.outcome === 'Surrender' ? '' : ' ' + total);
  if (h.natural || isNatural(cards) && !h.split) return 'Blackjack';
  if (total > 21) return 'Bust ' + total;
  return (soft && total < 21 ? 'soft ' : '') + total + (h.doubled ? ' ×2' : '');
}

function showHands(i) {
  const place = places[i];
  results[i].text = place ? place.hands.map(handText).filter(Boolean).join('  ·  ') : '';
}

function showDealer() {
  const up = dealer.cards.filter((c) => c.card.faceUp).map(cardOf);
  dealerTotal.text = up.length ? 'Dealer · ' + handTotal(up).total : '';
}
`;

/** The felt's words and shapes, as a casino prints them: the rules on arcs round the dealer, the insurance band, the limits sign, each seat's spots and the side bets' pays. */
function marks(geo: Geo): LabelDoc[] {
  const { hub, ring: RING } = geo;
  const mark = (o: Partial<LabelDoc> & Pick<LabelDoc, 'x' | 'y'>): LabelDoc => ({ ...newLabel(o.kind ?? 'text', o.x, o.y), ...o });
  const ring = (at: Point, size: number, color = FAINT, stroke = 1.5, extra: Partial<LabelDoc> = {}) =>
    mark({ kind: 'shape', shape: 'ellipse', x: at.x, y: at.y, width: size, height: size, stroke, color, opacity: 0.85, ...extra });
  // A circle round the dealer, so far out: most of it is off the felt, the rest an arc.
  const arcLine = (r: number, color: string, stroke: number) =>
    mark({ kind: 'shape', shape: 'ellipse', x: hub.x, y: hub.y, width: r * 2, height: r * 2, stroke, color, opacity: 0.7 });
  // Words round an arc about the dealer: a negative arc bends them up at the ends.
  const curved = (r: number, text: string, size: number, color: string, extra: Partial<LabelDoc> = {}) =>
    mark({ x: hub.x, y: hub.y + r, text, size, arc: -r, spacing: 0.12, color, ...extra });
  // A side bet's pays, printed in a corner of the felt - or, with no room for them, left off.
  const pays = (n: number, title: string, lines: string[]) => {
    const at = geo.pays[n];
    const off = geo.paysShown ? {} : { opacity: 0 };
    return [
      mark({ x: at.x, y: at.y, text: title, size: 14, bold: true, spacing: 0.14, color: GOLD, ...off }),
      mark({ x: at.x, y: at.y + 14 + lines.length * 7.5, text: lines.join('\n'), size: 10, spacing: 0.08, color: CREAM, ...off }),
    ];
  };
  const L = geo.limits;
  const ls = geo.limitsScale;
  const out: LabelDoc[] = [
    // The dealer's rack and its cards.
    mark({ kind: 'shape', shape: 'rect', x: geo.rack.x, y: geo.rack.y - 8, width: geo.rackBox.width, height: geo.rackBox.height, radius: 10, stroke: 1.5, color: FAINT, opacity: 0.6 }),
    mark({ name: 'dealerTotal', x: geo.dealerTotal.x, y: geo.dealerTotal.y, text: '', size: 15, bold: true, color: CREAM }),
    mark({ x: geo.tray.x, y: geo.tray.y + 68, text: 'DISCARDS', size: 9, spacing: 0.2, color: FAINT }),
    mark({ x: geo.shoe.x, y: geo.shoe.y + 68, text: 'SHOE', size: 9, spacing: 0.2, color: FAINT }),
    // The rules, round the dealer: the pay, the insurance band, the dealer's rule.
    curved(RING.pays, 'BLACKJACK PAYS 3 TO 2', 22, GOLD, { bold: true, spacing: 0.14 }),
    arcLine(RING.insIn, GOLD, 1.5),
    arcLine(RING.insOut, GOLD, 1.5),
    curved(RING.ins, 'INSURANCE PAYS 2 TO 1', 14, GOLD, { bold: true, spacing: 0.2 }),
    curved(RING.rule, 'DEALER MUST DRAW TO 16 AND STAND ON ALL 17s', 11, CREAM, { spacing: 0.14 }),
    // The table's limits, on a sign - the script writes them, from the options.
    mark({ kind: 'shape', shape: 'rect', x: L.x, y: L.y, width: Math.round(190 * ls), height: Math.round(76 * ls), radius: 8, stroke: 1.5, color: GOLD, opacity: 0.7 }),
    mark({ x: L.x, y: Math.round(L.y - 24 * ls), text: 'TABLE LIMITS', size: Math.round(10 * ls), spacing: 0.25, color: GOLD, bold: true }),
    mark({ name: 'limitsSign', x: L.x, y: Math.round(L.y + 8 * ls), text: 'BETS 5 TO 500\nSIDE BETS TO 100', size: Math.round(12 * ls), bold: true, color: CREAM }),
    // The side bets' pays, in the corners.
    ...pays(0, 'PERFECT PAIRS', ['PERFECT PAIR 25 TO 1', 'COLOURED PAIR 12 TO 1', 'MIXED PAIR 6 TO 1']),
    ...pays(1, '21 + 3', ['SUITED TRIPS 100 TO 1', 'STRAIGHT FLUSH 40 TO 1', 'THREE OF A KIND 30 TO 1', 'STRAIGHT 10 TO 1', 'FLUSH 5 TO 1']),
    ...pays(2, 'LUCKY LADIES', ['QUEENS OF HEARTS AND', 'DEALER BLACKJACK 1000 TO 1', 'QUEENS OF HEARTS 125 TO 1', 'MATCHED 20 19 · SUITED 20 9', 'ANY 20 4 TO 1']),
    ...pays(3, 'BUSTER', ['DEALER BUSTS IN 8+ CARDS 250', '7 CARDS 50 · 6 CARDS 15', '5 CARDS 4 · 4 CARDS 2', '3 CARDS 1 TO 1']),
  ];
  seatsAt(geo).forEach((s, i) => {
    const you = i === 2;
    // Each spot's name printed in its circle, as on a casino's felt: the chips cover it.
    const k = s.near;
    out.push(ring(s.main, Math.round(72 * k), you ? GOLD : FAINT, 2));
    out.push(mark({ x: s.main.x, y: s.main.y, text: 'BET', size: Math.round(13 * k), spacing: 0.25, color: FAINT, bold: true }));
    for (const sd of SIDES) {
      out.push(ring(s[sd], Math.round(50 * k), you ? CREAM : FAINT, 1.5));
      out.push(mark({ x: s[sd].x, y: s[sd].y, text: SIDE_CAPTION[sd], size: Math.round(9 * k), spacing: 0.06, color: FAINT, bold: true }));
    }
    out.push(mark({ name: `res${i}`, x: s.result.x, y: s.result.y, text: '', size: 13, bold: true, color: CREAM }));
    out.push(mark({ name: `who${i}`, x: s.name.x, y: s.name.y, text: '', size: 14, bold: true, color: CREAM, font: 'display' }));
  });
  return out;
}

function zones(geo: Geo): ZoneDoc[] {
  const zone = (o: Partial<ZoneDoc> & Pick<ZoneDoc, 'id' | 'kind' | 'x' | 'y'>): ZoneDoc => ({ ...newZone(EMPTY_SCENE, o.kind, o.x, o.y), ...o });
  return [
    zone({ id: 'shoe', kind: 'pile', x: geo.shoe.x, y: geo.shoe.y, facing: 'down', drag: 'none', outline: true }),
    zone({ id: 'tray', kind: 'pile', x: geo.tray.x, y: geo.tray.y, facing: 'down', drag: 'none', outline: true }),
    zone({ id: 'dealer', kind: 'pile', x: geo.dealer.x, y: geo.dealer.y, facing: 'keep', drag: 'none', fan: 'right', step: 28, outline: false }),
    // Your hand drawn larger, nearest you: its cards, its fan, its split hands' rows.
    ...seatsAt(geo).map((s, i) => zone({
      id: `hand${i}`, kind: 'pile', x: s.hand.x, y: s.hand.y, repeat: 4, gapX: 0, gapY: Math.round(30 * s.near),
      facing: 'up', drag: 'none', fan: 'right', step: Math.round(20 * s.near), scale: s.near, outline: false, mirrors: false,
    })),
  ];
}

/**
 * The upright layout: the same zones, marks and points as the wide table,
 * where the upright geometry puts them - only what differs kept.
 */
function tallLayout(wide: { zones: ZoneDoc[]; labels: LabelDoc[]; points: PointDoc[] }, hud: WidgetDoc[]): LayoutDoc {
  const geo = tallGeo();
  const diff = <T extends object>(base: T, tall: T, keys: readonly string[]) => {
    const out: Record<string, unknown> = {};
    for (const k of keys) {
      const a = (base as Record<string, unknown>)[k];
      const b = (tall as Record<string, unknown>)[k];
      if (a !== b) out[k] = b;
    }
    return out;
  };
  const zonesTall = zones(geo);
  const labelsTall = marks(geo);
  const pointsTall = pointsAt(geo);
  const layout: LayoutDoc = {
    id: newId('ly'), name: 'Tall', maxAspect: 0.85, board: geo.board, zones: {}, labels: {}, widgets: {}, points: {},
  };
  wide.zones.forEach((z, i) => { const d = diff(z, zonesTall[i], ZONE_PLACE); if (Object.keys(d).length) layout.zones[z.id] = d; });
  wide.labels.forEach((l, i) => {
    const t = labelsTall[i];
    const d = diff(l, t, LABEL_PLACE);
    if (t.opacity === 0) d['hidden'] = true;
    if (Object.keys(d).length) layout.labels[l.id] = d;
  });
  wide.points.forEach((p, i) => { const d = diff(p, pointsTall[i], POINT_PLACE); if (Object.keys(d).length) layout.points[p.name] = d; });
  // The screen: the numbers in one row across the top, small, the Menu beside them.
  for (const w of hud) {
    if (w.kind === 'stat') layout.widgets[w.id] = { dock: 'top', style: 'statSmall' };
    else if (w.dock === 'top-right') layout.widgets[w.id] = { dock: 'top' };
  }
  return layout;
}

function screen(menu: string): WidgetDoc[] {
  const w = (o: Partial<WidgetDoc> & Pick<WidgetDoc, 'name' | 'kind' | 'dock'>): WidgetDoc => ({
    id: newId('w'), text: '', value: '', style: o.kind === 'stat' ? 'stat' : o.kind === 'button' ? 'primary' : 'body', accent: '', option: '',
    stats: [], columns: 'both', onRise: '', onFall: '', action: '', script: '', ...o,
  });
  const button = (name: string, text: string, call: string, style = 'primary', dock: WidgetDoc['dock'] = 'bottom') =>
    // Hidden at the start: the table shows each group of them when it asks.
    w({ name, kind: 'button', style, dock, text, hidden: true, script: `function onPress() {\n  ${call};\n}\n` });
  return [
    w({ name: 'bankStat', kind: 'stat', dock: 'top-left', text: 'Bank', value: '{state.bank ?? 0}', accent: '#7fd18b', onRise: 'gain', onFall: 'loss' }),
    w({ name: 'betStat', kind: 'stat', dock: 'top-left', text: 'Bet', value: '{state.inPlay ?? 0}', accent: '#ffd166' }),
    w({ name: 'handStat', kind: 'stat', dock: 'top-right', text: 'Hand', value: '{state.hand ?? 0}', accent: '#e9dcb4' }),
    w({ name: 'shoeStat', kind: 'stat', dock: 'top-right', text: 'Shoe', value: '{shoe.size}', accent: '#9cc7ff' }),
    w({ name: 'menuButton', kind: 'button', style: 'compact', dock: 'top-right', text: 'Menu', action: `show:${menu}` }),
    // Bets are chips dragged by hand: Rebet puts last hand's back, Deal closes betting.
    button('rebet', 'Rebet', 'betAgain()', 'secondary'), button('deal', 'Deal', "press('deal')"),
    button('hit', 'Hit', "press('hit')"), button('stand', 'Stand', "press('stand')"), button('double', 'Double', "press('double')", 'secondary'),
    button('split', 'Split', "press('split')", 'secondary'), button('surrender', 'Surrender', "press('surrender')", 'secondary'),
    button('insure', 'Insure', "press('insure')"), button('noInsure', 'No thanks', "press('no')", 'secondary'),
  ];
}

function paytablesPage(): PageDoc {
  const w = (o: Partial<WidgetDoc> & Pick<WidgetDoc, 'name' | 'kind' | 'dock'>): WidgetDoc => ({
    id: newId('w'), text: '', value: '', style: 'body', accent: '', option: '', stats: [], columns: 'both', onRise: '', onFall: '', action: '', script: '', ...o,
  });
  return {
    id: newId('g'), name: 'paytables', backdrop: 'dim', color: '#0d2b20', links: [], script: '',
    widgets: [
      w({ name: 'title', kind: 'text', style: 'title', dock: 'center', text: 'Paytables' }),
      w({ name: 'main', kind: 'text', dock: 'center', text: 'Blackjack 3 to 2 · a win 1 to 1 · insurance 2 to 1 · surrender returns half. Main bet 5 to 500, side bets up to 100.' }),
      w({ name: 'pairs', kind: 'text', dock: 'center', text: 'Perfect Pairs - perfect pair 25 · coloured pair 12 · mixed pair 6.' }),
      w({ name: 'plus3', kind: 'text', dock: 'center', text: '21+3 - suited trips 100 · straight flush 40 · three of a kind 30 · straight 10 · flush 5.' }),
      w({ name: 'ladies', kind: 'text', dock: 'center', text: 'Lucky Ladies - queens of hearts with a dealer blackjack 1000 · queens of hearts 125 · matched 20 19 · suited 20 9 · any 20 4.' }),
      w({ name: 'buster', kind: 'text', dock: 'center', text: 'Buster - the dealer busts in 3 cards 1 · 4: 2 · 5: 4 · 6: 15 · 7: 50 · 8 or more: 250.' }),
      w({ name: 'back', kind: 'button', style: 'primary', dock: 'center', text: 'Back to the table', action: 'close' }),
    ],
  };
}

/** Your record, over what the script records: every hand, blackjack, side bet won and buy-in. */
function blackjackStats(): StatDoc[] {
  const stat = (name: string, title: string, event: string, measure: StatDoc['measure'], field = '', where = { field: '', value: '' }): StatDoc =>
    ({ id: newId('st'), name, title, event, measure, field, where });
  return [
    stat('hands', 'Hands played', 'record:hand', 'count'),
    stat('handsWon', 'Hands won', 'record:hand', 'count', '', { field: 'result', value: 'win' }),
    stat('handsLost', 'Hands lost', 'record:hand', 'count', '', { field: 'result', value: 'lose' }),
    stat('blackjacks', 'Blackjacks', 'record:blackjack', 'count'),
    stat('biggestWin', 'Biggest win', 'record:hand', 'max', 'net'),
    stat('sideWins', 'Side bets won', 'record:side', 'count'),
    stat('sidePaid', 'Won on side bets', 'record:side', 'sum', 'won'),
    stat('net', 'Won and lost', 'record:hand', 'sum', 'net'),
    stat('boughtIn', 'Bought in', 'record:buyin', 'sum', 'amount'),
    stat('adjusted', 'Started fresh', 'record:adjust', 'sum', 'amount'),
  ];
}

function recordsPage(stats: StatDoc[]): PageDoc {
  const w = (o: Partial<WidgetDoc> & Pick<WidgetDoc, 'name' | 'kind' | 'dock'>): WidgetDoc => ({
    id: newId('w'), text: '', value: '', style: 'body', accent: '', option: '', stats: [], columns: 'both', onRise: '', onFall: '', action: '', script: '', ...o,
  });
  return {
    id: newId('g'), name: 'records', backdrop: 'dim', color: '#0d2b20', links: [], script: '',
    widgets: [
      w({ name: 'title', kind: 'text', style: 'title', dock: 'center', text: 'Your record' }),
      w({ name: 'stake', kind: 'text', dock: 'center', text: 'Your stake carries over: you start each game with 1000 and everything you have won and lost before.' }),
      w({ name: 'table', kind: 'statboard', dock: 'center', text: 'This game, and every game', columns: 'both', stats: stats.map((x) => x.id) }),
      w({ name: 'back', kind: 'button', style: 'primary', dock: 'center', text: 'Back to the table', action: 'close' }),
    ],
  };
}

/** The player's options, kept on their device: the table's limits, who sits with you, the pace, and the table's manners. */
function blackjackOptions(): OptionDoc[] {
  const option = (name: string, title: string, initial: string, choices: [string, string][]): OptionDoc =>
    ({ id: newId('o'), name, title, initial, choices: choices.map(([value, t]) => ({ value, title: t })) });
  return [
    option('limits', 'Table', 'low', [['low', 'Low stakes · 5 to 500'], ['high', 'High rollers · 25 to 2500']]),
    option('players', 'Players', 'full', [['full', 'Four at the table'], ['two', 'Two at the table'], ['none', 'Just you and the dealer']]),
    option('speed', 'Pace', 'normal', [['slow', 'Unhurried'], ['normal', 'Casino'], ['fast', 'Quick']]),
    option('hints', 'Hints', 'off', [['off', 'None'], ['on', 'Basic strategy says']]),
    option('talk', 'Table talk', 'on', [['on', 'Chatty'], ['off', 'Quiet']]),
    option('tricks', 'Chip tricks', 'on', [['on', 'Fidgeting'], ['off', 'Still']]),
  ];
}

/** The game's pages: a main menu it opens on, the rules, the options, the menu in play, and starting fresh. */
function menus(tableId: string, paytables: PageDoc, records: PageDoc, options: OptionDoc[]) {
  const w = (o: Partial<WidgetDoc> & Pick<WidgetDoc, 'name' | 'kind' | 'dock'>): WidgetDoc => ({
    id: newId('w'), text: '', value: '', style: o.kind === 'button' || o.kind === 'choice' ? 'secondary' : 'body', accent: '', option: '', stats: [], columns: 'both',
    onRise: '', onFall: '', action: '', script: '', ...o,
  });
  const page = (name: string, backdrop: PageDoc['backdrop'], widgets: WidgetDoc[]): PageDoc =>
    ({ id: newId('g'), name, backdrop, color: '#0f2e1c', links: [], script: '', widgets });
  const rules = page('rules', 'solid', [
    w({ name: 'title', kind: 'text', style: 'title', dock: 'center', text: 'How to play' }),
    w({ name: 'aim', kind: 'text', dock: 'center', text: 'Beat the dealer: finish nearer 21 than the dealer does, without going over. Cards count their number, faces 10, an ace 1 or 11. An ace and a ten-card first is blackjack, paid 3 to 2.' }),
    w({ name: 'bet', kind: 'text', dock: 'center', text: 'Bet before the deal, while the table bets too: drag chips from your bank onto your spots - one chip off the top of a column, or more by picking up lower down - and back off them to take a bet back. Rebet puts last hand\'s bets down again; Deal closes betting. The big circle is your main bet; the four small ones are side bets, their pays printed in the corners of the felt. Insurance is offered when the dealer shows an ace: it goes on the band round the dealer.' }),
    w({ name: 'play', kind: 'text', dock: 'center', text: 'Hit for a card, Stand to keep what you have. Double your bet for one card more; Split a pair into two hands, a bet on each; Surrender a first two for half your bet back. The dealer shows an ace: Insurance, for half your bet, pays 2 to 1 on a dealer blackjack.' }),
    w({ name: 'dealer', kind: 'text', dock: 'center', text: 'The dealer draws to 16 and stands on every 17. Your stake carries over from game to game.' }),
    w({ name: 'back', kind: 'button', style: 'primary', dock: 'center', text: 'Back', action: 'close' }),
  ]);
  const settings = page('settings', 'solid', [
    w({ name: 'title', kind: 'text', style: 'title', dock: 'center', text: 'Options' }),
    ...options.map((o) => w({ name: o.name, kind: 'choice', dock: 'center', text: o.title, option: o.id })),
    w({ name: 'note', kind: 'text', style: 'note', dock: 'center', text: 'New limits start with the next hand; who sits with you, with the next game.' }),
    w({ name: 'back', kind: 'button', style: 'primary', dock: 'center', text: 'Done', action: 'close' }),
  ]);
  const mainMenu = page('mainMenu', 'solid', [
    w({ name: 'title', kind: 'text', style: 'title', dock: 'center', text: 'BLACKJACK' }),
    w({ name: 'tagline', kind: 'text', style: 'note', dock: 'center', text: 'Four players, a six-pack shoe, and every side bet there is.' }),
    w({ name: 'play', kind: 'button', style: 'primary', dock: 'center', text: 'Play', action: `scene:${tableId}` }),
    w({ name: 'rulesButton', kind: 'button', dock: 'center', text: 'How to Play', action: `show:${rules.id}` }),
    w({ name: 'paytablesButton', kind: 'button', dock: 'center', text: 'Paytables', action: `show:${paytables.id}` }),
    w({ name: 'optionsButton', kind: 'button', dock: 'center', text: 'Options', action: `show:${settings.id}` }),
    w({ name: 'recordsButton', kind: 'button', dock: 'center', text: 'Your Record', action: `show:${records.id}` }),
    w({ name: 'stake', kind: 'text', style: 'note', dock: 'center', text: 'Your stake: {stakeNow()} · {allTime.hands ?? 0} hands played' }),
    w({ name: 'credit', kind: 'text', style: 'note', dock: 'bottom', text: 'Made in felt studio' }),
  ]);
  const fresh = page('fresh', 'dim', [
    w({ name: 'title', kind: 'text', style: 'title', dock: 'center', text: 'Start fresh?' }),
    w({ name: 'what', kind: 'text', dock: 'center', text: 'Your stake goes back to 1000 and the shoe is dealt anew. Your record is kept.' }),
    w({ name: 'yes', kind: 'button', style: 'primary', dock: 'center', text: 'Start Fresh', action: `scene:${tableId}`,
      script: 'function onPress() {\n  startFresh();\n}\n' }),
    w({ name: 'no', kind: 'button', dock: 'center', text: 'Keep Playing', action: 'close' }),
  ]);
  const paused = page('paused', 'dim', [
    w({ name: 'title', kind: 'text', style: 'title', dock: 'center', text: 'Menu' }),
    w({ name: 'stake', kind: 'text', style: 'note', dock: 'center', text: 'In your bank: {state.bank ?? 0} · on the table: {state.inPlay ?? 0}' }),
    w({ name: 'resume', kind: 'button', style: 'primary', dock: 'center', text: 'Back to the Table', action: 'close' }),
    w({ name: 'optionsButton', kind: 'button', dock: 'center', text: 'Options', action: `show:${settings.id}` }),
    w({ name: 'rulesButton', kind: 'button', dock: 'center', text: 'How to Play', action: `show:${rules.id}` }),
    w({ name: 'paytablesButton', kind: 'button', dock: 'center', text: 'Paytables', action: `show:${paytables.id}` }),
    w({ name: 'recordsButton', kind: 'button', dock: 'center', text: 'Your Record', action: `show:${records.id}` }),
    w({ name: 'again', kind: 'button', dock: 'center', text: 'New Game', action: `scene:${tableId}` }),
    w({ name: 'freshButton', kind: 'button', dock: 'center', text: 'Start Fresh…', action: `show:${fresh.id}` }),
    w({ name: 'quit', kind: 'button', dock: 'center', text: 'Main Menu', action: `show:${mainMenu.id}` }),
  ]);
  return { mainMenu, rules, settings, paused, fresh };
}

const WIDE = wideGeo();

/** The Blackjack example: a whole table of players, and every bet there is. */
export function blackjack(): ProjectDoc {
  const now = Date.now();
  const tableId = newId('s');
  const paytables = paytablesPage();
  const stats = blackjackStats();
  const records = recordsPage(stats.filter((x) => x.name !== 'adjusted'));
  const options = blackjackOptions();
  const pages = menus(tableId, paytables, records, options);
  const scene: SceneDoc = {
    id: tableId,
    name: 'Table',
    board: { width: W, height: H, background: '#14532d' },
    zones: zones(WIDE),
    labels: marks(WIDE),
    points: pointsAt(WIDE),
    layouts: [],
    buttons: [],
    hud: screen(pages.paused.id),
    hudLayout: 'around',
    wonPage: '',
    firstSeat: '', phases: [],
    viewer: 'turn',
    links: [],
    mirror: { option: '', value: '' },
    seats: [],
    decks: [
      { ...newDeck(), id: 'red', packs: 3, startsIn: 'shoe', back: '#8b1e2d', theme: 'casino' },
      { ...newDeck(), id: 'blue', packs: 3, startsIn: 'shoe', back: '#1e3f8b', theme: 'casino' },
    ],
    tutorials: [],
    script: SCRIPT,
  };
  // The same table upright, for a phone held up: World Settings › Layouts.
  scene.layouts.push(tallLayout(scene, scene.hud));
  const chips = newChips();
  const size = { diameter: chips.diameter, thickness: chips.diameter * chips.thickness };
  const animations: ClipDoc[] = ['twirl', 'tap', 'flip', 'cascade', 'twist', 'edgeSpin', 'riffle']
    .map((id) => clipFromPreset(CLIP_PRESETS.find((p) => p.id === id)!, newId('an'), size));
  const build = { ...newBuild('Blackjack'), undoKeys: false };
  // What the players say: a speech bubble, floated over their seat.
  const theme = feltTheme();
  const gain = theme.styles.find((x) => x.id === 'gain')!;
  // The numbers small, in a row across a phone's screen (the Tall layout's).
  const stat = theme.styles.find((x) => x.id === 'stat')!;
  theme.styles.push({ ...stat, id: 'statSmall', name: 'Stat Small', size: 15, padX: 7, padY: 2 });
  theme.styles.push({ ...gain, id: 'talk', name: 'Talk', font: 'body', weight: 600, size: 24, color: '#1c1c1f', fill: '#f6f1e3', radius: 16,
    padX: 16, padY: 8, shadow: true, effect: { ...gain.effect, duration: 2600, rise: 26 } });
  return {
    format: PROJECT_FORMAT, id: newId('p'), name: 'Blackjack', created: now, updated: now, start: scene.id, scenes: [scene],
    pages: [pages.mainMenu, pages.rules, paytables, pages.settings, records, pages.paused, pages.fresh], startPage: pages.mainMenu.id,
    flow: {}, build, theme, options, stats, chips, animations,
    particles: [particleFrom(PARTICLE_PRESETS.find((p) => p.name === 'coins')!, [], newId('fx'))],
  };
}

/** The rules region of the script, alone: for tests. */
export const BLACKJACK_RULES = SCRIPT.slice(SCRIPT.indexOf('// #region rules'), SCRIPT.indexOf('// #endregion'));
