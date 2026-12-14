import { describe, expect, it } from 'vitest';
import { darkPath, holeAround, holeBox, placeCaption, targetRect } from './spotlight.js';

describe('spotlight geometry', () => {
  it('a circle goes through the corners of what it is round, and a pad more', () => {
    const h = holeAround({ x: 0, y: 0, width: 60, height: 80 }, 'circle', 10);
    expect(h).toEqual({ shape: 'circle', cx: 30, cy: 40, r: 60 });
    expect(holeBox(h)).toEqual({ x: -30, y: -20, width: 120, height: 120 });
  });

  it('a rectangle is grown by its pad', () => {
    expect(holeAround({ x: 10, y: 20, width: 60, height: 80 }, 'rect', 5)).toMatchObject({ x: 5, y: 15, width: 70, height: 90 });
  });

  it('targets: bounds, a card by its middle and size, a plain rectangle', () => {
    expect(targetRect({ bounds: () => ({ x: 1, y: 2, width: 3, height: 4 }) })).toEqual({ x: 1, y: 2, width: 3, height: 4 });
    expect(targetRect({ x: 100, y: 100, displayWidth: 60, displayHeight: 80 })).toEqual({ x: 70, y: 60, width: 60, height: 80 });
    expect(targetRect({ x: 5, y: 6, width: 7, height: 8 })).toEqual({ x: 5, y: 6, width: 7, height: 8 });
    // A card: a width and a height of its own, but placed by its middle.
    expect(targetRect({ x: 100, y: 100, width: 60, height: 80, displayWidth: 60, displayHeight: 80 } as never)).toEqual({ x: 70, y: 60, width: 60, height: 80 });
  });

  it('the dark is the board with a subpath cut for each hole', () => {
    const d = darkPath(480, 720, [holeAround({ x: 0, y: 0, width: 10, height: 10 }), holeAround({ x: 50, y: 50, width: 10, height: 10 }, 'rect')]);
    expect(d.startsWith('M0 0H480V720H0Z')).toBe(true);
    expect(d.match(/Z/g)?.length).toBe(3);
  });

  it('the caption goes below the holes when it fits, above when not, and never over one when it can help it', () => {
    const board = { width: 480, height: 720 };
    const cap = { width: 300, height: 140 };
    const top = holeAround({ x: 200, y: 40, width: 60, height: 80 }, 'rect');
    expect(placeCaption(board, [top], cap).side).toBe('below');
    const bottom = holeAround({ x: 200, y: 600, width: 60, height: 80 }, 'rect');
    const at = placeCaption(board, [bottom], cap);
    expect(at.side).toBe('above');
    expect(at.y + cap.height).toBeLessThanOrEqual(holeBox(bottom).y);
  });

  it('no holes: the middle of the board', () => {
    expect(placeCaption({ width: 480, height: 720 }, [], { width: 300, height: 140 })).toEqual({ x: 90, y: 290, side: 'middle' });
  });
});
