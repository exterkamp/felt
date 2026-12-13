import { describe, expect, it } from 'vitest';
import { ChipWorld } from './chip-physics.js';

const R = 20;
const T = 3.4;

describe('chip physics', () => {
  it('a chip dropped flat lands, and lies still on the felt', () => {
    const w = new ChipWorld();
    const c = w.add({ x: 100, y: 100, z: 60, radius: R, thickness: T });
    const steps = w.settle(5);
    expect(c.asleep).toBe(true);
    expect(steps).toBeLessThan(5 * 240);
    expect(c.z).toBeCloseTo(T / 2, 0);
    expect(c.flat).toBe(true);
    expect(Math.hypot(c.x - 100, c.y - 100)).toBeLessThan(2);
  });

  it('a chip dropped tipped lands on its edge, rocks, and comes down flat', () => {
    const w = new ChipWorld();
    const c = w.add({ x: 0, y: 0, z: 40, radius: R, thickness: T, tilt: 0.6, turn: 0.3 });
    w.settle(8);
    expect(c.asleep).toBe(true);
    expect(c.flat).toBe(true);
    expect(c.z).toBeCloseTo(T / 2, 0);
  });

  it('a stack stands, as one body: ten chips high on the felt', () => {
    const w = new ChipWorld();
    const stack = w.add({ x: 0, y: 0, z: 5 * T + 0.5, radius: R, thickness: T, count: 10 });
    w.settle(5);
    expect(stack.asleep).toBe(true);
    expect(stack.flat).toBe(true);
    expect(stack.pose().z).toBeCloseTo(0, 0);
    expect(Math.hypot(stack.x, stack.y)).toBeLessThan(0.5);
  });

  it('a chip dropped on a stack settles on top of it', () => {
    const w = new ChipWorld();
    const stack = w.add({ x: 0, y: 0, z: 2.5 * T, radius: R, thickness: T, count: 5 });
    const c = w.add({ x: 3, y: -2, z: 60, radius: R, thickness: T, angle: 30, vx: -20 });
    w.settle(5);
    expect(c.asleep).toBe(true);
    expect(c.flat).toBe(true);
    expect(c.z).toBeCloseTo(5 * T + T / 2, 0);
    expect(Math.hypot(c.x - stack.x, c.y - stack.y)).toBeLessThan(R);
    expect(stack.flat).toBe(true);
  });

  it('a chip dropped tipped onto a stack rocks there, and lies flat on it', () => {
    const w = new ChipWorld();
    w.add({ x: 0, y: 0, z: 2.5 * T, radius: R, thickness: T, count: 5 });
    const c = w.add({ x: 0, y: 0, z: 40, radius: R, thickness: T, tilt: 0.35 });
    w.settle(6);
    expect(c.flat).toBe(true);
    expect(c.z).toBeCloseTo(5 * T + T / 2, 0);
  });

  it('is the same every time: the same chips stepped the same, to the bit', () => {
    const run = () => {
      const w = new ChipWorld();
      const chips = Array.from({ length: 6 }, (_, i) => w.add({
        x: i * 7, y: i * -3, z: 30 + i * 12, radius: R, thickness: T, tilt: i * 0.2, vx: 50 - i * 20, wz: i,
      }));
      for (let s = 0; s < 600; s++) w.step();
      return chips.map((c) => [c.x, c.y, c.z, c.q.w, c.q.x, c.q.y, c.q.z]);
    };
    expect(run()).toEqual(run());
  });

  it('a tall stack hit hard at the top goes over, and breaks into its chips', () => {
    const w = new ChipWorld();
    const tags = Array.from({ length: 20 }, (_, i) => `chip-${i}`);
    const stack = w.add({ x: 0, y: 0, z: 10 * T, radius: R, thickness: T, count: 20, tags });
    w.settle(2);
    // A chip thrown hard into its top: twenty chips outweigh one, so it takes a hard one.
    w.add({ x: -120, y: 0, z: 19 * T, radius: R, thickness: T, vx: 6000, vz: 60 });
    stack.wake();
    w.settle(10);
    const broken = w.takeBroken();
    expect(broken).toHaveLength(1);
    expect(broken[0].stack).toBe(stack);
    const chips = broken[0].chips;
    expect(chips.map((c) => c.tag)).toEqual(tags);
    expect(w.bodies).not.toContain(stack);
    // Spread over the felt, and nothing left standing tall.
    expect(Math.max(...chips.map((c) => c.z))).toBeLessThan(8 * T);
    expect(Math.max(...chips.map((c) => Math.hypot(c.x, c.y)))).toBeGreaterThan(R * 2);
  });

  it('a stack nudged wobbles and stands', () => {
    const w = new ChipWorld();
    const stack = w.add({ x: 0, y: 0, z: 5 * T, radius: R, thickness: T, count: 10, wy: 3 });
    w.settle(5);
    expect(w.takeBroken()).toHaveLength(0);
    expect(stack.flat).toBe(true);
  });

  it('the rails hold a chip thrown hard on the table, and it bounces back off them', () => {
    const w = new ChipWorld();
    w.bounds = { left: 0, top: 0, right: 300, bottom: 200 };
    const c = w.add({ x: 150, y: 100, z: 20, radius: R, thickness: T, vx: 4000, vy: -1500 });
    let reversed = false;
    for (let k = 0; k < 1200 && !w.settled; k++) {
      w.step();
      if (c.vx < 0) reversed = true;
    }
    expect(reversed).toBe(true);
    expect(c.x).toBeGreaterThanOrEqual(R - 1);
    expect(c.x).toBeLessThanOrEqual(300 - R + 1);
    expect(c.y).toBeGreaterThanOrEqual(R - 1);
    expect(c.y).toBeLessThanOrEqual(200 - R + 1);
  });

  it('its pose draws the rotation it has: angle, tilt and turn back as they went in', () => {
    const w = new ChipWorld();
    const c = w.add({ x: 5, y: 6, z: 50, radius: R, thickness: T, angle: 40, tilt: 0.3, turn: -0.5 });
    const p = c.pose();
    expect(p.angle).toBeCloseTo(40);
    expect(p.tilt).toBeCloseTo(0.3);
    expect(p.turn).toBeCloseTo(-0.5);
    expect(p.z).toBeCloseTo(50 - T / 2);
  });
});
