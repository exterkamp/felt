import type { CardData, SceneDoc } from './project.js';

// A scene's tutorials: the rules shown, a step at a time, on a deal chosen to
// show them. Each step lights what it is about (the rest of the table dark),
// says it, and goes on when the player has read it - or done what it asks: a
// move from here to there, a tap, a computer's turn watched. A step's script
// runs as it begins - the scene's names and helpers in scope - for what is
// shown, not played: a card moved for the player, a turn passed.
//
// The deal is a seed, so the same cards come out every time, and then an
// arrangement: these cards in these places, after the scene's setup() has
// dealt. Cards are written as a person writes them - `K♠`, `10H`, `qd` - and
// a facing after one, `+` up and `-` down; without one, a card takes the
// facing of the place it goes to.

/** What a step waits for before it goes on. */
export type StepUntil = 'next' | 'move' | 'tap' | 'press' | 'turn' | 'wait';

export const STEP_UNTIL: Record<StepUntil, string> = {
  next: 'Next is pressed',
  move: 'the player makes a move',
  tap: 'the player taps',
  press: 'a button is pressed',
  turn: 'the computers have played',
  wait: 'a time has passed',
};

/** What a step lights: a zone (one copy of it, or all), a card wherever it is, or a button on the felt. */
export interface SpotDoc {
  /** A zone's id; '' when it is a card or a button that is lit. */
  zone: string;
  /** Which copy of a repeated zone, from 0; -1 every copy. */
  index: number;
  /** A card - `K♠` - lit wherever it is; '' for the zone. */
  card: string;
  /** A button on the felt, by its name. */
  button: string;
}

export interface StepDoc {
  id: string;
  title: string;
  text: string;
  /** What to do now, in the caption's accent: "Drag the 7♥ onto the 8♠". */
  hint: string;
  /** What is lit. None: the whole table dark, the words in the middle. */
  spots: SpotDoc[];
  shape: 'circle' | 'rect';
  until: StepUntil;
  /** move: where from ('' anywhere), and which copy (-1 any). */
  from: string;
  fromIndex: number;
  /** move: where to; tap: what is tapped ('' anything); press: the button's name ('' any). Which copy (-1 any). */
  to: string;
  toIndex: number;
  /** move: the card it must carry first - `7♥` - or '' any. */
  card: string;
  /** wait: how long, ms. */
  ms: number;
  /** Run as the step begins, awaited: the scene's names, its helpers and the script API in scope. */
  script: string;
}

/** A zone's copy's cards, set after the deal: bottom first. */
export interface ArrangeDoc {
  zone: string;
  /** Which copy, from 0. */
  index: number;
  /** `3♣- K♠- 7♥`: bottom first. */
  cards: string;
}

export interface TutorialDoc {
  id: string;
  /** What scripts and buttons call it by. */
  name: string;
  /** What a player sees it called: "How to play". */
  title: string;
  /** The deal's seed: the same cards, the same places, every time. */
  seed: number;
  /** Cards put where they are wanted, once the deal is done. */
  arrange: ArrangeDoc[];
  steps: StepDoc[];
}

export function newStep(id: string): StepDoc {
  return { id, title: '', text: '', hint: '', spots: [], shape: 'circle', until: 'next', from: '', fromIndex: -1, to: '', toIndex: -1, card: '', ms: 1000, script: '' };
}

export function newTutorial(id: string, name = 'howToPlay'): TutorialDoc {
  return { id, name, title: 'How to play', seed: 1, arrange: [], steps: [] };
}

// #region Cards as a person writes them
const SUIT_OF: Record<string, string> = {
  s: 'spades', '♠': 'spades', h: 'hearts', '♥': 'hearts', d: 'diamonds', '♦': 'diamonds', c: 'clubs', '♣': 'clubs',
};
export const SUIT_GLYPH: Record<string, string> = { spades: '♠', hearts: '♥', diamonds: '♦', clubs: '♣' };
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

export interface CardSpec { rank: string; suit: string; faceUp?: boolean; text: string }

/** One card, `K♠`, `10h-`, `qd+`; or why it is not one. */
export function parseCard(text: string): CardSpec | string {
  // Any card at all, a deck's own included, as its rank and suit: Joker|red, C|stars, Wild| for no suit.
  const any = /^([^|\s+]+)\|([^|\s+-]*)([+-]?)$/.exec(text.trim());
  if (any) return { rank: any[1], suit: any[2], faceUp: any[3] === '+' ? true : any[3] === '-' ? false : undefined, text: text.trim() };
  const m = /^(10|[2-9]|[ajqkt])([shdc♠♥♦♣])([+-]?)$/i.exec(text.trim().replace('️', ''));
  if (!m) return `"${text}" is not a card - write it as a rank and a suit: K♠, 10H, qd - or any card as rank|suit: Joker|red.`;
  const rank = m[1].toUpperCase() === 'T' ? '10' : m[1].toUpperCase();
  if (!RANKS.includes(rank)) return `"${text}": no rank ${m[1]}.`;
  return { rank, suit: SUIT_OF[m[2].toLowerCase()], faceUp: m[3] === '+' ? true : m[3] === '-' ? false : undefined, text: text.trim() };
}

