import type { Board } from '../scene/board.js';
import type { Chip } from './chip-stack.js';
import { type ChipBody, ChipWorld } from './chip-physics.js';

// Chips moved by the physics, on a board.
//
// Most of the time a chip is where its stack's layout puts it, and costs
// nothing. The physics is for the moments in between: a chip let go over a
// stack falls onto it, rocks and lies still; a stack hit hard enough leans,
// and past its breaking point comes apart across the felt. For those moments
// the chips are handed to the board's `ChipWorld`, stepped every frame on
// the board's own clock, and drawn where it says - and handed back when
// everything has stopped.
//
// A stack goes in as one body, and each of its chips rides it, keeping the
// little offset and turn its layout gave it: the column leans and slides
// as one, with its mess intact, until it breaks - and then each chip is a
// body of its own, from where it was in the column.

/** How a chip is let go: units and radians a second. */
type Motion = { vx?: number; vy?: number; vz?: number; wx?: number; wy?: number; wz?: number };

/** A chip riding a body: where its middle is in the body's frame, and its own turn about the body's axis. */
interface Rider {
  chip: Chip;
  x: number;
  y: number;
  z: number;
  angle: number;
}

export class ChipMotion {
  readonly world = new ChipWorld();
  private readonly riders = new Map<ChipBody, Rider[]>();
  private readonly waiting = new Map<ChipBody, (() => void)[]>();
  private running = false;

  private constructor(private readonly board: Board) {
    // The table's edge is a rail: nothing is thrown off the board.
    this.world.bounds = { left: 0, top: 0, right: board.width, bottom: board.height };
  }

  /** The board's, made on first use. */
  static of(board: Board): ChipMotion {
    let motion = board.services.get('chip-motion') as ChipMotion | undefined;
    if (!motion) {
      motion = new ChipMotion(board);
      board.services.set('chip-motion', motion);
    }
    return motion;
  }

  /** Whether anything is moving. */
  get busy(): boolean {
    return this.running;
  }

  /**
   * Chips lying in a column - a stack's, bottom first - as one body, squared
   * about the bottom one: each rides it with its own offset. `fixed` holds it
   * where it is (something lands on it, it does not move); otherwise it can
   * be pushed, lean, slide and break.
   */
  hold(chips: readonly Chip[], options: { fixed?: boolean } = {}): ChipBody {
    const base = chips[0];
    const t = base.thickness;
    const body = this.world.add({
      x: base.x, y: base.y, z: Math.max(0, base.z) + (t * chips.length) / 2,
      radius: base.diameter / 2, thickness: t, count: chips.length, fixed: options.fixed,
      tags: chips,
    });
    this.riders.set(body, chips.map((chip) => ({
      chip, x: chip.x - body.x, y: chip.y - body.y, z: chip.z + t / 2 - body.z, angle: chip.angle,
    })));
    for (const chip of chips) chip.loose = chips.indexOf(chip) === 0;
    this.start();
    return body;
  }

  /** For each stack chips are landing on: the body its chips so far make, held still, and the chips still coming down. */
  private readonly landings = new Map<object, {
    held?: ChipBody;
    coming: Set<ChipBody>;
    /** Chips arrived over the stack while one is still coming down: each let fall when it has landed. */
    queue: { chip: Chip; motion: Motion }[];
    done: (() => void)[];
  }>();

  /**
   * Lands a chip on a stack (`key`), on top of `under` - the stack's chips
   * already at rest, held still as one body. It falls from where it is,
   * rocks, and the moment it lies flat and slow on what is under it it
   * joins that body, so the next chip down lands on it: a stack being built
   * is only ever one body and the chip arriving, however fast they come -
   * three loose chips in a column jitter. Resolves when nothing more is
   * coming down onto this stack and every chip has come to rest; then each
   * chip has `lying` set to where it lies.
   */
  land(key: object, chip: Chip, under: readonly Chip[], motion: Motion): Promise<void> {
    let landing = this.landings.get(key);
    if (!landing) {
      landing = { coming: new Set(), queue: [], done: [] };
      this.landings.set(key, landing);
    }
    if (!landing.held && under.length) landing.held = this.hold(under, { fixed: true });
    // One at a time onto a stack: a chip that comes while another is still
    // coming down waits over it the moment that one takes to land.
    if (landing.coming.size) {
      landing.queue.push({ chip, motion });
      chip.loose = true;
      this.start();
    } else landing.coming.add(this.release(chip, motion));
    const l = landing;
    return new Promise((resolve) => l.done.push(resolve));
  }

  /** Bodies set loose by a shove, and what waits for them all to stop. */
  private readonly free = new Set<ChipBody>();
  private freeDone: (() => void)[] = [];

