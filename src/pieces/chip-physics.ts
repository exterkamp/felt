// Chips as bodies: a small rigid-body world for chips and nothing else.
//
// A chip is a cylinder: a radius, a thickness, a mass of one. The world
// steps them at a fixed rate under gravity, against the table (the plane
// z = 0) and against each other, and puts each to sleep once it has stopped,
// so a table of resting chips costs nothing. It is how a chip dropped on a
// stack settles - a wobble, a click and still - and how a stack knocked hard
// enough goes over.
//
// Board units are millimetres, near enough (a chip is 40 across, a real one
// 39mm), so gravity is 9810 units a second squared. x is right, y down the
// board, z up out of the table: the board's own axes.
//
// Contacts are found by points: a ring round each rim, and the middle of
// each face. A point of a chip under the table, or inside another chip, is
// a contact, and is pushed back out (see ChipWorld for how). Nothing here
// reads a clock or a random number: the same bodies stepped the same number
// of times end in the same place, on every screen.

/** A rotation, as a unit quaternion. */
interface Quat { w: number; x: number; y: number; z: number }

export interface ChipBodyOptions {
  /** Where its centre is. Default on the table (z its half thickness). */
  x: number;
  y: number;
  z?: number;
  radius: number;
  thickness: number;
  /** Degrees, as a piece is posed: turned about the table's normal, then tipped (tilt about x, turn about y). */
  angle?: number;
  tilt?: number;
  turn?: number;
  /** Units a second. */
  vx?: number;
  vy?: number;
  vz?: number;
  /** Radians a second, about the board's axes. */
  wx?: number;
  wy?: number;
  wz?: number;
  /** Held where it is: it is hit, it never moves. A wall. */
  fixed?: boolean;
  /**
   * Chips in it, squared up: more than one is a stack, which moves as one
   * body (a column of twenty separate bodies is what a solver like this one
   * cannot hold up) until it tips too far and breaks into its chips. Default 1.
   * `thickness` is still one chip's.
   */
  count?: number;
  /** Anything the game hangs off it: the chip it moves. */
  tag?: unknown;
  /** A stack's chips' tags, bottom first: each chip it breaks into gets its own. */
  tags?: readonly unknown[];
}

/** One chip in the world. */
export class ChipBody {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  wx: number; wy: number; wz: number;
  q: Quat;
  readonly radius: number;
  readonly half: number;
  /** Chips in it: more than one is a stack. */
  readonly count: number;
  /** One chip's thickness. */
  readonly chip: number;
  readonly tags: readonly unknown[];
  readonly fixed: boolean;
  readonly invMass: number;
  /** Inverse inertia about its own axes: across (x and y), and about its axis (z). */
  readonly invAcross: number;
  readonly invAxis: number;
  asleep = false;
  /** Its number in the world, for remembering contacts from step to step. */
  id = 0;
  /**
   * Radians it can tip before it breaks, if it is a stack: set lower for a
   * stack hit hard, which comes apart sooner than one leaned slowly. Default
   * the world's breaking point (friction's angle, or where it goes over).
   */
  breakTilt?: number;
  /** Seconds it has been all but still. */
  still = 0;
  tag: unknown;
  /** Its rotation as a matrix, row-major, kept with q. */
  readonly m = new Float64Array(9);

  constructor(o: ChipBodyOptions) {
    this.radius = o.radius;
    this.count = Math.max(1, Math.floor(o.count ?? 1));
    this.chip = o.thickness;
    this.half = (o.thickness * this.count) / 2;
    this.tags = o.tags ?? [];
    this.x = o.x;
    this.y = o.y;
    this.z = o.z ?? this.half;
    this.vx = o.vx ?? 0; this.vy = o.vy ?? 0; this.vz = o.vz ?? 0;
    this.wx = o.wx ?? 0; this.wy = o.wy ?? 0; this.wz = o.wz ?? 0;
    this.fixed = !!o.fixed;
    this.tag = o.tag;
    const r = o.radius;
    const t = this.half * 2;
    const mass = this.count;
    this.invMass = this.fixed ? 0 : 1 / mass;
    this.invAcross = this.fixed ? 0 : 12 / (mass * (3 * r * r + t * t));
    this.invAxis = this.fixed ? 0 : 2 / (mass * r * r);
    this.q = fromPose(o.angle ?? 0, o.tilt ?? 0, o.turn ?? 0);
    this.sync();
    if (this.fixed) this.asleep = true;
  }

  /** Recomputes the matrix from the quaternion. */
  sync(): void {
    const { w, x, y, z } = this.q;
    const m = this.m;
    m[0] = 1 - 2 * (y * y + z * z); m[1] = 2 * (x * y - w * z); m[2] = 2 * (x * z + w * y);
    m[3] = 2 * (x * y + w * z); m[4] = 1 - 2 * (x * x + z * z); m[5] = 2 * (y * z - w * x);
    m[6] = 2 * (x * z - w * y); m[7] = 2 * (y * z + w * x); m[8] = 1 - 2 * (x * x + y * y);
  }

  /** Its axis, the way its top face points. */
  get up(): [number, number, number] {
    return [this.m[2], this.m[5], this.m[8]];
  }

