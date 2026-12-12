import { Component, computed, inject, output, signal } from '@angular/core';
import { MatTooltip } from '@angular/material/tooltip';
import { dialogs } from '../shared/dialogs';
import { deckSize } from '../../project/project';

export function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function naturalSize(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth || 120, height: image.naturalHeight || 120 });
    image.onerror = () => resolve({ width: 120, height: 120 });
    image.src = src;
  });
}
import { EditorStore } from './editor.store';

// The left drawer: Place (what can be added), Scenes, and the Outliner - a
// tree of everything in the scene, with a filter, as Unreal's World
// Outliner lists a level's actors.

@Component({
  selector: 'app-outliner-panel',
  imports: [MatTooltip],
  template: `
    <details class="cat" open>
      <summary>Place</summary>
      <div class="group">Table</div>
      <div class="place" role="toolbar" aria-label="Place on the table">
        <button type="button" class="tile" (click)="store.addZone('pile')" matTooltip="A pile: cards stacked or fanned in a line" matTooltipShowDelay="400">
          <span class="material-symbols-outlined" aria-hidden="true">stacks</span>Pile
        </button>
        <button type="button" class="tile" (click)="store.addZone('hand')" matTooltip="A hand: cards fanned on an arc" matTooltipShowDelay="400">
          <span class="material-symbols-outlined" aria-hidden="true">back_hand</span>Hand
        </button>
        <button type="button" class="tile" (click)="store.addLabel('text')" matTooltip="Words painted on the felt - straight or curved; named, the script changes them" matTooltipShowDelay="400">
          <span class="material-symbols-outlined" aria-hidden="true">title</span>Text
        </button>
        <button type="button" class="tile" (click)="store.addLabel('shape')" matTooltip="A box, ellipse or line on the felt: a frame, a betting circle" matTooltipShowDelay="400">
          <span class="material-symbols-outlined" aria-hidden="true">category</span>Shape
        </button>
        <button type="button" class="tile" (click)="imageFile.click()" matTooltip="A picture printed on the felt: an SVG or PNG logo" matTooltipShowDelay="400">
          <span class="material-symbols-outlined" aria-hidden="true">image</span>Image
        </button>
        <button type="button" class="tile" (click)="store.addButton()" matTooltip="A button printed on the felt: its onPress hears it" matTooltipShowDelay="400">
          <span class="material-symbols-outlined" aria-hidden="true">smart_button</span>Button
        </button>
        <input #imageFile type="file" accept="image/svg+xml,image/png,image/jpeg,image/webp" hidden (change)="placeImage($event)" />
      </div>
      <div class="group">{{ store.page() ? 'Page: ' + store.page()!.name : 'Screen' }}</div>
      <div class="place" role="toolbar" aria-label="Place on the screen">
        <button type="button" class="tile" (click)="store.addWidget('text')" matTooltip="Words on the screen over the game: a title, a message" matTooltipShowDelay="400">
          <span class="material-symbols-outlined" aria-hidden="true">text_fields</span>Text
        </button>
        <button type="button" class="tile" (click)="store.addWidget('stat')" matTooltip="A number with a caption: a score, moves, cards left" matTooltipShowDelay="400">
          <span class="material-symbols-outlined" aria-hidden="true">scoreboard</span>Stat
        </button>
        <button type="button" class="tile" (click)="store.addWidget('button')" matTooltip="A button on the screen: its onPress hears it" matTooltipShowDelay="400">
          <span class="material-symbols-outlined" aria-hidden="true">touch_app</span>Button
        </button>
        <button type="button" class="tile" (click)="store.addWidget('choice')" matTooltip="The player picks one of an option's values: Draw one or three" matTooltipShowDelay="400">
          <span class="material-symbols-outlined" aria-hidden="true">toggle_on</span>Choice
        </button>
        <button type="button" class="tile" (click)="store.addWidget('statboard')" matTooltip="A table of the game's statistics: this game, every game" matTooltipShowDelay="400">
          <span class="material-symbols-outlined" aria-hidden="true">leaderboard</span>Statistics
        </button>
      </div>
    </details>

    <details class="cat" open>
      <summary>Seats <span class="count">{{ store.scene()?.seats?.length || 'solo' }}</span></summary>
      <div class="tree" role="listbox" aria-label="Seats, in turn order">
        @for (seat of store.scene()?.seats ?? []; track seat.id; let i = $index) {
          <div class="row" role="option" tabindex="0" [attr.aria-selected]="isSel('seat', seat.id)" [class.sel]="isSel('seat', seat.id)"
            (click)="store.select({ kind: 'seat', id: seat.id })" (keydown.enter)="store.select({ kind: 'seat', id: seat.id })"
            (dblclick)="store.openScript({ kind: 'seat', id: seat.id })">
            <span class="swatch" [style.background]="seat.color" aria-hidden="true"></span>
            <span class="material-symbols-outlined" aria-hidden="true">{{ seat.kind === 'ai' ? 'smart_toy' : 'person' }}</span>
            <span class="name">{{ i + 1 }}. {{ seat.title }}</span>
            @if (seat.script.trim()) { <span class="sc material-symbols-outlined" title="Has a script (double-click to open)">data_object</span> }
            <span class="kind">{{ seat.id }}</span>
          </div>
        } @empty {
          <p class="hint" style="margin:4px 0">No seats: one player, no turns.</p>
        }
        @if ((store.scene()?.seats?.length ?? 0) && !firstSeatOk()) {
          <p class="error" role="alert" style="margin:4px 6px">No first turn - World Settings › Turns.</p>
        }
      </div>
      <div class="row-actions">
        <button class="ue-btn" type="button" (click)="store.addSeat()"><span class="material-symbols-outlined" aria-hidden="true">person_add</span>Seat</button>
      </div>
    </details>

    <details class="cat" open>
      <summary>Decks <span class="count">{{ store.scene()?.decks?.length || 'none' }}</span></summary>
      <div class="tree" role="listbox" aria-label="Decks">
        @for (d of store.scene()?.decks ?? []; track d.id) {
          <div class="row" role="option" tabindex="0" [attr.aria-selected]="isSel('deck', d.id)" [class.sel]="isSel('deck', d.id)"
            (click)="store.select({ kind: 'deck', id: d.id })" (keydown.enter)="store.select({ kind: 'deck', id: d.id })"
            (dblclick)="store.openScript({ kind: 'deck', id: d.id })">
            <span class="back" [style.background]="d.back" aria-hidden="true"></span>
            <span class="name">{{ d.id }}</span>
            @if (d.script.trim()) { <span class="sc material-symbols-outlined" title="Has a script (double-click to open)">data_object</span> }
            <span class="kind">{{ sizeOf(d) }} · {{ d.startsIn || 'no home' }}</span>
          </div>
        } @empty {
          <p class="hint" style="margin:4px 0">No decks: the script spawns every card.</p>
        }
      </div>
      <div class="row-actions">
        <button class="ue-btn" type="button" (click)="store.addDeck()"><span class="material-symbols-outlined" aria-hidden="true">add</span>Deck</button>
      </div>
    </details>

    <details class="cat" open>
      <summary>Scenes <span class="count">{{ store.project()?.scenes?.length }}</span></summary>
      <div class="tree" role="listbox" aria-label="Scenes">
        @for (s of store.project()?.scenes ?? []; track s.id) {
          <div class="row" role="option" tabindex="0" [attr.aria-selected]="s.id === store.scene()?.id" [class.sel]="s.id === store.scene()?.id"
            (click)="sceneChosen.emit(s.id)" (keydown.enter)="sceneChosen.emit(s.id)">
            <span class="material-symbols-outlined" aria-hidden="true">landscape</span>
            <span class="name">{{ s.name }}</span>
            @if (s.id === store.project()?.start) { <span class="star" title="Start scene">★</span> }
            <span class="kind">{{ s.board.width }}×{{ s.board.height }}</span>
          </div>
        }
      </div>
      <div class="row-actions">
        <button class="ue-btn" type="button" (click)="addScene.emit()"><span class="material-symbols-outlined" aria-hidden="true">add</span>Scene</button>
        @if ((store.project()?.scenes?.length ?? 0) > 1) {
          <button class="ue-btn danger" type="button" (click)="deleteScene()"><span class="material-symbols-outlined" aria-hidden="true">delete</span>Delete</button>
        }
      </div>
    </details>

    <details class="cat" open>
      <summary>Pages <span class="count">{{ store.project()?.pages?.length || 'none' }}</span></summary>
      <div class="tree" role="listbox" aria-label="Pages: the game's menus and screens">
        @for (p of store.project()?.pages ?? []; track p.id) {
          <div class="row" role="option" tabindex="0" [attr.aria-selected]="store.pageId() === p.id" [class.sel]="store.pageId() === p.id"
            (click)="store.editPage(p.id)" (keydown.enter)="store.editPage(p.id)" (dblclick)="store.openScript({ kind: 'page', id: p.id })">
            <span class="material-symbols-outlined" aria-hidden="true">web</span>
            <span class="name">{{ p.name }}</span>
            @if (p.id === store.project()?.startPage) { <span class="star" title="The game opens on this page">★</span> }
            @if (p.id === store.scene()?.wonPage) { <span class="material-symbols-outlined won" title="Shown when this scene is won">emoji_events</span> }
            @if (p.script.trim()) { <span class="sc material-symbols-outlined" title="Has a script (double-click to open)">data_object</span> }
            <span class="kind">{{ p.widgets.length }} widgets</span>
          </div>
        } @empty {
          <p class="hint" style="margin:4px 0">No pages: the game deals at once. Add a main menu, a pause menu, a game-over screen.</p>
        }
      </div>
      <div class="row-actions">
        <button class="ue-btn" type="button" (click)="store.addPage()"><span class="material-symbols-outlined" aria-hidden="true">add</span>Page</button>
        @if (store.page()) {
          <button class="ue-btn" type="button" (click)="store.editPage(null)"><span class="material-symbols-outlined" aria-hidden="true">landscape</span>Back to Scene</button>
        }
      </div>
    </details>

    <section class="outliner" aria-labelledby="outliner-title">
      <div class="outliner-head">
        <span id="outliner-title">Outliner</span>
        <input class="ue-input search" type="search" placeholder="Search…" aria-label="Filter the outliner" [value]="filter()" (input)="filter.set($any($event.target).value)" />
      </div>
      <div class="cols" aria-hidden="true"><span>Item Label</span><span>Type</span></div>
      <div class="tree" role="tree" aria-labelledby="outliner-title">
        @if (store.scene(); as s) {
          <div class="row root" role="treeitem" aria-expanded="true" aria-level="1">
            <span class="material-symbols-outlined" aria-hidden="true">landscape</span>
            <span class="name">{{ s.name }}</span><span class="kind">Scene</span>
          </div>
          @for (z of zones(); track z.id) {
            <div class="row" role="treeitem" aria-level="2" tabindex="0" [attr.aria-selected]="isSel('zone', z.id)" [class.sel]="isSel('zone', z.id)"
              (click)="store.select({ kind: 'zone', id: z.id })" (keydown.enter)="store.select({ kind: 'zone', id: z.id })"
              (dblclick)="store.openScript({ kind: 'zone', id: z.id })">
              <span class="indent"></span>
              <span class="material-symbols-outlined" aria-hidden="true">{{ z.kind === 'hand' ? 'back_hand' : 'stacks' }}</span>
              <span class="name">{{ z.id }}</span>
              @if (z.script.trim()) { <span class="sc material-symbols-outlined" title="Has a script (double-click to open)">data_object</span> }
              <span class="kind">{{ z.kind === 'hand' ? 'Hand' : 'Pile' }}{{ z.repeat > 1 ? ' ×' + z.repeat : '' }}</span>
            </div>
          }
          @for (l of labels(); track l.id) {
            <div class="row" role="treeitem" aria-level="2" tabindex="0" [attr.aria-selected]="isSel('label', l.id)" [class.sel]="isSel('label', l.id)"
              (click)="store.select({ kind: 'label', id: l.id })" (keydown.enter)="store.select({ kind: 'label', id: l.id })"
              (dblclick)="store.openScript({ kind: 'label', id: l.id })">
              <span class="indent"></span>
              <span class="material-symbols-outlined" aria-hidden="true">{{ markIcon[l.kind] }}</span>
              <span class="name">{{ l.name || (l.kind === 'text' ? l.text || '(empty)' : l.kind === 'shape' ? l.shape : 'image') }}</span>
              @if (l.script.trim()) { <span class="sc material-symbols-outlined" title="Has a script (double-click to open)">data_object</span> }
              <span class="kind">{{ l.kind === 'text' ? 'Text' : l.kind === 'shape' ? 'Shape' : 'Image' }}</span>
            </div>
          }
          @for (b of buttons(); track b.id) {
            <div class="row" role="treeitem" aria-level="2" tabindex="0" [attr.aria-selected]="isSel('button', b.id)" [class.sel]="isSel('button', b.id)"
              (click)="store.select({ kind: 'button', id: b.id })" (keydown.enter)="store.select({ kind: 'button', id: b.id })"
              (dblclick)="store.openScript({ kind: 'button', id: b.id })">
              <span class="indent"></span>
              <span class="material-symbols-outlined" aria-hidden="true">smart_button</span>
              <span class="name">{{ b.name }}</span>
              @if (b.script.trim()) { <span class="sc material-symbols-outlined" title="Has a script (double-click to open)">data_object</span> }
              <span class="kind">Button</span>
            </div>
          }
          @if (widgets().length || store.page()) {
            <div class="row root" role="treeitem" aria-expanded="true" aria-level="1">
              <span class="material-symbols-outlined" aria-hidden="true">{{ store.page() ? 'web' : 'devices' }}</span>
              <span class="name">{{ store.page() ? 'Page: ' + store.page()!.name : 'Screen' }}</span><span class="kind">{{ store.page() ? 'Page' : 'HUD' }}</span>
            </div>
            @for (w of widgets(); track w.id) {
              <div class="row" role="treeitem" aria-level="2" tabindex="0" [attr.aria-selected]="isSel('widget', w.id)" [class.sel]="isSel('widget', w.id)"
                (click)="store.select({ kind: 'widget', id: w.id })" (keydown.enter)="store.select({ kind: 'widget', id: w.id })"
                (dblclick)="store.openScript({ kind: 'widget', id: w.id })">
                <span class="indent"></span>
                <span class="material-symbols-outlined" aria-hidden="true">{{ widgetIcon[w.kind] }}</span>
                <span class="name">{{ w.name }}</span>
                @if (w.script.trim()) { <span class="sc material-symbols-outlined" title="Has a script (double-click to open)">data_object</span> }
                <span class="kind">{{ w.dock }}</span>
              </div>
            }
          }
        }
      </div>
      <div class="foot">{{ count() }}</div>
    </section>
  `,
  styleUrl: './panels.scss',
  styles: `
    /* The drawer scrolls as a whole once its sections are long; the tree keeps room for a dozen rows. */
    :host { display: flex; flex-direction: column; height: 100%; min-height: 0; overflow-y: auto; }
    .group { padding: 4px 6px 0; font-size: 10.5px; color: var(--ue-text-3); text-transform: uppercase; letter-spacing: 0.06em; }
    .place { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3px; padding: 4px; }
    .tile {
      display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 6px 2px 5px;
      font: inherit; font-size: 11px; color: var(--ue-text); cursor: pointer;
      background: #2f2f2f; border: 1px solid #1c1c1c; border-radius: 2px;
      .material-symbols-outlined { font-size: 20px; color: #9ab; }
      &:hover { background: #3a3a3a; border-color: #555; }
      &:focus-visible { outline: 1px solid var(--ue-accent); }
    }
    .tree { display: grid; align-content: start; }
    .row {
      display: flex; align-items: center; gap: 5px; height: 22px; padding: 0 6px; cursor: default; white-space: nowrap;
      &:nth-child(even) { background: #262626; }
      &:hover { background: var(--ue-hover); }
      &.sel { background: var(--ue-select); color: #fff; .kind { color: #cfe3ff; } }
      &:focus-visible { outline: 1px solid var(--ue-accent); outline-offset: -1px; }
      .material-symbols-outlined { color: #8fa3b5; font-size: 15px; }
      &.sel .material-symbols-outlined { color: #fff; }
      .name { flex: 1; overflow: hidden; text-overflow: ellipsis; }
      .kind { color: var(--ue-text-3); font-size: 11px; min-width: 4.5rem; }
      .star { color: var(--ue-warn); }
      .won { color: #7fd18b; font-size: 13px !important; }
      .sc { font-size: 13px !important; color: #9cdcfe !important; }
      .back { width: 9px; height: 13px; border-radius: 2px; flex: none; box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.35); }
      .swatch { width: 8px; height: 8px; border-radius: 50%; flex: none; }
      .indent { width: 12px; flex: none; }
      &.root { font-weight: 600; }
    }
    .outliner { flex: 1 0 auto; display: flex; flex-direction: column; min-height: 18rem; }
    .outliner-head {
      display: flex; align-items: center; gap: 6px; padding: 3px 6px; background: var(--ue-header);
      border-block-end: 1px solid var(--ue-line); font-weight: 600; font-size: 11.5px;
    }
    .search { flex: 1; }
    .cols { display: flex; justify-content: space-between; padding: 2px 6px; font-size: 10.5px; color: var(--ue-text-3); background: #1f1f1f; border-block-end: 1px solid var(--ue-line); }
    .cols span:last-child { min-width: 4.5rem; }
    .outliner .tree { flex: 1; overflow-y: auto; }
    .foot { padding: 3px 6px; font-size: 11px; color: var(--ue-text-3); border-block-start: 1px solid var(--ue-line); background: var(--ue-header); }
  `,
})
export class OutlinerPanel {
  protected readonly store = inject(EditorStore);
  private readonly ask = dialogs();
  readonly sceneChosen = output<string>();
  readonly addScene = output<void>();
  protected readonly filter = signal('');

