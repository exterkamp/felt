import type { DeckDoc } from './project.js';

// What a deck holds, card by card, and how each card looks.
//
// A deck starts as a grid - its ranks by its suits, the four and the thirteen
// or fewer - and every pack is the grid again. On top of that, all of it
// declared on the deck:
//   - suits and ranks of the deck's own: a fifth suit, a knight between the
//     jack and queen, a 0 - each with what it counts as (a suit's colour, a
//     rank's value);
//   - extra cards outside the grid: jokers, a wild, a bonus card;
//   - how many of each card a pack holds: 0 for a card taken out, 2 for one
//     doubled - a pinochle deck, a deck missing its 2♦;
//   - how any card is drawn, when not as a standard card: the engine's joker,
//     a picture, words across it.
//
// A card is named by its face, `suit|rank` - the key the engine's faceArt
// takes - and the four suits and their ranks by what a person writes: `Q♠`.

/** What a suit counts as when a rule asks its colour; 'none' is neither red nor black. */
export type SuitColorDoc = 'red' | 'black' | 'none';

/** A suit of the deck's own. */
export interface SuitDoc {
  /** What scripts compare: `card.suit === 'stars'`. */
  id: string;
  /** Its glyph: a character, drawn in the suit's ink - ★, ✿, ⚑. */
  symbol: string;
  /** Or a picture (a data: URL) - a shape, inked like the four. Wins over the symbol. */
  image: string;
  color: SuitColorDoc;
  /** What it is printed in, `#rrggbb`; '' the deck's red or black (gold for 'none'). */
  ink: string;
}

/** A rank of the deck's own. */
export interface RankDoc {
  /** What the corner says and scripts compare: `C`, `0`, `11`. */
  id: string;
  /** What rank() answers for it: the jack is 11, the queen 12. */
  value: number;
}

/** A card outside the grid: a joker, a wild. One a pack, unless counts says otherwise. */
export interface ExtraDoc {
  rank: string;
  /** Any word, or one of the deck's suits; '' for none. */
  suit: string;
  color: SuitColorDoc;
  /** What rank() answers for it. */
  value: number;
}

/** How a card is drawn, when not as a standard card. */
export interface FaceDoc {
  /** 'joker': the engine's joker; 'picture': an image; 'words': words across it; 'standard': pips, as any card. */
  kind: 'standard' | 'joker' | 'picture' | 'words';
  /** A picture (data: URL): the whole face, or under the words. */
  image: string;
  fit: 'cover' | 'contain' | 'art';
  /** Words across the middle: WILD. A line break for two lines. `{rank}` is the card's own rank. */
  title: string;
  /** What the words are set in: 'display' (Cinzel, a serif), 'sans' (Archivo), 'body' (Jost). */
  font: 'display' | 'sans' | 'body';
  /** How heavy they are. */
  weight: 'regular' | 'bold' | 'heavy';
  /** How big: their height as a fraction of the card's width; as big as fits, at most. */
  size: number;
  /** What the corners say instead of the rank; '' as usual. Write `-` for none. */
  index: string;
  /** Its ink, `#rrggbb`; '' the suit's. */
  ink: string;
}

export const STANDARD_SUITS = ['spades', 'hearts', 'diamonds', 'clubs'];
export const STANDARD_RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const SUIT_GLYPHS: Record<string, string> = { spades: '♠', hearts: '♥', diamonds: '♦', clubs: '♣' };
const STANDARD_COLORS: Record<string, SuitColorDoc> = { spades: 'black', hearts: 'red', diamonds: 'red', clubs: 'black' };

/** The engine's key for a face. */
export const faceKey = (suit: string, rank: string) => `${suit}|${rank}`;

export function newFace(kind: FaceDoc['kind'] = 'picture'): FaceDoc {
  return { kind, image: '', fit: kind === 'words' ? 'art' : 'cover', title: kind === 'words' ? 'WILD' : '', font: 'display', weight: 'bold', size: 0.3, index: '', ink: '' };
}

