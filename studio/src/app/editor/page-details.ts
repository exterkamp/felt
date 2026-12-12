import { Component, inject, signal } from '@angular/core';
import { type PageDoc, pageNameProblem } from '../../project/project';
import { EditorStore } from './editor.store';
import { ObjectScript } from './object-script';

/**
 * Details for a page: its name, its backdrop, whether the game opens on it
 * or shows it on a win, and its script.
 */
@Component({
  selector: 'app-page-details',
  imports: [ObjectScript],
  template: `
    @if (store.selectedPage(); as p) {
      <div class="head">
        <span class="material-symbols-outlined" aria-hidden="true">web</span>
        <label for="g-name" class="visually-hidden">Name</label>
        <input id="g-name" class="ue-input" [value]="p.name" (input)="rename(p, $event)" (change)="store.commit(); problem.set(null)"
          autocomplete="off" autocapitalize="off" spellcheck="false" />
        <span class="type">Page</span>
      </div>
      @if (problem(); as e) { <p class="error name-problem" role="alert">{{ e }}</p> }

      <details class="cat" open>
        <summary>Page</summary>
        <div class="props">
          <label for="g-backdrop">Backdrop</label>
          <div class="val">
            <select id="g-backdrop" class="ue-select" (change)="store.updatePage(p.id, { backdrop: $any(value($event)) }, true)">
              <option value="dim" [selected]="p.backdrop === 'dim'">Dim - the table shows through</option>
              <option value="solid" [selected]="p.backdrop === 'solid'">Solid colour</option>
              <option value="clear" [selected]="p.backdrop === 'clear'">Clear - just its widgets</option>
            </select>
          </div>
          @if (p.backdrop === 'solid') {
            <label for="g-color">Colour</label>
            <div class="val"><input id="g-color" class="ue-color" type="color" [value]="p.color" (input)="store.updatePage(p.id, { color: value($event) })" (change)="store.commit()" /></div>
          }
          <label for="g-first">Game Opens On It</label>
          <div class="val">
            <input id="g-first" class="ue-check" type="checkbox" [checked]="store.project()?.startPage === p.id"
              (change)="store.setStartPage(checked($event) ? p.id : '')" />
            <span class="hint nowrap">{{ store.project()?.startPage === p.id ? 'the first page: nothing is dealt till it says' : 'a main menu would' }}</span>
          </div>
          <label for="g-won">Shown When Won</label>
          <div class="val">
            <input id="g-won" class="ue-check" type="checkbox" [checked]="store.scene()?.wonPage === p.id"
              (change)="store.setWonPage(checked($event) ? p.id : '')" />
            <span class="hint nowrap">in the scene "{{ store.scene()?.name }}", for the banner</span>
          </div>
          <p class="wide hint" style="margin:0">
            While it is open, the table cannot be touched. Its buttons' Actions open and close pages with no script;
            scripts use <code>showPage({{ p.name }})</code> - along a script link to it, drawn in the Flow tab -
            <code>hidePage()</code>, and <code>{{ p.name }}.items.{{ p.widgets[0]?.name ?? 'title' }}</code>.
          </p>
        </div>
      </details>

      <details class="cat" open>
        <summary>Widgets <span class="count">{{ p.widgets.length }}</span></summary>
        <div class="props">
          @for (w of p.widgets; track w.id) {
            <button class="wide link" type="button" (click)="store.select({ kind: 'widget', id: w.id })">
              <span class="material-symbols-outlined" aria-hidden="true">{{ icon[w.kind] }}</span>{{ w.name }}
              <span class="hint">{{ w.dock }}{{ w.action ? ' · ' + actionTitle(w.action) : '' }}</span>
            </button>
          } @empty {
            <p class="wide hint" style="margin:0">None yet: Place › Text, Stat or Button puts one here while it is open.</p>
          }
        </div>
      </details>

      <app-object-script [ref]="{ kind: 'page', id: p.id }" [script]="p.script" />

      <div class="row-actions">
        <button class="ue-btn" type="button" (click)="store.duplicateSelected()"><span class="material-symbols-outlined" aria-hidden="true">content_copy</span>Duplicate</button>
        <button class="ue-btn danger" type="button" (click)="store.removeSelected()"><span class="material-symbols-outlined" aria-hidden="true">delete</span>Delete</button>
      </div>
    }
  `,
  styleUrl: './panels.scss',
  styles: `
    .head { display: flex; align-items: center; gap: 6px; padding: 6px; border-block-end: 1px solid var(--ue-line); background: var(--ue-header); }
    .head .material-symbols-outlined { color: var(--ue-text-2); }
    .head .ue-input { font-weight: 600; }
    .type { color: var(--ue-text-3); white-space: nowrap; }
    .name-problem { padding: 4px 8px; background: #3a1d1b; }
    .nowrap { white-space: nowrap; padding: 0; overflow: hidden; text-overflow: ellipsis; }
    .link {
      display: flex; align-items: center; gap: 5px; font: inherit; color: var(--ue-text); text-align: start; cursor: pointer;
      background: none; border: 0; border-block-end: 1px solid #1e1e1e; padding: 3px 6px 3px 16px;
      &:hover { background: var(--ue-hover); }
      .material-symbols-outlined { font-size: 15px; color: #8fa3b5; }
      .hint { margin-inline-start: auto; padding: 0; }
    }
  `,
})
export class PageDetails {
  protected readonly store = inject(EditorStore);
  protected readonly problem = signal<string | null>(null);
  protected readonly icon = { text: 'text_fields', stat: 'scoreboard', button: 'touch_app', choice: 'toggle_on', statboard: 'leaderboard' } as const;

  protected value(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  protected actionTitle(action: string): string {
    return actionTitle(action, this.store.project()?.pages ?? [], this.store.project()?.scenes ?? []);
  }

  protected rename(p: PageDoc, event: Event): void {
    const name = this.value(event).trim();
    const project = this.store.project();
    const problem = project ? pageNameProblem(name, project, p) ?? null : null;
    this.problem.set(problem);
    if (!problem) this.store.updatePage(p.id, { name });
  }
}

/** An action as people read it: "Show rules", "New game". */
export function actionTitle(action: string, pages: readonly { id: string; name: string }[], scenes: readonly { id: string; name: string }[]): string {
  if (action === 'close') return 'Close page';
  if (action === 'undo') return 'Undo';
  if (action === 'redo') return 'Redo';
  if (action.startsWith('show:')) return `Show ${pages.find((p) => p.id === action.slice(5))?.name ?? '(gone)'}`;
  if (action.startsWith('scene:')) return `Play ${scenes.find((s) => s.id === action.slice(6))?.name ?? '(gone)'}`;
  if (action.startsWith('tutorial:')) {
    const id = action.slice(9);
    const t = scenes.flatMap((s) => (s as { tutorials?: { id: string; name: string; title: string }[] }).tutorials ?? []).find((x) => x.id === id);
    return `Tutorial ${t ? t.title || t.name : '(gone)'}`;
  }
  return '';
}
