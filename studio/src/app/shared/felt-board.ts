import { DestroyRef, type ElementRef, inject } from '@angular/core';
import { type Board, type BoardOptions, createBoard } from '@exterkamp/felt';

/**
 * A felt board in an element of this component's view, destroyed with the
 * component. Call from afterNextRender, once the element is in the page.
 */
export function boardIn(host: ElementRef<HTMLElement> | HTMLElement, options: Omit<BoardOptions, 'parent'>,
  destroyRef: DestroyRef = inject(DestroyRef)): Board {
  const board = createBoard({ ...options, parent: host instanceof HTMLElement ? host : host.nativeElement });
  destroyRef.onDestroy(() => board.destroy());
  return board;
}