  /**
   * How it is posed, as a piece is: the point on the table under it, how
   * high its bottom is (its centre less half its thickness), and the angle,
   * tilt and turn that draw the same rotation (Rz(angle) Rx(tilt) Ry(turn)).
   */
  pose(): { x: number; y: number; z: number; angle: number; tilt: number; turn: number } {
    const m = this.m;
    const tilt = Math.asin(Math.max(-1, Math.min(1, m[7])));
    const turn = Math.atan2(-m[6], m[8]);
    const angle = Math.atan2(-m[1], m[4]);
    return { x: this.x, y: this.y, z: this.z - this.half, angle: (angle * 180) / Math.PI, tilt, turn };
  }

  /** The same as `pose`, for this body turned further by Rz(degrees) about its own axis: a chip riding it. */
  poseTurned(degrees: number): { angle: number; tilt: number; turn: number } {
    return poseOf(mulQ(this.q, fromPose(degrees, 0, 0)));
  }

  /** Lies flat, the right way up: its axis within a few degrees of straight up. */
  get flat(): boolean {
    return Math.abs(this.m[8]) > 0.995;
  }

  /** Wakes it, and whatever it might now fall on. */
  wake(): void {
    if (this.fixed) return;
    this.asleep = false;
    this.still = 0;
  }

  /** The inverse inertia in the board's frame, times a vector: R diag(I⁻¹) Rᵀ v. */
  applyInvInertia(vx: number, vy: number, vz: number, out: [number, number, number]): void {
    const m = this.m;
    // Into its own frame,
    const lx = m[0] * vx + m[3] * vy + m[6] * vz;
    const ly = m[1] * vx + m[4] * vy + m[7] * vz;
    const lz = m[2] * vx + m[5] * vy + m[8] * vz;
    const ax = lx * this.invAcross, ay = ly * this.invAcross, az = lz * this.invAxis;
    // and back out.
    out[0] = m[0] * ax + m[1] * ay + m[2] * az;
    out[1] = m[3] * ax + m[4] * ay + m[5] * az;
    out[2] = m[6] * ax + m[7] * ay + m[8] * az;
  }
}

/** Angle (degrees), tilt and turn (radians) that draw a rotation: Rz(angle) Rx(tilt) Ry(turn). */
function poseOf(q: Quat): { angle: number; tilt: number; turn: number } {
  const { w, x, y, z } = q;
  const m1 = 2 * (x * y - w * z), m4 = 1 - 2 * (x * x + z * z);
  const m6 = 2 * (x * z - w * y), m7 = 2 * (y * z + w * x), m8 = 1 - 2 * (x * x + y * y);
  return {
    angle: (Math.atan2(-m1, m4) * 180) / Math.PI,
    tilt: Math.asin(Math.max(-1, Math.min(1, m7))),
    turn: Math.atan2(-m6, m8),
  };
}

/** A quaternion for Rz(angle) Rx(tilt) Ry(turn): angle in degrees, tilt and turn in radians. */
function fromPose(angleDeg: number, tilt: number, turn: number): Quat {
  const a = (angleDeg * Math.PI) / 360;
  const qz: Quat = { w: Math.cos(a), x: 0, y: 0, z: Math.sin(a) };
  const qx: Quat = { w: Math.cos(tilt / 2), x: Math.sin(tilt / 2), y: 0, z: 0 };
  const qy: Quat = { w: Math.cos(turn / 2), x: 0, y: Math.sin(turn / 2), z: 0 };
  return mulQ(mulQ(qz, qx), qy);
}

function mulQ(a: Quat, b: Quat): Quat {
  return {
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  };
}

/**
 * A contact, for one substep: a point of `a` that must not go past a point
 * of `b` (or of the table) along `n`. Both points are kept in their bodies'
 * own frames, so as the bodies move during the solve how far it still
 * overlaps is measured afresh, never from a number gone stale.
 */
interface Contact {
  a: ChipBody;
  b: ChipBody | null;
  /** The point on a, in a's frame; the point on b, in b's frame (on the table: in the board's). */
  lax: number; lay: number; laz: number;
  lbx: number; lby: number; lbz: number;
  nx: number; ny: number; nz: number;
  /** The normal impulse the position solve applied, for friction. */
  lambda: number;
  /** How fast they were closing before the solve, for bounce. */
  closing: number;
  bounce: number;
  friction: number;
  /** How high it is, for solving from the table up. */
  height: number;
  /** b is under a, holding it up: face to face. */
  under: boolean;
}

const lowestFirst = (a: Contact, b: Contact) => a.height - b.height;

export interface ChipWorldOptions {
  /** Units a second squared, down. Default 9810. */
  gravity?: number;
  /** Steps a second. Default 120. */
  rate?: number;
  /** Substeps a step. Default 10. */
  substeps?: number;
  /** Times round the contacts in each substep. Default 4. */
  iterations?: number;
  /** Points round each rim. Default 8. */
  rimPoints?: number;
  /** How much a chip bounces off the felt and off another chip, 0-1. */
  bounceTable?: number;
  bounceChip?: number;
  /** Friction on the felt and chip on chip. */
  frictionTable?: number;
  frictionChip?: number;
}

/** Below this, a speed (units/s) and a spin (rad/s) count as still. */
const STILL_SPEED = 5;
const STILL_SPIN = 0.4;
/** Seconds still before a group of touching chips sleeps. */
const SLEEP_AFTER = 0.2;

/** Whether a body is moved by what hits it: not fixed, and not asleep. */
const moves = (b: ChipBody) => !b.fixed && !b.asleep;