/** The two jokers a pack comes with: a red and a black, drawn as the engine's. */
export function jokerExtras(): { extras: ExtraDoc[]; faces: Record<string, FaceDoc> } {
  return {
    extras: [
      { rank: 'Joker', suit: 'red', color: 'red', value: 0 },
      { rank: 'Joker', suit: 'black', color: 'black', value: 0 },
    ],
    faces: { [faceKey('red', 'Joker')]: newFace('joker'), [faceKey('black', 'Joker')]: newFace('joker') },
  };
}

/** A suit as the deck has it: the four, its own, and its extras' - each with a colour and a glyph. */
export interface SuitInfo { id: string; color: SuitColorDoc; glyph: string; standard: boolean; ink: string; image: string }

/** Every suit the deck's cards can have, in deck order: the four it holds, its own, then its extras'. */
export function deckSuits(deck: Pick<DeckDoc, 'suits' | 'customSuits' | 'extras'>): SuitInfo[] {
  const out: SuitInfo[] = [];
  const seen = new Set<string>();
  const add = (s: SuitInfo) => { if (!seen.has(s.id)) { seen.add(s.id); out.push(s); } };
  for (const id of STANDARD_SUITS) {
    if (deck.suits.includes(id)) add({ id, color: STANDARD_COLORS[id], glyph: SUIT_GLYPHS[id], standard: true, ink: '', image: '' });
  }
  for (const s of deck.customSuits) {
    add({ id: s.id, color: s.color, glyph: s.symbol || s.id.slice(0, 1).toUpperCase(), standard: false, ink: s.ink, image: s.image });
  }
  for (const x of deck.extras) {
    if (!x.suit || seen.has(x.suit)) continue;
    const std = STANDARD_COLORS[x.suit];
    add({ id: x.suit, color: std ?? x.color, glyph: SUIT_GLYPHS[x.suit] ?? '', standard: !!std, ink: '', image: '' });
  }
  return out;
}

/** The colour a suit counts as in this deck; undefined for a suit it has never heard of. */
export function suitColor(deck: Pick<DeckDoc, 'suits' | 'customSuits' | 'extras'>, suit: string): SuitColorDoc | undefined {
  if (STANDARD_COLORS[suit]) return STANDARD_COLORS[suit];
  return deck.customSuits.find((s) => s.id === suit)?.color ?? deck.extras.find((x) => x.suit === suit)?.color;
}

/** What rank() answers for a rank in this deck: A 1 to K 13, its own ranks theirs. */
export function rankValueIn(deck: Pick<DeckDoc, 'customRanks'>, rank: string): number {
  const own = deck.customRanks.find((r) => r.id === rank);
  if (own) return own.value;
  const i = STANDARD_RANKS.indexOf(rank);
  return i >= 0 ? i + 1 : 0;
}

/** The grid's ranks, in order: the standard ones it holds, by value with its own among them. */
export function gridRanks(deck: Pick<DeckDoc, 'ranks' | 'customRanks'>): string[] {
  const std = STANDARD_RANKS.filter((r) => deck.ranks.includes(r)).map((id, k) => ({ id, value: STANDARD_RANKS.indexOf(id) + 1, k }));
  const own = deck.customRanks.filter((r) => deck.ranks.includes(r.id)).map((r, k) => ({ id: r.id, value: r.value, k: 100 + k }));
  return [...std, ...own].sort((a, b) => a.value - b.value || a.k - b.k).map((r) => r.id);
}

/** The grid's suits, in order: the four it holds, then its own it holds. */
export function gridSuits(deck: Pick<DeckDoc, 'suits' | 'customSuits'>): string[] {
  return [...STANDARD_SUITS.filter((s) => deck.suits.includes(s)), ...deck.customSuits.filter((s) => deck.suits.includes(s.id)).map((s) => s.id)];
}

/** One kind of card in a deck, and how many of it a pack holds. */
export interface FaceInfo {
  suit: string;
  rank: string;
  key: string;
  /** Copies a pack. */
  count: number;
  /** Outside the grid. */
  extra: boolean;
  color: SuitColorDoc | undefined;
  value: number;
}

