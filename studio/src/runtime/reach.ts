import { parse } from 'acorn';
import { fullAncestor } from 'acorn-walk';
import { RANKS, SUITS } from '@exterkamp/felt';
import { type CompiledScene, type RuleFn, compileScene, describeProblem, ruleBody } from '../project/compile.js';
import {
  ALL_RANKS, ALL_SUITS, type CardData, type PageDoc, type SceneDoc, type ZoneDoc, instanceIds, sceneNames, sceneObjects,
} from '../project/project.js';
import { cardHelpers } from './helpers.js';

// Where a zone's cards can ever go, worked out while the game is still
// being made, not played: for every zone a player can pick up from and every
// zone they could let go on, never, possible (and which cards, when), or
// can't say (and why).
//
// A drop rule is code, but its inputs are few, and each one is a finite
// list: the cards come from the declared decks; the zone dropped on holds
// some top card or none; the turn is one of the seats, the phase one of the
// declared phases; and `state` holds what the scripts put in it. So the
// question can be settled by asking the real rules every combination, as
// long as those lists are known. Two passes:
//
// 1. **Reading the code** (acorn): every script, for the values each
//    `state.key` is ever given (`state.suit = card.suit` is one of the suits,
//    `state.choosing = true` true), and each pair of rules - the source's
//    canTake, the target's accepts, and every helper of the script they
//    call - for what they read: which state keys, and how (only as true or
//    false, or compared with a rank or a suit, needs no more than that), the
//    phase, `index`, and anything no list covers (random(), Math.random,
//    Date, the clock).
// 2. **Asking the rules** (the scene compiled as it is, its rules called on
//    zones made up for each combination - the top card, the cards picked
//    up, whose turn, the phase, the state). The made-up zones and the API
//    note whatever else a rule touches - a card below the top, how many
//    cards a zone holds, a zone that is neither end, a statistic - and that
//    turns "never" into "can't say".
//
// Possible means some combination the rules let through: a real card from
// a real zone, in a state each of whose values the scripts can give it (not
// proven to occur together). Never is exact unless a reason says otherwise.

export type Verdict = 'never' | 'possible' | 'unknown';

/** Why: what the rules or the code say, and where. */
export interface ReachReason {
  text: string;
  /** Where in the project: the scene's script, or a zone's rule. */
  part?: 'script' | 'accepts' | 'canTake';
  zone?: string;
  line?: number;
  /** Said, but it leaves the answer whole: a note, not a doubt. */
  note?: boolean;
}

/** From one zone (as declared: a repeated zone's every pile) to another. */
export interface ReachRoute {
  from: string;
  to: string;
  verdict: Verdict;
  /** Possible: the faces that can go, as `suit-rank`, in deck order. */
  faces: string[];
  /** Possible: which cards and when, in words - "any ♥, any 8 · on You's turn". */
  summary: string;
  /** For never and can't say; for possible, what keeps its list of cards from being complete. */
  reasons: ReachReason[];
  /** Whether never, or the faces listed, are the whole answer. */
  exact: boolean;
  /** Combinations asked. */
  trials: number;
}

export interface ReachResult {
  /** Every ordered pair of zones (a repeated zone to itself too, pile to pile). */
  routes: ReachRoute[];
  /** For a zone no player can pick up from: why. */
  sealed: Record<string, string>;
  ms: number;
}

/** The most combinations one pair is asked; past it, a sample of them, said. */
export const MAX_TRIALS = 250_000;

class Unbounded extends Error {}

const MARKS: Record<string, string> = { spades: '♠', hearts: '♥', diamonds: '♦', clubs: '♣' };
const faceOf = (c: { suit: string; rank: string }) => `${c.suit}-${c.rank}`;
const nameOf = (c: { suit: string; rank: string }) => `${c.rank}${MARKS[c.suit] ?? c.suit}`;
/** A value no script wrote: stands for "something else" where only equality is asked. */
const OTHER = '\u0000other';

// #region Reading the code

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** What a value written into state can be. */
type Written = { lit: unknown } | 'suits' | 'ranks' | 'bool' | 'number' | 'object' | { unknown: string; line?: number };
/** How a state key is read. */
type Read = 'bool' | { eq: 'suits' | 'ranks' } | { eqLit: unknown } | { value: string; line?: number };

interface Code {
  /** Top-level functions of the scene's script, by name. */
  fns: Map<string, N>;
  /** Every value each state key is given, by any script. */
  writes: Map<string, Written[]>;
  /** A state key written by a computed name: state[k] = ... */
  computedWrite: { line?: number } | undefined;
}

