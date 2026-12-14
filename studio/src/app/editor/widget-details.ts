import { Component, computed, inject, signal } from '@angular/core';
import { DOCKS, type Dock, type WidgetDoc, styleKindOf, nameProblem, pageOf, pageWidgetNameProblem, templateParts } from '../../project/project';
import { EditorStore } from './editor.store';
import { ObjectScript } from './object-script';

const DOCK_TITLES: Record<Dock, string> = {
  'top-left': 'Top left', top: 'Top', 'top-right': 'Top right', left: 'Left', center: 'Centre', right: 'Right',
  'bottom-left': 'Bottom left', bottom: 'Bottom', 'bottom-right': 'Bottom right',
};

/**
 * Details for a screen widget: its name, where it docks and its place
 * there, its words (templates), its look, and its script.
 */
@Component({
  selector: 'app-widget-details',
  imports: [ObjectScript],
  template: `
    @if (store.widget(); as w) {
      <div class="head">
        <span class="material-symbols-outlined" aria-hidden="true">{{ icon[w.kind] }}</span>
        <label for="u-name" class="visually-hidden">Name</label>
        <input id="u-name" class="ue-input" [value]="w.name" (input)="rename(w, $event)" (change)="store.commit(); problem.set(null)"
          autocomplete="off" autocapitalize="off" spellcheck="false" />
        <span class="type">{{ onPage() ? onPage()!.name + ' ·' : 'Screen' }} {{ kindTitle[w.kind] }}</span>
      </div>
      @if (problem(); as p) { <p class="error name-problem" role="alert">{{ p }}</p> }

      <details class="cat" open>
        <summary>Layout</summary>
        <div class="props">
          <span class="lbl" id="u-dock">Dock</span>
          <div class="val">
            <div class="docks" role="radiogroup" aria-labelledby="u-dock">
              @for (d of docks; track d) {
                <button type="button" class="dock" role="radio" [attr.aria-checked]="d === w.dock" [class.on]="d === w.dock" [title]="dockTitles[d]"
                  [attr.aria-label]="dockTitles[d]" (click)="store.updateWidget(w.id, { dock: d }, true)"></button>
              }
            </div>
            <span class="hint nowrap">{{ dockTitles[w.dock] }}</span>
          </div>
          <span class="lbl">Order</span>
          <div class="val">
            <button class="ue-btn" type="button" [disabled]="place().at === 0" (click)="store.moveWidget(w.id, -1)">Earlier</button>
            <button class="ue-btn" type="button" [disabled]="place().at === place().of - 1" (click)="store.moveWidget(w.id, 1)">Later</button>
            <span class="hint nowrap">{{ place().at + 1 }} of {{ place().of }} here</span>
          </div>
          <label for="u-kind">Kind</label>
          <div class="val">
            <select id="u-kind" class="ue-select" (change)="store.updateWidget(w.id, { kind: $any(value($event)) }, true)">
              <option value="text" [selected]="w.kind === 'text'">Text</option>
              <option value="stat" [selected]="w.kind === 'stat'">Stat (caption and number)</option>
              <option value="button" [selected]="w.kind === 'button'">Button</option>
              <option value="choice" [selected]="w.kind === 'choice'">Choice (of a player option)</option>
              <option value="statboard" [selected]="w.kind === 'statboard'">Statistics (a table of them)</option>
            </select>
          </div>
          @if (w.kind === 'statboard') {
            <label for="u-cols">Shows</label>
            <div class="val">
              <select id="u-cols" class="ue-select" (change)="store.updateWidget(w.id, { columns: $any(value($event)) }, true)">
                <option value="both" [selected]="w.columns === 'both'">This game and every game</option>
                <option value="all" [selected]="w.columns === 'all'">Every game</option>
                <option value="game" [selected]="w.columns === 'game'">This game</option>
              </select>
            </div>
            <span class="lbl">Statistics</span>
            <div class="val stat-pick" role="group" aria-label="The statistics it shows, in order">
              @for (st of statRows(w); track st.id) {
                <div class="srow">
                  <input class="ue-check" type="checkbox" [checked]="st.on" (change)="toggleStat(w, st.id, $any($event.target).checked)" [attr.aria-label]="'Show ' + st.name" />
                  <span class="sname">{{ st.name }}</span>
                  @if (st.on) {
                    <button class="ue-btn flat icon" type="button" [disabled]="st.first" (click)="moveStat(w, st.id, -1)" [attr.aria-label]="'Show ' + st.name + ' earlier'">
                      <span class="material-symbols-outlined" aria-hidden="true">arrow_upward</span></button>
                    <button class="ue-btn flat icon" type="button" [disabled]="st.last" (click)="moveStat(w, st.id, 1)" [attr.aria-label]="'Show ' + st.name + ' later'">
                      <span class="material-symbols-outlined" aria-hidden="true">arrow_downward</span></button>
                  }
                </div>
              } @empty {
                <span class="hint">No statistics yet: the Statistics tab declares them.</span>
              }
            </div>
          }
          @if (w.kind === 'choice') {
            <label for="u-option">Option</label>
            <div class="val">
              <select id="u-option" class="ue-select" (change)="store.updateWidget(w.id, { option: value($event) }, true)">
                <option value="" [selected]="!w.option" disabled>Choose an option…</option>
                @for (o of store.project()?.options ?? []; track o.id) { <option [value]="o.id" [selected]="o.id === w.option">{{ o.name }} ({{ o.choices.length }} choices)</option> }
              </select>
            </div>
            @if (!store.project()?.options?.length) {
              <p class="wide hint" style="margin:0">No options yet: World Settings › Player Options.</p>
            } @else if (!w.option) {
              <p class="wide hint" style="margin:0">It chooses nothing until it has an option.</p>
            }
          }
        </div>
      </details>

      <details class="cat" open>
        <summary>Content</summary>
        <div class="props">
          <label for="u-text">{{ w.kind === 'stat' ? 'Caption' : 'Words' }}</label>
          <div class="val"><input id="u-text" class="ue-input" [value]="w.text" (input)="store.updateWidget(w.id, { text: value($event) })" (change)="store.commit()" autocomplete="off" /></div>
          @if (w.kind === 'stat') {
            <label for="u-value">Value</label>
            <div class="val"><input id="u-value" class="ue-input mono" [value]="w.value" (input)="store.updateWidget(w.id, { value: value($event) })" (change)="store.commit()" autocomplete="off" spellcheck="false" /></div>
          }
          @for (p of problems(); track p) { <p class="wide error" role="alert">{{ p }}</p> }
          <label for="u-hidden">At the Start</label>
          <div class="val">
            <label class="check"><input id="u-hidden" type="checkbox" class="ue-check" [checked]="!!w.hidden"
              (change)="store.updateWidget(w.id, { hidden: $any($event.target).checked || undefined }, true)" />Hidden - a script shows it</label>
          </div>
          <p class="wide hint" style="margin:0">
            Words in <code>{{ '{' }}braces{{ '}' }}</code> are worked out as the game goes:
            <code>{{ '{' }}state.moves{{ '}' }}</code>, <code>{{ '{' }}stock.size{{ '}' }}</code>, <code>{{ '{' }}whoseTurn()?.title{{ '}' }}</code>,
            or any helper in the scene script. {{ live() ? 'This one is live.' : 'This one is plain words.' }}
          </p>
        </div>
      </details>

      @if (w.kind === 'button') {
        <details class="cat" open>
          <summary>Action</summary>
          <div class="props">
            <label for="u-action">On Press</label>
            <div class="val">
              <select id="u-action" class="ue-select" (change)="store.updateWidget(w.id, { action: value($event) }, true)">
                <option value="" [selected]="!w.action">Nothing (its script)</option>
                @if (onPage()) { <option value="close" [selected]="w.action === 'close'">Close this page</option> }
                <option value="undo" [selected]="w.action === 'undo'">Undo the last action</option>
                <option value="redo" [selected]="w.action === 'redo'">Redo</option>
                <optgroup label="Show a page">
                  @for (p of store.project()?.pages ?? []; track p.id) {
                    <option [value]="'show:' + p.id" [selected]="w.action === 'show:' + p.id">Show {{ p.name }}</option>
                  }
                </optgroup>
                <optgroup label="Play a scene, dealt afresh">
                  @for (sc of store.project()?.scenes ?? []; track sc.id) {
                    <option [value]="'scene:' + sc.id" [selected]="w.action === 'scene:' + sc.id">Play {{ sc.name }}</option>
                  }
                </optgroup>
                <optgroup label="Start a tutorial">
                  @for (sc of store.project()?.scenes ?? []; track sc.id) {
                    @for (t of sc.tutorials; track t.id) {
                      <option [value]="'tutorial:' + t.id" [selected]="w.action === 'tutorial:' + t.id">Tutorial {{ sc.name }} › {{ t.title || t.name }}</option>
                    }
                  }
                </optgroup>
              </select>
            </div>
            <p class="wide hint" style="margin:0">Done after its onPress (and the scene's), unless that returned true. No script needed.
              Playing the scene already in play deals it afresh: a new game.</p>
          </div>
        </details>
      }

      <details class="cat" open>
        <summary>Appearance</summary>
        <div class="props">
          <label for="u-style">Style</label>
          <div class="val">
            <select id="u-style" class="ue-select" (change)="store.updateWidget(w.id, { style: value($event) }, true)">
              @for (st of stylesOf(styleKind(w.kind)); track st.id) { <option [value]="st.id" [selected]="st.id === w.style">{{ st.name }}</option> }
            </select>
            <button class="ue-btn" type="button" (click)="store.editStyle(w.style)" title="Edit this style in the UI Design tab - every widget in it changes">
              <span class="material-symbols-outlined" aria-hidden="true">palette</span>Edit Style</button>
          </div>
          <label for="u-own">{{ w.kind === 'button' ? 'Own Face' : 'Own Colour' }}</label>
          <div class="val">
            <input id="u-own" class="ue-check" type="checkbox" [checked]="!!w.accent" (change)="ownAccent(w, $any($event.target).checked)" />
            @if (w.accent) {
              <input class="ue-color" type="color" aria-label="Its own colour" [value]="w.accent" (input)="store.updateWidget(w.id, { accent: value($event) })" (change)="store.commit()" />
            } @else {
              <span class="hint nowrap">the style's</span>
            }
          </div>
          @if (w.kind === 'stat') {
            <label for="u-rise">On Rise</label>
            <div class="val">
              <select id="u-rise" class="ue-select" (change)="store.updateWidget(w.id, { onRise: value($event) }, true)">
                <option value="" [selected]="!w.onRise">Nothing</option>
                @for (st of stylesOf('float'); track st.id) { <option [value]="st.id" [selected]="st.id === w.onRise">Float "+1" in {{ st.name }}</option> }
              </select>
            </div>
            <label for="u-fall">On Fall</label>
            <div class="val">
              <select id="u-fall" class="ue-select" (change)="store.updateWidget(w.id, { onFall: value($event) }, true)">
                <option value="" [selected]="!w.onFall">Nothing</option>
                @for (st of stylesOf('float'); track st.id) { <option [value]="st.id" [selected]="st.id === w.onFall">Float "-1" in {{ st.name }}</option> }
              </select>
            </div>
          }
          <p class="wide hint" style="margin:0">Its look is its style's - shared with every {{ w.kind }} in it, in every scene and page. Its own colour is for a widget that must stand out: a red Lost, a green Won.</p>
        </div>
      </details>

      <app-object-script [ref]="{ kind: 'widget', id: w.id }" [script]="w.script" />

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
    .nowrap { white-space: nowrap; padding: 0; }
    .stat-pick { display: grid; gap: 1px; }
    .srow { display: flex; align-items: center; gap: 4px; min-width: 0; }
    .sname { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; font-family: var(--ue-mono); font-size: 11.5px; }
    .mono { font-family: var(--ue-mono); }
    .docks { display: grid; grid-template-columns: repeat(3, 14px); gap: 2px; padding: 2px; background: #111; border: 1px solid var(--ue-line-2); border-radius: 2px; flex: none; }
    .dock { width: 14px; height: 10px; padding: 0; border: 1px solid #444; background: #262626; cursor: pointer; border-radius: 1px; }
    .dock.on { background: var(--ue-orange); border-color: var(--ue-orange); }
    .dock:focus-visible { outline: 1px solid var(--ue-accent); }
  `,
})
export class WidgetDetails {
  protected readonly store = inject(EditorStore);
  protected readonly problem = signal<string | null>(null);
  protected readonly docks = DOCKS;
  protected readonly dockTitles = DOCK_TITLES;
  protected readonly icon = { text: 'text_fields', stat: 'scoreboard', button: 'touch_app', choice: 'toggle_on', statboard: 'leaderboard' } as const;
  protected readonly kindTitle = { text: 'Text', stat: 'Stat', button: 'Button', choice: 'Choice', statboard: 'Statistics' } as const;

