import { cardRotation, type Mat3 } from '../gl/lens.js';
import { type Clip, sampleClip } from '../scene/clip.js';

// Chips are solids, and a clip played on a stack must treat them as solids:
// no chip may pass through another, or down into the stack under them. A
// clip only says where each chip is; nothing stops two of them being in one
// place at once - three chips juggled and caught top first come down
// *through* the one caught before them. So a clip for chips is checked:
// every part posed as the clip has it, every few milliseconds, as the
// cylinder it is drawn as, against every other part and against the rest
// of the stack below them. What overlaps more than a sliver is a clash.
//
// The parts sit as the clip plays them on a stack: part 0 the top chip,
// part 1 under it, and so on, each a chip's thickness lower, on chips that
// do not move.

export interface ChipClash {
  /** The part that went through... */
  a: number;
  /** ...this part, or the chips of the stack under the clip's parts. */
  b: number | 'stack';
  /** When, ms: the first and last moment checked that they overlapped. */
  from: number;
  to: number;
}

export interface ChipClipSize {
  /** Of a chip, board units. */
  diameter: number;
  /** Of a chip, board units. */
  thickness: number;
}

interface Body { c: [number, number, number]; m: Mat3; r: number; h: number }

const RAD = Math.PI / 180;
/** How far one may sink into another before it counts: a quarter of a chip's thickness, a twentieth of its radius. */
const SINK = 0.25;
const RIM = 0.95;
const RING = 12;

/** A part's solid, at `ms`, on its rest place in the stack. */
function bodyAt(clip: Clip, part: number, ms: number, size: ChipClipSize): Body {
  const v = sampleClip(clip, part, ms);
  const h = (size.thickness * v.scale) / 2;
  return {
    c: [v.x, v.y, -part * size.thickness + size.thickness / 2 + v.z],
    m: cardRotation(v.angle * RAD, v.tilt * RAD, v.turn * RAD),
    r: (size.diameter * v.scale) / 2,
    h,
  };
}

/** Points on and in a chip, on the board: its axis, and rings round each face and its middle. */
function pointsOf(b: Body): [number, number, number][] {
  const out: [number, number, number][] = [];
  const m = b.m;
  for (const z of [-b.h, 0, b.h]) {
    const local: [number, number, number][] = [[0, 0, z]];
    for (let k = 0; k < RING; k++) {
      const a = (k / RING) * Math.PI * 2;
      local.push([Math.cos(a) * b.r * 0.92, Math.sin(a) * b.r * 0.92, z]);
    }
    for (const [x, y, lz] of local) {
      out.push([b.c[0] + m[0] * x + m[1] * y + m[2] * lz, b.c[1] + m[3] * x + m[4] * y + m[5] * lz, b.c[2] + m[6] * x + m[7] * y + m[8] * lz]);
    }
  }
  return out;
}

/** Whether a point is well inside a chip: deeper than SINK of its thickness, inside its rim. */
function inside(b: Body, p: [number, number, number], thickness: number): boolean {
  const d = [p[0] - b.c[0], p[1] - b.c[1], p[2] - b.c[2]];
  const m = b.m;
  // Into the chip's own frame: the rotation's transpose.
  const x = m[0] * d[0] + m[3] * d[1] + m[6] * d[2];
  const y = m[1] * d[0] + m[4] * d[1] + m[7] * d[2];
  const z = m[2] * d[0] + m[5] * d[1] + m[8] * d[2];
  return Math.abs(z) < b.h - thickness * SINK && x * x + y * y < (b.r * RIM) ** 2;
}

/**
 * Where a clip for chips has one chip pass through another, or down into
 * the stack - each pair once, with when. None: it plays as solids would.
 */
export function chipClipClashes(clip: Clip, size: ChipClipSize, step = 10): ChipClash[] {
  const parts = Math.max(1, clip.parts);
  const t = size.thickness;
  const r = size.diameter / 2;
  /** The stack under the parts: its top is the bottom of the lowest part, at rest. */
  const stackTop = -(parts - 1) * t;
  const open = new Map<string, ChipClash>();
  const out: ChipClash[] = [];
  const touch = (a: number, b: number | 'stack', ms: number) => {
    const key = `${a}:${b}`;
    const at = open.get(key);
    // Gaps of a few samples are one clash: a chip grazing through another is not in and out of it.
    if (at && ms - at.to <= step * 6) { at.to = ms; return; }
    const made = { a, b, from: ms, to: ms };
    open.set(key, made);
    out.push(made);
  };
  for (let ms = 0; ms <= clip.duration + 1e-6; ms += step) {
    const bodies = Array.from({ length: parts }, (_, i) => bodyAt(clip, i, ms, size));
    const points = bodies.map(pointsOf);
    for (let i = 0; i < parts; i++) {
      // Down into the chips under the clip's own.
      if (points[i].some((p) => p[2] < stackTop - t * SINK && p[0] * p[0] + p[1] * p[1] < (r * RIM) ** 2)) touch(i, 'stack', ms);
      for (let j = i + 1; j < parts; j++) {
        if (points[i].some((p) => inside(bodies[j], p, t)) || points[j].some((p) => inside(bodies[i], p, t))) touch(i, j, ms);
      }
    }
  }
  return out;
}