/** A body's pose at the start of a substep. */
interface Before { x: number; y: number; z: number; q: Quat }

/**
 * The world the chips fall in.
 *
 * Solved by position, a substep at a time (extended position-based dynamics,
 * after Müller, Macklin et al., "Detailed Rigid Body Simulation with
 * Extended Position Based Dynamics", 2020): each substep moves every body on
 * by its speed, then pushes every overlap apart by moving and turning the
 * bodies themselves, and only then reads their speeds back off how far they
 * went. Many small substeps, each solved once, is what lets twenty chips
 * stand in a column - an overlap is undone where it is, not by a speed that
 * then has to be taken away again.
 */
export class ChipWorld {
  readonly bodies: ChipBody[] = [];
  gravity: number;
  readonly rate: number;
  substeps: number;
  iterations: number;
  rimPoints: number;
  bounceTable: number;
  bounceChip: number;
  frictionTable: number;
  frictionChip: number;
  /**
   * The rails round the table: chips are held inside these, in board units,
   * and bounce off them as off a cushion. Default none - an open table.
   */
  bounds?: { left: number; top: number; right: number; bottom: number };
  /** How much a chip bounces off a rail, 0-1. */
  bounceRail = 0.35;
  /** Steps taken, since it was made. */
  steps = 0;
  /** Seconds owed to the next step. */
  private owed = 0;
  private made = 0;
  private readonly contacts: Contact[] = [];
  private readonly spare: Contact[] = [];
  private readonly before = new Map<ChipBody, Before>();
  /** Points of one face in contact, gathered into one contact. */
  private readonly gather = new Gather();
  private readonly t3: [number, number, number] = [0, 0, 0];

  constructor(options: ChipWorldOptions = {}) {
    this.gravity = options.gravity ?? 9810;
    this.rate = options.rate ?? 120;
    this.substeps = options.substeps ?? 10;
    this.iterations = options.iterations ?? 4;
    this.rimPoints = options.rimPoints ?? 8;
    this.bounceTable = options.bounceTable ?? 0.05;
    this.bounceChip = options.bounceChip ?? 0.15;
    this.frictionTable = options.frictionTable ?? 0.5;
    this.frictionChip = options.frictionChip ?? 0.35;
  }

  add(options: ChipBodyOptions | ChipBody): ChipBody {
    const body = options instanceof ChipBody ? options : new ChipBody(options);
    body.id = ++this.made;
    this.bodies.push(body);
    return body;
  }

  remove(body: ChipBody): void {
    const at = this.bodies.indexOf(body);
    if (at >= 0) this.bodies.splice(at, 1);
    this.before.delete(body);
  }

  /** What a body is lying on, as of the last substep: the chip under it face to face, the table (null), or nothing (undefined). */
  support(body: ChipBody): ChipBody | null | undefined {
    let table = false;
    for (const c of this.contacts) {
      if (c.a === body && c.under) return c.b;
      if (c.a === body && !c.b && c.nz > 0.5) table = true;
    }
    return table ? null : undefined;
  }

  /** Whether everything has stopped. */
  get settled(): boolean {
    return this.bodies.every((b) => b.asleep);
  }

  /** Runs the world on by `seconds` of time, in whole steps; what is left over waits for the next call. */
  advance(seconds: number): number {
    const dt = 1 / this.rate;
    // Never more than a quarter second at once: a tab come back from the background does not freeze for it.
    this.owed = Math.min(this.owed + Math.max(0, seconds), 0.25);
    let n = 0;
    while (this.owed >= dt) {
      this.step();
      this.owed -= dt;
      n++;
    }
    return n;
  }

  /** Steps until everything sleeps, or `maxSeconds` pass. Returns the steps taken. */
  settle(maxSeconds = 10): number {
    const most = Math.ceil(maxSeconds * this.rate);
    let n = 0;
    while (!this.settled && n < most) { this.step(); n++; }
    return n;
  }

  /**
   * One step, in substeps - more of them while anything moves fast, so that
   * nothing goes more than a third of a chip's thickness in one, and a chip
   * thrown at a stack lands on it rather than passing through.
   */
  step(): void {
    const dt = 1 / this.rate;
    let fastest = 0;
    let thinnest = Infinity;
    for (const b of this.bodies) {
      thinnest = Math.min(thinnest, b.half * 2);
      if (!moves(b)) continue;
      fastest = Math.max(fastest, Math.hypot(b.vx, b.vy, b.vz) + Math.hypot(b.wx, b.wy, b.wz) * b.radius);
    }
    const h0 = dt / this.substeps;
    const parts = Math.max(this.substeps, Math.min(this.substeps * 6, Math.ceil((fastest * dt) / (thinnest / 3))));
    const h = dt / parts;
    void h0;
    const start = this.startOfStep;
    for (const b of this.bodies) {
      if (!moves(b)) continue;
      start.set(b, { x: b.x, y: b.y, z: b.z, q: b.q });
    }
    for (let i = 0; i < parts; i++) this.substep(h);
    this.steps++;
    this.rest(dt);
  }

  /** Where each body was when the step began: whether it is still is how far it went in the whole step. */
  private readonly startOfStep = new Map<ChipBody, Before>();

