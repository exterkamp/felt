import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { EVENTS, type GameEvent, type Measure, type StatDoc, across, measure, showStat } from '../../project/stats';
import type { GameRecord } from '../../runtime/records';
import { recordsFor } from '../shared/records';
import { EditorStore } from './editor.store';

/** An event as one line: its type and fields, as a player's log would show it. */
function line(e: GameEvent): string {
  const { type: _t, at: _a, ...fields } = e;
  return Object.entries(fields).map(([k, v]) => `${k}: ${Array.isArray(v) ? (v.length > 3 ? `${v.slice(0, 3).join(', ')}… (${v.length})` : v.join(', ')) : String(v)}`).join('  ');
}

const clock = (ms: number) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/**
 * Statistics: every event of every game played - the one in play, live, and
 * every game kept in this browser - and the statistics declared over them,
 * each with its value now: this game's and every game's.
 */
@Component({
  selector: 'app-stats-panel',
  template: `
    @if (store.project(); as p) {
      <div class="frame">
        <nav class="list" aria-label="Statistics">
          <div class="group"><span>Statistics</span>
            <button class="ue-btn flat icon" type="button" (click)="store.addStat()" aria-label="Add a statistic" title="Add a statistic">
              <span class="material-symbols-outlined" aria-hidden="true">add</span></button>
          </div>
          @for (st of p.stats; track st.id) {
            <div class="row" role="button" tabindex="0" [class.sel]="selected()?.id === st.id" (click)="store.selectStat(st.id)" (keydown.enter)="store.selectStat(st.id)">
              <span class="name">{{ st.name }}</span>
              <span class="val" [title]="'This game · every game'">{{ now(st) }} · {{ ever(st) }}</span>
            </div>
          } @empty {
            <p class="hint">None yet. A statistic is a number over the events: a count of undos, the least time to win.</p>
          }
        </nav>

        <section class="middle" aria-label="Events and games">
          <div class="bar" role="tablist">
            <button class="tab" role="tab" type="button" [class.active]="view() === 'live'" [attr.aria-selected]="view() === 'live'" (click)="view.set('live')">
              <span class="material-symbols-outlined" aria-hidden="true">stream</span>Events</button>
            <button class="tab" role="tab" type="button" [class.active]="view() === 'games'" [attr.aria-selected]="view() === 'games'" (click)="view.set('games')">
              <span class="material-symbols-outlined" aria-hidden="true">history</span>Games ({{ games().length }})</button>
            <button class="tab" role="tab" type="button" [class.active]="view() === 'kinds'" [attr.aria-selected]="view() === 'kinds'" (click)="view.set('kinds')">
              <span class="material-symbols-outlined" aria-hidden="true">list</span>Kinds of Event</button>
            <span class="spacer"></span>
            <button class="ue-btn danger" type="button" [disabled]="!games().length" (click)="clear()"
              [title]="kept() ? 'Games are kept in this browser: forget them all' : 'Games are kept for this session only: forget them'">
              <span class="material-symbols-outlined" aria-hidden="true">delete_sweep</span>Clear</button>
          </div>
          @switch (view()) {
            @case ('live') {
              @if (latest(); as g) {
                <p class="sub">{{ g.ended === null ? 'In play' : 'Last game' }} · {{ g.scene }} · deal {{ g.seed }} · {{ g.events.length }} event{{ g.events.length === 1 ? '' : 's' }}{{ g.won ? ' · won' : '' }} · {{ kept() ? 'kept in this browser' : 'kept for this session only' }}</p>
                <label class="filter"><span class="visually-hidden">Show only</span>
                  <select class="ue-select" (change)="only.set($any($event.target).value)">
                    <option value="">Every kind</option>
                    @for (k of kindsIn(); track k) { <option [value]="k" [selected]="k === only()">{{ k }}</option> }
                  </select>
                </label>
                <ol class="events" aria-live="off">
                  @for (e of shown(); track $index) {
                    <li><span class="at">{{ clock(e.at) }}</span><span class="type" [attr.data-type]="e.type">{{ e.type }}</span><span class="fields">{{ line(e) }}</span></li>
                  }
                </ol>
              } @else {
                <p class="hint">No game recorded yet. Play (the toolbar's Play) and every event shows here as it happens.</p>
              }
            }
            @case ('games') {
              <div class="table-wrap">
                <table>
                  <caption class="visually-hidden">Every game kept, newest first, with each statistic</caption>
                  <thead><tr><th scope="col">Played</th><th scope="col">Scene</th><th scope="col">Result</th><th scope="col">Events</th>
                    @for (st of p.stats; track st.id) { <th scope="col" [title]="st.title">{{ st.name }}</th> }</tr></thead>
                  <tbody>
                    <tr class="total"><th scope="row" colspan="4">Every game</th>
                      @for (st of p.stats; track st.id) { <td>{{ ever(st) }}</td> }</tr>
                    @for (g of newest(); track g.id) {
                      <tr><td>{{ when(g) }}</td><td>{{ g.scene }}</td><td>{{ g.won ? 'won' : g.ended === null ? 'in play' : 'not won' }}</td><td>{{ g.events.length }}</td>
                        @for (st of p.stats; track st.id) { <td>{{ show(st, measureOf(st, g)) }}</td> }</tr>
                    }
                  </tbody>
                </table>
              </div>
            }
            @case ('kinds') {
              <dl class="kinds">
                @for (k of kinds; track k.type) {
                  <dt><code>{{ k.type }}</code> {{ k.doc }}</dt>
                  <dd>@for (f of k.fields; track f.name) { <span class="field"><code>{{ f.name }}</code> <em>{{ f.kind }}</em> {{ f.doc }}</span> }</dd>
                }
              </dl>
            }
          }
        </section>

        <aside class="props-pane" aria-label="Properties">
          @if (selected(); as st) {
            <div class="head">
              <label for="s-name" class="visually-hidden">Name</label>
              <input id="s-name" class="ue-input mono" [value]="st.name" (input)="set(st, { name: text($event) })" (change)="store.commit()" spellcheck="false" autocomplete="off" />
            </div>
            <div class="props">
              <label for="s-title">Title</label>
              <div class="val"><input id="s-title" class="ue-input" [value]="st.title" (input)="set(st, { title: text($event) })" (change)="store.commit()" autocomplete="off" /></div>
              <label for="s-event">Over</label>
              <div class="val">
                <select id="s-event" class="ue-select" (change)="setEvent(st, text($event))">
                  @for (k of kinds; track k.type) { @if (k.type !== 'record') { <option [value]="k.type" [selected]="k.type === st.event">{{ k.type }} events</option> } }
                  <option value="record:" [selected]="st.event.startsWith('record:')">a script's own: record(…)</option>
                </select>
              </div>
              @if (st.event.startsWith('record:')) {
                <label for="s-rec">Named</label>
                <div class="val"><input id="s-rec" class="ue-input mono" [value]="st.event.slice(7)" (input)="set(st, { event: 'record:' + text($event) })" (change)="store.commit()" spellcheck="false" placeholder="bonus" /></div>
              }
              <label for="s-measure">Measure</label>
              <div class="val">
                <select id="s-measure" class="ue-select" (change)="setMeasure(st, $any(text($event)))">
                  @for (m of measures; track m.key) { <option [value]="m.key" [selected]="m.key === st.measure">{{ m.title }}</option> }
                </select>
              </div>
              @if (st.measure !== 'count') {
                <label for="s-field">Of</label>
                <div class="val">
                  @if (numbersOf(st.event).length) {
                    <select id="s-field" class="ue-select" (change)="set(st, { field: text($event) }, true)">
                      <option value="" [selected]="!st.field" disabled>a field…</option>
                      @for (f of numbersOf(st.event); track f) { <option [value]="f" [selected]="f === st.field">{{ f }}</option> }
                    </select>
                  } @else {
                    <input id="s-field" class="ue-input mono" [value]="st.field" (input)="set(st, { field: text($event) })" (change)="store.commit()" placeholder="points" spellcheck="false" />
                  }
                </div>
              }
              <span class="lbl" id="s-where">Only Where</span>
              <div class="val where" role="group" aria-labelledby="s-where">
                <select class="ue-select" aria-label="Field" (change)="set(st, { where: { field: text($event), value: st.where.value } }, true)">
                  <option value="" [selected]="!st.where.field">every one</option>
                  @for (f of fieldsOf(st.event); track f) { <option [value]="f" [selected]="f === st.where.field">{{ f }}</option> }
                </select>
                @if (st.where.field) {
                  <span>is</span>
                  <input class="ue-input mono" aria-label="Value" [value]="st.where.value" (input)="set(st, { where: { field: st.where.field, value: text($event) } })" (change)="store.commit()" spellcheck="false" />
                }
              </div>
              <span class="lbl">Now</span>
              <div class="val"><span class="big">{{ now(st) }}</span><span class="hint nowrap">this game</span><span class="big">{{ ever(st) }}</span><span class="hint nowrap">every game</span></div>
              <p class="wide hint" style="margin:0">Read it in a script or a template: <code>stats.{{ st.name }}</code> (this game), <code>allTime.{{ st.name }}</code> (every game kept).</p>
            </div>
            <div class="row-actions">
              <button class="ue-btn danger" type="button" (click)="store.removeStat(st.id)"><span class="material-symbols-outlined" aria-hidden="true">delete</span>Delete</button>
            </div>
          } @else {
            <p class="hint">Select a statistic, or add one.</p>
          }
        </aside>
      </div>
    }
  `,
  styleUrl: './panels.scss',
  styles: `
    :host { display: block; height: 100%; min-height: 0; container-type: size; background: var(--ue-bg, #1a1a1a); }
    /* Two columns - the statistics and the one picked on the left, the events and games on the right - and, given the room, three. */
    .frame { display: grid; grid-template-columns: 260px minmax(0, 1fr); grid-template-rows: minmax(0, 40%) minmax(0, 1fr); grid-template-areas: "list mid" "props mid"; height: 100%; min-height: 0; }
    .list { grid-area: list; overflow-y: auto; border-inline-end: 1px solid var(--ue-line); border-block-end: 1px solid var(--ue-line); background: var(--ue-panel); }
    .middle { grid-area: mid; display: flex; flex-direction: column; min-height: 0; min-width: 0; }
    .props-pane { grid-area: props; overflow-y: auto; border-inline-end: 1px solid var(--ue-line); background: var(--ue-panel); }
    @container (width >= 1100px) {
      .frame { grid-template-columns: 220px minmax(0, 1fr) 300px; grid-template-rows: minmax(0, 1fr); grid-template-areas: "list mid props"; }
      .list { border-block-end: 0; }
      .props-pane { border-inline-end: 0; border-inline-start: 1px solid var(--ue-line); }
    }
    .group { display: flex; align-items: center; justify-content: space-between; padding: 6px 6px 2px 8px; font-size: 10.5px; color: var(--ue-text-3); text-transform: uppercase; letter-spacing: 0.06em; }
    .row { display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 8px; cursor: default; }
    .row:hover { background: var(--ue-hover); }
    .row.sel { background: var(--ue-select); color: #fff; }
    .row:focus-visible { outline: 1px solid var(--ue-accent); outline-offset: -1px; }
    .row .name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--ue-mono); font-size: 12px; }
    .row .val { color: var(--ue-text-3); font-size: 11px; font-variant-numeric: tabular-nums; }
    .bar { flex: none; display: flex; align-items: center; gap: 2px; padding: 2px 6px; overflow-x: auto; scrollbar-width: none; border-block-end: 1px solid var(--ue-line); background: var(--ue-header); }
    .tab { flex: none; white-space: nowrap; display: inline-flex; align-items: center; gap: 4px; height: 26px; padding: 0 10px; background: none; border: 0; color: var(--ue-text-2); cursor: pointer; border-radius: 2px; }
    .tab.active { background: var(--ue-tab-active, #2a2a2a); color: var(--ue-text); }
    .tab .material-symbols-outlined { font-size: 16px; }
    .spacer { flex: 1; }
    .sub { margin: 0; padding: 6px 10px 0; font-size: 11.5px; color: var(--ue-text-2); }
    .filter { display: block; padding: 4px 10px; max-width: 220px; }
    .events { flex: 1; margin: 0; padding: 0 0 12px; list-style: none; overflow-y: auto; font-family: var(--ue-mono); font-size: 11.5px; min-height: 0; }
    .events li { display: grid; grid-template-columns: 44px 70px minmax(0, 1fr); gap: 6px; padding: 2px 10px; border-block-end: 1px solid rgb(255 255 255 / 0.04); }
    .events .at { color: var(--ue-text-3); }
    .events .type { color: #9cdcfe; }
    .events .type[data-type='won'], .events .type[data-type='game'] { color: #7fd18b; font-weight: 600; }
    .events .type[data-type='undo'], .events .type[data-type='refuse'] { color: #f0a35e; }
    .events .fields { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ue-text-2); }
    .table-wrap { flex: 1; overflow: auto; min-height: 0; }
    table { border-collapse: collapse; font-size: 11.5px; font-variant-numeric: tabular-nums; }
    th, td { padding: 3px 10px; text-align: start; white-space: nowrap; border-block-end: 1px solid var(--ue-line); }
    thead th { position: sticky; top: 0; background: var(--ue-header); font-weight: 500; color: var(--ue-text-2); font-family: var(--ue-mono); }
    tr.total { background: rgb(255 255 255 / 0.04); font-weight: 600; }
    .kinds { flex: 1; margin: 0; padding: 8px 12px; overflow-y: auto; min-height: 0; font-size: 12px; }
    .kinds dt { margin-block-start: 8px; color: var(--ue-text); }
    .kinds dd { margin: 2px 0 0 14px; display: grid; gap: 1px; color: var(--ue-text-2); }
    .kinds em { color: var(--ue-text-3); font-style: normal; font-size: 10.5px; }
    .head { display: flex; gap: 6px; padding: 6px; border-block-end: 1px solid var(--ue-line); background: var(--ue-header); }
    .head .ue-input { font-weight: 600; }
    .mono { font-family: var(--ue-mono); }
    .where { display: flex; gap: 4px; align-items: center; }
    .where .ue-input, .where .ue-select { flex: 1; min-width: 0; }
    .big { font-size: 16px; font-weight: 600; font-variant-numeric: tabular-nums; }
    .nowrap { white-space: nowrap; padding: 0 8px 0 4px; }
    .hint { padding: 8px; }
  `,
})
export class StatsPanel {
  protected readonly store = inject(EditorStore);
  protected readonly kinds = EVENTS;
  protected readonly line = line;
  protected readonly clock = clock;
  protected readonly view = signal<'live' | 'games' | 'kinds'>('live');
  protected readonly only = signal('');
  protected readonly measures: { key: Measure; title: string }[] = [
    { key: 'count', title: 'How many' }, { key: 'sum', title: 'The total of' }, { key: 'min', title: 'The least' },
    { key: 'max', title: 'The most' }, { key: 'last', title: 'The last' },
  ];
  /** The games kept, as of their last change - followed as they are recorded. */
  protected readonly games = signal<readonly GameRecord[]>([]);
  protected readonly kept = signal(false);

