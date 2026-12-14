import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { type ReachResult, analyzeReach } from '../../runtime/reach';
import { EditorStore } from './editor.store';

/** How long after the last edit the rules are asked again, ms: typing in a rule does not wait on it. */
const SETTLE = 300;

/**
 * Where the scene's cards can go, worked out from its rules while it is
 * being made (runtime/reach.ts): asked again a moment after every change,
 * for the viewport's routes and the Details panel. Provided with the
 * EditorStore, one per editor.
 */
@Injectable()
export class ReachService {
  private readonly store = inject(EditorStore);
  private readonly _result = signal<ReachResult | null>(null);
  private readonly _problems = signal<string[]>([]);
  /** The last answer, or null before the first (or while the scene does not compile). */
  readonly result = this._result.asReadonly();
  /** Why there is no answer: the scene's problems. */
  readonly problems = this._problems.asReadonly();
  /** The edit-mode viewport draws the routes. */
  readonly show = signal(false);

  constructor() {
    effect((onCleanup) => {
      const scene = this.store.scene();
      const pages = this.store.project()?.pages ?? [];
      if (!scene || this.store.playing()) return;
      const timer = setTimeout(() => untracked(() => {
        const out = analyzeReach(scene, pages);
        if (out.ok) { this._result.set(out.result); this._problems.set([]); }
        else { this._result.set(null); this._problems.set(out.problems); }
      }), SETTLE);
      onCleanup(() => clearTimeout(timer));
    });
  }
}
