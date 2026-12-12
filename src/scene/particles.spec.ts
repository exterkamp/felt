import { describe, expect, it } from 'vitest';
import { type ParticleEffect, burstLength, particleAt, seedParticles, stillEffect } from './particles.js';

const effect = (over: Partial<ParticleEffect> = {}): ParticleEffect => ({
  shape: 'dot', count: 10, spawn: 0, life: [1000, 1000], speed: [100, 100], angle: 0, spread: 0, gravity: 0, drag: 0,
  size: [8, 2], spin: [0, 0], alpha: [1, 0], colors: ['#ff0000'], additive: 0, radius: 0, flutter: 0, ...over,
});
/** A random that runs through a fixed list. */
const fixed = (...values: number[]) => { let i = 0; return () => values[i++ % values.length]; };

describe('particles', () => {
  it('are rolled from the effect: as many as it says, at the point, in its colours', () => {
    const seeds = seedParticles(effect({ colors: ['#ff0000', '#00ff00'] }), 50, 60, fixed(0.5));
    expect(seeds).toHaveLength(10);
    expect(seeds.every((s) => s.x === 50 && s.y === 60)).toBe(true);
    expect(new Set(seeds.map((s) => s.color))).toEqual(new Set([0x00ff00]));
  });

  it('fly the way they were sent at their speed, with no drag or gravity a straight line', () => {
    const [p] = seedParticles(effect({ count: 1 }), 0, 0, fixed(0.5));
    const half = particleAt(effect(), p, 500)!;
    expect(half.x).toBeCloseTo(50);
    expect(half.y).toBeCloseTo(0);
    expect(half.size).toBeCloseTo(5);
    expect(half.alpha).toBeCloseTo(0.5);
  });

  it('fall by gravity, ½gt²', () => {
    const e = effect({ count: 1, speed: [0, 0], gravity: 200 });
    const [p] = seedParticles(e, 0, 0, fixed(0.5));
    expect(particleAt(e, p, 1000)!.y).toBeCloseTo(100);
  });

  it('slow by drag: never further than speed / k however long they fly', () => {
    const e = effect({ count: 1, drag: 0.5, life: [100000, 100000] });
    const [p] = seedParticles(e, 0, 0, fixed(0.5));
    const k = -Math.log(0.5);
    expect(particleAt(e, p, 1000)!.x).toBeCloseTo((100 * (1 - Math.exp(-k))) / k);
    expect(particleAt(e, p, 99000)!.x).toBeCloseTo(100 / k, 1);
  });

  it('are not there before they are let out, nor after their life', () => {
    const e = effect({ count: 3, spawn: 400 });
    const seeds = seedParticles(e, 0, 0, fixed(0.5));
    expect(seeds.map((s) => s.born)).toEqual([0, 200, 400]);
    expect(particleAt(e, seeds[2], 100)).toBeUndefined();
    expect(particleAt(e, seeds[0], 1001)).toBeUndefined();
    expect(burstLength(seeds)).toBe(1400);
  });

  it('spread across their cone, the angle in its middle', () => {
    const e = effect({ count: 2, angle: -90, spread: 90 });
    // Nine rolls a particle, its heading first.
    const rolls = (heading: number) => [heading, ...Array(8).fill(0.5)];
    const [a, b] = seedParticles(e, 0, 0, fixed(...rolls(0), ...rolls(1)));
    expect(Math.atan2(a.vy, a.vx) * 180 / Math.PI).toBeCloseTo(-135);
    expect(Math.atan2(b.vy, b.vx) * 180 / Math.PI).toBeCloseTo(-45);
  });

  it('for someone who would rather nothing flew: a quarter as many, still', () => {
    const s = stillEffect(effect({ count: 10, gravity: 300, flutter: 4 }));
    expect([s.count, s.speed, s.gravity, s.flutter]).toEqual([3, [0, 0], 0, 0]);
  });
});
