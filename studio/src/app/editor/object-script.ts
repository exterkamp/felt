import { Component, computed, inject, input } from '@angular/core';
import { OBJECT_HOOKS, SELF_DOC, definedHooks } from '../../project/hooks';
import { type ObjectRef, objectKey } from '../../project/project';
import { EditorStore } from './editor.store';

/**
 * Details › Script for one object: the hooks its kind has, which its script
 * defines, and a way into the script - as Unreal's Details shows an actor's
 * Blueprint and its events.
 */
@Component({
  selector: 'app-object-script',
  template: `
    <details class="cat" open>
      <summary>Script <span class="count">{{ status() }}</span></summary>
      <div class="props">
        @for (h of hooks(); track h.name) {
          @let on = defined().includes(h.name);
          <span class="lbl hook-name" [class.on]="on" [title]="h.doc"><code>{{ h.name }}</code></span>
          <div class="val">
            @if (on) {
              <button class="ue-btn flat" type="button" (click)="open()">
                <span class="material-symbols-outlined" aria-hidden="true">data_object</span>Edit</button>
            } @else {
              <button class="ue-btn flat add" type="button" [attr.aria-label]="'Add ' + h.name" (click)="store.addHook(ref(), h)">
                <span class="material-symbols-outlined" aria-hidden="true">add</span>Add</button>
            }
            <span class="hint when" [title]="h.doc">{{ h.doc }}</span>
          </div>
        }
        <p class="wide hint" style="margin:0">
          In its script <code>self</code> is {{ selfDoc() }}. It sees the scene script's helpers and <code>state</code>;
          its hooks run before the scene's.
        </p>
      </div>
      <div class="row-actions">
        <button class="ue-btn" type="button" (click)="open()">
          <span class="material-symbols-outlined" aria-hidden="true">data_object</span>{{ script().trim() ? 'Open Script' : 'New Script' }}</button>
        @if (problem()) { <span class="error" role="alert">This script has a problem: open it to see.</span> }
      </div>
    </details>
  `,
  styleUrl: './panels.scss',
  styles: `
    .hook-name code { color: var(--ue-text-3); }
    .hook-name.on code { color: #9cdcfe; }
    .val { min-width: 0; }
    .when { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; padding: 0; }
    .ue-btn.flat { flex: none; height: 20px; padding: 0 5px; }
    .add { color: var(--ue-text-2); }
    .row-actions { align-items: center; }
  `,
})
export class ObjectScript {
  protected readonly store = inject(EditorStore);
  readonly ref = input.required<ObjectRef>();
  readonly script = input.required<string>();

  protected readonly hooks = computed(() => OBJECT_HOOKS[this.ref().kind]);
  protected readonly defined = computed(() => definedHooks(this.script(), this.ref().kind));
  protected readonly selfDoc = computed(() => SELF_DOC[this.ref().kind]);
  protected readonly status = computed(() => {
    const n = this.defined().length;
    return this.script().trim() ? `${n} hook${n === 1 ? '' : 's'}` : 'none';
  });
  protected readonly problem = computed(() => {
    const c = this.store.compiled();
    return !!c && !c.ok && c.problems.some((p) => p.part === 'object' && p.object === objectKey(this.ref()));
  });

  protected open(): void {
    this.store.openScript(this.ref());
  }
}
