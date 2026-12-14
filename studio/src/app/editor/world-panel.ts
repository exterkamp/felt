import { Component, computed, inject } from '@angular/core';
import type { OptionDoc } from '../../project/project';
import { EditorStore } from './editor.store';

/** World Settings: the scene itself - its name, its table, whether players start in it, and what is in it. */
@Component({
  selector: 'app-world-panel',
  template: `
    @if (store.scene(); as s) {
      <details class="cat" open>
        <summary>Scene</summary>
        <div class="props">
          <label for="w-name">Name</label>
          <div class="val"><input id="w-name" class="ue-input" [value]="s.name" (input)="store.updateScene({ name: text($event) })" (change)="store.commit()" autocomplete="off" /></div>
          <label for="w-start">Start Scene</label>
          <div class="val">
            <input id="w-start" class="ue-check" type="checkbox" [checked]="store.project()?.start === s.id"
              [disabled]="store.project()?.start === s.id" (change)="store.makeStart()" />
            <span class="hint">{{ store.project()?.start === s.id ? 'Players start here' : 'Make players start here' }}</span>
          </div>
        </div>
      </details>
      <details class="cat" open>
        <summary>Table</summary>
        <div class="props">
          <span class="lbl" id="w-size">Size</span>
          <div class="val vec" role="group" aria-labelledby="w-size">
            <span class="axis" data-axis="W"><input class="ue-input" type="number" min="100" max="4000" aria-label="width" [value]="s.board.width" (input)="size('width', $event)" (change)="store.commit()" /></span>
            <span class="axis" data-axis="H"><input class="ue-input" type="number" min="100" max="4000" aria-label="height" [value]="s.board.height" (input)="size('height', $event)" (change)="store.commit()" /></span>
          </div>
          <label for="w-felt">Felt</label>
          <div class="val"><input id="w-felt" class="ue-color" type="color" [value]="s.board.background" (input)="store.updateBoard({ background: text($event) })" (change)="store.commit()" /></div>
          <label for="w-mirror">Mirrored</label>
          <div class="val">
            <select id="w-mirror" class="ue-select" (change)="mirror(text($event))">
              <option value="" [selected]="!s.mirror.option">Never</option>
              @for (o of store.project()?.options ?? []; track o.id) {
                @for (c of o.choices; track c.value) {
                  <option [value]="o.id + '=' + c.value" [selected]="s.mirror.option === o.id && s.mirror.value === c.value">When {{ o.name }} is {{ c.title || c.value }}</option>
                }
              }
            </select>
          </div>
          <p class="wide hint" style="margin:0">Mirrored: laid out left for right - zones, labels, buttons - while a player option has that value, and turned round the moment it changes.</p>
        </div>
      </details>
      <details class="cat" open>
        <summary>Layouts</summary>
        <div class="props">
          <div class="wide lrow" [class.on]="!store.layout()">
            <button class="ue-btn flat grow" type="button" [attr.aria-pressed]="!store.layout()" (click)="store.editLayout(null)">
              <span class="material-symbols-outlined" aria-hidden="true">{{ store.layout() ? 'radio_button_unchecked' : 'radio_button_checked' }}</span>The scene's own · {{ declaredSize() }}</button>
          </div>
          @for (l of store.declared()?.layouts ?? []; track l.id) {
            <div class="wide layout" role="group" [attr.aria-label]="'Layout ' + l.name" [class.on]="store.layout()?.id === l.id">
              <div class="lrow">
                <button class="ue-btn flat icon" type="button" [attr.aria-pressed]="store.layout()?.id === l.id" (click)="store.editLayout(l.id)"
                  [attr.aria-label]="'Edit the layout ' + l.name" title="Edit it: the viewport shows it, and what you move is kept in it">
                  <span class="material-symbols-outlined" aria-hidden="true">{{ store.layout()?.id === l.id ? 'radio_button_checked' : 'radio_button_unchecked' }}</span></button>
                <input class="ue-input" [value]="l.name" aria-label="Name" (input)="store.updateLayout(l.id, { name: text($event) })" (change)="store.commit()" autocomplete="off" />
                <button class="ue-btn flat icon" type="button" (click)="store.removeLayout(l.id)" [attr.aria-label]="'Delete the layout ' + l.name" title="Delete it">
                  <span class="material-symbols-outlined" aria-hidden="true">delete</span></button>
              </div>
              <div class="lrow">
                <label class="hint" [for]="'ly-asp-' + l.id">For screens at most</label>
                <input [id]="'ly-asp-' + l.id" class="ue-input num" type="number" min="0.1" max="10" step="0.05" [value]="l.maxAspect"
                  (input)="aspect(l.id, $event)" (change)="store.commit()" />
                <span class="hint">× as wide as tall · {{ l.board.width }} × {{ l.board.height }}</span>
              </div>
              <span class="hint">Moves {{ count(l.zones) }} zones, {{ count(l.labels) }} labels, {{ count(l.widgets) }} widgets, {{ count(l.points) }} points.</span>
            </div>
          }
          <div class="wide"><button class="ue-btn" type="button" (click)="store.addLayout()"><span class="material-symbols-outlined" aria-hidden="true">stay_current_portrait</span>Layout</button></div>
          <p class="wide hint" style="margin:0">
            The same table laid out again for a narrower screen - a phone held upright. While one is chosen here, the viewport shows it and
            whatever you move or resize (the table's size too) is kept in it; the rest stays as the scene's own. A game uses the narrowest
            layout its screen fits, and lays the table out again as the screen turns. Try them in the Devices tab.
          </p>
        </div>
      </details>
      <details class="cat" open>
        <summary>Points</summary>
        <div class="props">
          @for (pt of s.points; track pt.name) {
            <div class="wide lrow point" [class.on]="store.selection()?.kind === 'point' && store.selection()?.id === pt.name">
              <button class="ue-btn flat icon" type="button" (click)="store.select({ kind: 'point', id: pt.name })" [attr.aria-label]="'Select the point ' + pt.name" title="Select it">
                <span class="material-symbols-outlined" aria-hidden="true">my_location</span></button>
              <input class="ue-input mono" [value]="pt.name" aria-label="Name in scripts" title="Scripts read it as points.{{ pt.name }}"
                (change)="store.updatePoint(pt.name, { name: text($event) }, true)" spellcheck="false" autocomplete="off" />
              <input class="ue-input num" type="number" aria-label="x" [value]="pt.x" (input)="point(pt.name, 'x', $event)" (change)="store.commit()" />
              <input class="ue-input num" type="number" aria-label="y" [value]="pt.y" (input)="point(pt.name, 'y', $event)" (change)="store.commit()" />
              <input class="ue-input num" type="number" min="0.25" max="3" step="0.05" aria-label="scale" title="How big what is put there is drawn" [value]="pt.scale" (input)="point(pt.name, 'scale', $event)" (change)="store.commit()" />
            </div>
          }
          <div class="wide"><button class="ue-btn" type="button" (click)="store.addPoint()"><span class="material-symbols-outlined" aria-hidden="true">add_location</span>Point</button></div>
          <p class="wide hint" style="margin:0">
            Places on the table that are not zones, for scripts: points.bank is {{ '{' }} x, y, scale {{ '}' }}, and chips.stack('bank', {{ '{' }} at: 'bank' {{ '}' }})
            stacks chips there, at its size - moved with it by a layout. Drag them in the viewport.
          </p>
        </div>
      </details>
      <details class="cat" open>
        <summary>Screen</summary>
        <div class="props">
          <label for="w-hud">Layout</label>
          <div class="val">
            <select id="w-hud" class="ue-select" (change)="store.updateScene({ hudLayout: $any(text($event)) }, true)">
              <option value="around" [selected]="s.hudLayout === 'around'">Around the table</option>
              <option value="over" [selected]="s.hudLayout === 'over'">Over the table</option>
            </select>
          </div>
          <p class="wide hint" style="margin:0">
            {{ s.hudLayout === 'around' ? aroundHint : overHint }}
            {{ s.hud.length }} widget{{ s.hud.length === 1 ? '' : 's' }} (Outliner › Screen).
          </p>
        </div>
      </details>
      <details class="cat" open>
        <summary>Flow</summary>
        <div class="props">
          <label for="w-won">When Won</label>
          <div class="val">
            <select id="w-won" class="ue-select" (change)="store.setWonPage(text($event))">
              <option value="" [selected]="!s.wonPage">The banner</option>
              @for (p of store.project()?.pages ?? []; track p.id) { <option [value]="p.id" [selected]="p.id === s.wonPage">Show {{ p.name }}</option> }
            </select>
          </div>
          <label for="w-first">Game Opens On</label>
          <div class="val">
            <select id="w-first" class="ue-select" (change)="store.setStartPage(text($event))">
              <option value="" [selected]="!store.project()?.startPage">The table, dealt</option>
              @for (p of store.project()?.pages ?? []; track p.id) { <option [value]="p.id" [selected]="p.id === store.project()?.startPage">{{ p.name }}</option> }
            </select>
          </div>
          <p class="wide hint" style="margin:0">Pages are the game's menus and screens: Outliner › Pages.</p>
        </div>
      </details>
      <details class="cat" open>
        <summary>Player Options <span class="whole">· the whole game</span></summary>
        <div class="props">
          @for (o of store.project()?.options ?? []; track o.id; let oi = $index) {
            <div class="wide option" role="group" [attr.aria-label]="'Option ' + o.name">
              <div class="orow">
                <input class="ue-input mono" [value]="o.name" aria-label="Name in scripts" title="Scripts read it as options.{{ o.name }}"
                  (input)="store.updateOption(o.id, { name: text($event) })" (change)="store.commit()" spellcheck="false" autocomplete="off" />
                <input class="ue-input" [value]="o.title" aria-label="Title" placeholder="Title" (input)="store.updateOption(o.id, { title: text($event) })" (change)="store.commit()" autocomplete="off" />
                <button class="ue-btn flat icon" type="button" (click)="store.removeOption(o.id)" [attr.aria-label]="'Delete the option ' + o.name" title="Delete it">
                  <span class="material-symbols-outlined" aria-hidden="true">delete</span></button>
              </div>
              @for (c of o.choices; track $index; let ci = $index) {
                <div class="orow choice">
                  <input class="ue-check" type="radio" [name]="'initial-' + o.id" [checked]="o.initial === c.value" (change)="store.updateOption(o.id, { initial: c.value }, true)"
                    [attr.aria-label]="'Starts as ' + (c.title || c.value)" title="What it starts as" />
                  <input class="ue-input mono" [value]="c.value" aria-label="Value" (input)="choice(o, ci, { value: text($event) })" (change)="store.commit()" spellcheck="false" autocomplete="off" />
                  <input class="ue-input" [value]="c.title" aria-label="What the player reads" (input)="choice(o, ci, { title: text($event) })" (change)="store.commit()" autocomplete="off" />
                  <button class="ue-btn flat icon" type="button" [disabled]="o.choices.length <= 2" (click)="dropChoice(o, ci)" aria-label="Delete this choice">
                    <span class="material-symbols-outlined" aria-hidden="true">close</span></button>
                </div>
              }
              <button class="ue-btn flat" type="button" (click)="addChoice(o)"><span class="material-symbols-outlined" aria-hidden="true">add</span>Choice</button>
            </div>
          }
          <div class="wide"><button class="ue-btn" type="button" (click)="store.addOption()"><span class="material-symbols-outlined" aria-hidden="true">tune</span>Option</button></div>
          <p class="wide hint" style="margin:0">What the player may set - kept on their device. Scripts read options.name; a Choice widget on a page sets it; onOption hears the change. The dot is what it starts as.</p>
        </div>
      </details>
      @if (s.seats.length) {
        <details class="cat" open>
          <summary>Turns</summary>
          <div class="props">
            <label for="w-first-seat">First Turn</label>
            <div class="val">
              <select id="w-first-seat" class="ue-select" [class.missing]="!firstOk()" (change)="store.updateScene({ firstSeat: text($event) }, true)">
                <option value="" [selected]="!firstOk()" disabled>Choose a seat</option>
                @for (seat of s.seats; track seat.id) { <option [value]="seat.id" [selected]="seat.id === s.firstSeat">{{ seat.title }} ({{ seat.id }})</option> }
              </select>
            </div>
            @if (!firstOk()) { <p class="wide error" role="alert">No first turn: nobody can play. Choose whose turn comes first.</p> }
            <label for="w-viewer">Screen Shows</label>
            <div class="val">
              <select id="w-viewer" class="ue-select" (change)="store.updateScene({ viewer: text($event) }, true)">
                @for (seat of s.seats; track seat.id) {
                  <option [value]="seat.id" [selected]="seat.id === s.viewer">{{ seat.title }}'s view, always</option>
                }
                <option value="turn" [selected]="s.viewer === 'turn'">Whoever's turn it is</option>
              </select>
            </div>
            <label for="w-phases">Phases</label>
            <div class="val">
              <input id="w-phases" class="ue-input mono" spellcheck="false" placeholder="none: a turn is one step" [value]="s.phases.join(', ')"
                (change)="store.updateScene({ phases: phaseList($event) }, true)" />
            </div>
            @if (phaseProblem(); as p) { <p class="wide error" role="alert">{{ p }}</p> }
            <p class="wide hint" style="margin:0">
              The steps of every turn, in order, by comma - draw, play, discard. Each turn starts at the first;
              turns.nextPhase() goes on, and onPhase hears it. Scripts read turns.phase.
            </p>
            <p class="wide hint" style="margin:0">
              Whose eyes the screen is, for hidden zones: one seat's - a game of you against computers - or, passing one
              device round, whoever's turn it is (through a computer's turn, the last person's).
            </p>
          </div>
        </details>
      }
      <details class="cat" open>
        <summary>Contents</summary>
        <div class="props">
          <span class="lbl">In the scene</span>
          <div class="val"><span class="hint" style="padding:0">{{ s.zones.length }} zones · {{ s.labels.length }} labels · {{ s.buttons.length }} buttons</span></div>
          <span class="lbl">Decks</span>
          <div class="val"><span class="hint" style="padding:0">{{ s.decks.length ? s.decks.length + ': ' + deckNames() : 'None: the script spawns every card' }}</span></div>
          <span class="lbl">Seats</span>
          <div class="val"><span class="hint" style="padding:0">{{ s.seats.length ? s.seats.length + ', in turn order' : 'None: one player, no turns' }}</span></div>
          <p class="wide hint" style="margin:0">Decks and seats are in the Outliner.</p>
        </div>
      </details>
    }
  `,
  styleUrl: './panels.scss',
  styles: `
    .whole { color: var(--ue-text-3); font-weight: 400; }
    .option { display: grid; gap: 3px; padding: 6px 0 8px; border-block-end: 1px solid var(--ue-line); }
    .orow { display: flex; gap: 3px; align-items: center; min-width: 0; }
    .orow .ue-input { flex: 1; min-width: 0; }
    .orow.choice { padding-inline-start: 10px; }
    .mono { font-family: var(--ue-mono); font-size: 11px; }
    .layout { display: grid; gap: 3px; padding: 4px 0 6px; border-block-end: 1px solid var(--ue-line); }
    .lrow { display: flex; gap: 3px; align-items: center; min-width: 0; }
    .lrow .ue-input { flex: 1; min-width: 0; }
    .lrow .ue-input.num { flex: 0 0 56px; }
    .lrow .grow { flex: 1; justify-content: flex-start; }
    .on > .lrow > .ue-btn .material-symbols-outlined, .lrow.on .material-symbols-outlined { color: var(--ue-accent, #7fd8ff); }
  `,
})
export class WorldPanel {
  protected readonly store = inject(EditorStore);
  /** The first turn names a seat that is there. */
  protected readonly firstOk = computed(() => {
    const s = this.store.scene();
    return !!s && s.seats.some((x) => x.id === s.firstSeat);
  });
  /** What is wrong with the declared phases. */
  protected readonly phaseProblem = computed(() => {
    const p = this.store.scene()?.phases ?? [];
    if (p.some((x) => !x)) return 'A phase has no name.';
    return new Set(p).size !== p.length ? 'Two phases have one name.' : '';
  });
  /** The phases typed, one per comma - kept as typed (an empty one is said, not dropped), none for nothing. */
  protected phaseList(event: Event): string[] {
    const raw = (event.target as HTMLInputElement).value;
    return raw.trim() ? raw.split(',').map((x) => x.trim()) : [];
  }
  protected readonly deckNames = computed(() => this.store.scene()?.decks.map((d) => d.id).join(', ') ?? '');