  private readonly matches = (text: string) => text.toLowerCase().includes(this.filter().trim().toLowerCase());
  protected readonly zones = computed(() => (this.store.scene()?.zones ?? []).filter((z) => this.matches(z.id)));
  protected readonly labels = computed(() => (this.store.scene()?.labels ?? []).filter((l) => this.matches(`${l.name} ${l.text}`)));
  /** The screen's widgets - the page being edited's, or the scene's own HUD. */
  protected readonly widgets = computed(() => (this.store.page()?.widgets ?? this.store.scene()?.hud ?? []).filter((w) => this.matches(`${w.name} ${w.text}`)));
  protected readonly markIcon = { text: 'title', shape: 'category', image: 'image' } as const;
  protected readonly widgetIcon = { text: 'text_fields', stat: 'scoreboard', button: 'touch_app', choice: 'toggle_on', statboard: 'leaderboard' } as const;
  protected readonly buttons = computed(() => (this.store.scene()?.buttons ?? []).filter((b) => this.matches(`${b.name} ${b.text}`)));
  protected readonly count = computed(() => {
    const s = this.store.scene();
    const all = (s?.zones.length ?? 0) + (s?.labels.length ?? 0) + (s?.buttons.length ?? 0) + (s?.hud.length ?? 0);
    const shown = this.zones().length + this.labels().length + this.buttons().length + this.widgets().length;
    const sel = this.store.selection() ? ', 1 selected' : '';
    return shown === all ? `${all} items${sel}` : `${shown} of ${all} items${sel}`;
  });

