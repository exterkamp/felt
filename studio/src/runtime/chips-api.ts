import {
  type Board, CardSprite, Chip, ChipMotion, ChipSet, ChipStack, type Idler, type Pieces, type Zone, chipViewOf, createPieces, idle, playClip, seeded,
} from '@exterkamp/felt';
import type { ClipDoc } from '../project/animations.js';
import { type ChipsDoc, denomination, newChips } from '../project/chips.js';

// Chips and canned animations, for a game's scripts.
//
// `chips` is the project's set on the table: stacks made by name where the
// script says, chips moved and paid between them - every chip draggable,
// flickable, throwable, under the Chip Editor's look, motion and physics.
// `animate(target, 'flip')` plays one of the project's animations on a
// stack (its top chips are the parts), a chip, a zone (its cards, left to
// right) or a card; `fidget(target)` plays them at random with pauses - a
// player at the table waiting - until stopped. None of it is part of the
// game: chips are not undone, and animations leave nothing anywhere new.
// A new game takes every chip off the table and stops every fidget.

type Log = (level: 'info' | 'error', text: string) => void;

export interface StackSpec {
  /** Where it is - or, instead, `at`. */
  x?: number;
  y?: number;
  /**
   * A point of the scene's, by name, it is stacked at (and drawn at the
   * size of, unless it says its own): moved with the point when the table
   * is laid out again for the screen.
   */
  at?: string;
  /** Its chips, bottom first, by value. */
  chips?: number[];
  /** Or an amount, made up of the set's chips. */
  value?: number;
  /** Thrown chips gather into a stack again where they land. */
  sticky?: boolean;
  label?: string;
  /** How untidy, 0 to 1. Default 0.35. */
  messy?: number;
  /** Chips to a column before the next one starts beside it. Default 20. */
  perColumn?: number;
  /** How big its chips are drawn: a player's own bank and spots larger, nearer them. Default 1. */
  scale?: number;
  /** A column for each value, highest on the left, as a player keeps their chips: the top of each is one chip to drag. */
  sorted?: boolean;
}

/** Chips a player moved by hand, by their stacks' names: what the scene's onChips hears. */
export interface HandMove { from: string | undefined; to: string; value: number }

export interface MoveOptions {
  /** False: set squarely in place, no fall under the physics. Default true. */
  settle?: boolean;
}
const settleOf = (o: MoveOptions) => (o && o.settle === false ? { settle: false } : {});

export interface AnimateOptions { mirror?: boolean; speed?: number; delay?: number }
export interface FidgetOptions { gap?: [number, number]; mirror?: boolean; speed?: [number, number] }

/** A point of the scene's, as it is laid out now. */
export interface PointAt { x: number; y: number; scale: number }

