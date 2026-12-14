import { describe, expect, it } from 'vitest';
import { Pile, type Table, aimedAt } from './table.js';

// A pile's places need nothing of the table: only its stack.
const pile = (fanLast?: number, fanEvery?: number) => new Pile({} as Table, { id: 'waste', x: 100, y: 50, fan: 'right', step: 16, fanLast, fanEvery }, 0);
const xs = (p: Pile, n: number) => p.places(n).map((at) => at.x);

describe('a pile that fans only its last few (fanLast)', () => {
  it('fans them all by default', () => {
    expect(xs(pile(), 5)).toEqual([100, 116, 132, 148, 164]);
  });

  it('fans the last three, the rest squared under the first of them: a draw-three waste', () => {
    expect(xs(pile(3), 5)).toEqual([100, 100, 100, 116, 132]);
    expect(xs(pile(3), 2)).toEqual([100, 116]);
    expect(xs(pile(3), 3)).toEqual([100, 116, 132]);
  });

  it('fanning the last one is a squared pile whose top card sits where the next would', () => {
    expect(xs(pile(1), 4)).toEqual([100, 100, 100, 100]);
  });

  it('reshape changes it, and the places follow', () => {
    const p = pile(3);
    // reshape lays the cards out again: with none, that is nothing to do.
    Object.assign(p, { layout: () => undefined });
    p.reshape({ fanLast: 0, fan: 'left' });
    expect(xs(p, 3)).toEqual([100, 84, 68]);
  });
});

describe('a pile fanned in groups (fanEvery)', () => {
  it('squares each group of four and fans the groups: books, laid down', () => {
    expect(xs(pile(0, 4), 9)).toEqual([100, 100, 100, 100, 116, 116, 116, 116, 132]);
  });

  it('every one, or none given, is a gap before every card', () => {
    expect(xs(pile(0, 1), 3)).toEqual([100, 116, 132]);
    expect(xs(pile(0, 0), 3)).toEqual([100, 116, 132]);
  });
});

describe('a flick, aimed (aimedAt)', () => {
  const places = [{ target: 'theirs', at: { x: 240, y: 100 } }, { target: 'books', at: { x: 60, y: 515 } }];
  const card = { x: 200, y: 625 };

  it('flicked up, fast: the place up the table, however far', () => {
    expect(aimedAt(card, { x: 0, y: -1200 }, places)).toBe('theirs');
  });

  it('flicked too slowly, or at nothing in its cone: nowhere', () => {
    expect(aimedAt(card, { x: 0, y: -120 }, places)).toBeUndefined();
    expect(aimedAt(card, { x: 1200, y: 0 }, places)).toBeUndefined();
  });

  it('the place nearest the way it went wins; a cone of 0 never aims', () => {
    expect(aimedAt(card, { x: -900, y: -500 }, places)).toBe('books');
    expect(aimedAt(card, { x: 0, y: -1200 }, places, 0)).toBeUndefined();
  });
});

describe('a zone drawn larger (scale)', () => {
  const table = { cardSize: () => ({ width: 50, height: 70 }) } as unknown as Table;
  it('is 1 by default, and its bounds are its cards at its size', () => {
    const plain = new Pile(table, { id: 'a', x: 100, y: 100 }, 0);
    expect(plain.scale).toBe(1);
    expect(plain.bounds()).toEqual({ x: 75, y: 65, width: 50, height: 70 });
    const near = new Pile(table, { id: 'b', x: 100, y: 100, scale: 1.4 }, 0);
    expect(near.scale).toBe(1.4);
    expect(near.bounds().width).toBeCloseTo(70);
    expect(near.bounds().height).toBeCloseTo(98);
  });
});
