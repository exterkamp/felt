import { describe, expect, it } from 'vitest';
import { Tweens } from './tweens.js';
import { type Clip, clipOffset, clipPops, idle, playClip, sampleClip, sampleTrack } from './clip.js';
import { zeroOffset } from './animator.js';

const hop: Clip = {
  name: 'hop', duration: 400, parts: 2, tracks: [
    { part: 0, channel: 'z', keys: [{ at: 0, value: 0 }, { at: 200, value: 20, ease: 'Linear' }, { at: 400, value: 0, ease: 'Linear' }] },
    { part: 0, channel: 'tilt', keys: [{ at: 0, value: 0 }, { at: 400, value: 360, ease: 'Linear' }] },
    { part: 1, channel: 'x', keys: [{ at: 100, value: 5 }, { at: 300, value: -5, ease: 'Step' }] },
  ],
};

describe('clips', () => {
  it('samples a track between its keys, by the ease of the key it is going to', () => {
    expect(sampleTrack(hop.tracks[0], 100)).toBeCloseTo(10);
    expect(sampleTrack(hop.tracks[0], 300)).toBeCloseTo(10);
    expect(sampleTrack(hop.tracks[0], 200)).toBe(20);
  });

  it('holds the first key before it and the last after; a Step key jumps at its time', () => {
    const x = hop.tracks[2];
    expect(sampleTrack(x, 0)).toBe(5);
    expect(sampleTrack(x, 299)).toBe(5);
    expect(sampleTrack(x, 300)).toBe(-5);
    expect(sampleTrack(x, 999)).toBe(-5);
  });

  it('a part leaves every channel it has no track for at rest', () => {
    const v = sampleClip(hop, 1, 200);
    expect(v.x).toBe(5);
    expect(v.z).toBe(0);
    expect(v.scale).toBe(1);
  });

  it('writes an offset in radians, and mirrored runs the other way across', () => {
    const o = clipOffset(hop, 0, 200, zeroOffset());
    expect(o.tilt).toBeCloseTo(Math.PI);
    const m = clipOffset(hop, 1, 200, zeroOffset(), true);
    expect(m.x).toBe(-5);
  });

  it('says which tracks do not end at rest', () => {
    expect(clipPops(hop).map((t) => t.channel)).toEqual(['tilt', 'x']);
  });

  it('plays on its targets as offsets and leaves them exactly where they were', async () => {
    const host = { tweens: new Tweens() };
    const a = { x: 10, y: 0, z: 3, angle: 0, tilt: 0, turn: 0, bow: 0 };
    const b = { x: 50, y: 0, z: 0, angle: 0, tilt: 0, turn: 0, bow: 0 };
    let done = false;
    void playClip(host, [a, b], hop).then(() => { done = true; });
    host.tweens.update(16);
    host.tweens.update(184);
    expect(a.z).toBeCloseTo(23);
    expect(b.x).toBe(55);
    for (let i = 0; i < 30 && !done; i++) { host.tweens.update(50); await Promise.resolve(); }
    await Promise.resolve();
    expect(done).toBe(true);
    expect(a).toEqual({ x: 10, y: 0, z: 3, angle: 0, tilt: 0, turn: 0, bow: 0 });
    expect(b.x).toBe(50);
  });

  it('idles: clips one after another with pauses, until stopped', async () => {
    const host = { tweens: new Tweens() };
    const t = { x: 0, y: 0, z: 0, angle: 0, tilt: 0, turn: 0, bow: 0 };
    let asked = 0;
    const idler = idle(host, { clips: [hop], targets: () => { asked++; return [t]; }, gap: [100, 100], random: () => 0.9, speed: [1, 1] });
    for (let i = 0; i < 40; i++) { host.tweens.update(50); await Promise.resolve(); await Promise.resolve(); }
    expect(asked).toBeGreaterThanOrEqual(3);
    idler.stop();
    expect(t.z).toBe(0);
    const before = asked;
    for (let i = 0; i < 40; i++) { host.tweens.update(50); await Promise.resolve(); }
    expect(asked).toBe(before);
  });
});