  /** Where it is in its dock. */
  protected readonly place = computed(() => {
    const w = this.store.widget();
    const list = (w && this.store.project() ? pageOf(this.store.project()!, w.id)?.widgets : undefined) ?? this.store.scene()?.hud ?? [];
    const mates = list.filter((x) => x.dock === w?.dock);
    return { at: mates.findIndex((x) => x.id === w?.id), of: mates.length };
  });
  /** The page it is on, if it is on one. */
  protected readonly onPage = computed(() => {
    const w = this.store.widget();
    const p = this.store.project();
    return w && p ? pageOf(p, w.id) ?? null : null;
  });
  protected readonly live = computed(() => {
    const w = this.store.widget();
    return !!w && [w.text, w.value].some((t) => templateParts(t).some((p) => p.expr));
  });
  protected readonly problems = computed(() => {
    const c = this.store.compiled();
    const w = this.store.widget();
    if (!c || c.ok || !w) return [];
    return c.problems.filter((p) => p.object === `widget:${w.id}` && p.message.startsWith('its ')).map((p) => p.message);
  });

  protected readonly styleKind = styleKindOf;

  /** Every statistic: those it shows first, in its order, then the rest. */
  protected statRows(w: WidgetDoc) {
    const all = this.store.project()?.stats ?? [];
    const on = w.stats.map((id) => all.find((s) => s.id === id)).filter((s) => !!s);
    return [
      ...on.map((s, i) => ({ id: s.id, name: s.name, on: true, first: i === 0, last: i === on.length - 1 })),
      ...all.filter((s) => !w.stats.includes(s.id)).map((s) => ({ id: s.id, name: s.name, on: false, first: false, last: false })),
    ];
  }