const PARSE = { ecmaVersion: 'latest', sourceType: 'script', locations: true, allowReturnOutsideFunction: true,
  allowAwaitOutsideFunction: true } as const;

function tryParse(src: string): N | undefined {
  try { return parse(src, PARSE as never); } catch { return undefined; }
}

const stateKey = (n: N): string | null | undefined => {
  if (n?.type !== 'MemberExpression' || n.object?.type !== 'Identifier' || n.object.name !== 'state') return undefined;
  if (!n.computed) return n.property.name as string;
  return n.property.type === 'Literal' ? String(n.property.value) : null;
};

function written(n: N, src: string): Written[] {
  switch (n?.type) {
    case 'Literal': return [{ lit: n.value }];
    case 'Identifier': return n.name === 'undefined' ? [{ lit: undefined }] : [{ unknown: n.name, line: n.loc?.start.line }];
    case 'TemplateLiteral': return n.expressions.length ? [{ unknown: 'a template', line: n.loc?.start.line }] : [{ lit: n.quasis[0].value.cooked }];
    case 'MemberExpression':
      if (!n.computed && n.property.name === 'suit') return ['suits'];
      if (!n.computed && n.property.name === 'rank') return ['ranks'];
      break;
    case 'ChainExpression': return written(n.expression, src);
    case 'UnaryExpression':
      if (n.operator === '!') return ['bool'];
      if (n.operator === 'void') return [{ lit: undefined }];
      if (n.operator === '-' || n.operator === '+') return ['number'];
      break;
    case 'BinaryExpression':
      return ['==', '===', '!=', '!==', '<', '>', '<=', '>=', 'in', 'instanceof'].includes(n.operator) ? ['bool'] : ['number'];
    case 'LogicalExpression': return [...written(n.left, src), ...written(n.right, src)];
    case 'ConditionalExpression': return [...written(n.consequent, src), ...written(n.alternate, src)];
    case 'ArrayExpression': case 'ObjectExpression': return ['object'];
    case 'UpdateExpression': return ['number'];
    default: break;
  }
  return [{ unknown: src.slice(n.start, n.end).slice(0, 40), line: n.loc?.start.line }];
}

function readCode(scripts: readonly string[], main: string): Code {
  const fns = new Map<string, N>();
  const writes = new Map<string, Written[]>();
  let computedWrite: Code['computedWrite'];
  const program = tryParse(main);
  for (const st of program?.body ?? []) {
    if (st.type === 'FunctionDeclaration' && st.id) fns.set(st.id.name, st);
    if (st.type === 'VariableDeclaration') {
      for (const d of st.declarations) {
        if (d.id.type === 'Identifier' && (d.init?.type === 'ArrowFunctionExpression' || d.init?.type === 'FunctionExpression')) fns.set(d.id.name, d.init);
      }
    }
  }
  const add = (key: string, w: Written[]) => writes.set(key, [...(writes.get(key) ?? []), ...w]);
  for (const src of scripts) {
    const ast = tryParse(src);
    if (!ast) continue;
    fullAncestor(ast, (n: N) => {
      const target = n.type === 'AssignmentExpression' ? n.left : n.type === 'UpdateExpression' ? n.argument : undefined;
      const key = stateKey(target);
      if (key === undefined) return;
      if (key === null) { computedWrite ??= { line: n.loc?.start.line }; return; }
      add(key, n.type === 'UpdateExpression' || n.operator !== '=' ? ['number'] : written(n.right, src));
    });
  }
  return { fns, writes, computedWrite };
}

/** What one rule (and every helper it reaches) reads. */
interface Reads {
  state: Map<string, Read[]>;
  phase: boolean;
  index: boolean;
  /** Things no list covers, with where. */
  wild: ReachReason[];
  /** state[k] read by a computed name. */
  computed: boolean;
  /** How the rule reads the cards it is asked about: not at all, only the first (and a small count), or more. */
  cards: 'none' | 'first' | 'more';
}

const WILD_GLOBALS = new Set(['Date', 'performance', 'crypto', 'localStorage', 'sessionStorage', 'fetch']);

