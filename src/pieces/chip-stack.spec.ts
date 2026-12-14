import { describe, expect, it } from 'vitest';
import { type Chip, ChipStack, type StackHost } from './chip-stack.js';
import { ChipSet, sortedChipLayout } from './chips.js';

// A stack's bookkeeping needs nothing drawn: a host that makes stand-in chips.
const host = { board: {}, set: new ChipSet(), diameter: 40, thickness: 4, chip: (value: number) => ({ value }) as unknown as Chip } as unknown as StackHost;
const stack = (options: { sorted?: boolean; scale?: number; perColumn?: number } = {}) => {
  const s = Object.create(ChipStack.prototype) as ChipStack;
  // Made without the constructor's first layout, which would draw.
  return Object.assign(s, {
    id: 'bank', host, sticky: false, chips: [], _x: 100, _y: 200, baseThickness: 4,
    scale: options.scale ?? 1, sorted: options.sorted ?? false,
    layoutOptions: { diameter: 40 * (options.scale ?? 1), thickness: 4 * (options.scale ?? 1), perColumn: options.perColumn, messy: 0, seed: 1 },
  } as object) as ChipStack;
};
const chip = (value: number) => host.chip(value);

describe('a sorted stack (a player\'s chips, a column a colour)', () => {
  it('lays each value out in a column of its own, highest on the left', () => {
    const places = sortedChipLayout([100, 100, 25, 5, 5, 5], { diameter: 40, thickness: 4, messy: 0 });
    expect(places.map((p) => p.column)).toEqual([0, 0, 1, 2, 2, 2]);
    expect(places.map((p) => p.row)).toEqual([0, 1, 0, 0, 1, 2]);
    expect(places.map((p) => p.z)).toEqual([0, 4, 0, 0, 4, 8]);
    expect(places[2].x).toBeCloseTo(40 * 1.12);
  });

  it('starts another column of a value past perColumn', () => {
    const places = sortedChipLayout([5, 5, 5, 1], { diameter: 40, perColumn: 2, messy: 0 });
    expect(places.map((p) => p.column)).toEqual([0, 0, 1, 2]);
  });

  it('takes chips in by value, whatever order they come in', () => {
    const s = stack({ sorted: true });
    for (const v of [5, 100, 25, 5, 100, 1]) s.adopt(chip(v));
    expect(s.values).toEqual([100, 100, 25, 5, 5, 1]);
  });

  it('knows each chip\'s column: its top chip is one chip to pick up', () => {
    const s = stack({ sorted: true });
    for (const v of [100, 100, 25, 5, 5, 5]) s.adopt(chip(v));
    expect(s.columnOf(1)).toEqual([0, 2]);
    expect(s.columnOf(2)).toEqual([2, 3]);
    expect(s.columnOf(3)).toEqual([3, 6]);
    expect(s.columnOf(5)).toEqual([3, 6]);
  });

  it('unsorted, keeps chips in the order they come, columns every perColumn', () => {
    const s = stack({ perColumn: 2 });
    for (const v of [5, 100, 25]) s.adopt(chip(v));
    expect(s.values).toEqual([5, 100, 25]);
    expect(s.columnOf(0)).toEqual([0, 2]);
    expect(s.columnOf(2)).toEqual([2, 3]);
  });

  it('a scaled stack lays its chips out at its size', () => {
    const s = stack({ sorted: true, scale: 1.5 });
    for (const v of [25, 5]) s.adopt(chip(v));
    expect(s.place(1).x - s.place(0).x).toBeCloseTo(60 * 1.12);
  });

  it('moved, can be drawn at another size: a layout for another screen', () => {
    const s = stack({ sorted: true });
    s.layout = () => undefined;
    for (const v of [100, 25, 5]) s.adopt(chip(v));
    s.moveTo(300, 50, 0, 1.5);
    expect([s.x, s.y, s.scale]).toEqual([300, 50, 1.5]);
    expect(s.layoutOptions).toMatchObject({ diameter: 60, thickness: 6 });
    expect(s.place(1).x - s.place(0).x).toBeCloseTo(60 * 1.12);
    // Its size kept, when none is given.
    s.moveTo(10, 10);
    expect(s.scale).toBe(1.5);
  });
});