  protected readonly sizeOf = deckSize;
  protected readonly firstSeatOk = computed(() => {
    const s = this.store.scene();
    return !!s && s.seats.some((x) => x.id === s.firstSeat);
  });

  /** An image file, read into the project as a data: URL, and placed - at most 200 units across, its shape kept. */
  protected async placeImage(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > 1024 * 1024) {
      this.store.log('error', `"${file.name}" is over 1 MB: pictures are kept inside the project, so keep them small (an SVG is best).`);
      this.store.setLogOpen(true);
      return;
    }
    const src = await readAsDataUrl(file);
    const size = await naturalSize(src);
    const scale = Math.min(1, 200 / Math.max(size.width, size.height, 1));
    this.store.addLabel('image', { src, width: Math.round(size.width * scale) || 120, height: Math.round(size.height * scale) || 120 });
  }

  protected isSel(kind: 'zone' | 'label' | 'button' | 'seat' | 'deck' | 'widget', id: string): boolean {
    const sel = this.store.selection();
    return sel?.kind === kind && sel.id === id;
  }

  protected async deleteScene(): Promise<void> {
    const s = this.store.scene();
    if (!s) return;
    const yes = await this.ask.confirm({
      title: `Delete the scene "${s.name}"?`, message: 'Its zones, labels and script go with it. Undo brings it back.', confirm: 'Delete',
    });
    if (yes) this.store.deleteScene();
  }
}
