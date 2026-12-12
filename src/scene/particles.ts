import type { Board } from './board.js';
import type { Sprite } from './sprite.js';
import { parseColor } from '../ui/format.js';
import { prefersReducedMotion } from '../ui/motion.js';

// Particles: confetti over a won game, sparks off a card that lands home, a
// puff of dust where a pile was cleared.
//
// **An effect is data.** `ParticleEffect` is a plain object - how many, how
// fast, which way, how they fall, fade, shrink and turn, in which colours -
// so a game can keep its effects in a file, an editor can edit one, and the
// same effect looks the same every time it is described the same way.
//
// **Where a particle is, is worked out, not stepped.** Each particle is
// rolled once when it is let out (its speed, direction, life, colour, spin)
// and from then on its place at any moment is a closed form of the time
// since: speed slowed by drag, plus gravity, plus a flutter for confetti.
// `particleAt` is that sum, pure, so the motion is tested without a GPU and
// a slow frame never makes a particle tunnel or speed up.
//
// **Drawn as sprites** - the cards' own instanced draw call - of one small
// white picture per shape, shared through the atlas, tinted to each
// particle's colour; `additive` adds their light to the felt instead of
// covering it (sparks, glints). They are above the cards and under a card
// in the hand.
//
// **Not part of the game.** Nothing about them is in a snapshot or undone.
// With `prefers-reduced-motion` they do not fly: a few appear where they
// were let out and fade.

/** What each particle is drawn as. */
export type ParticleShape = 'dot' | 'spark' | 'star' | 'square' | 'ring' | 'confetti' | 'heart' | 'diamond';

export const PARTICLE_SHAPES: readonly ParticleShape[] = ['dot', 'spark', 'star', 'square', 'ring', 'confetti', 'heart', 'diamond'];

/** A range: a value is rolled between the two, inclusive. */
export type Range = readonly [number, number];

export interface ParticleEffect {
  shape: ParticleShape;
  /** How many particles. */
  count: number;
  /** Milliseconds over which they are let out; 0, all at once. */
  spawn: number;
  /** How long each one lives, ms. */
  life: Range;
  /** How fast each one sets off, board units a second. */
  speed: Range;
  /** Which way they set off, in degrees: 0 right, -90 up, 90 down. */
  angle: number;
  /** How wide the cone they set off in, in degrees: 360 every way. */
  spread: number;
  /** Board units a second, a second: positive falls down the table. */
  gravity: number;
  /** How much of its speed a particle loses each second, 0-1: 0 none, 0.9 most. */
  drag: number;
  /** Its size, board units: as it starts, and as it ends. */
  size: Range;
  /** How fast it turns, degrees a second: rolled between the two. */
  spin: Range;
  /** Its opacity as it starts, and as it ends. */
  alpha: Range;
  /** Its colour: one of these, picked for each particle. CSS colours. */
  colors: readonly string[];
  /** 0 covers what is under it, 1 adds its light. */
  additive: number;
  /** They are let out anywhere within this many board units of the point. */
  radius: number;
  /** A sideways wobble as it falls, board units: confetti, leaves. 0 none. */
  flutter: number;
}

/** One particle, as rolled when it was let out. */
export interface ParticleSeed {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** When, after the burst began, it is let out (ms). */
  born: number;
  life: number;
  angle: number;
  spin: number;
  color: number;
  /** Where in its wobble it starts, 0-2π. */
  phase: number;
}

/** Where a particle is, at a moment of its life. */
export interface ParticleState {
  x: number;
  y: number;
  size: number;
  alpha: number;
  angle: number;
  /** 0 just let out, 1 gone. */
  age: number;
}

const roll = (r: Range, random: () => number) => r[0] + (r[1] - r[0]) * random();
const DEG = Math.PI / 180;

/** Rolls an effect's particles, let out at (x, y). */
export function seedParticles(effect: ParticleEffect, x: number, y: number, random: () => number = Math.random): ParticleSeed[] {
  const colors = effect.colors.length ? effect.colors.map((c) => parseColor(c)) : [0xffffff];
  const count = Math.max(0, Math.round(effect.count));
  return Array.from({ length: count }, (_, i) => {
    const heading = (effect.angle + (random() - 0.5) * effect.spread) * DEG;
    const speed = roll(effect.speed, random);
    const r = effect.radius * Math.sqrt(random());
    const at = random() * Math.PI * 2;
    return {
      x: x + Math.cos(at) * r, y: y + Math.sin(at) * r,
      vx: Math.cos(heading) * speed, vy: Math.sin(heading) * speed,
      born: count > 1 ? (effect.spawn * i) / (count - 1) : 0,
      life: Math.max(1, roll(effect.life, random)),
      angle: random() * 360, spin: roll(effect.spin, random),
      color: colors[Math.floor(random() * colors.length) % colors.length],
      phase: random() * Math.PI * 2,
    };
  });
}