/** How the value of `n` (with its ancestors) is used: as true/false, compared, or as itself. */
function readContext(n: N, ancestors: N[], top: boolean): Read {
  let node = n;
  for (let i = ancestors.length - 2; i >= 0; i--) {
    const p = ancestors[i];
    if (p.type === 'ChainExpression') { node = p; continue; }
    if (p.type === 'UnaryExpression' && p.operator === '!') return 'bool';
    if ((p.type === 'IfStatement' || p.type === 'ConditionalExpression' || p.type === 'WhileStatement' || p.type === 'DoWhileStatement'
      || p.type === 'ForStatement') && p.test === node) return 'bool';
    if (p.type === 'LogicalExpression' && p.operator !== '??') {
      // `a && b`: a is only tested; b is what the whole is - asked of its own use in turn.
      if (p.left === node && p.operator === '&&') return 'bool';
      node = p;
      continue;
    }
    if (p.type === 'BinaryExpression' && ['==', '===', '!=', '!=='].includes(p.operator)) {
      const other = p.left === node ? p.right : p.left;
      const o = other.type === 'ChainExpression' ? other.expression : other;
      if (o.type === 'MemberExpression' && !o.computed && o.property.name === 'rank') return { eq: 'ranks' };
      if (o.type === 'MemberExpression' && !o.computed && o.property.name === 'suit') return { eq: 'suits' };
      if (o.type === 'Literal') return { eqLit: o.value };
      if (o.type === 'Identifier' && o.name === 'undefined') return { eqLit: undefined };
      return { value: 'compared with something else', line: p.loc?.start.line };
    }
    // The rule's own answer: the runtime takes it as true or false.
    if (top && p.type === 'ReturnStatement') return 'bool';
    return { value: p.type === 'MemberExpression' ? 'looked into' : 'used as a value', line: p.loc?.start.line };
  }
  return { value: 'used as a value', line: n.loc?.start.line };
}

function readsOf(body: string, code: Code): Reads {
  const out: Reads = { state: new Map(), phase: false, index: false, wild: [], computed: false, cards: 'none' };
  const root = tryParse(body);
  if (!root) return out;
  const seen = new Set<N>();
  const queue: { node: N; top: boolean }[] = [{ node: root, top: true }];
  while (queue.length) {
    const { node, top } = queue.shift()!;
    fullAncestor(node, (n: N, _s: unknown, ancestors: N[]) => {
      if (n.type === 'Identifier') {
        const parent = ancestors[ancestors.length - 2];
        const isProp = parent?.type === 'MemberExpression' && parent.property === n && !parent.computed;
        const isKey = parent?.type === 'Property' && parent.key === n && !parent.computed;
        if (isProp || isKey) return;
        const fn = code.fns.get(n.name);
        if (fn && !seen.has(fn)) { seen.add(fn); queue.push({ node: fn.type === 'FunctionDeclaration' ? fn.body : fn, top: false }); }
        if (top && n.name === 'index') out.index = true;
        if (top && n.name === 'cards' && out.cards !== 'more') {
          const gp = ancestors[ancestors.length - 3];
          const first = parent?.type === 'MemberExpression' && parent.object === n && parent.computed && parent.property.type === 'Literal' && parent.property.value === 0;
          const count = parent?.type === 'MemberExpression' && parent.object === n && !parent.computed && parent.property.name === 'length'
            && gp?.type === 'BinaryExpression' && [gp.left, gp.right].some((x: N) => x.type === 'Literal' && typeof x.value === 'number' && x.value <= 3);
          out.cards = first || count ? 'first' : 'more';
        }
        if (WILD_GLOBALS.has(n.name)) out.wild.push({ text: `uses ${n.name}, which no list covers`, line: n.loc?.start.line, part: top ? undefined : 'script' });
        return;
      }
      if (n.type !== 'MemberExpression') return;
      if (n.object.type === 'Identifier' && n.object.name === 'Math' && !n.computed && n.property.name === 'random') {
        out.wild.push({ text: 'uses Math.random', line: n.loc?.start.line, part: top ? undefined : 'script' });
      }
      if (n.object.type === 'Identifier' && n.object.name === 'turns' && !n.computed && n.property.name === 'phase') out.phase = true;
      const key = stateKey(n);
      if (key === undefined) return;
      const parent = ancestors[ancestors.length - 2];
      if ((parent?.type === 'AssignmentExpression' && parent.left === n) || parent?.type === 'UpdateExpression') return;
      if (key === null) { out.computed = true; return; }
      const read = readContext(n, ancestors, top);
      out.state.set(key, [...(out.state.get(key) ?? []), read]);
    });
  }
  return out;
}