  private substep(h: number): void {
    // Move everything on by its speed, remembering where it was.
    for (const b of this.bodies) {
      if (!moves(b)) continue;
      let was = this.before.get(b);
      if (!was) { was = { x: 0, y: 0, z: 0, q: b.q }; this.before.set(b, was); }
      was.x = b.x; was.y = b.y; was.z = b.z; was.q = b.q;
      b.vz -= this.gravity * h;
      b.x += b.vx * h;
      b.y += b.vy * h;
      b.z += b.vz * h;
      b.q = turned(b.q, b.wx * h, b.wy * h, b.wz * h);
      b.sync();
    }
    this.findContacts();
    // Push every overlap apart, by moving the bodies: from the table up, so
    // a stack is set on its feet before what is on it, a few times round,
    // up then down, so what each push did reaches the whole column.
    const all = this.contacts;
    all.sort(lowestFirst);
    for (let k = 0; k < this.iterations; k++) {
      if (k % 2 === 0) for (let i = 0; i < all.length; i++) this.solvePosition(all[i], false);
      else for (let i = all.length - 1; i >= 0; i--) this.solvePosition(all[i], false);
    }
    // And once more from the table up with each chip under another held
    // still (shock propagation): what holds the column up is then never
    // pushed back down by what it holds, and a stack of twenty stands as
    // squarely as a stack of two.
    for (let i = 0; i < all.length; i++) this.solvePosition(all[i], true);
    // Speeds from how far each went.
    for (const b of this.bodies) {
      if (!moves(b)) continue;
      const was = this.before.get(b)!;
      b.vx = (b.x - was.x) / h;
      b.vy = (b.y - was.y) / h;
      b.vz = (b.z - was.z) / h;
      // dq = q * conj(q before); w = 2 dq.xyz / h, the short way round.
      const q = b.q, p = was.q;
      const dw = q.w * p.w + q.x * p.x + q.y * p.y + q.z * p.z;
      const dx = -q.w * p.x + q.x * p.w - q.y * p.z + q.z * p.y;
      const dy = -q.w * p.y + q.x * p.z + q.y * p.w - q.z * p.x;
      const dz = -q.w * p.z - q.x * p.y + q.y * p.x + q.z * p.w;
      const s = dw >= 0 ? 2 / h : -2 / h;
      b.wx = dx * s; b.wy = dy * s; b.wz = dz * s;
    }
    // Then friction that slides, and bounce, on those speeds.
    for (const c of all) this.solveVelocity(c, h);
  }

  /** Stacks broken into their chips, since the game last looked: it takes them with `takeBroken`. */
  private broken: { stack: ChipBody; chips: ChipBody[] }[] = [];

  /** The stacks that have broken since last asked, and the chips each became. */
  takeBroken(): { stack: ChipBody; chips: ChipBody[] }[] {
    const out = this.broken;
    this.broken = [];
    return out;
  }

  /**
   * A stack tipped past standing breaks into its chips, each where it was in
   * the column and moving as that part of the column moved - and from then
   * on each falls its own way.
   */
  breakStack(stack: ChipBody): ChipBody[] {
    if (stack.count < 2) return [stack];
    this.remove(stack);
    const m = stack.m;
    const chips: ChipBody[] = [];
    const pose = stack.pose();
    for (let i = 0; i < stack.count; i++) {
      const along = -stack.half + stack.chip * (i + 0.5);
      const rx = m[2] * along, ry = m[5] * along, rz = m[8] * along;
      const chip = new ChipBody({
        x: stack.x + rx, y: stack.y + ry, z: stack.z + rz,
        radius: stack.radius, thickness: stack.chip, angle: pose.angle, tilt: pose.tilt, turn: pose.turn,
        vx: stack.vx + stack.wy * rz - stack.wz * ry,
        vy: stack.vy + stack.wz * rx - stack.wx * rz,
        vz: stack.vz + stack.wx * ry - stack.wy * rx,
        wx: stack.wx, wy: stack.wy, wz: stack.wz,
        tag: stack.tags[i],
      });
      chip.q = stack.q;
      chip.sync();
      chips.push(this.add(chip));
    }
    this.broken.push({ stack, chips });
    return chips;
  }

  /**
   * How far a stack can tip and still be a stack, as the cosine of the angle:
   * past the angle its chips start to slide on each other (friction's), or
   * past the point its weight is over its edge and it goes over, whichever
   * comes first.
   */
  private breakingPoint(b: ChipBody): number {
    const slide = Math.atan(this.frictionChip);
    const over = Math.atan(b.radius / b.half);
    return Math.cos(Math.min(b.breakTilt ?? slide, slide, over));
  }