/** Every kind of card the deck could hold - the grid, then its extras - with how many of each a pack holds (0 for taken out). */
export function deckFaces(deck: DeckDoc): FaceInfo[] {
  const out: FaceInfo[] = [];
  const count = (key: string) => {
    const n = deck.counts[key];
    return typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.min(MAX_COPIES, Math.round(n))) : 1;
  };
  for (const suit of gridSuits(deck)) {
    for (const rank of gridRanks(deck)) {
      const key = faceKey(suit, rank);
      out.push({ suit, rank, key, count: count(key), extra: false, color: suitColor(deck, suit), value: rankValueIn(deck, rank) });
    }
  }
  const seen = new Set(out.map((f) => f.key));
  for (const x of deck.extras) {
    const key = faceKey(x.suit, x.rank);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ suit: x.suit, rank: x.rank, key, count: count(key), extra: true, color: suitColor(deck, x.suit) ?? x.color, value: x.value });
  }
  return out;
}

export const MAX_COPIES = 12;

/** How a person writes a card of this deck: `Q♠`, `Joker (red)`, `C★`. */
export function faceLabel(deck: Pick<DeckDoc, 'suits' | 'customSuits' | 'extras'> | undefined, suit: string, rank: string): string {
  if (SUIT_GLYPHS[suit]) return `${rank}${SUIT_GLYPHS[suit]}`;
  const own = deck?.customSuits.find((s) => s.id === suit);
  if (own?.symbol) return `${rank}${own.symbol}`;
  return suit ? `${rank} (${suit})` : rank;
}

/** A card's data, as the runtime makes it: which deck it is from, what it counts as. */
export interface DeckCard {
  suit: string;
  rank: string;
  id: string;
  faceUp: boolean;
  deck: string;
  /** What rank() answers: A 1 to K 13, or the deck's own. */
  value: number;
  /** What colour it counts as: 'red', 'black', or 'none'. */
  color: SuitColorDoc;
}

/**
 * The deck's cards, in order, face down: each pack the grid then its extras,
 * every card as many times as its count. Ids say which: `blue/spades-A`, a
 * second pack's `blue/spades-A~2`, a doubled card's second copy
 * `blue/spades-A*2`, an extra with no suit `blue/Joker`.
 */
export function deckCards(deck: DeckDoc): DeckCard[] {
  const faces = deckFaces(deck);
  const out: DeckCard[] = [];
  for (let pack = 1; pack <= deck.packs; pack++) {
    for (const f of faces) {
      for (let copy = 1; copy <= f.count; copy++) {
        const base = f.suit ? `${f.suit}-${f.rank}` : f.rank;
        out.push({
          suit: f.suit, rank: f.rank, faceUp: false, deck: deck.id, value: f.value, color: f.color ?? 'none',
          id: `${deck.id}/${base}${pack > 1 ? `~${pack}` : ''}${copy > 1 ? `*${copy}` : ''}`,
        });
      }
    }
  }
  return out;
}