function mergeReads(list: readonly Reads[]): Reads {
  const out: Reads = { state: new Map(), phase: false, index: false, wild: [], computed: false, cards: 'none' };
  for (const r of list) {
    for (const [k, v] of r.state) out.state.set(k, [...(out.state.get(k) ?? []), ...v]);
    out.phase ||= r.phase;
    out.index ||= r.index;
    out.computed ||= r.computed;
    out.wild.push(...r.wild);
    if (r.cards === 'more' || (r.cards === 'first' && out.cards === 'none')) out.cards = r.cards;
  }
  return out;
}

/** The values a state key is asked with, and whether they are all it matters for. */
function domainOf(key: string, code: Code, reads: readonly Read[], ranks: readonly string[], suits: readonly string[]):
  { values: unknown[]; reason?: string; line?: number } {
  const values = new Map<string, unknown>();
  const put = (v: unknown) => values.set(typeof v === 'string' ? `s:${v}` : String(v), v);
  put(undefined);
  const ws = code.writes.get(key) ?? [];
  let open: { what: string; line?: number } | undefined;
  for (const w of ws) {
    if (w === 'suits') suits.forEach(put);
    else if (w === 'ranks') ranks.forEach(put);
    else if (w === 'bool') { put(true); put(false); }
    else if (w === 'number' || w === 'object') open ??= { what: w === 'number' ? 'a number that is worked out' : 'a list or object' };
    else if ('lit' in w) put(w.lit);
    else open ??= { what: w.unknown, line: w.line };
  }
  if (!open) return { values: [...values.values()] };
  // Not every value it is given is known - enough, if all a rule asks of it is true or false, or equal to what.
  const valueRead = reads.find((r): r is { value: string; line?: number } => typeof r === 'object' && 'value' in r);
  put(true); put(false); put(0); put(OTHER);
  for (const r of reads) {
    if (typeof r !== 'object') continue;
    if ('eq' in r) (r.eq === 'suits' ? suits : ranks).forEach(put);
    if ('eqLit' in r) put(r.eqLit);
  }
  if (!valueRead) return { values: [...values.values()] };
  return { values: [...values.values()],
    reason: `state.${key} is given ${open.what}${open.line ? ` (line ${open.line})` : ''} - not a value that can be listed - and a rule uses it as more than true or false`,
    line: valueRead.line };
}
// #endregion

// #region Asking the rules

interface SeatStub { id: string; title: string; kind: string; ai: boolean; index: number; color: string; zones: object[] }

interface World {
  contents: Map<string, CardData[]>;
  state: Record<string, unknown>;
  turn: SeatStub | undefined;
  phase: string | undefined;
}

/** What the made-up table saw a rule do that no list covers. */
interface Notes { add(text: string): void }

const sprite = (card: CardData) => Object.freeze({ card, x: 0, y: 0, faceUp: card.faceUp, id: card.id });

/** A zone as rules see it: its contents are the world's, whatever the trial. */
function zoneStub(id: string, doc: ZoneDoc, index: number, world: () => World, notes: Notes, owner: () => SeatStub | undefined): object {
  const cards = () => {
    const held = world().contents.get(id);
    if (!held) notes.add(`reads ${id}, which is neither where the cards come from nor where they go (asked as empty)`);
    return held ?? [];
  };
  const known: Record<string, () => unknown> = {
    id: () => id, kind: () => doc.kind, index: () => index, owner,
    topCard: () => cards().at(-1), top: () => { const c = cards().at(-1); return c && sprite(c); },
    empty: () => cards().length === 0,
    size: () => { notes.add(`reads how many cards ${id} holds (asked with only its top card)`); return cards().length; },
    cards: () => { notes.add(`reads the cards of ${id} under its top (asked with only its top card)`); return cards().map(sprite); },
    list: () => { notes.add(`reads the cards of ${id} under its top (asked with only its top card)`); return cards().map(sprite); },
  };
  return new Proxy({}, {
    get(_t, prop) {
      if (typeof prop === 'symbol' || prop === 'then' || prop === 'toJSON') return undefined;
      const f = known[prop];
      if (f) return f();
      throw new Unbounded(`reads ${id}.${prop}`);
    },
    set(_t, prop) { throw new Unbounded(`changes ${id}.${String(prop)}`); },
  });
}

function wild(name: string): unknown {
  const fail = () => { throw new Unbounded(`uses ${name}`); };
  return new Proxy(function () { /* stands in */ }, {
    get(_t, prop) { if (typeof prop === 'symbol' || prop === 'then') return undefined; return fail(); },
    apply: fail,
    set: () => fail(),
  });
}
// #endregion