  /** Once a whole step: a little drag, and groups of touching chips that have stopped put to sleep. */
  private rest(dt: number): void {
    // A stack tipped further than it can come back from goes over as chips.
    for (const b of [...this.bodies]) {
      if (b.count > 1 && moves(b) && Math.abs(b.m[8]) < this.breakingPoint(b)) this.breakStack(b);
    }
    for (const b of this.bodies) {
      if (!moves(b)) continue;
      // Air, and felt: what keeps a chip on its edge from rolling for ever.
      const spin = Math.exp(-dt * 0.6);
      b.wx *= spin; b.wy *= spin; b.wz *= spin;
      // Not the last substep's speed, which a resting chip pressed on from
      // above has plenty of, but how far it went in the whole step.
      const was = this.startOfStep.get(b);
      let speed = Math.hypot(b.vx, b.vy, b.vz);
      let turning = Math.hypot(b.wx, b.wy, b.wz);
      if (was) {
        speed = Math.hypot(b.x - was.x, b.y - was.y, b.z - was.z) / dt;
        const q = b.q, p = was.q;
        const dot = Math.min(1, Math.abs(q.w * p.w + q.x * p.x + q.y * p.y + q.z * p.z));
        turning = (2 * Math.acos(dot)) / dt;
      }
      if (speed < STILL_SPEED && turning < STILL_SPIN) b.still += dt;
      else b.still = 0;
    }
    // Touching chips sleep together or not at all: a chip never sleeps under
    // one still settling on it.
    const root = new Map<ChipBody, ChipBody>();
    const find = (x: ChipBody): ChipBody => {
      let r = x;
      for (let up = root.get(r); up && up !== r; up = root.get(r)) r = up;
      root.set(x, r);
      return r;
    };
    for (const b of this.bodies) root.set(b, b);
    for (const c of this.contacts) {
      if (!c.b || c.b.fixed) continue;
      const ra = find(c.a), rb = find(c.b);
      if (ra !== rb) root.set(ra, rb);
    }
    const restless = new Set<ChipBody>();
    for (const b of this.bodies) if (moves(b) && b.still < SLEEP_AFTER) restless.add(find(b));
    for (const b of this.bodies) {
      if (!moves(b) || restless.has(find(b))) continue;
      b.asleep = true;
      b.vx = b.vy = b.vz = 0;
      b.wx = b.wy = b.wz = 0;
    }
  }

  // --- finding contacts --------------------------------------------------------