  protected toggleStat(w: WidgetDoc, id: string, on: boolean): void {
    this.store.updateWidget(w.id, { stats: on ? [...w.stats, id] : w.stats.filter((x) => x !== id) }, true);
  }

  protected moveStat(w: WidgetDoc, id: string, by: -1 | 1): void {
    const list = [...w.stats];
    const at = list.indexOf(id);
    const to = at + by;
    if (at < 0 || to < 0 || to >= list.length) return;
    [list[at], list[to]] = [list[to], list[at]];
    this.store.updateWidget(w.id, { stats: list }, true);
  }

  protected stylesOf(kind: string) {
    return (this.store.project()?.theme.styles ?? []).filter((st) => st.kind === kind);
  }

  protected ownAccent(w: WidgetDoc, on: boolean): void {
    const style = this.store.project()?.theme.styles.find((st) => st.id === w.style);
    this.store.updateWidget(w.id, { accent: on ? (style?.kind === 'button' ? style.fill : style?.color) ?? '#f2c230' : '' }, true);
  }

  protected value(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected rename(w: WidgetDoc, event: Event): void {
    const name = this.value(event).trim();
    const scene = this.store.scene();
    const page = this.onPage();
    const problem = page ? pageWidgetNameProblem(name, page, w) ?? null
      : scene ? nameProblem(name, scene, w, 'A widget', this.store.project()?.pages) ?? null : null;
    this.problem.set(problem);
    if (!problem) this.store.updateWidget(w.id, { name });
  }
}