/** A list of cards, by spaces or commas. */
export function parseCards(text: string): { cards: CardSpec[]; problems: string[] } {
  const cards: CardSpec[] = [];
  const problems: string[] = [];
  for (const word of text.split(/[\s,]+/).filter(Boolean)) {
    const c = parseCard(word);
    if (typeof c === 'string') problems.push(c); else cards.push(c);
  }
  return { cards, problems };
}

/** A card as it is written: K♠, with its facing if asked. */
const STANDARD_RANK = /^(10|[2-9AJQK])$/;

export function cardText(card: { rank: string; suit: string; faceUp?: boolean }, facing = false): string {
  const face = SUIT_GLYPH[card.suit] && STANDARD_RANK.test(card.rank) ? `${card.rank}${SUIT_GLYPH[card.suit]}` : `${card.rank}|${card.suit}`;
  return `${face}${facing && card.faceUp !== undefined ? (card.faceUp ? '+' : '-') : ''}`;
}

/** Whether a card is the one written. */
export const isCard = (card: { rank: string; suit: string }, spec: CardSpec) => card.rank === spec.rank && card.suit === spec.suit;
// #endregion

// #region The arrangement: cards put in their places after the deal
/** A table as the arrangement sees it: each zone copy's cards, bottom first, by the table's zone id. */
export type Layout = Record<string, { id: string; suit: string; rank: string; faceUp: boolean }[]>;

/** The table's zone id of a zone's copy: the zone's own for one, `column-2` for a repeated one's third. */
export const copyId = (zone: string, index: number, repeat: number) => (repeat > 1 ? `${zone}-${index}` : zone);

/**
 * The layout once the arrangement is made: each card asked for is swapped
 * into its place with whatever card is there (that one goes where it was),
 * keeping each place's facing unless the card says one; past a zone's last
 * card, it is moved on top. Everything not named stays where it is - so the
 * count in every zone stays what the deal made it, but for zones made longer.
 */
export function arrange(layout: Layout, wanted: readonly { zone: string; cards: readonly CardSpec[] }[]): { layout: Layout; problems: string[] } {
  const whole = exactly(layout, wanted);
  if (whole) return { layout: whole, problems: [] };
  const out: Layout = Object.fromEntries(Object.entries(layout).map(([k, v]) => [k, v.map((c) => ({ ...c }))]));
  const problems: string[] = [];
  /** Cards already put: not taken from their place again. */
  const placed = new Set<string>();
  const find = (spec: CardSpec) => {
    for (const [zone, list] of Object.entries(out)) {
      const at = list.findIndex((c) => !placed.has(c.id) && isCard(c, spec));
      if (at >= 0) return { zone, at };
    }
    return undefined;
  };
  for (const { zone, cards } of wanted) {
    const list = out[zone];
    if (!list) { problems.push(`There is no zone ${zone} to arrange.`); continue; }
    cards.forEach((spec, i) => {
      const where = find(spec);
      if (!where) { problems.push(`${zone}: there is no ${cardText(spec)} to put there${placed.size ? ' - is it named twice?' : ''}.`); return; }
      const card = out[where.zone][where.at];
      if (i < list.length) {
        if (!(where.zone === zone && where.at === i)) {
          const there = list[i];
          // Swapped: each takes the other's place - and the place's facing.
          const facingThere = there.faceUp;
          out[where.zone][where.at] = { ...there, faceUp: card.faceUp };
          list[i] = { ...card, faceUp: facingThere };
        }
      } else {
        // Past the end: taken from where it is, put on top.
        out[where.zone].splice(where.at, 1);
        list.push({ ...card, faceUp: true });
      }
      const now = list[Math.min(i, list.length - 1)];
      if (spec.faceUp !== undefined) now.faceUp = spec.faceUp;
      placed.add(now.id);
    });
  }
  return { layout: out, problems };
}
/**
 * A whole table, named card by card - every card on it, once (as a table
 * taken from a game in play is): exactly that, each zone named holding just
 * its cards, and every other zone none. Undefined when it is not whole.
 */
