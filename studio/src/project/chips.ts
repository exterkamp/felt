import type { Denomination } from '@exterkamp/felt';

// A project's chips: the set its games bet with, and how chips look and move
// on its tables. One set to a project, declared here and edited in the Chip
// Editor: every denomination's colours and edge, the size and thickness of a
// chip and the angle chips are seen at, how they fly and land, and the
// physics they knock and fall under. Nothing about them is implicit: a game
// with chips uses exactly these.

export interface ChipDenomDoc {
  /** What it is worth. Unique in the set. */
  value: number;
  /** What is printed on it; '' for the value (1K for 1000). */
  label: string;
  /** Its body, the spots round its edge, the middle and the words on it. */
  color: string;
  spot: string;
  inlay: string;
  ink: string;
  /** Spots round the edge, 2 to 16. */
  stripes: number;
}

export interface ChipMotionDoc {
  /** How long a chip flies, ms, for a short move; longer ones a little longer. */
  flight: number;
  /** How high it rises on the way, board units. */
  arc: number;
  /** Between one chip leaving and the next, ms. */
  stagger: number;
  /** How far over its place it is let fall, board units; 0 sets it down. */
  drop: number;
  /** How much it rocks when it lands, 0 to 3. */
  wobble: number;
}

export interface ChipPhysicsDoc {
  /** Units a second squared: 9810 is the real thing at a millimetre a unit. */
  gravity: number;
  /** How much a chip bounces off the felt and off another chip, 0 to 1. */
  bounceFelt: number;
  bounceChip: number;
  /** Friction on the felt and chip on chip. */
  frictionFelt: number;
  frictionChip: number;
  /** How hard a knock is, 0 to 2: 1 sends a stack over. */
  knock: number;
}

export interface ChipsDoc {
  denominations: ChipDenomDoc[];
  /** Of a chip, board units. */
  diameter: number;
  /** Of a chip, a share of its diameter. */
  thickness: number;
  /** Degrees above the table chips are seen from: 90 straight down. */
  view: number;
  motion: ChipMotionDoc;
  physics: ChipPhysicsDoc;
}

export const CHIP_MOTION_DEFAULTS: ChipMotionDoc = { flight: 300, arc: 18, stagger: 45, drop: 7, wobble: 1 };
export const CHIP_PHYSICS_DEFAULTS: ChipPhysicsDoc = { gravity: 9810, bounceFelt: 0.05, bounceChip: 0.15, frictionFelt: 0.5, frictionChip: 0.35, knock: 1 };

/**
 * The casino set, as a project's: white 1 up to brown 5000 - the engine's
 * CASINO_CHIPS, written out here so the project model does not pull the
 * engine's pieces into the studio's first page.
 */
export function casinoDenominations(): ChipDenomDoc[] {
  const d = (value: number, color: string, spot: string, ink = color): ChipDenomDoc =>
    ({ value, label: '', color, spot, inlay: '#f6f1e3', ink, stripes: 6 });
  return [
    d(1, '#efebe0', '#2a63b8', '#2a63b8'), d(5, '#c6232b', '#f4efe2'), d(25, '#1d8048', '#f4efe2'), d(100, '#1c1c1f', '#f4efe2'),
    d(500, '#6a2fa0', '#f2c230'), d(1000, '#efb21f', '#1c1c1f', '#7a4b00'), d(5000, '#8a5a2b', '#f4efe2'),
  ];
}

/** Sets to start from. */
export const CHIP_PRESETS: { id: string; name: string; make: () => ChipDenomDoc[] }[] = [
  { id: 'casino', name: 'Casino', make: casinoDenominations },
  {
    id: 'clay', name: 'Clay', make: () => [
      { value: 1, label: '', color: '#e8dcc2', spot: '#8a3b2a', inlay: '#f3ead6', ink: '#8a3b2a', stripes: 4 },
      { value: 5, label: '', color: '#a8322d', spot: '#e8dcc2', inlay: '#f3ead6', ink: '#a8322d', stripes: 4 },
      { value: 10, label: '', color: '#2f5d8a', spot: '#e8dcc2', inlay: '#f3ead6', ink: '#2f5d8a', stripes: 4 },
      { value: 25, label: '', color: '#3f6e3a', spot: '#e8dcc2', inlay: '#f3ead6', ink: '#3f6e3a', stripes: 4 },
      { value: 100, label: '', color: '#2a2420', spot: '#c9a35b', inlay: '#f3ead6', ink: '#2a2420', stripes: 4 },
    ],
  },
  {
    id: 'neon', name: 'Neon', make: () => [
      { value: 1, label: '', color: '#1b1b2f', spot: '#4cf2ff', inlay: '#101020', ink: '#4cf2ff', stripes: 8 },
      { value: 5, label: '', color: '#1b1b2f', spot: '#ff4fd8', inlay: '#101020', ink: '#ff4fd8', stripes: 8 },
      { value: 25, label: '', color: '#1b1b2f', spot: '#9dff4f', inlay: '#101020', ink: '#9dff4f', stripes: 8 },
      { value: 100, label: '', color: '#1b1b2f', spot: '#ffd23f', inlay: '#101020', ink: '#ffd23f', stripes: 8 },
    ],
  },
];

