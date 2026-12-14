import { animatorOf } from '../scene/animator.js';
import type { Board } from '../scene/board.js';
import { throwCard } from '../play/flight.js';
import { type ChipLayout, type ChipPlace, ChipSet, chipStackLayout, sortedChipLayout, stackValue } from './chips.js';
import type { Region } from '../gl/atlas.js';
import { writeRegion } from '../scene/node.js';
import { chipHit, chipViewOf, riseOf } from './chip-view.js';
import { chipEdgeLook, chipLook } from './piece-paint.js';
import { Piece, PieceArt } from './piece.js';

// Chips on the board, and the stacks they sit in.
//
// A stack is a place on the felt - a player's bank, a betting circle, the
// pot - that owns its chips, bottom first, and lays them out: each one a
// chip's thickness further up the board than the one under it, nudged and
// turned a little at random (from the stack's seed, so it is the same mess
// on every screen and after every redraw), twenty to a column. That is what
// makes a stack of twenty look like a stack from straight above: the rim of
// every chip under the top one shows as a sliver, edge spots and all.

/** Depths: every piece sits above the cards' zones, and below a card in the air. */
export const PIECE_DEPTH = 500_000;
/** A chip or token in flight, over everything but a card in flight. */
export const PIECE_FLYING_DEPTH = 900_000;

/** What a stack needs from the pieces it belongs to. */
export interface StackHost {
  readonly board: Board;
  readonly set: ChipSet;
  readonly diameter: number;
  /** Of a chip, board units. Default the diameter's CHIP_THICKNESS. */
  readonly thickness?: number;
  /** A chip of this value, on the board, not in any stack. */
  chip(value: number, at?: { x: number; y: number }): Chip;
}

/** One chip. Its value is what it is. A solid: a cylinder, seen at the board's chip view (chip-view.ts). */
export class Chip extends Piece {
  /** The stack it is in, if any. */
  stack?: ChipStack;
  override kind = 'chip';
  /**
   * Loose: on its own, not on another chip of its stack - in the air, or
   * lying where it fell. It throws a shadow on the felt; a chip lying on the
   * chip under it does not.
   */
  loose = false;
  /**
   * Where it lies, when that is not where its stack's layout would put it:
   * where it came to rest after it fell. Its stack keeps it there until
   * it is squared up (`ChipStack.squareUp`).
   */
  lying?: { x: number; y: number; z: number; angle: number; tilt: number; turn: number };
  /** Its edge, unrolled. */
  private readonly edgeStrip: Region;
  private readonly table: Board;

  constructor(board: Board, readonly value: number, set: ChipSet, readonly diameter: number,
    /** How thick it is, in board units. */
    readonly thickness = diameter * CHIP_THICKNESS) {
    const denom = set.of(value);
    super(board, chipLook(board, denom, diameter));
    this.edgeStrip = chipEdgeLook(board, denom, diameter);
    this.table = board;
    this.interactive = true;
  }

  /** Picked by the shape it is drawn as: its top, its edge, its bottom. */
  override hitTest(x: number, y: number): boolean {
    if (!this._visible || this.destroyed || this._alpha <= 0) return false;
    const scale = Math.abs(this.shown.scaleX);
    return chipHit(x - this.x, y - this.y, this.diameter * scale, this.thickness * scale, Math.max(0, this.z),
      chipViewOf(this.table).elevation);
  }

  /** Never hides what is under it: the chip under a chip shows its edge. */
  override opaqueBody(): boolean {
    return false;
  }

  override prepare(): void {
    super.prepare();
    this.edgeStrip.shownAt = (this.table as unknown as { frames: number }).frames;
  }

  override destroy(): void {
    if (this.destroyed) return;
    PieceArt.of(this.table).release(this.edgeStrip);
    super.destroy();
  }

  override writeInstance(out: Float32Array, o: number): boolean | number {
    if (!this._visible || this._alpha <= 0) return false;
    const p = this.writePose(out, o);
    const scale = Math.abs(p.scaleX);
    out[o + 2] = Math.max(0, p.z);
    out[o + 6] = 0;   // never bowed
    out[o + 8] = this.diameter * scale;
    out[o + 9] = this.thickness * scale;
    out[o + 10] = (chipViewOf(this.table).elevation * Math.PI) / 180;
    out[o + 11] = 1.5;
    writeRegion(out, o + 12, this.face);
    writeRegion(out, o + 16, this.edgeStrip);
    out[o + 20] = this.face.page;
    out[o + 21] = this.edgeStrip.page;
    out[o + 22] = 3;  // a solid chip
    // Only a chip on the table, or in the air, throws a shadow on it: one on a chip does not.
    // A shadow on the felt: from a chip on the felt, or in the air over it -
    // not from one lying on another chip, which the chip under it hides.
    const onFelt = p.z < 0.5;
    // In the air: loose, flying, or lifted off its place by a canned animation (a clip's offset).
    const inAir = this.loose || animatorOf(this.table).busy(this, 'move') || p.z - this.z > 0.5;
    const lyingOnChips = this.lying ? this.lying.z > 0.5 : !!this.stack && this.stack.chips.indexOf(this) > 0;
    out[o + 23] = this.covered || (!onFelt && !inAir) || (lyingOnChips && !inAir) ? 0 : this.shadowStrength;
    out[o + 24] = 0;
    out[o + 25] = 0;
    out[o + 26] = 0;
    out[o + 27] = 0;
    out[o + 28] = 0xffffff;
    out[o + 29] = 0;
    out[o + 30] = 0;
    out[o + 31] = p.shine > 0 ? Math.min(1, p.shine) : 0;
    return true;
  }
}