function exactly(layout: Layout, wanted: readonly { zone: string; cards: readonly CardSpec[] }[]): Layout | undefined {
  const all = Object.values(layout).flat();
  if (wanted.reduce((n, w) => n + w.cards.length, 0) !== all.length) return undefined;
  if (wanted.some((w) => !layout[w.zone])) return undefined;
  const left = [...all];
  const out: Layout = Object.fromEntries(Object.keys(layout).map((k) => [k, []]));
  for (const { zone, cards } of wanted) {
    for (const spec of cards) {
      const at = left.findIndex((c) => isCard(c, spec));
      if (at < 0) return undefined;
      const [card] = left.splice(at, 1);
      out[zone].push({ ...card, faceUp: spec.faceUp ?? card.faceUp });
    }
  }
  return out;
}
// #endregion

/** Every reference in a scene's tutorials to something not there, and every card that is not one. */
export function tutorialProblems(scene: Pick<SceneDoc, 'name' | 'zones' | 'tutorials' | 'buttons'>): string[] {
  const out: string[] = [];
  const zones = new Map(scene.zones.map((z) => [z.id, z]));
  const names = new Set<string>();
  const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
  for (const t of scene.tutorials) {
    const where = `The scene "${scene.name}", its tutorial "${t.name}"`;
    if (!IDENT.test(t.name)) out.push(`${where}: its name must be a name, letters and digits.`);
    if (names.has(t.name)) out.push(`The scene "${scene.name}" has two tutorials named "${t.name}".`);
    names.add(t.name);
    const zoneRef = (what: string, id: string, index: number) => {
      if (!id) return;
      const z = zones.get(id);
      if (!z) out.push(`${what} names a zone that is not there: ${id}.`);
      else if (index >= z.repeat) out.push(`${what}: ${id} has ${z.repeat} cop${z.repeat === 1 ? 'y' : 'ies'}, not a copy ${index + 1}.`);
    };
    for (const a of t.arrange) {
      zoneRef(`${where}, its deal`, a.zone, a.index);
      for (const p of parseCards(a.cards).problems) out.push(`${where}, its deal: ${p}`);
    }
    t.steps.forEach((s, i) => {
      const at = `${where}, step ${i + 1}`;
      for (const spot of s.spots) {
        zoneRef(at, spot.zone, spot.index);
        if (spot.card) { const c = parseCard(spot.card); if (typeof c === 'string') out.push(`${at}: ${c}`); }
        if (spot.button && !scene.buttons.some((b) => b.name === spot.button)) out.push(`${at}: it lights a button that is not there: ${spot.button}.`);
        if (!spot.zone && !spot.card && !spot.button) out.push(`${at}: a spot lights nothing - give it a zone, a card or a button.`);
      }
      zoneRef(at, s.from, s.fromIndex);
      if (s.until === 'press') {
        if (s.to && !scene.buttons.some((b) => b.name === s.to)) out.push(`${at}: it waits for a button that is not there: ${s.to}.`);
      } else zoneRef(at, s.to, s.toIndex);
      if (s.card) { const c = parseCard(s.card); if (typeof c === 'string') out.push(`${at}: ${c}`); }
      if (s.until === 'move' && !s.to) out.push(`${at}: it waits for a move, and says not where to.`);
    });
  }
  return out;
}

/** A tutorial from anything: every field put right. */
export function readTutorial(raw: Record<string, unknown>, fallbackId: string): TutorialDoc {
  const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') as Record<string, unknown>[] : []);
  const until = (v: unknown): StepUntil => (typeof v === 'string' && v in STEP_UNTIL ? v as StepUntil : 'next');
  return {
    id: str(raw['id'], fallbackId), name: str(raw['name'], 'howToPlay'), title: str(raw['title'], 'How to play'),
    seed: Math.floor(num(raw['seed'], 1)),
    arrange: list(raw['arrange']).map((a) => ({ zone: str(a['zone'], ''), index: Math.max(0, Math.floor(num(a['index'], 0))), cards: str(a['cards'], '') })),
    steps: list(raw['steps']).map((s, i) => ({
      id: str(s['id'], `${fallbackId}-${i}`), title: str(s['title'], ''), text: str(s['text'], ''), hint: str(s['hint'], ''),
      spots: list(s['spots']).map((p) => ({ zone: str(p['zone'], ''), index: Math.floor(num(p['index'], -1)), card: str(p['card'], ''), button: str(p['button'], '') })),
      shape: s['shape'] === 'rect' ? 'rect' : 'circle', until: until(s['until']),
      from: str(s['from'], ''), fromIndex: Math.floor(num(s['fromIndex'], -1)), to: str(s['to'], ''), toIndex: Math.floor(num(s['toIndex'], -1)),
      card: str(s['card'], ''), ms: Math.max(0, num(s['ms'], 1000)), script: str(s['script'], ''),
    })),
  };
}

/** The cards of a layout, as the runtime makes them, for a test or a preview. */
export type LayoutCard = Pick<CardData, 'id' | 'suit' | 'rank' | 'faceUp'>;
