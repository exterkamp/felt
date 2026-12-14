import './serve';
import { ChipMotion, ChipStack, chipViewOf, createPieces, defineScene, paintFelt, seeded } from '@exterkamp/felt';
import { showCode } from './code';
import { button, expose, label, standalone } from './kit';

// Chips as solids: drawn in 3D at their own angle over a flat felt, landing
// under physics, and knocked over when hit hard enough.

const W = 640;
const H = 520;

/** Stacks along the back: one denomination each, as a cage holds them. */
const RACK = [
  { id: 'whites', x: 120, y: 200, value: 1, count: 20 },
  { id: 'reds', x: 220, y: 200, value: 5, count: 16 },
  { id: 'greens', x: 320, y: 200, value: 25, count: 24 },
  { id: 'blacks', x: 420, y: 200, value: 100, count: 12 },
  { id: 'purples', x: 520, y: 200, value: 500, count: 8 },
];
/** Where dropped chips come from, and the circle they land in. */
const BANK = { x: 140, y: 420 };
const CIRCLE = { x: 400, y: 400 };

export const scene = defineScene({
  name: 'chips',
  create(ctx) {
    showCode(ctx);
    const board = ctx.board({ parent: 'board', width: W, height: H, backgroundColor: '#13463a' });
    const note = (text: string) => { ctx.$('#note').textContent = text; };
    paintFelt(board, { shape: 'ellipse', width: 96, stroke: 1.5 }, { ...CIRCLE, color: 'rgba(207, 234, 208, 0.3)' });
    label(board, CIRCLE.x, CIRCLE.y + 64, 'BET');
    label(board, BANK.x, BANK.y + 64, 'BANK');

    // #region Stacks of solid chips
    // Every chip is a cylinder: the stack is chips piled in height, and the
    // chip view (chipViewOf) says from how far above they are seen.
    const pieces = createPieces(board, { diameter: 40 });
    const rack = RACK.map((r) => pieces.stack({ id: r.id, x: r.x, y: r.y, chips: Array(r.count).fill(r.value), messy: 0.35 }));
    const bank = pieces.stack({ id: 'bank', x: BANK.x, y: BANK.y, messy: 0.5,
      chips: [25, 25, 25, 25, 25, 5, 5, 5, 5, 5, 5, 5, 5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 100, 100] });
    const bet = pieces.stack({ id: 'bet', x: CIRCLE.x, y: CIRCLE.y });
    pieces.draggable({ toss: true });
    // #endregion

    // #region Landing under physics
    // A chip moved to a stack flies to just over its place, and is let fall
    // the last little way: it clicks onto the chip under it, rocks, and lies
    // where it came to rest. Several at once land one after another.
    const drop = async (n: number) => {
      if (bank.empty) { note('The bank is empty: square up and start again.'); return; }
      const chips = bank.chips.slice(-n).reverse();
      note(`${chips.length} into the bet.`);
      await pieces.move(chips, bet, { stagger: 70 });
      note(`The bet holds ${bet.value} in ${bet.count} chips.`);
    };
    // #endregion

    // #region Knocking a stack over
    // A shove at the top of a stack: a nudge rocks it, and it settles back;
    // a blow leans it past where its chips slide on each other, and it comes
    // apart. The chips stay the stack's, lying where they fell, until it is
    // squared up again.
    const r = seeded(7);
    const tallest = (): ChipStack => [...rack].sort((a, b) => b.count - a.count)[0];
    const knock = (force: number) => {
      const stack = tallest();
      const angle = (r() - 0.5) * 1.6 + Math.PI / 2;
      note(force < 0.5 ? `A nudge to the ${stack.id}.` : `The ${stack.id} go over.`);
      void pieces.knock(stack, { x: stack.x + Math.cos(angle) * 100, y: stack.y + Math.sin(angle) * 100 }, force)
        .then(() => note(force < 0.5 ? 'It rocked, and stood.' : 'Where they fell. Square up to stack them again.'));
    };
    const squareUp = () => {
      for (const s of pieces.stacks) s.squareUp(320);
      // The bank refilled from the bet: the next drops have chips to come from.
      void pieces.move(bet, bank, { settle: false });
      note('Squared up.');
    };
    // #endregion

    // #region The chips' angle of view
    const view = ctx.$('#view') as HTMLInputElement;
    ctx.listen(view, 'input', () => {
      chipViewOf(board).elevation = Number(view.value);
      ctx.$('#viewdeg').textContent = `${view.value}°`;
      board.touch();
    });
    // #endregion

    button(ctx, 'drop', () => void drop(1));
    button(ctx, 'rain', () => void drop(10));
    button(ctx, 'nudge', () => knock(0.35));
    button(ctx, 'knock', () => knock(1));
    button(ctx, 'square', squareUp);
    expose({ board, pieces, rack, bank, bet, drop, knock, squareUp, motion: () => ChipMotion.of(board) });
  },
});

standalone(scene);