  protected readonly aroundHint = "The table is fitted between the screen's top and bottom rows: nothing there covers it.";
  protected readonly overHint = 'The screen lies over the table: leave room at its edges.';

  protected mirror(value: string): void {
    const [option, choice] = value ? value.split('=') : ['', ''];
    this.store.updateScene({ mirror: { option, value: choice ?? '' } }, true);
  }

  protected choice(o: OptionDoc, index: number, patch: Partial<OptionDoc['choices'][number]>): void {
    const was = o.choices[index];
    const choices = o.choices.map((c, i) => (i === index ? { ...c, ...patch } : c));
    // Renaming the value it starts as renames what it starts as.
    this.store.updateOption(o.id, { choices, ...(patch.value !== undefined && o.initial === was.value ? { initial: patch.value } : {}) });
  }

  protected addChoice(o: OptionDoc): void {
    let n = o.choices.length + 1;
    while (o.choices.some((c) => c.value === `choice${n}`)) n++;
    this.store.updateOption(o.id, { choices: [...o.choices, { value: `choice${n}`, title: `Choice ${n}` }] }, true);
  }

  protected dropChoice(o: OptionDoc, index: number): void {
    const choices = o.choices.filter((_, i) => i !== index);
    this.store.updateOption(o.id, { choices, initial: choices.some((c) => c.value === o.initial) ? o.initial : choices[0].value }, true);
  }

  protected readonly declaredSize = computed(() => {
    const b = this.store.declared()?.board;
    return b ? `${b.width} × ${b.height}` : '';
  });
  protected count(o: object): number { return Object.keys(o).length; }
  protected aspect(id: string, event: Event): void {
    const n = Number(this.text(event));
    if (Number.isFinite(n) && n >= 0.1 && n <= 10) this.store.updateLayout(id, { maxAspect: n });
  }
  protected point(name: string, key: 'x' | 'y' | 'scale', event: Event): void {
    const n = Number(this.text(event));
    if (Number.isFinite(n) && (key !== 'scale' || n > 0)) this.store.updatePoint(name, { [key]: n });
  }

  protected text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected size(key: 'width' | 'height', event: Event): void {
    const n = Number(this.text(event));
    if (Number.isFinite(n) && n >= 100 && n <= 4000) this.store.updateBoard({ [key]: Math.round(n) });
  }
}