export function chipsApi(board: Board, docs: { chips?: ChipsDoc; animations?: readonly ClipDoc[] }, log: Log, seed: () => number,
  onHand?: (move: HandMove) => void, pointOf: (name: string) => PointAt | undefined = () => undefined) {
  const doc = docs.chips ?? newChips();
  const clips = docs.animations ?? [];
  let pieces: Pieces | undefined;
  /**
   * The game has ended. From then on nothing here does anything, and what would resolve never does - as
   * wait() never resolves once a game is over - so a script still running (a loop of rounds, awaiting a
   * chip's flight) stops where it is instead of carrying on against chips that are gone.
   */
  let over = false;
  const never = (): Promise<void> => new Promise(() => undefined);
  /** Which stacks a player may take chips from and drop them on, by name; undefined, any. */
  let dragFrom: Set<string> | undefined;
  let tossing = true;
  let dragOff: (() => void) | undefined;
  const allowed = (stack: ChipStack | undefined) => !dragFrom || (!!stack && dragFrom.has(stack.id));
  function drag(p: Pieces): void {
    dragOff?.();
    dragOff = p.draggable({
      toss: tossing, throwFrom: tossing ? undefined : false, flick: tossing ? undefined : false,
      canTake: (_chip, stack) => allowed(stack),
      accepts: (_chips, to) => allowed(to),
      // Only some stacks a player's: chips let go anywhere else go back where they came from.
      strays: dragFrom ? 'home' : 'loose',
    });
  }
  const named = new Map<string, ChipStack>();
  /** Stacks made at a point: the point, and the size they were asked for, if their own. */
  const anchored = new Map<string, { point: string; scale?: number }>();
  const fidgets = new Set<Idler>();

  function piecesNow(): Pieces {
    if (pieces) return pieces;
    chipViewOf(board).elevation = doc.view;
    pieces = createPieces(board, { set: new ChipSet(doc.denominations.map(denomination)), diameter: doc.diameter, thickness: doc.thickness });
    pieces.landing.drop = doc.motion.drop;
    pieces.landing.wobble = doc.motion.wobble;
    const world = ChipMotion.of(board).world;
    world.gravity = doc.physics.gravity;
    world.bounceTable = doc.physics.bounceFelt;
    world.bounceChip = doc.physics.bounceChip;
    world.frictionTable = doc.physics.frictionFelt;
    world.frictionChip = doc.physics.frictionChip;
    drag(pieces);
    // Chips moved by a player's hand, told to the scene (onChips): its stacks' values are already new.
    pieces.on('move', (m) => {
      if (over || m.by === 'api' || m.by === 'pay' || m.by === 'collect' || m.by === 'merge' || m.from === m.to) return;
      onHand?.({ from: m.from?.id, to: m.to.id, value: m.value });
    });
    return pieces;
  }

  const stackOf = (at: unknown, what: string): ChipStack | undefined => {
    if (at instanceof ChipStack) return at;
    if (typeof at === 'string' && named.has(at)) return named.get(at);
    log('error', `${what}: ${typeof at === 'string' ? `there is no stack "${at}"` : 'that is not a stack of chips'} - make one with chips.stack(name, { x, y, value }).`);
    return undefined;
  };
  const moveOptions = () => ({ duration: doc.motion.flight, arc: doc.motion.arc, stagger: doc.motion.stagger });

  /** What an animation's parts are: a stack's chips top first, a zone's cards left to right. */
  function partsOf(target: unknown): object[] | undefined {
    if (Array.isArray(target)) return target.flatMap((t) => partsOf(t) ?? []);
    if (target instanceof ChipStack) return [...target.chips].reverse();
    if (typeof target === 'string' && named.has(target)) return [...named.get(target)!.chips].reverse();
    if (target instanceof Chip || target instanceof CardSprite) return [target];
    const zone = target as Zone;
    if (zone && Array.isArray((zone as { cards?: unknown }).cards)) return [...zone.cards];
    return undefined;
  }

  function clipNamed(name: unknown, what: string): ClipDoc | undefined {
    const clip = clips.find((c) => c.name === name || c.id === name);
    if (!clip) log('error', `${what}: there is no animation ${JSON.stringify(name)} - the game's: ${clips.map((c) => `'${c.name}'`).join(', ') || 'none'} (the Animations tab).`);
    return clip;
  }

  const chips = {
    /** A stack of chips, named, at a place on the felt: chips.stack('bank', { x: 240, y: 600, value: 500 }). Made again, it is the same stack. */
    stack(name: unknown, spec: StackSpec): ChipStack | undefined {
      if (over) return undefined;
      if (typeof name !== 'string' || !name) { log('error', 'chips.stack(name, { x, y, value }): a stack needs a name.'); return undefined; }
      const p = piecesNow();
      const old = named.get(name);
      if (old) return old;
      const point = spec.at === undefined ? undefined : pointOf(spec.at);
      if (spec.at !== undefined && !point) {
        log('error', `chips.stack('${name}', { at: '${String(spec.at)}' }): the scene has no point "${String(spec.at)}" (World Settings › Points).`);
        return undefined;
      }
      const at = point ?? { x: spec.x, y: spec.y, scale: 1 };
      if (typeof at.x !== 'number' || typeof at.y !== 'number') {
        log('error', `chips.stack('${name}', ...): say where - { x, y }, or { at: a point's name }.`);
        return undefined;
      }
      const values = spec.chips ?? (spec.value ? p.set.makeChange(spec.value) : []);
      const made = p.stack({ id: name, x: at.x, y: at.y, chips: values, label: spec.label, sticky: spec.sticky ?? false, messy: spec.messy ?? 0.35,
        perColumn: spec.perColumn, scale: spec.scale ?? point?.scale, sorted: spec.sorted ?? false });
      named.set(name, made);
      if (point) anchored.set(name, { point: spec.at!, scale: spec.scale });
      return made;
    },
    /**
     * New chips onto a stack, from nowhere - the house filling its rack, a player buying in again:
     * chips.add('rack', { value: 2000 }), or { chips: [100, 25, 25] }.
     */
    add(name: unknown, spec: { chips?: number[]; value?: number }): void {
      if (over) return;
      const s = stackOf(name, 'chips.add');
      if (!s) return;
      const p = piecesNow();
      const values = spec.chips ?? (spec.value ? p.set.makeChange(spec.value) : []);
      for (const v of values) s.adopt(p.chip(v, { x: s.x, y: s.y }));
      s.layout();
    },
    /** A stack by its name. */
    get: (name: string) => named.get(name),
    /** Every named stack. */
    get stacks(): Record<string, ChipStack> { return Object.fromEntries(named); },
    /**
     * The top `count` chips of a stack (all of them, by default) moved onto another. `{ settle: false }`
     * sets each squarely in its place - a dealer racking chips - instead of letting it fall the last little
     * way under the physics, which a tall stack can topple from.
     */
    move(from: unknown, to: unknown, count?: number, options: MoveOptions = {}): Promise<void> {
      if (over) return never();
      const a = stackOf(from, 'chips.move'), b = stackOf(to, 'chips.move');
      if (!a || !b || a.empty) return Promise.resolve();
      return piecesNow().move(count === undefined ? a : a.chips.slice(-count).reverse(), b, { ...moveOptions(), ...settleOf(options) });
    },
    /** An amount paid from one stack to another, making change as it must. */
    pay(from: unknown, to: unknown, amount: number, options: MoveOptions = {}): Promise<void> {
      if (over) return never();
      const a = stackOf(from, 'chips.pay'), b = stackOf(to, 'chips.pay');
      if (!a || !b) return Promise.resolve();
      if (!Number.isInteger(amount) || amount <= 0) { log('error', `chips.pay: ${amount} is not a whole amount to pay.`); return Promise.resolve(); }
      if (amount > a.value) { log('error', `chips.pay: "${a.id}" holds ${a.value}, not ${amount}.`); return Promise.resolve(); }
      return piecesNow().pay(a, b, amount, { ...moveOptions(), ...settleOf(options) }).then(() => undefined);
    },
    /** A stack knocked over, towards a point; force 1 sends it over. */
    knock(stack: unknown, towards: { x: number; y: number }, force = 1): Promise<void> {
      if (over) return never();
      const s = stackOf(stack, 'chips.knock');
      return s ? piecesNow().knock(s, towards, force * doc.physics.knock) : Promise.resolve();
    },
    /**
     * Which chips a player may move by hand: true, any (the default); false, none; a list of stack
     * names, only chips taken from those and dropped on those - a player's own bank and betting spots.
     * `{ throw: false }`: let go moving, chips are set down, never flicked, tossed or thrown.
     */
    drag(which: boolean | readonly string[], options: { throw?: boolean } = {}): void {
      if (over) return;
      dragFrom = which === true ? undefined : new Set(which === false ? [] : which);
      tossing = options.throw ?? true;
      drag(piecesNow());
    },
    /** A stack made up again in the fewest chips, in place - the house racking its chips between hands. */
    colorUp(stack: unknown): void {
      if (over) return;
      const s = stackOf(stack, 'chips.colorUp');
      if (s && !s.empty) piecesNow().colorUp(s);
    },
    /** Every chip back in its stack's columns. */
    squareUp(stack?: unknown): void {
      if (over) return;
      const list = stack === undefined ? [...named.values()] : [stackOf(stack, 'chips.squareUp')].filter((s): s is ChipStack => !!s);
      for (const s of list) s.squareUp(320);
    },
  };

  /** One of the project's animations, played on a stack, a chip, a zone or a card. Resolves when it is done. */
  function animate(target: unknown, name: unknown, options: AnimateOptions = {}): Promise<void> {
    if (over) return never();
    const clip = clipNamed(name, 'animate(target, name)');
    const parts = partsOf(target);
    if (!clip) return Promise.resolve();
    if (!parts?.length) { log('error', 'animate(target, name): the target must be a stack of chips, a chip, a zone or a card - or a list of them.'); return Promise.resolve(); }
    return playClip(board, parts, clip, { mirror: !!options.mirror, speed: options.speed, delay: options.delay });
  }

  /**
   * Something to do while waiting: the named animations (every one, by default) played on a target at random,
   * with pauses. Answers a handle to stop() it. Stopped by a new game.
   */
  function fidget(target: unknown, names?: unknown, options: FidgetOptions = {}): { stop(): void } {
    if (over) return { stop() {} };
    const wanted = Array.isArray(names) ? names : names === undefined ? clips.map((c) => c.name) : [names];
    const list = wanted.map((n) => clipNamed(n, 'fidget(target, names)')).filter((c): c is ClipDoc => !!c);
    if (!list.length || !partsOf(target)) {
      if (!partsOf(target)) log('error', 'fidget(target, names): the target must be a stack of chips, a chip, a zone or a card.');
      return { stop() {} };
    }
    const idler = idle(board, {
      clips: list, targets: () => partsOf(target), random: seeded(Math.floor(seed() * 1e9)), gap: options.gap ?? [1200, 4200],
      mirror: options.mirror ?? true, speed: options.speed ?? [0.9, 1.15],
    });
    fidgets.add(idler);
    return { stop: () => { idler.stop(); fidgets.delete(idler); } };
  }

  /** A new game: no chips on the table, nobody fidgeting. */
  function reset(): void {
    for (const f of fidgets) f.stop();
    fidgets.clear();
    named.clear();
    anchored.clear();
    dragOff = undefined;
    dragFrom = undefined;
    tossing = true;
    pieces?.destroy();
    pieces = undefined;
    ChipMotion.of(board).clear();
  }

  /** The game is over: everything off the table, and nothing more done (see over). */
  function destroy(): void {
    over = true;
    reset();
  }

  /** The table laid out again: every stack made at a point goes where it is now, at its size. */
  function relayout(duration = 0): void {
    for (const [name, a] of anchored) {
      const stack = named.get(name);
      const point = pointOf(a.point);
      if (stack && point) stack.moveTo(point.x, point.y, duration, a.scale ?? point.scale);
    }
  }

  return { api: { chips, animate, fidget }, reset, destroy, relayout };
}
