import { Component, computed, inject, signal } from '@angular/core';
import { ELECTRON_VERSION, exportProblems, slugOf } from '../../project/export';
import type { BuildSettings } from '../../project/project';
import { type ExportKind, download, makeExport } from '../shared/export-build';
import { EditorStore } from './editor.store';

/**
 * Build: how the game stands on its own - its name and version, what the
 * player shows around it, its desktop window - and the exports: a web build
 * for any host, and a desktop app (Electron) to build installers from.
 */
@Component({
  selector: 'app-build-panel',
  template: `
    @if (store.project(); as p) {
      @let b = p.build;
      <details class="cat" open>
        <summary>Game</summary>
        <div class="props">
          <label for="b-title">Title</label>
          <div class="val"><input id="b-title" class="ue-input" [value]="b.title" (input)="set({ title: value($event) })" (change)="store.commit()" autocomplete="off" /></div>
          <label for="b-desc">Description</label>
          <div class="val"><input id="b-desc" class="ue-input" [value]="b.description" (input)="set({ description: value($event) })" (change)="store.commit()" autocomplete="off" /></div>
          <label for="b-version">Version</label>
          <div class="val"><input id="b-version" class="ue-input" [value]="b.version" (input)="set({ version: value($event) })" (change)="store.commit()" autocomplete="off" spellcheck="false" /></div>
          <label for="b-surround">Surround</label>
          <div class="val">
            <select id="b-surround" class="ue-select" (change)="set({ surround: $any(value($event)) }, true)">
              <option value="felt" [selected]="b.surround === 'felt'">The table's felt, to the screen's edges</option>
              <option value="color" [selected]="b.surround === 'color'">A colour of its own</option>
            </select>
          </div>
          @if (b.surround === 'color') {
            <label for="b-bg">Colour</label>
            <div class="val"><input id="b-bg" class="ue-color" type="color" [value]="b.background" (input)="set({ background: value($event) })" (change)="store.commit()" /></div>
          }
          <p class="wide hint" style="margin:0">What is around the table on a screen wider or taller than it. The felt follows the scene in play.</p>
        </div>
      </details>
      <details class="cat" open>
        <summary>Player</summary>
        <div class="props">
          <label for="b-status">Status Line</label>
          <div class="val"><input id="b-status" class="ue-check" type="checkbox" [checked]="b.statusLine" (change)="set({ statusLine: checked($event) }, true)" />
            <span class="hint nowrap">what scripts say(), under the table</span></div>
          <label for="b-undo">Undo Keys</label>
          <div class="val"><input id="b-undo" class="ue-check" type="checkbox" [checked]="b.undoKeys" (change)="set({ undoKeys: checked($event) }, true)" />
            <span class="hint nowrap">Ctrl+Z, Ctrl+Shift+Z</span></div>
          <label for="b-full">Full Screen Button</label>
          <div class="val"><input id="b-full" class="ue-check" type="checkbox" [checked]="b.fullscreenButton" (change)="set({ fullscreenButton: checked($event) }, true)" /></div>
          <p class="wide hint" style="margin:0">The player adds nothing else: the game's own pages and screen are its menus and buttons.</p>
        </div>
      </details>
      <details class="cat" open>
        <summary>Desktop App</summary>
        <div class="props">
          <span class="lbl" id="b-win">Window</span>
          <div class="val vec" role="group" aria-labelledby="b-win">
            <span class="axis" data-axis="W"><input class="ue-input" type="number" min="320" aria-label="width" [value]="b.window.width" (change)="windowSize('width', $event)" /></span>
            <span class="axis" data-axis="H"><input class="ue-input" type="number" min="320" aria-label="height" [value]="b.window.height" (change)="windowSize('height', $event)" /></span>
          </div>
          <label for="b-resize">Resizable</label>
          <div class="val"><input id="b-resize" class="ue-check" type="checkbox" [checked]="b.window.resizable" (change)="set({ window: { ...b.window, resizable: checked($event) } }, true)" /></div>
          <label for="b-appid">App Id</label>
          <div class="val"><input id="b-appid" class="ue-input" [value]="b.appId" (input)="set({ appId: value($event) })" (change)="store.commit()" autocomplete="off" spellcheck="false" /></div>
        </div>
      </details>
      <details class="cat" open>
        <summary>Export</summary>
        <div class="props">
          @if (problems().length) {
            <p class="wide error" role="alert">It cannot be exported yet:</p>
            @for (x of problems(); track x) { <p class="wide error">{{ x }}</p> }
          }
          <div class="wide exports">
            <button class="ue-btn primary" type="button" [disabled]="busy() || problems().length > 0" (click)="run('web')">
              <span class="material-symbols-outlined" aria-hidden="true">public</span>Export Web Build</button>
            <span class="hint">{{ slug() }}-web.zip - a folder for any web host, at any path.</span>
            <button class="ue-btn" type="button" [disabled]="busy() || problems().length > 0" (click)="run('desktop')">
              <span class="material-symbols-outlined" aria-hidden="true">desktop_windows</span>Export Desktop App</button>
            <span class="hint">{{ slug() }}-desktop.zip - Electron {{ electron }}: <code>npm install</code>, <code>npm start</code>, <code>npm run dist</code> for an installer.</span>
          </div>
          @if (done(); as d) { <p class="wide hint done" role="status">{{ d }}</p> }
        </div>
      </details>
    }
  `,
  styleUrl: './panels.scss',
  styles: `
    .nowrap { white-space: nowrap; padding: 0; overflow: hidden; text-overflow: ellipsis; }
    .exports { display: grid; gap: 4px; justify-items: start; padding-block: 6px; }
    .exports .hint { padding: 0 0 6px; }
    .done { color: var(--ue-play); }
  `,
})
export class BuildPanel {
  protected readonly store = inject(EditorStore);
  protected readonly electron = ELECTRON_VERSION;
  protected readonly busy = signal(false);
  protected readonly done = signal<string | null>(null);
  protected readonly problems = computed(() => {
    const p = this.store.project();
    return p ? exportProblems(p) : [];
  });
  protected readonly slug = computed(() => slugOf(this.store.project()?.build.title ?? ''));

  protected value(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  protected set(patch: Partial<BuildSettings>, commit = false): void {
    this.store.updateBuild(patch, commit);
  }

  protected windowSize(key: 'width' | 'height', event: Event): void {
    const n = Math.round(Number(this.value(event)));
    const b = this.store.project()?.build;
    if (b && Number.isFinite(n)) this.set({ window: { ...b.window, [key]: Math.max(320, n) } }, true);
  }

  protected async run(kind: ExportKind): Promise<void> {
    const p = this.store.project();
    if (!p) return;
    this.busy.set(true);
    this.done.set(null);
    this.store.commit();
    try {
      const made = await makeExport(p, kind);
      if (!made.ok) {
        for (const x of made.problems) this.store.log('error', `Export: ${x}`);
        return;
      }
      download(made);
      const size = `${(made.bytes.length / 1024 / 1024).toFixed(1)} MB`;
      this.done.set(`${made.name}: ${made.files} files, ${size}.`);
      this.store.log('system', `Exported ${made.name} (${made.files} files, ${size}).`);
    } catch (error) {
      this.store.log('error', `Export failed: ${error instanceof Error ? error.message : String(error)}`);
      this.store.setLogOpen(true);
    } finally {
      this.busy.set(false);
    }
  }
}