  private findContacts(): void {
    for (const c of this.contacts) this.spare.push(c);
    this.contacts.length = 0;
    // The table: any point of a chip under it.
    for (const b of this.bodies) {
      if (!moves(b)) continue;
      const sum = this.gather;
      sum.reset();
      this.eachPoint(b, 1, (px, py, pz) => { if (pz < 0) sum.add(px, py, pz, -pz); });
      if (sum.weight > 0) {
        const [px, py, pz, depth] = sum.point();
        this.addContact(b, null, px, py, pz, 0, 0, 1, depth, this.bounceTable, this.frictionTable);
      }
    }
    // The rails: the furthest point of a chip past each, pushed back in.
    const rails = this.bounds;
    if (rails) {
      for (const b of this.bodies) {
        if (!moves(b)) continue;
        const ex = extent(b, 0), ey = extent(b, 1);
        const walls: [number, number, number][] = [
          [rails.left - (b.x - ex), 1, 0], [(b.x + ex) - rails.right, -1, 0],
          [rails.top - (b.y - ey), 0, 1], [(b.y + ey) - rails.bottom, 0, -1],
        ];
        for (const [depth, nx, ny] of walls) {
          if (depth <= 0) continue;
          const px = nx > 0 ? b.x - ex : nx < 0 ? b.x + ex : b.x;
          const py = ny > 0 ? b.y - ey : ny < 0 ? b.y + ey : b.y;
          this.addContact(b, null, px, py, b.z, nx, ny, 0, depth, this.bounceRail, this.frictionTable);
        }
      }
    }
    const bodies = this.bodies;
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      for (let j = i + 1; j < bodies.length; j++) {
        const b = bodies[j];
        if (!moves(a) && !moves(b)) continue;
        // Boxes first: two flat chips in a stack only meet the ones next to them.
        if (Math.abs(a.z - b.z) > extent(a, 2) + extent(b, 2)) continue;
        if (Math.abs(a.x - b.x) > extent(a, 0) + extent(b, 0)) continue;
        if (Math.abs(a.y - b.y) > extent(a, 1) + extent(b, 1)) continue;
        // Edge to edge only where a stack is one of them: a chip thrown at a
        // stack must hit it. Between loose chips, only one lying on another
        // counts - a heap of separate chips propped on each other's edges is
        // what a solver like this jitters over for ever, and spends a frame on.
        if (!this.faceToFace(a, b) && (a.count > 1 || b.count > 1 || a.fixed || b.fixed)) {
          this.pointsInside(a, b);
          this.pointsInside(b, a);
        }
      }
    }
  }

  /** Each of a body's sample points in the board's frame: a ring round each rim, and each face's middle. */
  private eachPoint(b: ChipBody, rimScale: number, f: (x: number, y: number, z: number, i: number) => void, onlySide = 0): void {
    const m = b.m;
    const n = this.rimPoints;
    const r = b.radius * rimScale;
    let i = 0;
    for (const side of [1, -1]) {
      if (onlySide && side !== onlySide) { i += n + 1; continue; }
      const lz = side * b.half;
      for (let k = 0; k <= n; k++, i++) {
        let lx = 0, ly = 0;
        if (k < n) {
          const ang = (k / n) * Math.PI * 2;
          lx = Math.cos(ang) * r;
          ly = Math.sin(ang) * r;
        }
        f(b.x + m[0] * lx + m[1] * ly + m[2] * lz, b.y + m[3] * lx + m[4] * ly + m[5] * lz, b.z + m[6] * lx + m[7] * ly + m[8] * lz, i);
      }
    }
  }

  /**
   * Two chips face to face, one on the other - nearly every contact in a
   * game: one normal for the pair (the lower one's axis, upwards), and the
   * upper one's facing rim and middle held out of the lower one's cap. One
   * normal is what lets a stack stand: points each pushed out of the other
   * chip their own shortest way push some of them sideways. False when they
   * are not face to face, or have gone too far into each other to say.
   */
  private faceToFace(a: ChipBody, b: ChipBody): boolean {
    const [ax, ay, az] = a.up;
    const [bx, by, bz] = b.up;
    if (Math.abs(ax * bx + ay * by + az * bz) < 0.85) return false;
    const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
    const along = dx * bx + dy * by + dz * bz;
    const across2 = Math.max(0, dx * dx + dy * dy + dz * dz - along * along);
    const top = along > 0 ? a : b;
    const bottom = along > 0 ? b : a;
    // The upper one's middle over the lower one's face, and above it: lying
    // on it. Beside it, or sunk into its side, the edges meet - the points.
    if (across2 > bottom.radius * bottom.radius || Math.abs(along) < bottom.half) return false;
    // Up is the lower one's axis, turned to point at the upper one: it is the
    // one held, by the table or the chips under it. The upper one's own axis
    // tips with it, and would push it further over.
    const [lx, ly, lz] = bottom.up;
    const toward = (top.x - bottom.x) * lx + (top.y - bottom.y) * ly + (top.z - bottom.z) * lz >= 0 ? 1 : -1;
    const ux = lx * toward, uy = ly * toward, uz = lz * toward;
    const tm = top.m;
    const facing = tm[2] * ux + tm[5] * uy + tm[8] * uz > 0 ? -1 : 1;
    const br = bottom.radius;
    const sum = this.gather;
    sum.reset();
    // Every point of the face, overhanging or not: leaving out the ones past
    // the lower one's edge would set the middle of the contact off the
    // chip's own, and a chip landing flat would come away spinning.
    this.eachPoint(top, 0.98, (px, py, pz) => {
      const wx = px - bottom.x, wy = py - bottom.y, wz = pz - bottom.z;
      const depth = bottom.half - (wx * ux + wy * uy + wz * uz);
      if (depth > 0) sum.add(px, py, pz, depth);
    }, facing);
    if (sum.weight > 0) {
      let [px, py, pz, depth] = sum.point();
      // But pushed only where there is something under it: on the lower one's face.
      const wx = px - bottom.x, wy = py - bottom.y, wz = pz - bottom.z;
      const height = wx * ux + wy * uy + wz * uz;
      const rx = wx - ux * height, ry = wy - uy * height, rz = wz - uz * height;
      const out = Math.sqrt(rx * rx + ry * ry + rz * rz);
      const most = br * 0.95;
      if (out > most) {
        const k = most / out;
        px = bottom.x + ux * height + rx * k; py = bottom.y + uy * height + ry * k; pz = bottom.z + uz * height + rz * k;
      }
      this.addContact(top, bottom, px, py, pz, ux, uy, uz, depth, this.bounceChip, this.frictionChip, true);
    }
    return true;
  }

  /** Each point of `a` inside `b`: held out of `b` the shortest way. For chips that meet edge first. */
  private pointsInside(a: ChipBody, b: ChipBody): void {
    const m = b.m;
    this.eachPoint(a, 0.9, (px, py, pz) => {
      const wx = px - b.x, wy = py - b.y, wz = pz - b.z;
      const lx = m[0] * wx + m[3] * wy + m[6] * wz;
      const ly = m[1] * wx + m[4] * wy + m[7] * wz;
      const lz = m[2] * wx + m[5] * wy + m[8] * wz;
      const across = Math.sqrt(lx * lx + ly * ly);
      const outCap = b.half - Math.abs(lz);
      const outRim = b.radius - across;
      if (outCap <= 0 || outRim <= 0) return;
      if (outCap <= outRim || across < 1e-6) {
        const s = lz >= 0 ? 1 : -1;
        this.addContact(a, b, px, py, pz, m[2] * s, m[5] * s, m[8] * s, outCap, this.bounceChip, this.frictionChip);
      } else {
        const ux = lx / across, uy = ly / across;
        this.addContact(a, b, px, py, pz, m[0] * ux + m[1] * uy, m[3] * ux + m[4] * uy, m[6] * ux + m[7] * uy, outRim,
          this.bounceChip, this.frictionChip);
      }
    });
  }

  /** A contact at point p of `a`, which must come out along n by `depth`: to p + n·depth, a point of `b`'s (or the table's). */
  private addContact(a: ChipBody, b: ChipBody | null, px: number, py: number, pz: number,
    nx: number, ny: number, nz: number, depth: number, bounce: number, friction: number, under = false): void {
    // Touched by something awake, a body asleep wakes.
    if (a.asleep && !a.fixed) a.wake();
    if (b && b.asleep && !b.fixed) b.wake();
    const c = this.spare.pop() ?? {
      a, b, lax: 0, lay: 0, laz: 0, lbx: 0, lby: 0, lbz: 0, nx: 0, ny: 0, nz: 0, lambda: 0, closing: 0, bounce: 0, friction: 0, height: 0, under: false,
    };
    c.a = a; c.b = b;
    c.nx = nx; c.ny = ny; c.nz = nz;
    c.lambda = 0;
    c.bounce = bounce;
    c.friction = friction;
    c.height = pz;
    c.under = under;
    toLocal(a, px, py, pz, this.t3);
    c.lax = this.t3[0]; c.lay = this.t3[1]; c.laz = this.t3[2];
    const qx = px + nx * depth, qy = py + ny * depth, qz = pz + nz * depth;
    if (b) {
      toLocal(b, qx, qy, qz, this.t3);
      c.lbx = this.t3[0]; c.lby = this.t3[1]; c.lbz = this.t3[2];
    } else { c.lbx = qx; c.lby = qy; c.lbz = qz; }
    // How fast they close, before anything is solved: what a bounce gives back.
    c.closing = this.normalSpeed(c);
    this.contacts.push(c);
  }

  // --- solving -----------------------------------------------------------------

  /** Point a and point b of a contact, in the board's frame, now. */
  private ends(c: Contact, pa: [number, number, number], pb: [number, number, number]): void {
    toWorld(c.a, c.lax, c.lay, c.laz, pa);
    if (c.b) toWorld(c.b, c.lbx, c.lby, c.lbz, pb);
    else { pb[0] = c.lbx; pb[1] = c.lby; pb[2] = c.lbz; }
  }

  private readonly pa: [number, number, number] = [0, 0, 0];
  private readonly pb: [number, number, number] = [0, 0, 0];

  /** How hard a body resists a push at r along d: 1/m + (r×d)·I⁻¹(r×d). 0 if it does not move. */
  private resistance(b: ChipBody | null, rx: number, ry: number, rz: number, dx: number, dy: number, dz: number): number {
    if (!b || !moves(b)) return 0;
    const cx = ry * dz - rz * dy, cy = rz * dx - rx * dz, cz = rx * dy - ry * dx;
    b.applyInvInertia(cx, cy, cz, this.t3);
    return b.invMass + cx * this.t3[0] + cy * this.t3[1] + cz * this.t3[2];
  }

  /** Moves and turns a body by a positional push p at r from its centre (sign +1, or -1 for the other side). */
  private shove(b: ChipBody, rx: number, ry: number, rz: number, px: number, py: number, pz: number, sign: number): void {
    if (!moves(b)) return;
    b.x += sign * px * b.invMass;
    b.y += sign * py * b.invMass;
    b.z += sign * pz * b.invMass;
    b.applyInvInertia(ry * pz - rz * py, rz * px - rx * pz, rx * py - ry * px, this.t3);
    b.q = turned(b.q, sign * this.t3[0], sign * this.t3[1], sign * this.t3[2]);
    b.sync();
  }

  private solvePosition(c: Contact, shock: boolean): void {
    const pa = this.pa, pb = this.pb;
    this.ends(c, pa, pb);
    const depth = (pb[0] - pa[0]) * c.nx + (pb[1] - pa[1]) * c.ny + (pb[2] - pa[2]) * c.nz;
    if (depth <= 0) return;
    const a = c.a, b = c.b;
    const rax = pa[0] - a.x, ray = pa[1] - a.y, raz = pa[2] - a.z;
    const rbx = b ? pb[0] - b.x : 0, rby = b ? pb[1] - b.y : 0, rbz = b ? pb[2] - b.z : 0;
    const held = shock && c.under;
    const w = this.resistance(a, rax, ray, raz, c.nx, c.ny, c.nz) + (held ? 0 : this.resistance(b, rbx, rby, rbz, c.nx, c.ny, c.nz));
    if (w <= 0) return;
    const lambda = depth / w;
    c.lambda += lambda;
    const px = c.nx * lambda, py = c.ny * lambda, pz = c.nz * lambda;
    this.shove(a, rax, ray, raz, px, py, pz, 1);
    if (b && !held) this.shove(b, rbx, rby, rbz, px, py, pz, -1);
    // Friction is all in the velocity pass, which stops a slide outright when
    // it can: a positional one as well fought the table's against the chip's.
  }

  /** How fast point a is coming into point b along the normal (negative: closing). */
  private normalSpeed(c: Contact): number {
    const pa = this.pa, pb = this.pb;
    this.ends(c, pa, pb);
    const v = this.relativeVelocity(c, pa, pb);
    return v[0] * c.nx + v[1] * c.ny + v[2] * c.nz;
  }

  private readonly rv: [number, number, number] = [0, 0, 0];

  private relativeVelocity(c: Contact, pa: [number, number, number], pb: [number, number, number]): [number, number, number] {
    const a = c.a;
    const rax = pa[0] - a.x, ray = pa[1] - a.y, raz = pa[2] - a.z;
    let vx = a.vx + a.wy * raz - a.wz * ray;
    let vy = a.vy + a.wz * rax - a.wx * raz;
    let vz = a.vz + a.wx * ray - a.wy * rax;
    const b = c.b;
    if (b) {
      const rbx = pb[0] - b.x, rby = pb[1] - b.y, rbz = pb[2] - b.z;
      vx -= b.vx + b.wy * rbz - b.wz * rby;
      vy -= b.vy + b.wz * rbx - b.wx * rbz;
      vz -= b.vz + b.wx * rby - b.wy * rbx;
    }
    this.rv[0] = vx; this.rv[1] = vy; this.rv[2] = vz;
    return this.rv;
  }

  /** After the speeds are read back: sliding friction, and a bounce off anything hit hard. */
  private solveVelocity(c: Contact, h: number): void {
    if (c.lambda <= 0) return;
    const pa = this.pa, pb = this.pb;
    this.ends(c, pa, pb);
    const v = this.relativeVelocity(c, pa, pb);
    const vn = v[0] * c.nx + v[1] * c.ny + v[2] * c.nz;
    let dx = 0, dy = 0, dz = 0;
    // Sliding: slowed by friction, never past stopping.
    const tx = v[0] - c.nx * vn, ty = v[1] - c.ny * vn, tz = v[2] - c.nz * vn;
    const vt = Math.sqrt(tx * tx + ty * ty + tz * tz);
    if (vt > 1e-9) {
      const normalForce = c.lambda / (h * h);
      const slow = Math.min(h * c.friction * normalForce, vt);
      dx -= (tx / vt) * slow; dy -= (ty / vt) * slow; dz -= (tz / vt) * slow;
    }
    // Bounce: only off a real hit, so resting chips do not buzz.
    const bounce = Math.abs(c.closing) > 2 * this.gravity * h * 4 ? c.bounce : 0;
    const want = Math.max(-bounce * c.closing, 0);
    const dn = want - vn;
    dx += c.nx * dn; dy += c.ny * dn; dz += c.nz * dn;
    const dv = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (dv < 1e-9) return;
    const ux = dx / dv, uy = dy / dv, uz = dz / dv;
    const a = c.a, b = c.b;
    const rax = pa[0] - a.x, ray = pa[1] - a.y, raz = pa[2] - a.z;
    const rbx = b ? pb[0] - b.x : 0, rby = b ? pb[1] - b.y : 0, rbz = b ? pb[2] - b.z : 0;
    const w = this.resistance(a, rax, ray, raz, ux, uy, uz) + this.resistance(b, rbx, rby, rbz, ux, uy, uz);
    if (w <= 0) return;
    const j = dv / w;
    const ix = ux * j, iy = uy * j, iz = uz * j;
    if (moves(a)) {
      a.vx += ix * a.invMass; a.vy += iy * a.invMass; a.vz += iz * a.invMass;
      a.applyInvInertia(ray * iz - raz * iy, raz * ix - rax * iz, rax * iy - ray * ix, this.t3);
      a.wx += this.t3[0]; a.wy += this.t3[1]; a.wz += this.t3[2];
    }
    if (b && moves(b)) {
      b.vx -= ix * b.invMass; b.vy -= iy * b.invMass; b.vz -= iz * b.invMass;
      b.applyInvInertia(rby * iz - rbz * iy, rbz * ix - rbx * iz, rbx * iy - rby * ix, this.t3);
      b.wx -= this.t3[0]; b.wy -= this.t3[1]; b.wz -= this.t3[2];
    }
  }
}