export function newChips(): ChipsDoc {
  return {
    denominations: casinoDenominations(), diameter: 40, thickness: 0.085, view: 50,
    motion: { ...CHIP_MOTION_DEFAULTS }, physics: { ...CHIP_PHYSICS_DEFAULTS },
  };
}

/** A denomination as the engine paints it. */
export function denomination(d: ChipDenomDoc): Denomination {
  return { value: d.value, color: d.color, spot: d.spot, ink: d.ink, inlay: d.inlay, stripes: d.stripes, ...(d.label ? { label: d.label } : {}) };
}

/** A new denomination for a set: worth more than any it has, in a colour of its own. */
export function nextDenomination(set: readonly ChipDenomDoc[]): ChipDenomDoc {
  const top = Math.max(0, ...set.map((d) => d.value));
  const value = top ? top * 5 : 1;
  const palette = ['#2a7f9e', '#c05a1a', '#6b8e23', '#8e44ad', '#b03060', '#4a4a4a'];
  return { value, label: '', color: palette[set.length % palette.length], spot: '#f4efe2', inlay: '#f6f1e3', ink: palette[set.length % palette.length], stripes: 6 };
}

const num = (v: unknown, d: number, min: number, max: number) =>
  Math.min(max, Math.max(min, typeof v === 'number' && Number.isFinite(v) ? v : d));
const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? v as Record<string, unknown> : {});

/** A project's chips from anything saved: missing, the casino set and the defaults; every number in its bounds. */
export function readChips(raw: unknown): ChipsDoc {
  if (!raw || typeof raw !== 'object') return newChips();
  const o = obj(raw);
  const fresh = newChips();
  const denominations = Array.isArray(o['denominations'])
    ? (o['denominations'] as unknown[]).map((x) => {
      const d = obj(x);
      return {
        value: num(d['value'], 1, 0, 1e9), label: str(d['label'], ''), color: str(d['color'], '#c6232b'), spot: str(d['spot'], '#f4efe2'),
        inlay: str(d['inlay'], '#f6f1e3'), ink: str(d['ink'], str(d['color'], '#c6232b')), stripes: Math.round(num(d['stripes'], 6, 2, 16)),
      };
    })
    : fresh.denominations;
  const m = obj(o['motion']);
  const p = obj(o['physics']);
  const md = CHIP_MOTION_DEFAULTS;
  const pd = CHIP_PHYSICS_DEFAULTS;
  return {
    denominations,
    diameter: num(o['diameter'], 40, 16, 120),
    thickness: num(o['thickness'], 0.085, 0.03, 0.3),
    view: num(o['view'], 50, 20, 90),
    motion: {
      flight: num(m['flight'], md.flight, 60, 2000), arc: num(m['arc'], md.arc, 0, 200), stagger: num(m['stagger'], md.stagger, 0, 500),
      drop: num(m['drop'], md.drop, 0, 60), wobble: num(m['wobble'], md.wobble, 0, 3),
    },
    physics: {
      gravity: num(p['gravity'], pd.gravity, 500, 30000), bounceFelt: num(p['bounceFelt'], pd.bounceFelt, 0, 0.9),
      bounceChip: num(p['bounceChip'], pd.bounceChip, 0, 0.9), frictionFelt: num(p['frictionFelt'], pd.frictionFelt, 0, 2),
      frictionChip: num(p['frictionChip'], pd.frictionChip, 0.05, 2), knock: num(p['knock'], pd.knock, 0, 2),
    },
  };
}

/** What is wrong with a project's chips, said plainly. */
export function chipProblems(chips: ChipsDoc): string[] {
  const out: string[] = [];
  if (!chips.denominations.length) out.push('The chip set has no denominations.');
  const seen = new Set<number>();
  for (const d of chips.denominations) {
    if (!(d.value > 0)) out.push(`A chip is worth ${d.value}: every chip must be worth something.`);
    else if (seen.has(d.value)) out.push(`Two chips are worth ${d.value}: each value once.`);
    seen.add(d.value);
  }
  return out;
}
