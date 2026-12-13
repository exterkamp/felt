import type { Board } from '../scene/board.js';

// The chips' own angle of view.
//
// The table is drawn from straight above, and a chip on it from straight
// above is a disc - a stack of twenty the same disc. So chips alone are seen
// from in front and above, at `elevation` degrees over the table: a chip's
// face is an ellipse, its edge shows under it, and a stack stands up the
// screen. It is a cheat - the felt under it is still flat - and the chip's
// anchor, the point on the table it rests on, is where it is on the board,
// so a chip is put, dragged and dropped exactly where a flat one would be.
//
// The shader (chipVertex / chipFragment in gl/shaders.ts) and `chipHit` here
// draw and pick the same shape, and must agree.

export interface ChipView {
  /** Degrees above the table: 90 is straight down (flat discs), lower shows more edge. */
  elevation: number;
}

export const DEFAULT_CHIP_VIEW: Readonly<ChipView> = { elevation: 50 };

/** The board's chip view, made on first use. Change `elevation` and touch the board to redraw. */
export function chipViewOf(board: Board): ChipView {
  let view = board.services.get('chip-view') as ChipView | undefined;
  if (!view) {
    view = { ...DEFAULT_CHIP_VIEW };
    board.services.set('chip-view', view);
  }
  return view;
}

/** How far up the screen a height off the table is drawn, at this elevation (degrees). */
export function riseOf(z: number, elevation: number): number {
  return z * Math.cos((elevation * Math.PI) / 180);
}

/**
 * Whether a board point (`dx, dy` from the chip's anchor) is on a chip lying
 * flat `z` above the table: on its top, its bottom, or the edge between.
 * A chip in the air, tumbling, is picked as if it lay flat - near enough.
 */
export function chipHit(dx: number, dy: number, diameter: number, thickness: number, z: number, elevation: number): boolean {
  const e = (elevation * Math.PI) / 180;
  const s = Math.sin(e);
  const c = Math.cos(e);
  const r = diameter / 2;
  const bottom = -z * c;
  const top = -(z + thickness) * c;
  const inEllipse = (cy: number) => (dx * dx) / (r * r) + ((dy - cy) * (dy - cy)) / (r * r * s * s) <= 1;
  return inEllipse(top) || inEllipse(bottom) || (Math.abs(dx) <= r && dy >= top && dy <= bottom);
}