  constructor() {
    const id = this.store.project()?.id;
    if (id) {
      const records = recordsFor(id);
      // Copied, events and all: a game in play grows its events in place, and the view should see them.
      const read = () => { this.games.set(records.games().map((g) => ({ ...g, events: [...g.events] }))); this.kept.set(records.kept); };
      read();
      const off = records.onChange(read);
      void records.ready.then(read);
      inject(DestroyRef).onDestroy(off);
    }
  }

  protected readonly selected = computed<StatDoc | null>(() => this.store.project()?.stats.find((x) => x.id === this.store.stat()) ?? null);
  protected readonly newest = computed(() => [...this.games()].reverse());
  /** The game in play, or the last one played. */
  protected readonly latest = computed(() => this.newest()[0]);
  protected readonly kindsIn = computed(() => [...new Set((this.latest()?.events ?? []).map((e) => e.type))]);
  /** The newest last, the last 500. */
  protected readonly shown = computed(() => (this.latest()?.events ?? []).filter((e) => !this.only() || e.type === this.only()).slice(-500));

  protected now(st: StatDoc): string {
    return showStat(st, measure(st, this.latest()?.events ?? []));
  }

  protected ever(st: StatDoc): string {
    return showStat(st, across(st, this.games().map((g) => g.events)));
  }