/**
 * A particle `t` ms after the burst began, or undefined before it is let out
 * and after its life. Drag slows it exponentially - the distance it covers
 * is v(1 - e^-kt)/k - gravity adds ½gt², the flutter a sine across its way.
 */
export function particleAt(effect: ParticleEffect, p: ParticleSeed, t: number): ParticleState | undefined {
  const local = t - p.born;
  if (local < 0 || local > p.life) return undefined;
  const s = local / 1000;
  const age = local / p.life;
  const drag = Math.min(0.999, Math.max(0, effect.drag));
  const k = drag > 0 ? -Math.log(1 - drag) : 0;
  const travelled = k > 0 ? (1 - Math.exp(-k * s)) / k : s;
  const wobble = effect.flutter ? Math.sin(p.phase + s * 7) * effect.flutter * Math.min(1, s * 3) : 0;
  return {
    x: p.x + p.vx * travelled + wobble,
    y: p.y + p.vy * travelled + 0.5 * effect.gravity * s * s,
    size: effect.size[0] + (effect.size[1] - effect.size[0]) * age,
    alpha: Math.max(0, Math.min(1, effect.alpha[0] + (effect.alpha[1] - effect.alpha[0]) * age)),
    angle: p.angle + p.spin * s,
    age,
  };
}

/** How long a burst lasts: its last particle's birth and life. */
export function burstLength(seeds: readonly ParticleSeed[]): number {
  return seeds.reduce((most, p) => Math.max(most, p.born + p.life), 0);
}

/** The effect as someone who would rather nothing flew asks to see it: a few, still, fading. */
export function stillEffect(effect: ParticleEffect): ParticleEffect {
  return { ...effect, count: Math.ceil(effect.count / 4), speed: [0, 0], gravity: 0, flutter: 0, spin: [0, 0], spawn: 0 };
}

const TEXTURE = 32;

/** Each shape, painted white on 32px, to be tinted. */
function paintShape(shape: ParticleShape, pen: CanvasRenderingContext2D, w: number, h: number): void {
  const cx = w / 2;
  const cy = h / 2;
  const r = Math.min(w, h) / 2 - 1;
  pen.fillStyle = '#fff';
  pen.strokeStyle = '#fff';
  switch (shape) {
    case 'dot': {
      // Soft: bright in the middle, gone at the edge.
      const g = pen.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.45, 'rgba(255,255,255,0.75)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      pen.fillStyle = g;
      pen.fillRect(0, 0, w, h);
      return;
    }
    case 'spark': {
      // A streak, long across: it is drawn along the way it flies.
      const g = pen.createLinearGradient(0, cy, w, cy);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.7, 'rgba(255,255,255,0.9)');
      g.addColorStop(1, 'rgba(255,255,255,1)');
      pen.fillStyle = g;
      pen.beginPath();
      pen.ellipse(cx, cy, r, r / 4, 0, 0, Math.PI * 2);
      pen.fill();
      return;
    }
    case 'star': {
      pen.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rr = i % 2 ? r * 0.42 : r;
        pen.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      pen.closePath();
      pen.fill();
      return;
    }
    case 'square':
      pen.fillRect(cx - r * 0.8, cy - r * 0.8, r * 1.6, r * 1.6);
      return;
    case 'confetti':
      pen.fillRect(cx - r, cy - r * 0.45, r * 2, r * 0.9);
      return;
    case 'ring':
      pen.lineWidth = r * 0.28;
      pen.beginPath();
      pen.arc(cx, cy, r * 0.8, 0, Math.PI * 2);
      pen.stroke();
      return;
    case 'diamond':
      pen.beginPath();
      pen.moveTo(cx, cy - r);
      pen.lineTo(cx + r * 0.7, cy);
      pen.lineTo(cx, cy + r);
      pen.lineTo(cx - r * 0.7, cy);
      pen.closePath();
      pen.fill();
      return;
    case 'heart':
      pen.beginPath();
      pen.moveTo(cx, cy + r * 0.85);
      pen.bezierCurveTo(cx - r * 1.3, cy - r * 0.1, cx - r * 0.6, cy - r * 1.05, cx, cy - r * 0.35);
      pen.bezierCurveTo(cx + r * 0.6, cy - r * 1.05, cx + r * 1.3, cy - r * 0.1, cx, cy + r * 0.85);
      pen.fill();
      return;
  }
}