const hostThickness = (host: StackHost, d: number) => host.thickness ?? d * CHIP_THICKNESS;

/** A chip's thickness, of its diameter: a casino chip is 3.3mm by 39mm. */
export const CHIP_THICKNESS = 0.085;

export interface ChipStackOptions extends Omit<ChipLayout, 'diameter'> {
  /** Names it in `state()`. Default `stack-1`, `stack-2`... */
  id?: string;
  /** Where its bottom chip sits. */
  x: number;
  y: number;
  /** Its chips, bottom first. */
  chips?: readonly number[];
  /** What it says when it is empty, for the game: a name, a seat. */
  label?: string;
  /**
   * Sticky: chips thrown off it come back together into a stack where they
   * land, once they have stopped. Otherwise thrown chips stop being a stack -
   * each lies where it fell, a stack of its own. Default false.
   */
  sticky?: boolean;
  /**
   * How big its chips are drawn, of the pieces' size: a player's own bank and
   * spots drawn larger, nearer them, than the rest of the table's. Chips
   * flying in grow or shrink to it on the way, and are set in their places
   * rather than dropped under the physics. Default 1.
   */
  scale?: number;
  /**
   * Sorted as a player keeps their chips: a column for each value, highest on
   * the left, and the chips in order by value whatever order they come in - so
   * the top chip of a column is one chip of that value to pick up. Default false.
   */
  sorted?: boolean;
}

/** A hash of a string, for a stack's seed. */
export function seedOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** A place on the felt that holds chips. Made by `pieces.stack()`. */
export class ChipStack {
  readonly id: string;
  label?: string;
  /** Chips thrown off it gather into a stack again where they land (`ChipStackOptions.sticky`). */
  sticky: boolean;
  private _x: number;
  private _y: number;
  /** Bottom first. Changed by the pieces' moves; read it, do not edit it. */
  readonly chips: Chip[] = [];
  readonly layoutOptions: ChipLayout;
  /** How big its chips are drawn, of the pieces' size (`ChipStackOptions.scale`). Changed by `moveTo`. */
  scale: number;
  /** A chip's thickness at scale 1, for the layout at any other. */
  private readonly baseThickness: number;
  /** A column for each value (`ChipStackOptions.sorted`). */
  readonly sorted: boolean;

  constructor(readonly host: StackHost, options: ChipStackOptions & { id: string }) {
    this.id = options.id;
    this.label = options.label;
    this.sticky = options.sticky ?? false;
    this._x = options.x;
    this._y = options.y;
    this.scale = options.scale && options.scale > 0 ? options.scale : 1;
    this.sorted = options.sorted ?? false;
    this.layoutOptions = {
      diameter: host.diameter * this.scale,
      perColumn: options.perColumn,
      messy: options.messy,
      thickness: (options.thickness ?? host.thickness ?? host.diameter * CHIP_THICKNESS) * this.scale,
      seed: options.seed ?? seedOf(options.id),
    };
    this.baseThickness = this.layoutOptions.thickness! / this.scale;
    for (const value of options.chips ?? []) this.adopt(host.chip(value));
    this.layout();
  }

  get x(): number { return this._x; }
  get y(): number { return this._y; }

  /** Its chips' values, bottom first. */
  get values(): number[] { return this.chips.map((c) => c.value); }
  /** What it is worth. */
  get value(): number { return stackValue(this.values); }
  get count(): number { return this.chips.length; }
  get empty(): boolean { return this.chips.length === 0; }
  get top(): Chip | undefined { return this.chips[this.chips.length - 1]; }

  /** Where chip `index` of it sits, on the board. */
  place(index: number): ChipPlace {
    // Unsorted, the layout of one chip depends only on its index, so ask for it alone.
    const p = this.sorted ? this.places()[index] : chipStackLayout(index + 1, this.layoutOptions)[index];
    return { ...p, x: this._x + p.x, y: this._y + p.y };
  }