/** Where cards can go in a scene, worked out from its rules: never, possible (which, when), or can't say. */
export function analyzeReach(scene: SceneDoc, pages: readonly PageDoc[] = [], precompiled?: CompiledScene):
  { ok: true; result: ReachResult } | { ok: false; problems: string[] } {
  const began = Date.now();
  let compiled = precompiled;
  if (!compiled) {
    const made = compileScene(scene, pages);
    if (!made.ok) return { ok: false, problems: made.problems.map(describeProblem) };
    compiled = made.scene;
  }

  // Every face once - a second pack's cards are the same to a rule, by face.
  const seenFaces = new Set<string>();
  const deck: CardData[] = [];
  for (const d of scene.decks) {
    for (const suit of ALL_SUITS) {
      if (!d.suits.includes(suit)) continue;
      for (const rank of ALL_RANKS) {
        if (!d.ranks.includes(rank) || seenFaces.has(`${suit}-${rank}`)) continue;
        seenFaces.add(`${suit}-${rank}`);
        deck.push({ suit, rank, id: `${d.id}/${suit}-${rank}`, faceUp: true, deck: d.id });
      }
    }
  }
  const ranks = ALL_RANKS.filter((r) => deck.some((c) => c.rank === r));
  const suits = ALL_SUITS.filter((s) => deck.some((c) => c.suit === s));

  // #region The made-up table
  let current: World = { contents: new Map(), state: {}, turn: undefined, phase: undefined };
  const world = () => current;
  const noted = new Set<string>();
  const notes: Notes = { add: (t) => noted.add(t) };
  const seatStubs: SeatStub[] = scene.seats.map((s, index) => ({ id: s.id, title: s.title, kind: s.kind, ai: s.kind === 'ai', index, color: s.color, zones: [] }));
  const zoneOf = new Map<string, object[]>();
  for (const doc of scene.zones) {
    const owner = seatStubs.find((s) => s.id === doc.owner);
    const made = instanceIds(doc).map((id, i) => zoneStub(id, doc, i, world, notes, () => owner));
    owner?.zones.push(...made);
    zoneOf.set(doc.id, made);
  }
  const state = new Proxy({} as Record<string, unknown>, {
    get(_t, prop) {
      if (typeof prop === 'symbol') return undefined;
      if (!(prop in current.state)) notes.add(`reads state.${prop}, which the code reading could not find`);
      return current.state[prop];
    },
    set(_t, prop) { throw new Unbounded(`a rule changes state.${String(prop)}`); },
    has: (_t, prop) => typeof prop === 'string' && current.state[prop] !== undefined,
  });
  const things: Record<string, unknown> = {};
  for (const { name, what } of sceneNames(scene, pages)) {
    if (what === 'zone') { const z = zoneOf.get(name)!; things[name] = (scene.zones.find((d) => d.id === name)?.repeat ?? 1) > 1 ? z : z[0]; }
    else if (what === 'seat') things[name] = seatStubs.find((s) => s.id === name);
    else things[name] = wild(`${name} (a ${what})`);
  }
  const zonesView: Record<string, unknown> = {};
  for (const doc of scene.zones) zonesView[doc.id] = things[doc.id];
  const api: Record<string, unknown> = {
    state, seats: seatStubs, zones: zonesView, SUITS, RANKS, ...cardHelpers,
    whoseTurn: () => current.turn,
    turns: new Proxy({}, {
      get(_t, prop) {
        if (prop === 'current') return current.turn;
        if (prop === 'phase') return current.phase;
        if (prop === 'phases') return scene.phases;
        if (typeof prop === 'symbol' || prop === 'then') return undefined;
        throw new Unbounded(`reads turns.${String(prop)}`);
      },
    }),
  };
  for (const name of ['game', 'table', 'board', 'shuffle', 'move', 'flip', 'say', 'log', 'wait', 'random', 'firstAccepting', 'canMove',
    'nextTurn', 'win', 'spawn', 'destroy', 'decks', 'deckOf', 'showPage', 'hidePage', 'goto', 'pages', 'float', 'banner', 'glow', 'burst',
    'options', 'setOption', 'record', 'stats', 'allTime', 'lose']) {
    if (!(name in api)) api[name] = wild(name);
  }
  let rules: Record<string, { accepts?: RuleFn; canTake?: RuleFn }>;
  try {
    rules = compiled.run(api, things, {}, () => { /* an object's own script: not a rule */ }).rules;
  } catch (error) {
    const why = error instanceof Unbounded ? error.message : error instanceof Error ? error.message : String(error);
    return { ok: false, problems: [`The script cannot be read without a game: as it starts, it ${why}.`] };
  }
  // #endregion

  const scripts = [scene.script, ...sceneObjects(scene).map((o) => o.script), ...pages.map((p) => p.script),
    ...pages.flatMap((p) => p.widgets.map((w) => w.script))].filter((s) => s.trim());
  const code = readCode(scripts, scene.script);
  const ruleReads = new Map<string, Reads>();
  const readsFor = (doc: ZoneDoc, part: 'accepts' | 'canTake') => {
    const key = `${doc.id}:${part}`;
    if (!ruleReads.has(key)) ruleReads.set(key, readsOf(ruleBody(doc[part]), code));
    return ruleReads.get(key)!;
  };

  const sealed: Record<string, string> = {};
  const routes: ReachRoute[] = [];
  const seated = scene.seats.length > 0;

  for (const from of scene.zones) {
    // Who may pick up here at all: a person, whose turn it is, and only from their own zones and everyone's.
    const takers = seated ? seatStubs.filter((s) => !s.ai && (!from.owner || from.owner === s.id)) : [undefined];
    const never = (text: string, extra: Partial<ReachReason> = {}) => {
      for (const to of scene.zones) {
        if (to === from && to.repeat < 2) continue;
        routes.push({ from: from.id, to: to.id, verdict: 'never', faces: [], summary: '', reasons: [{ text, ...extra }], exact: true, trials: 0 });
      }
    };
    if (from.drag === 'none') { sealed[from.id] = 'Nothing is picked up here: its drag is None.'; never(sealed[from.id]); continue; }
    if (!takers.length) {
      const owner = scene.seats.find((s) => s.id === from.owner);
      sealed[from.id] = `Only ${owner?.title ?? from.owner} may pick up here, and it is played by the computer, whose moves are the script's, not drops.`;
      never(sealed[from.id]);
      continue;
    }

    for (const to of scene.zones) {
      if (to === from && to.repeat < 2) continue;
      if (!to.accepts.trim()) {
        routes.push({ from: from.id, to: to.id, verdict: 'never', faces: [], summary: '', exact: true, trials: 0,
          reasons: [{ text: `${to.id} has no drop rule: nothing a player lets go lands there.`, part: 'accepts', zone: to.id }] });
        continue;
      }
      routes.push(askPair(from, to, takers));
    }
  }

  function askPair(from: ZoneDoc, to: ZoneDoc, takers: (SeatStub | undefined)[]): ReachRoute {
    const reasons: ReachReason[] = [];
    const take = from.canTake.trim() ? rules[from.id]?.canTake : undefined;
    const accepts = rules[to.id]?.accepts;
    const reads = mergeReads([readsFor(to, 'accepts'), ...(take ? [readsFor(from, 'canTake')] : [])]);
    const where = (r: ReachReason): ReachReason => ({ ...r, part: r.part ?? 'accepts', zone: r.part === 'script' ? undefined : r.zone ?? to.id });
    for (const w of reads.wild) reasons.push(where(w));
    if (reads.computed) reasons.push({ text: 'reads state by a computed name (state[k]), which cannot be listed', part: 'accepts', zone: to.id });
    if (code.computedWrite) reasons.push({ text: 'a script writes state by a computed name (state[k] = ...), so its keys cannot all be listed', part: 'script', line: code.computedWrite.line });

    // The lists to go through.
    const keys = [...reads.state.keys()];
    const domains = keys.map((k) => {
      const d = domainOf(k, code, reads.state.get(k)!, ranks, suits);
      if (d.reason) reasons.push({ text: d.reason, line: d.line, part: 'accepts', zone: to.id });
      return d.values;
    });
    const sides = (f: ZoneDoc) => (f.facing === 'up' ? [true] : f.facing === 'down' ? [false] : [true, false]);
    const fromIds = instanceIds(from);
    const toIds = instanceIds(to);
    const fromAt = 0;
    const toAts = reads.index ? toIds.map((_, i) => i).filter((i) => from !== to || i !== fromAt) : [from === to ? 1 : 0];
    const phases = reads.phase && scene.phases.length ? scene.phases : [scene.phases[0]];
    const tops: (CardData | undefined)[] = [undefined, ...deck.flatMap((c) => sides(to).map((up) => ({ ...c, faceUp: up })))];

    // What can be picked up: one card - and from a column (drag Run), runs led by it, as its canTake builds them.
    const lifts: CardData[][] = deck.flatMap((c) => sides(from).map((up) => [{ ...c, faceUp: up }]));
    if (from.drag === 'run') {
      const base = lifts.length;
      for (let i = 0; i < base; i++) {
        let run = lifts[i];
        for (let len = 2; len <= 3; len++) {
          const next = deck.map((d) => ({ ...d, faceUp: run[0].faceUp })).find((d) => !run.some((r) => faceOf(r) === faceOf(d))
            && (!take || safe(() => {
              current = { contents: new Map([[fromIds[fromAt], [...run, d]]]), state: {}, turn: takers[0], phase: scene.phases[0] };
              return !!take([...run, d], zoneOf.get(from.id)![fromAt], fromAt, d);
            })));
          if (!next) break;
          run = [...run, next];
          lifts.push(run);
        }
      }
      // Whole, if the drop rule looks at no more than the first card and a small count; else a doubt.
      const looks = readsFor(to, 'accepts').cards;
      reasons.push({ text: `runs: asked with each card leading runs of up to 3, as ${from.id}'s rules make them${looks === 'more'
        ? ` - not every longer run, and ${to.id}'s rule reads more of the run than its first card` : `; ${to.id}'s rule reads no more than the first card and a small count`}`,
      part: 'canTake', zone: from.id, note: looks !== 'more' });
    }

    const combos = keys.reduce((n, _k, i) => n * domains[i].length, 1);
    const total = lifts.length * tops.length * toAts.length * takers.length * phases.length * combos;
    const sample = total > MAX_TRIALS;
    if (sample) reasons.push({ text: `${total.toLocaleString()} combinations: ${MAX_TRIALS.toLocaleString()} of them asked, chosen at random`, part: 'accepts', zone: to.id });
    let seed = 0x9e3779b9;
    const rand = (n: number) => { seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0; return seed % n; };

    const passFaces = new Set<string>();
    const passTurns = new Set<string>();
    const passPhases = new Set<string | undefined>();
    const passEmpty = { empty: false, onto: false };
    const passState = keys.map(() => new Set<unknown>());
    const unbounded = new Set<string>();
    const threw = new Set<string>();
    let trials = 0;
    let anyTaken = false;
    noted.clear();

    const sZone = zoneOf.get(from.id)![fromAt];
    const sId = fromIds[fromAt];
    const ask = (li: number, ti: number, ai: number, wi: number, pi: number, ci: number) => {
      trials++;
      const lift = lifts[li];
      const top = tops[ti];
      const toAt = toAts[ai];
      const tId = toIds[toAt];
      const tZone = zoneOf.get(to.id)![toAt];
      const st: Record<string, unknown> = {};
      let rest = ci;
      for (let k = keys.length - 1; k >= 0; k--) { st[keys[k]] = domains[k][rest % domains[k].length]; rest = Math.floor(rest / domains[k].length); }
      const turn = takers[wi];
      current = { contents: new Map([[sId, lift], [tId, top ? [top] : []]]), state: st, turn, phase: phases[pi] };
      try {
        if (take && !take(lift, sZone, fromAt, lift.at(-1))) return;
        anyTaken = true;
        if (!accepts?.(lift, tZone, sZone, toAt, top)) return;
      } catch (error) {
        if (error instanceof Unbounded) unbounded.add(error.message);
        else threw.add(error instanceof Error ? error.message : String(error));
        return;
      }
      passFaces.add(faceOf(lift[0]));
      if (turn) passTurns.add(turn.id);
      passPhases.add(phases[pi]);
      if (top) passEmpty.onto = true; else passEmpty.empty = true;
      keys.forEach((k, i) => passState[i].add(st[k]));
    };

    const dims = [lifts.length, tops.length, toAts.length, takers.length, phases.length, combos];
    if (sample) {
      for (let n = 0; n < MAX_TRIALS; n++) ask(rand(dims[0]), rand(dims[1]), rand(dims[2]), rand(dims[3]), rand(dims[4]), rand(dims[5]));
    } else {
      for (let li = 0; li < dims[0]; li++) for (let ti = 0; ti < dims[1]; ti++) for (let ai = 0; ai < dims[2]; ai++)
        for (let wi = 0; wi < dims[3]; wi++) for (let pi = 0; pi < dims[4]; pi++) for (let ci = 0; ci < dims[5]; ci++) ask(li, ti, ai, wi, pi, ci);
    }

    for (const u of unbounded) reasons.push({ text: `a rule ${u}, which no list covers`, part: 'accepts', zone: to.id });
    for (const n of noted) reasons.push({ text: `a rule ${n}`, part: 'accepts', zone: to.id });
    if (threw.size) reasons.push({ text: `the rule throws (taken as no, as in a game): ${[...threw][0]}`, part: 'accepts', zone: to.id, note: true });

    // Reasons that leave the answer open, not just noted.
    const open = reasons.filter((r) => !r.note);
    const faces = deck.filter((c) => passFaces.has(faceOf(c))).map(faceOf);
    if (!faces.length) {
      if (!open.length) {
        reasons.unshift(anyTaken
          ? { text: `${to.id}'s rule turns down every card ${from.id} lets go, in every case (${trials.toLocaleString()} asked).`, part: 'accepts', zone: to.id }
          : { text: `${from.id}'s pick-up rule never lets a card go, in any case (${trials.toLocaleString()} asked).`, part: 'canTake', zone: from.id });
      }
      return { from: from.id, to: to.id, verdict: open.length ? 'unknown' : 'never', faces, summary: '', reasons, exact: !open.length, trials };
    }

    // Possible: which, and when.
    const parts: string[] = [describeFaces(faces, deck, ranks, suits)];
    if (passEmpty.empty && !passEmpty.onto) parts.push(`only onto an empty ${to.id}`);
    if (seated && passTurns.size < takers.length) parts.push(`on ${scene.seats.filter((s) => passTurns.has(s.id)).map((s) => s.title).join(' or ')}'s turn`);
    if (phases.length > 1 && passPhases.size < phases.length) parts.push(`in the ${[...passPhases].join(' or ')} phase`);
    keys.forEach((k, i) => {
      const all = domains[i];
      const ok = [...passState[i]];
      if (ok.length >= all.length) return;
      const show = (v: unknown) => (v === OTHER ? 'something else' : v === undefined ? 'unset' : typeof v === 'string' ? v : String(v));
      const set = (v: unknown) => !!v;
      const strs = ok.filter((v): v is string => typeof v === 'string');
      if (ok.length > 4 && strs.length === ok.length && strs.every((v) => ranks.includes(v))) { parts.push(`when state.${k} is a rank (${ok.length} of ${ranks.length})`); return; }
      if (ok.length > 4 && strs.length === ok.length && strs.every((v) => suits.includes(v))) { parts.push(`when state.${k} is a suit`); return; }
      // Asked only as true or false: said so, not as the stand-ins it was asked with.
      if (ok.every(set) && all.some((v) => !set(v))) { if (reads.state.get(k)!.every((r) => r === 'bool') || ok.length > 4) { parts.push(`when state.${k} is set`); return; } }
      if (!ok.some(set) && all.some(set)) { parts.push(`when state.${k} is not set`); return; }
      parts.push(ok.length <= 4 ? `when state.${k} is ${ok.map(show).join(' or ')}` : `for ${ok.length} values of state.${k}`);
    });
    return { from: from.id, to: to.id, verdict: 'possible', faces, summary: parts.join(' · '), reasons, exact: !open.length, trials };
  }

  return { ok: true, result: { routes, sealed, ms: Date.now() - began } };
}