  /**
   * Shoves a column of chips - a stack's, bottom first - as one body: moving
   * at (vx, vy) units a second and turning at (wx, wy) radians a second about
   * the board's axes. Hard enough, it leans past its breaking point and goes
   * over, each chip on its own. Resolves when every chip of it has stopped;
   * then each has `lying` set to where it lies.
   */
  shove(chips: readonly Chip[], push: Motion): Promise<void> {
    const body = this.hold(chips);
    body.vx = push.vx ?? 0; body.vy = push.vy ?? 0; body.vz = push.vz ?? 0;
    body.wx = push.wx ?? 0; body.wy = push.wy ?? 0; body.wz = push.wz ?? 0;
    this.free.add(body);
    return new Promise((resolve) => this.freeDone.push(resolve));
  }

  /**
   * Tips a column of chips over its bottom edge, towards (ux, uy) (a unit
   * direction on the table), at `spin` radians a second - what a push at the
   * top does: it pivots on the edge it leans to, its middle rising and going
   * forward, rather than turning about its middle (which only drives the
   * other edge into the felt). Slid along by `slide` units a second; and
   * broken apart once it leans `breakAt` radians, if given - a stack hit
   * hard comes apart well before it would go over whole.
   */
  tip(chips: readonly Chip[], ux: number, uy: number, spin: number, slide = 0, breakAt?: number): Promise<void> {
    const body = this.hold(chips);
    body.breakTilt = breakAt;
    // About the line across the push, through the bottom edge it leans to.
    const ax = -uy * spin, ay = ux * spin;
    const rx = -ux * body.radius, ry = -uy * body.radius, rz = body.half;
    body.wx = ax; body.wy = ay; body.wz = 0;
    body.vx = ay * rz + ux * slide;
    body.vy = -ax * rz + uy * slide;
    body.vz = ax * ry - ay * rx;
    this.free.add(body);
    return new Promise((resolve) => this.freeDone.push(resolve));
  }

  /**
   * Throws chips each on its own: every one a body of its own from where it
   * is, moving as given - so a stack thrown hard comes apart in the air and
   * its chips land and slide where each goes. Resolves when they have all
   * stopped; then each has `lying` set to where it lies.
   */
  scatter(chips: readonly Chip[], motions: readonly Motion[]): Promise<void> {
    chips.forEach((chip, i) => this.free.add(this.release(chip, motions[i] ?? {})));
    return new Promise((resolve) => this.freeDone.push(resolve));
  }

  /** Shoved chips all stopped: each lies where it is, and is its stack's again. */
  private release_(): void {
    if (!this.free.size) return;
    for (const body of this.free) if (!body.asleep) return;
    for (const body of this.free) {
      for (const r of this.riders.get(body) ?? []) r.chip.lying = lyingOf(r.chip);
      this.remove(body);
    }
    this.free.clear();
    const done = this.freeDone;
    this.freeDone = [];
    for (const f of done) f();
  }

  /** A chip come to rest on its stack joins the body under it; a stack with nothing more coming is let go. */
  private absorb(): void {
    for (const [key, landing] of this.landings) {
      for (const body of [...landing.coming]) {
        const onIt = lyingOn(body, landing.held);
        const still = body.asleep || (body.flat && Math.hypot(body.vx, body.vy, body.vz) < 15 && Math.hypot(body.wx, body.wy, body.wz) < 1.5);
        if (!onIt || !still) {
          // Fallen off, or come to rest somewhere else: it lies where it lies.
          if (body.asleep) {
            landing.coming.delete(body);
            for (const r of this.riders.get(body) ?? []) r.chip.lying = lyingOf(r.chip);
            this.remove(body);
          }
          continue;
        }
        landing.coming.delete(body);
        // Pressed a little into what is under it by its landing: lifted to lie on it.
        const top = landing.held ? landing.held.z + landing.held.half : 0;
        for (const r of this.riders.get(body) ?? []) r.chip.z = Math.max(r.chip.z, top);
        const chips = [...(landing.held ? (this.riders.get(landing.held) ?? []).map((r) => r.chip) : []),
          ...(this.riders.get(body) ?? []).map((r) => r.chip)];
        if (landing.held) this.remove(landing.held);
        this.remove(body);
        landing.held = this.hold(chips, { fixed: true });
      }
      if (!landing.coming.size && landing.queue.length) {
        const next = landing.queue.shift()!;
        landing.coming.add(this.release(next.chip, next.motion));
      }
      if (landing.coming.size) continue;
      // Nothing more coming: every chip lies where it is, and is its stack's again.
      this.landings.delete(key);
      if (landing.held) {
        for (const r of this.riders.get(landing.held) ?? []) r.chip.lying = lyingOf(r.chip);
        this.remove(landing.held);
      }
      for (const f of landing.done) f();
    }
  }

  /** Whether a chip is the physics' just now: riding a body. */
  riding(chip: Chip): boolean {
    for (const riders of this.riders.values()) if (riders.some((r) => r.chip === chip)) return true;
    return false;
  }