  /** Where every chip sits, from the stack's base. */
  private places(): ChipPlace[] {
    return this.sorted ? sortedChipLayout(this.values, this.layoutOptions) : chipStackLayout(this.chips.length, this.layoutOptions);
  }

  /** The chips of chip `index`'s column, as [first, end): it and the chips on it are `chips.slice(index, end)`. */
  columnOf(index: number): [number, number] {
    const places = this.places();
    const column = places[index]?.column ?? 0;
    let first = index;
    let end = index;
    while (first > 0 && places[first - 1].column === column) first--;
    while (end < places.length && places[end].column === column) end++;
    return [first, end];
  }

  /** The depth chip `index` is drawn at: stacks nearer the bottom of the board in front. */
  depthOf(index: number): number {
    return PIECE_DEPTH + Math.round(this._y) * 256 + Math.min(255, index);
  }

  /** Moves the stack, and its chips with it - drawn at a new size, if one is given. `duration` 0 jumps. */
  moveTo(x: number, y: number, duration = 0, scale = this.scale): void {
    this._x = x;
    this._y = y;
    if (scale > 0 && scale !== this.scale) {
      this.scale = scale;
      this.layoutOptions.diameter = this.host.diameter * scale;
      this.layoutOptions.thickness = this.baseThickness * scale;
    }
    this.layout(duration);
  }

  /**
   * Puts every chip where it belongs. Chips still flying in are left to
   * land; with a duration, the rest slide there rather than jump.
   */
  layout(duration = 0): void {
    const board = this.host.board;
    const animator = animatorOf(board);
    const places = this.places();
    this.chips.forEach((chip, i) => {
      if (animator.busy(chip, 'move') || chip.loose) return;
      chip.scaleX = this.scale;
      chip.scaleY = this.scale;
      // Where it fell, until squared up.
      if (chip.lying) {
        chip.depth = this.depthOf(i);
        chip.setPosition(chip.lying.x, chip.lying.y, chip.lying.z);
        chip.angle = chip.lying.angle;
        chip.tilt = chip.lying.tilt;
        chip.turn = chip.lying.turn;
        return;
      }
      const p = places[i];
      const x = this._x + p.x;
      const y = this._y + p.y;
      chip.depth = this.depthOf(i);
      if (duration > 0 && (Math.abs(chip.x - x) > 0.01 || Math.abs(chip.y - y) > 0.01)) {
        chip.z = p.z;
        void throwCard(board, chip, { x, y, angle: p.angle }, { duration, spins: 0, pop: false, ease: 'Quad.easeOut' });
        return;
      }
      chip.setPosition(x, y, p.z);
      chip.angle = p.angle;
    });
  }

  /** Whether any chip lies where it fell rather than in the stack. */
  get spilled(): boolean {
    return this.chips.some((c) => c.lying);
  }

  /** Every chip back in its place in the column: sliding there over `duration` ms, or at once. */
  squareUp(duration = 0): void {
    for (const chip of this.chips) {
      chip.lying = undefined;
      chip.tilt = 0;
      chip.turn = 0;
    }
    this.layout(duration);
  }

  /**
   * Whether a point is over the stack: its bottom chip, the column of chips
   * above it, and any columns beside it.
   */
  contains(at: { x: number; y: number }, slack = 0): boolean {
    const d = this.host.diameter * this.scale;
    const r = d / 2 + slack;
    const per = this.layoutOptions.perColumn ?? 20;
    const places = this.places();
    const columns = Math.max(1, ...places.map((p) => p.column + 1));
    const rows = Math.max(0, ...places.map((p) => p.row + 1));
    const thickness = this.layoutOptions.thickness ?? hostThickness(this.host, d);
    const height = riseOf(Math.min(rows, per) * thickness, chipViewOf(this.host.board).elevation);
    const right = (columns - 1) * d * 1.12;
    return at.x >= this._x - r && at.x <= this._x + right + r && at.y >= this._y - height - r && at.y <= this._y + r;
  }

  /** @internal Takes a chip in at the top, from anywhere, without moving it. */
  adopt(chip: Chip, index?: number): void {
    chip.stack?.release(chip);
    chip.stack = this;
    // Sorted, it goes after the last chip worth as much or more: highest first, bottom up.
    let at = index ?? this.chips.length;
    if (index === undefined && this.sorted) {
      at = 0;
      while (at < this.chips.length && this.chips[at].value >= chip.value) at++;
    }
    this.chips.splice(at, 0, chip);
  }

  /** @internal Lets a chip go, without moving it. */
  release(chip: Chip): void {
    const at = this.chips.indexOf(chip);
    if (at >= 0) this.chips.splice(at, 1);
    if (chip.stack === this) chip.stack = undefined;
  }
}