function safe(f: () => boolean): boolean {
  try { return f(); } catch { return false; }
}

/** "any card", "any ♥, any 8", "A♠ 2♠ 3♠", "13 of 52". */
export function describeFaces(faces: readonly string[], deck: readonly CardData[], ranks: readonly string[], suits: readonly string[]): string {
  const has = new Set(faces);
  if (deck.every((c) => has.has(faceOf(c)))) return 'any card';
  const left = new Set(faces);
  const words: string[] = [];
  for (const s of suits) {
    const all = deck.filter((c) => c.suit === s);
    if (all.length && all.every((c) => has.has(faceOf(c)))) { words.push(`any ${MARKS[s] ?? s}`); for (const c of all) left.delete(faceOf(c)); }
  }
  for (const r of ranks) {
    const all = deck.filter((c) => c.rank === r);
    if (all.length && all.every((c) => has.has(faceOf(c))) && all.some((c) => left.has(faceOf(c)))) { words.push(`any ${r}`); for (const c of all) left.delete(faceOf(c)); }
  }
  const rest = deck.filter((c) => left.has(faceOf(c)));
  if (rest.length) words.push(rest.length <= 6 ? rest.map(nameOf).join(' ') : `${rest.length} more`);
  return `${words.join(', ')} (${faces.length} of ${deck.length})`;
}
