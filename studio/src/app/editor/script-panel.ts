import { Component, type ElementRef, computed, effect, inject, input, viewChild } from '@angular/core';
import { describeProblem } from '../../project/compile';
import { type HookDoc, type ObjectKind, SELF_DOC, definedHooks, hooksOf } from '../../project/hooks';
import { type ObjectRef, sceneObjects } from '../../project/project';
import { CodeKeys } from '../shared/code-keys';
import { EditorStore } from './editor.store';

/**
 * A script, as a document beside the viewport: the scene's, or one
 * object's. A gutter of line numbers, its hooks along the top (a click adds
 * one that is missing), and its problems under it.
 */
@Component({
  selector: 'app-script-panel',
  imports: [CodeKeys],
  template: `
    @if (store.scene(); as s) {
      <div class="bar">
        @if (ref(); as r) {
          <span class="who"><span class="material-symbols-outlined" aria-hidden="true">{{ icon() }}</span>{{ name() }}</span>
          <span class="dim"><code>self</code> = {{ selfDoc() }}</span>
        } @else {
          <span class="who"><span class="material-symbols-outlined" aria-hidden="true">landscape</span>{{ s.name }} (scene)</span>
          <span class="dim">helpers and state every object's script can use</span>
        }
        <span class="sep"></span>
        <span class="dim">Hooks:</span>
        @for (h of hooks(); track h.name) {
          <button type="button" class="hook" [class.on]="defined().includes(h.name)" [title]="h.doc"
            [attr.aria-label]="defined().includes(h.name) ? h.name + ' (defined)' : 'Add ' + h.name"
            (click)="addHook(h)">{{ defined().includes(h.name) ? '' : '+ ' }}{{ h.name }}</button>
        }
      </div>
      <div class="editor">
        <div class="gutter" aria-hidden="true" #gutter>
          @for (n of lines(); track n) { <div [class.bad]="badLines().has(n)">{{ n }}</div> }
        </div>
        <label [for]="fieldId()" class="visually-hidden">{{ ref() ? name() + ' script' : 'Scene script' }}</label>
        <textarea #code [id]="fieldId()" class="code" appCodeKeys [value]="text()" wrap="off" spellcheck="false"
          [placeholder]="placeholder()"
          (scroll)="sync($event)" (input)="write($any($event.target).value)" (change)="store.commit()"></textarea>
      </div>
      <div class="problems" aria-live="polite">
        @for (p of problems(); track p) {
          <div class="bad-line"><span class="material-symbols-outlined" aria-hidden="true">error</span>{{ p }}</div>
        } @empty {
          @if (elsewhere()) {
            <div class="warn"><span class="material-symbols-outlined" aria-hidden="true">warning</span>This script is fine; {{ elsewhere() }} elsewhere stop the game compiling (Output Log).</div>
          } @else {
            <div class="ok"><span class="material-symbols-outlined" aria-hidden="true">check_circle</span>Compiled: every script and rule in the scene.</div>
          }
        }
      </div>
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; height: 100%; min-height: 0; background: #1b1b1b; }
    .bar { display: flex; flex-wrap: wrap; gap: 3px 8px; align-items: center; padding: 3px 8px; font-size: 11px; color: var(--ue-text-2); background: var(--ue-header); border-block-end: 1px solid var(--ue-line); }
    .who { display: inline-flex; align-items: center; gap: 4px; font-weight: 600; color: #e0e0e0; }
    .dim { color: var(--ue-text-3); }
    .hook {
      font: 11px var(--ue-mono); height: 18px; padding: 0 5px; cursor: pointer; border-radius: 2px;
      color: var(--ue-text-2); background: transparent; border: 1px dashed var(--ue-line-2);
      &.on { color: #9cdcfe; border-style: solid; background: #1d2a36; border-color: #2c4a66; }
      &:hover { border-color: var(--ue-accent); }
      &:focus-visible { outline: 1px solid var(--ue-accent); }
    }
    .sep { width: 1px; height: 12px; background: var(--ue-line-2); }
    code { font: 11px var(--ue-mono); color: #9cdcfe; }
    .editor { flex: 1; display: flex; min-height: 0; }
    .gutter {
      flex: none; width: 3.2em; padding: 4px 6px 0 0; overflow: hidden; text-align: end; user-select: none;
      font: 12px/1.5 var(--ue-mono); color: #5a5a5a; background: #161616; border-inline-end: 1px solid var(--ue-line);
      .bad { color: #fff; background: #7a2420; }
    }
    textarea { flex: 1; resize: none; border: 0; border-radius: 0; background: #1b1b1b; padding: 4px 8px; }
    textarea:focus { border: 0; box-shadow: inset 0 0 0 1px var(--ue-accent); }
    .problems { max-height: 7rem; overflow-y: auto; border-block-start: 1px solid var(--ue-line); background: var(--ue-header); font: 11.5px/1.5 var(--ue-mono); }
    .problems > div { display: flex; align-items: center; gap: 5px; padding: 2px 8px; }
    .bad-line { color: #ff8f86; }
    .ok, .warn { color: var(--ue-text-3); }
    .warn .material-symbols-outlined { color: var(--ue-warn); }
    .ok .material-symbols-outlined { color: var(--ue-play); }
  `,
})
export class ScriptPanel {
  protected readonly store = inject(EditorStore);
  /** Whose script: 'script' for the scene's, or an object's key ('zone:discard'). */
  readonly target = input<string>('script');
  private readonly gutter = viewChild<ElementRef<HTMLElement>>('gutter');
  private readonly code = viewChild<ElementRef<HTMLTextAreaElement>>('code');

