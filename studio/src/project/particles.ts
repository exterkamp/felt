import { PARTICLE_SHAPES, type ParticleEffect, type ParticleShape } from '@exterkamp/felt';

// A project's particle effects: named, each an engine ParticleEffect - the
// plain data the engine's particles are made from - edited in the Particles
// tab and let out by scripts with burst(at, 'confetti'). Like the floats and
// banners of the theme, they are not part of the game: never undone, never
// set off while the table is dealt or put back.

export interface ParticleDoc extends ParticleEffect {
  /** What its picker and the log call it. Never changes, whatever it is named. */
  id: string;
  /** What scripts name it by: burst(to, 'confetti'). Unique. */
  name: string;
}

type Preset = Omit<ParticleDoc, 'id'>;

const base: Omit<Preset, 'name'> = {
  shape: 'dot', count: 24, spawn: 0, life: [500, 900], speed: [80, 180], angle: -90, spread: 360, gravity: 0, drag: 0.5,
  size: [6, 1], spin: [0, 0], alpha: [1, 0], colors: ['#ffd166'], additive: 0.8, radius: 4, flutter: 0,
};

/** Effects to start from: each a whole, tuned look. */
export const PARTICLE_PRESETS: readonly Preset[] = [
  { ...base, name: 'confetti', shape: 'confetti', count: 150, spawn: 300, life: [2400, 3400], speed: [420, 760], angle: -90, spread: 80,
    gravity: 520, drag: 0.6, size: [13, 10], spin: [-540, 540], alpha: [1, 0.85], additive: 0, flutter: 14, radius: 24,
    colors: ['#f2c230', '#ff6b6b', '#4f9dde', '#7fd18b', '#c77dff', '#ffffff'] },
  { ...base, name: 'sparkle', shape: 'star', count: 18, life: [450, 800], speed: [60, 160], size: [9, 2], spin: [-180, 180],
    colors: ['#fff6c8', '#ffd166'], additive: 1, drag: 0.7 },
  { ...base, name: 'sparks', shape: 'spark', count: 40, life: [300, 700], speed: [180, 380], gravity: 260, drag: 0.4, size: [7, 3],
    colors: ['#ffe08a', '#ff9f43', '#ffffff'], additive: 1 },
  { ...base, name: 'fireworks', shape: 'dot', count: 70, life: [900, 1400], speed: [140, 260], gravity: 90, drag: 0.6, size: [5, 1],
    colors: ['#ff6b6b', '#ffd166', '#4f9dde', '#c77dff'], additive: 1 },
  { ...base, name: 'dust', shape: 'dot', count: 14, life: [700, 1200], speed: [20, 60], angle: -90, spread: 180, gravity: -12, drag: 0.8,
    size: [10, 22], alpha: [0.35, 0], colors: ['#d9d2bd'], additive: 0, radius: 12 },
  { ...base, name: 'coins', shape: 'diamond', count: 24, life: [900, 1300], speed: [160, 280], angle: -90, spread: 60, gravity: 520, drag: 0.2,
    size: [10, 9], spin: [-360, 360], alpha: [1, 0.6], colors: ['#f2c230', '#ffe08a'], additive: 0 },
  { ...base, name: 'hearts', shape: 'heart', count: 12, life: [1000, 1500], speed: [30, 80], angle: -90, spread: 50, gravity: -40, drag: 0.4,
    size: [8, 12], spin: [-30, 30], alpha: [1, 0], colors: ['#ff6b8b', '#ff9fb2'], additive: 0, flutter: 6 },
  { ...base, name: 'rings', shape: 'ring', count: 3, spawn: 240, life: [600, 600], speed: [0, 0], spread: 0, size: [10, 70], alpha: [0.9, 0],
    colors: ['#ffd166'], additive: 1, radius: 0, drag: 0 },
];

/** A preset as a new effect of the project's: a copy, under a name no other has. */
export function particleFrom(preset: Preset, taken: readonly string[], id: string): ParticleDoc {
  let name = preset.name;
  for (let n = 2; taken.includes(name); n++) name = `${preset.name}${n}`;
  return { ...structuredClone(preset), colors: [...preset.colors], id, name };
}

const num = (v: unknown, d: number, min = -Infinity, max = Infinity) => Math.min(max, Math.max(min, typeof v === 'number' && Number.isFinite(v) ? v : d));
const range = (v: unknown, d: readonly [number, number], min = -Infinity, max = Infinity): [number, number] =>
  Array.isArray(v) ? [num(v[0], d[0], min, max), num(v[1], d[1], min, max)] : [d[0], d[1]];

/** An effect from anything saved, every number put in its bounds. */
export function readParticle(raw: Record<string, unknown>, id: string): ParticleDoc {
  return {
    id: typeof raw['id'] === 'string' ? raw['id'] : id, name: typeof raw['name'] === 'string' ? raw['name'] : 'effect',
    shape: PARTICLE_SHAPES.includes(raw['shape'] as ParticleShape) ? raw['shape'] as ParticleShape : 'dot',
    count: Math.round(num(raw['count'], base.count, 1, 400)), spawn: num(raw['spawn'], 0, 0, 5000),
    life: range(raw['life'], base.life, 50, 10000), speed: range(raw['speed'], base.speed, 0, 2000),
    angle: num(raw['angle'], base.angle, -360, 360), spread: num(raw['spread'], base.spread, 0, 360),
    gravity: num(raw['gravity'], 0, -2000, 2000), drag: num(raw['drag'], base.drag, 0, 0.99),
    size: range(raw['size'], base.size, 0, 200), spin: range(raw['spin'], base.spin, -2000, 2000), alpha: range(raw['alpha'], base.alpha, 0, 1),
    colors: Array.isArray(raw['colors']) ? (raw['colors'] as unknown[]).filter((c): c is string => typeof c === 'string').slice(0, 12) : [...base.colors],
    additive: num(raw['additive'], base.additive, 0, 1), radius: num(raw['radius'], base.radius, 0, 400), flutter: num(raw['flutter'], 0, 0, 100),
  };
}

/** What is wrong with a project's effects: names missing, repeated, or no colours to draw in. */
export function particleProblems(list: readonly ParticleDoc[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const p of list) {
    if (!p.name.trim()) out.push('A particle effect has no name: scripts name it to burst it.');
    else if (seen.has(p.name)) out.push(`Two particle effects are named "${p.name}".`);
    seen.add(p.name);
    if (!p.colors.length) out.push(`The particle effect "${p.name}" has no colours.`);
  }
  return out;
}