/** Above the cards, under one being dragged. */
const PARTICLE_DEPTH = 1_500_000;

interface Live {
  effect: ParticleEffect;
  seeds: ParticleSeed[];
  sprites: (Sprite | undefined)[];
  started: number;
  length: number;
  resolve: () => void;
}

export interface BurstOptions {
  /** Override the system's reduced-motion setting. */
  reducedMotion?: boolean;
  /** Its own random, for a burst that must look the same every time (a test, a replay). */
  random?: () => number;
}

/** A board's particles. Get it with `particlesOf(board)`. */
export class Particles {
  private readonly live = new Set<Live>();
  private release: (() => void) | undefined;
  private readonly onUpdate = () => this.update();
  private destroyed = false;

  constructor(readonly board: Board) {
    board.once('destroy', () => this.destroy());
  }

  /** How many particles are on the board now. */
  get count(): number {
    let n = 0;
    for (const burst of this.live) for (const s of burst.sprites) if (s) n++;
    return n;
  }

  /** Lets an effect's particles out at (x, y). Resolves when the last has gone. */
  burst(effect: ParticleEffect, x: number, y: number, options: BurstOptions = {}): Promise<void> {
    if (this.destroyed) return Promise.resolve();
    const still = options.reducedMotion ?? prefersReducedMotion();
    const used = still ? stillEffect(effect) : effect;
    const seeds = seedParticles(used, x, y, options.random);
    if (!seeds.length) return Promise.resolve();
    return new Promise<void>((resolve) => {
      this.live.add({ effect: used, seeds, sprites: seeds.map(() => undefined), started: this.board.now, length: burstLength(seeds), resolve });
      if (!this.release) {
        this.release = this.board.keepAwake();
        this.board.on('update', this.onUpdate);
      }
      this.update();
    });
  }

  /** Every particle gone, now. */
  clear(): void {
    for (const burst of [...this.live]) this.finish(burst);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.clear();
    this.destroyed = true;
  }

  private update(): void {
    const now = this.board.now;
    for (const burst of [...this.live]) {
      const t = now - burst.started;
      burst.seeds.forEach((seed, i) => {
        const state = particleAt(burst.effect, seed, t);
        let sprite = burst.sprites[i];
        if (!state) {
          if (sprite) { sprite.destroy(); burst.sprites[i] = undefined; }
          return;
        }
        if (!sprite) {
          sprite = this.board.graphic(TEXTURE, TEXTURE, (pen, w, h) => paintShape(burst.effect.shape, pen, w, h), {
            key: `particle-${burst.effect.shape}`, tint: seed.color, additive: burst.effect.additive, depth: PARTICLE_DEPTH,
          });
          burst.sprites[i] = sprite;
        }
        const long = burst.effect.shape === 'spark' ? 3 : 1;
        sprite.x = state.x;
        sprite.y = state.y;
        sprite.width = state.size * long;
        sprite.height = state.size;
        sprite.alpha = state.alpha;
        // A spark points the way it is going; anything else turns as it spins.
        sprite.angle = long > 1 ? Math.atan2(seed.vy + burst.effect.gravity * Math.max(0, (t - seed.born) / 1000), seed.vx) / DEG : state.angle;
      });
      if (t > burst.length) this.finish(burst);
    }
  }

  private finish(burst: Live): void {
    for (const s of burst.sprites) s?.destroy();
    this.live.delete(burst);
    burst.resolve();
    if (!this.live.size && this.release) {
      this.release();
      this.release = undefined;
      this.board.off('update', this.onUpdate);
    }
  }
}

/** The board's particles, made on first use - a board service, gone with the board. */
export function particlesOf(board: Board): Particles {
  let made = board.services.get('felt:particles') as Particles | undefined;
  if (!made) board.services.set('felt:particles', (made = new Particles(board)));
  return made;
}