  protected readonly ref = computed<ObjectRef | null>(() => {
    const t = this.target();
    if (t === 'script') return null;
    const at = t.indexOf(':');
    return { kind: t.slice(0, at) as ObjectKind, id: t.slice(at + 1) };
  });
  private readonly object = computed(() => {
    const s = this.store.scene();
    const r = this.ref();
    return s && r ? sceneObjects(s).find((o) => o.kind === r.kind && o.id === r.id) ?? null : null;
  });
  protected readonly name = computed(() => this.object()?.name ?? '');
  protected readonly icon = computed(() => ({ zone: 'stacks', label: 'title', button: 'smart_button', seat: 'person', deck: 'style', widget: 'widgets', page: 'web' })[this.ref()?.kind ?? 'zone']);
  protected readonly selfDoc = computed(() => (this.ref() ? SELF_DOC[this.ref()!.kind] : ''));
  protected readonly fieldId = computed(() => (this.ref() ? 'object-script' : 'scene-script'));
  protected readonly text = computed(() => (this.ref() ? this.object()?.script ?? '' : this.store.scene()?.script ?? ''));
  protected readonly hooks = computed(() => hooksOf(this.ref()?.kind ?? 'scene'));
  protected readonly defined = computed(() => definedHooks(this.text(), this.ref()?.kind ?? 'scene'));
  protected readonly placeholder = computed(() => (this.ref()
    ? `// ${this.name()}'s own script. Click a hook above to add it.`
    : ''));
  protected readonly lines = computed(() => Array.from({ length: this.text().split('\n').length + 1 }, (_, i) => i + 1));

  private readonly allProblems = computed(() => {
    const c = this.store.compiled();
    return c && !c.ok ? c.problems : [];
  });
  private readonly mine = computed(() => this.allProblems().filter((p) => (this.ref()
    ? p.part === 'object' && p.object === this.target()
    : p.part === 'script')));
  protected readonly badLines = computed(() => new Set(this.mine().filter((p) => p.line).map((p) => p.line!)));
  protected readonly problems = computed(() => this.mine().map(describeProblem));
  protected readonly elsewhere = computed(() => {
    const n = this.allProblems().length - this.mine().length;
    return n ? `${n} problem${n === 1 ? '' : 's'}` : '';
  });

  constructor() {
    // A new document starts at its top.
    effect(() => {
      this.target();
      const g = this.gutter()?.nativeElement;
      const c = this.code()?.nativeElement;
      if (g) g.scrollTop = 0;
      if (c) c.scrollTop = 0;
    });
  }

  protected write(script: string): void {
    const r = this.ref();
    if (r) this.store.updateScript(r, script);
    else this.store.updateScene({ script });
  }

  /** A missing hook is added; one already there is found in the text. */
  protected addHook(hook: HookDoc): void {
    if (!this.defined().includes(hook.name)) {
      this.store.addHook(this.ref(), hook);
      return;
    }
    const c = this.code()?.nativeElement;
    const at = c ? this.text().search(new RegExp(`function\\s+${hook.name}\\s*\\(`)) : -1;
    if (c && at >= 0) {
      c.focus();
      c.setSelectionRange(at, at);
      const line = this.text().slice(0, at).split('\n').length - 1;
      c.scrollTop = Math.max(0, line * 18 - 40);
    }
  }

  protected sync(event: Event): void {
    const g = this.gutter()?.nativeElement;
    if (g) g.scrollTop = (event.target as HTMLElement).scrollTop;
  }
}
