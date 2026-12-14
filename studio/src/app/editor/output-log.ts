import { Component, computed, inject, signal } from '@angular/core';
import { EditorStore, type LogLevel } from './editor.store';

/** The Output Log: what scripts log, and every error, while the scene plays. */
@Component({
  selector: 'app-output-log',
  template: `
    <div class="bar">
      <input class="ue-input search" type="search" placeholder="Search log" aria-label="Search the log" [value]="filter()" (input)="filter.set($any($event.target).value)" />
      @for (l of levels; track l.level) {
        <button type="button" class="ue-btn flat" [class.on]="shown().has(l.level)" [attr.aria-pressed]="shown().has(l.level)" (click)="toggle(l.level)">{{ l.name }}</button>
      }
      <span class="spacer"></span>
      <button type="button" class="ue-btn flat" (click)="store.clearConsole()">Clear</button>
    </div>
    <div class="log" role="log" aria-label="Output log">
      @for (line of lines(); track line.id) {
        <div class="line" [class]="line.level"><span class="cat">{{ categories[line.level] }}:</span> {{ line.text }}</div>
      } @empty {
        <div class="line system">Script output - log(...) - and errors appear here while you play.</div>
      }
    </div>
  `,
  styles: `
    :host { display: flex; flex-direction: column; height: 100%; min-height: 0; background: #141414; }
    .bar { display: flex; align-items: center; gap: 3px; padding: 2px 4px; background: var(--ue-header); border-block-end: 1px solid var(--ue-line); }
    .search { max-width: 14rem; }
    .spacer { flex: 1; }
    .log { flex: 1; overflow-y: auto; font: 11.5px/1.45 var(--ue-mono); padding: 2px 0; }
    .line { padding: 0 8px; white-space: pre-wrap; word-break: break-word; }
    .line:hover { background: #1f1f1f; }
    .cat { color: #7a7a7a; }
    .error { color: #ff6b61; }
    .error .cat { color: #c0504a; }
    .info { color: #d0d0d0; }
    .system { color: #7f8f9f; }
  `,
})
export class OutputLog {
  protected readonly store = inject(EditorStore);
  protected readonly filter = signal('');
  protected readonly shown = signal(new Set<LogLevel>(['info', 'error', 'system']));
  protected readonly levels: { level: LogLevel; name: string }[] = [
    { level: 'error', name: 'Errors' }, { level: 'info', name: 'Script' }, { level: 'system', name: 'Studio' },
  ];
  protected readonly categories: Record<LogLevel, string> = { error: 'LogScript: Error', info: 'LogScript', system: 'LogStudio' };
  protected readonly lines = computed(() => {
    const q = this.filter().trim().toLowerCase();
    return this.store.lines().filter((l) => this.shown().has(l.level) && (!q || l.text.toLowerCase().includes(q)));
  });

  protected toggle(level: LogLevel): void {
    const next = new Set(this.shown());
    if (next.has(level)) next.delete(level);
    else next.add(level);
    this.shown.set(next);
  }
}
