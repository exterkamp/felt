import { describe, expect, it, vi } from 'vitest';
import { cardsRevealed } from './loading.js';

/** A board that runs its frames when told. */
function fakeBoard() {
  const handlers = new Set<() => void>();
  let awake = 0;
  return {
    on: (_: 'update', h: () => void) => handlers.add(h),
    off: (_: 'update', h: () => void) => handlers.delete(h),
    keepAwake: () => { awake++; return () => { awake--; }; },
    frame: () => { for (const h of [...handlers]) h(); },
    get awake() { return awake; },
    get listening() { return handlers.size; },
  };
}

describe('cardsRevealed', () => {
  it('resolves at once when every card is drawn', async () => {
    await expect(cardsRevealed(fakeBoard(), [{ revealed: true }])).resolves.toBe(true);
  });

  it('waits, frame by frame, until the last card is drawn - keeping the board awake meanwhile', async () => {
    const board = fakeBoard();
    const cards = [{ revealed: true }, { revealed: false }];
    let done: boolean | undefined;
    void cardsRevealed(board, cards).then((v) => { done = v; });
    board.frame();
    await Promise.resolve();
    expect(done).toBeUndefined();
    expect(board.awake).toBe(1);
    cards[1].revealed = true;
    board.frame();
    await Promise.resolve();
    expect(done).toBe(true);
    expect([board.awake, board.listening]).toEqual([0, 0]);
  });

  it('gives up after `within`, and says so', async () => {
    vi.useFakeTimers();
    const board = fakeBoard();
    const waiting = cardsRevealed(board, [{ revealed: false }], 500);
    vi.advanceTimersByTime(600);
    board.frame();
    await expect(waiting).resolves.toBe(false);
    vi.useRealTimers();
  });
});