  /** One chip let go: from where it is, moving as given (units and radians a second). */
  release(chip: Chip, motion: { vx?: number; vy?: number; vz?: number; wx?: number; wy?: number; wz?: number } = {}): ChipBody {
    const t = chip.thickness;
    const body = this.world.add({
      x: chip.x, y: chip.y, z: Math.max(0, chip.z) + t / 2, radius: chip.diameter / 2, thickness: t,
      angle: chip.angle, tilt: chip.tilt, turn: chip.turn, ...motion, tag: chip,
    });
    this.riders.set(body, [{ chip, x: 0, y: 0, z: 0, angle: 0 }]);
    chip.loose = true;
    this.start();
    return body;
  }

  /** Resolves once this body has come to rest - or has broken, and its chips have. */
  rest(body: ChipBody): Promise<void> {
    if (!this.riders.has(body)) return Promise.resolve();
    return new Promise((resolve) => {
      const list = this.waiting.get(body) ?? [];
      list.push(resolve);
      this.waiting.set(body, list);
    });
  }

  /** Resolves when nothing is moving. */
  settled(): Promise<void> {
    if (!this.running) return Promise.resolve();
    return new Promise((resolve) => {
      const check = () => { if (!this.running) resolve(); else this.board.tweens.delayedCall(50, check); };
      check();
    });
  }

  /** Takes a body out: its chips are left where they are, for their stacks to lay out again. */
  remove(body: ChipBody): void {
    this.world.remove(body);
    for (const r of this.riders.get(body) ?? []) r.chip.loose = false;
    this.riders.delete(body);
    for (const f of this.waiting.get(body) ?? []) f();
    this.waiting.delete(body);
  }

  /** Every body out, and every chip let go of. */
  clear(): void {
    for (const body of [...this.world.bodies]) this.remove(body);
  }

  private start(): void {
    if (this.running) return;
    this.running = true;
    this.board.tweens.tick((ms) => this.tick(ms));
  }

  private tick(ms: number): boolean {
    if (this.board.isDestroyed) return (this.running = false);
    this.world.advance(ms / 1000);
    // A stack broken: each chip a body of its own, from where it was in the column.
    for (const { stack, chips } of this.world.takeBroken()) {
      const riders = this.riders.get(stack) ?? [];
      this.riders.delete(stack);
      const waiting = this.waiting.get(stack);
      this.waiting.delete(stack);
      chips.forEach((body, i) => {
        const r = riders[i];
        if (!r) return;
        r.chip.loose = true;
        this.riders.set(body, [{ chip: r.chip, x: 0, y: 0, z: 0, angle: r.angle }]);
      });
      // Whoever waited for the stack waits for its last chip.
      if (waiting && chips.length) this.waiting.set(chips[chips.length - 1], waiting);
      if (this.free.delete(stack)) for (const c of chips) this.free.add(c);
    }
    for (const [body, riders] of this.riders) this.draw(body, riders);
    this.absorb();
    this.release_();
    for (const [body, list] of [...this.waiting]) {
      if (!body.asleep) continue;
      this.waiting.delete(body);
      for (const f of list) f();
    }
    if (this.world.settled && !this.landings.size && !this.free.size) {
      this.running = false;
      return false;
    }
    return true;
  }

  /** Puts each chip riding a body where the body has carried it. */
  private draw(body: ChipBody, riders: readonly Rider[]): void {
    const m = body.m;
    for (const r of riders) {
      const cx = body.x + m[0] * r.x + m[1] * r.y + m[2] * r.z;
      const cy = body.y + m[3] * r.x + m[4] * r.y + m[5] * r.z;
      const cz = body.z + m[6] * r.x + m[7] * r.y + m[8] * r.z;
      const pose = body.poseTurned(r.angle);
      r.chip.setPosition(cx, cy, cz - r.chip.thickness / 2);
      r.chip.angle = pose.angle;
      r.chip.tilt = pose.tilt;
      r.chip.turn = pose.turn;
    }
  }
}

/** Where a chip is now, as a place to lie. */
function lyingOf(chip: Chip): NonNullable<Chip['lying']> {
  return { x: chip.x, y: chip.y, z: chip.z, angle: chip.angle, tilt: chip.tilt, turn: chip.turn };
}

/**
 * Whether a body lies on another (or, with none, on the felt): over its face
 * and within a unit of its top - by where they are, not by a contact, which
 * comes and goes from one substep to the next as a resting chip presses in
 * and is pushed out.
 */
function lyingOn(body: ChipBody, under: ChipBody | undefined): boolean {
  const bottom = body.z - body.half * Math.abs(body.m[8]);
  if (!under) return Math.abs(bottom) < 1;
  const top = under.z + under.half;
  return Math.hypot(body.x - under.x, body.y - under.y) < under.radius && Math.abs(bottom - top) < 1;
}