/** How far a body reaches from its centre along one of the board's axes. */
function extent(b: ChipBody, axis: 0 | 1 | 2): number {
  const a = Math.abs(b.m[axis * 3 + 2]);
  return b.half * a + b.radius * Math.sqrt(Math.max(0, 1 - a * a));
}

/** q turned by the small rotation vector (x, y, z): q + ½ (0, v) q, made unit again. */
function turned(q: Quat, x: number, y: number, z: number): Quat {
  const hx = x * 0.5, hy = y * 0.5, hz = z * 0.5;
  const nw = q.w - hx * q.x - hy * q.y - hz * q.z;
  const nx = q.x + hx * q.w + hy * q.z - hz * q.y;
  const ny = q.y - hx * q.z + hy * q.w + hz * q.x;
  const nz = q.z + hx * q.y - hy * q.x + hz * q.w;
  const len = Math.sqrt(nw * nw + nx * nx + ny * ny + nz * nz);
  return { w: nw / len, x: nx / len, y: ny / len, z: nz / len };
}

function toLocal(b: ChipBody, px: number, py: number, pz: number, out: [number, number, number]): void {
  const m = b.m;
  const wx = px - b.x, wy = py - b.y, wz = pz - b.z;
  out[0] = m[0] * wx + m[3] * wy + m[6] * wz;
  out[1] = m[1] * wx + m[4] * wy + m[7] * wz;
  out[2] = m[2] * wx + m[5] * wy + m[8] * wz;
}