  protected measureOf(st: StatDoc, g: GameRecord): number | undefined {
    return measure(st, g.events);
  }

  protected show(st: StatDoc, v: number | undefined): string {
    return showStat(st, v);
  }

  protected when(g: GameRecord): string {
    return new Date(g.started).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  protected numbersOf(event: string): string[] {
    return EVENTS.find((e) => e.type === event)?.fields.filter((f) => f.kind === 'number').map((f) => f.name) ?? [];
  }

  protected fieldsOf(event: string): string[] {
    return EVENTS.find((e) => e.type === event)?.fields.filter((f) => f.kind !== 'list').map((f) => f.name) ?? [];
  }

  protected text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected set(st: StatDoc, patch: Partial<StatDoc>, commit = false): void {
    this.store.updateStat(st.id, patch, commit);
  }

  /** Another kind of event: its fields are others, so what measured or narrowed it goes. */
  protected setEvent(st: StatDoc, event: string): void {
    this.set(st, { event, field: '', where: { field: '', value: '' }, measure: event === 'record:' ? st.measure : 'count' }, true);
  }

  protected setMeasure(st: StatDoc, m: Measure): void {
    this.set(st, { measure: m, field: m === 'count' ? '' : st.field }, true);
  }

  protected async clear(): Promise<void> {
    const id = this.store.project()?.id;
    if (!id || !confirm(`Forget every game of ${this.store.project()?.name} kept in this browser?`)) return;
    await recordsFor(id).clear();
    this.store.log('system', 'Every game kept in this browser is forgotten.');
  }
}
