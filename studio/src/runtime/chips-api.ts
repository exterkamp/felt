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
  x: number;
  y: number;
  /** Its chips, bottom first, by value. */
  chips?: number[];
  /** Or an amount, made up of the set's chips. */
  value?: number;
  /** Thrown chips gather into a stack again where they land. */
  sticky?: boolean;
  label?: string;
  /** How untidy, 0 to 1. Default 0.35. */
  messy?: number;
}

export interface AnimateOptions { mirror?: boolean; speed?: number; delay?: number }
export interface FidgetOptions { gap?: [number, number]; mirror?: boolean; speed?: [number, number] }

export function chipsApi(board: Board, docs: { chips?: ChipsDoc; animations?: readonly ClipDoc[] }, log: Log, seed: () => number) {
  const doc = docs.chips ?? newChips();
  const clips = docs.animations ?? [];
  let pieces: Pieces | undefined;
  const named = new Map<string, ChipStack>();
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
    pieces.draggable({ toss: true });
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
      if (typeof name !== 'string' || !name) { log('error', 'chips.stack(name, { x, y, value }): a stack needs a name.'); return undefined; }
      const p = piecesNow();
      const old = named.get(name);
      if (old) return old;
      const values = spec.chips ?? (spec.value ? p.set.makeChange(spec.value) : []);
      const made = p.stack({ id: name, x: spec.x, y: spec.y, chips: values, label: spec.label, sticky: spec.sticky ?? false, messy: spec.messy ?? 0.35 });
      named.set(name, made);
      return made;
    },
    /** A stack by its name. */
    get: (name: string) => named.get(name),
    /** Every named stack. */
    get stacks(): Record<string, ChipStack> { return Object.fromEntries(named); },
    /** The top `count` chips of a stack (all of them, by default) moved onto another. */
    move(from: unknown, to: unknown, count?: number): Promise<void> {
      const a = stackOf(from, 'chips.move'), b = stackOf(to, 'chips.move');
      if (!a || !b || a.empty) return Promise.resolve();
      return piecesNow().move(count === undefined ? a : a.chips.slice(-count).reverse(), b, moveOptions());
    },
    /** An amount paid from one stack to another, making change as it must. */
    pay(from: unknown, to: unknown, amount: number): Promise<void> {
      const a = stackOf(from, 'chips.pay'), b = stackOf(to, 'chips.pay');
      if (!a || !b) return Promise.resolve();
      return piecesNow().pay(a, b, amount, moveOptions()).then(() => undefined);
    },
    /** A stack knocked over, towards a point; force 1 sends it over. */
    knock(stack: unknown, towards: { x: number; y: number }, force = 1): Promise<void> {
      const s = stackOf(stack, 'chips.knock');
      return s ? piecesNow().knock(s, towards, force * doc.physics.knock) : Promise.resolve();
    },
    /** Every chip back in its stack's columns. */
    squareUp(stack?: unknown): void {
      const list = stack === undefined ? [...named.values()] : [stackOf(stack, 'chips.squareUp')].filter((s): s is ChipStack => !!s);
      for (const s of list) s.squareUp(320);
    },
  };

  /** One of the project's animations, played on a stack, a chip, a zone or a card. Resolves when it is done. */
  function animate(target: unknown, name: unknown, options: AnimateOptions = {}): Promise<void> {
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
    pieces?.destroy();
    pieces = undefined;
    ChipMotion.of(board).clear();
  }

  return { api: { chips, animate, fidget }, reset, destroy: reset };
}
