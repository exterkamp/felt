import { describe, expect, it } from 'vitest';
import type { Clip, ClipTrack } from '../scene/clip.js';
import { chipClipClashes } from './chip-clips.js';

const size = { diameter: 40, thickness: 3.4 };
const z = (part: number, keys: [number, number][]): ClipTrack =>
  ({ part, channel: 'z', keys: keys.map(([at, value]) => ({ at, value, ease: 'Linear' })) });
const x = (part: number, keys: [number, number][]): ClipTrack =>
  ({ part, channel: 'x', keys: keys.map(([at, value]) => ({ at, value, ease: 'Linear' })) });

describe('chip clip clashes', () => {
  it('a still stack, and chips lifted together, clash with nothing', () => {
    expect(chipClipClashes({ name: 'still', duration: 500, parts: 3, tracks: [] }, size)).toEqual([]);
    const lift: Clip = { name: 'lift', duration: 500, parts: 2, tracks: [z(0, [[0, 0], [250, 30], [500, 0]]), z(1, [[0, 0], [250, 30], [500, 0]])] };
    expect(chipClipClashes(lift, size)).toEqual([]);
  });

  it('a chip lifted alone, and put back, clashes with nothing', () => {
    const hop: Clip = { name: 'hop', duration: 500, parts: 2, tracks: [z(0, [[0, 0], [250, 30], [500, 0]])] };
    expect(chipClipClashes(hop, size)).toEqual([]);
  });

  it('the chip under it rising through the top chip and back clashes, while they overlap', () => {
    const through: Clip = { name: 'through', duration: 600, parts: 2, tracks: [z(1, [[0, 0], [300, 20], [600, 0]])] };
    const clashes = chipClipClashes(through, size);
    // Through it on the way up, and again on the way down.
    expect(clashes).toHaveLength(2);
    for (const c of clashes) expect(c).toMatchObject({ a: 0, b: 1 });
    expect(clashes[0].from).toBeGreaterThan(0);
    expect(clashes[0].to).toBeLessThan(300);
    expect(clashes[1].from).toBeGreaterThan(300);
  });

  it('caught top first, the chips under come down through it', () => {
    // Both away to the side; the top one home first, then the one under it - through it.
    const caught: Clip = { name: 'caught', duration: 1000, parts: 2, tracks: [
      x(0, [[0, 0], [200, 60], [500, 0]]), z(0, [[0, 0], [200, 30], [500, 0]]),
      x(1, [[0, 0], [200, -60], [900, 0]]), z(1, [[0, 0], [200, 30], [700, 30], [900, 0]]),
    ] };
    expect(chipClipClashes(caught, size).some((c) => c.a === 0 && c.b === 1)).toBe(true);
  });

  it('a chip pushed down into the stack under the parts clashes with the stack; one slid off beside it does not', () => {
    expect(chipClipClashes({ name: 'sink', duration: 400, parts: 1, tracks: [z(0, [[0, 0], [200, -10], [400, 0]])] }, size)
      .map((c) => c.b)).toEqual(['stack']);
    expect(chipClipClashes({ name: 'aside', duration: 400, parts: 1, tracks: [x(0, [[0, 0], [100, 50], [400, 50]]), z(0, [[0, 0], [100, 4], [200, -10], [400, -10]])] }, size)
      .filter((c) => c.from > 150)).toEqual([]);
  });
});