/** What is wrong with a deck's own suits, ranks and extras, said plainly. Soft: the deck still deals. */
export function deckProblems(deck: DeckDoc): string[] {
  const out: string[] = [];
  const at = `Deck ${deck.id}`;
  const suitIds = new Set<string>();
  for (const s of deck.customSuits) {
    if (!/^[a-z][a-zA-Z0-9]*$/.test(s.id)) out.push(`${at}: the suit "${s.id}" needs a name of letters and digits, starting lower case - stars, crowns.`);
    else if (STANDARD_SUITS.includes(s.id) || suitIds.has(s.id)) out.push(`${at}: there are two suits called ${s.id}.`);
    suitIds.add(s.id);
  }
  const rankIds = new Set<string>();
  for (const r of deck.customRanks) {
    if (!r.id.trim() || /[|/~*\s]/.test(r.id)) out.push(`${at}: the rank "${r.id}" needs a name with no spaces or | / ~ *.`);
    else if (STANDARD_RANKS.includes(r.id) || rankIds.has(r.id)) out.push(`${at}: there are two ranks called ${r.id}.`);
    rankIds.add(r.id);
  }
  const extraKeys = new Set<string>();
  const grid = new Set(gridSuits(deck).flatMap((s) => gridRanks(deck).map((r) => faceKey(s, r))));
  for (const x of deck.extras) {
    const key = faceKey(x.suit, x.rank);
    if (!x.rank.trim() || /[|/~*\s]/.test(x.rank)) out.push(`${at}: an extra card's rank "${x.rank}" needs a name with no spaces or | / ~ *.`);
    else if (/[|/~*\s]/.test(x.suit)) out.push(`${at}: the extra ${x.rank}'s suit "${x.suit}" can't have spaces or | / ~ *.`);
    else if (grid.has(key)) out.push(`${at}: the extra ${faceLabel(deck, x.suit, x.rank)} is a card the deck has already - give it 2 copies instead.`);
    else if (extraKeys.has(key)) out.push(`${at}: the extra ${faceLabel(deck, x.suit, x.rank)} is there twice - give it 2 copies instead.`);
    extraKeys.add(key);
  }
  if (!deckCards(deck).length) out.push(`${at} has no cards: give it a rank and a suit, or an extra card.`);
  return out;
}

const COLORS: readonly SuitColorDoc[] = ['red', 'black', 'none'];
const FACE_KINDS: readonly FaceDoc['kind'][] = ['standard', 'joker', 'picture', 'words'];
const FITS: readonly FaceDoc['fit'][] = ['cover', 'contain', 'art'];
const FONTS: readonly FaceDoc['font'][] = ['display', 'sans', 'body'];
const WEIGHTS: readonly FaceDoc['weight'][] = ['regular', 'bold', 'heavy'];
const rec = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});
const arr = (v: unknown) => (Array.isArray(v) ? v : []).map(rec);
const s = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
const n = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const pick = <T extends string>(v: unknown, all: readonly T[], d: T): T => (all.includes(v as T) ? v as T : d);
const hex = (v: unknown) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : '');
const image = (v: unknown) => (typeof v === 'string' && /^data:image\//.test(v) ? v : '');

export function readFace(raw: unknown): FaceDoc {
  const o = rec(raw);
  return {
    kind: pick(o['kind'], FACE_KINDS, 'picture'), image: image(o['image']), fit: pick(o['fit'], FITS, 'cover'),
    title: s(o['title']).slice(0, 40), font: pick(o['font'], FONTS, 'display'), weight: pick(o['weight'], WEIGHTS, 'bold'),
    size: Math.max(0.05, Math.min(1.2, n(o['size'], 0.3))), index: s(o['index']).slice(0, 8), ink: hex(o['ink']),
  };
}

/** A deck's own suits, ranks, extras, counts and faces, as read from a saved project: whatever is malformed is dropped. */
export function readDeckContents(o: Record<string, unknown>): Pick<DeckDoc, 'customSuits' | 'customRanks' | 'extras' | 'counts' | 'faces'> {
  const counts: Record<string, number> = {};
  for (const [k, v] of Object.entries(rec(o['counts']))) {
    if (typeof v === 'number' && Number.isFinite(v) && k.includes('|')) counts[k] = Math.max(0, Math.min(MAX_COPIES, Math.round(v)));
  }
  const faces: Record<string, FaceDoc> = {};
  for (const [k, v] of Object.entries(rec(o['faces']))) if (k.includes('|')) faces[k] = readFace(v);
  return {
    customSuits: arr(o['customSuits']).map((x) => ({
      id: s(x['id']), symbol: s(x['symbol']).slice(0, 4), image: image(x['image']), color: pick(x['color'], COLORS, 'none'), ink: hex(x['ink']),
    })).filter((x) => x.id),
    customRanks: arr(o['customRanks']).map((x) => ({ id: s(x['id']), value: n(x['value'], 0) })).filter((x) => x.id),
    extras: arr(o['extras']).map((x) => ({ rank: s(x['rank']), suit: s(x['suit']), color: pick(x['color'], COLORS, 'none'), value: n(x['value'], 0) })).filter((x) => x.rank),
    counts,
    faces,
  };
}