function toWorld(b: ChipBody, lx: number, ly: number, lz: number, out: [number, number, number]): void {
  const m = b.m;
  out[0] = b.x + m[0] * lx + m[1] * ly + m[2] * lz;
  out[1] = b.y + m[3] * lx + m[4] * ly + m[5] * lz;
  out[2] = b.z + m[6] * lx + m[7] * ly + m[8] * lz;
}


/**
 * The points of a face that touch, as one contact: at their middle, weighted
 * by how deep each is, as deep as they are on the whole. Solved one point at
 * a time, the first point solved would always turn the chip its own way - a
 * stack walked sideways, step by step. As one, a chip lying level is pushed
 * straight back, and one lying tipped is pushed at its low side, which rights it.
 */
class Gather {
  weight = 0;
  private x = 0; private y = 0; private z = 0; private deep = 0;
  reset(): void { this.weight = 0; this.x = 0; this.y = 0; this.z = 0; this.deep = 0; }
  add(x: number, y: number, z: number, depth: number): void {
    this.weight += depth;
    this.x += x * depth; this.y += y * depth; this.z += z * depth;
    this.deep += depth * depth;
  }
  point(): [number, number, number, number] {
    const w = this.weight;
    return [this.x / w, this.y / w, this.z / w, this.deep / w];
  }
}
