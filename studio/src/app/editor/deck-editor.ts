import { Component, DestroyRef, type ElementRef, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { type Board, type Card, CardSprite, type CardStyle } from '@exterkamp/felt';
import {
  type FaceDoc, type FaceInfo, MAX_COPIES, deckFaces, deckProblems, deckSuits, faceKey, faceLabel, jokerExtras, newFace,
} from '../../project/deck';
import type { DeckDoc } from '../../project/project';
import { deckStyle } from '../../runtime/deck-style';
import { boardIn } from '../shared/felt-board';
import { dataSize, pickImage } from '../shared/pick-image';
import { DeckLook } from './deck-look';
import { EditorStore } from './editor.store';

// The Deck Editor: every kind of card in a deck, drawn by the engine exactly
// as it plays - its faces, its back - in a gallery on a felt board, with a
// large preview of what is chosen and its settings beside it. Choose one card,
// or many (Ctrl/Shift, a suit's heading, Select All), and change them all at
// once: how many a pack holds, how each is drawn. `{rank}` in a face's words
// or corner is each card's own rank, so one setting serves a whole suit.
//
// The board draws; a layer of buttons over it does the choosing - one per
// card, where the card is - so the gallery is a list a keyboard and a screen
// reader can use, not only a picture.

/** The back, in the gallery: chosen, it shows the deck's look. */
const BACK = '@back';

const KINDS: { value: FaceDoc['kind']; title: string }[] = [
  { value: 'standard', title: 'A standard card' }, { value: 'joker', title: 'The joker' },
  { value: 'picture', title: 'A picture' }, { value: 'words', title: 'Words' },
];
const FITS: { value: FaceDoc['fit']; title: string }[] = [
  { value: 'cover', title: 'Fill the card' }, { value: 'contain', title: 'All of it, on the paper' }, { value: 'art', title: 'The middle, under the corners' },
];
const FONTS: { value: FaceDoc['font']; title: string }[] = [
  { value: 'display', title: 'Display (serif)' }, { value: 'sans', title: 'Sans' }, { value: 'body', title: 'Rounded' },
];
const WEIGHTS: { value: FaceDoc['weight']; title: string }[] = [
  { value: 'regular', title: 'Regular' }, { value: 'bold', title: 'Bold' }, { value: 'heavy', title: 'Heavy' },
];
const FACE_PX = { width: 500, height: 700 };

/** Where everything in the gallery goes, in board units (CSS pixels). */
interface Placed { key: string; label: string; x: number; y: number; face?: FaceInfo }
interface Heading { title: string; keys: string[]; x: number; y: number; glyph: string; tone: string }
interface Layout { cards: Placed[]; headings: Heading[]; width: number; height: number; cardW: number; cardH: number }

const PAD = 14;
const GAP = 12;
const HEAD = 26;

@Component({
  selector: 'app-deck-editor',
  imports: [DeckLook],
  template: `
    @if (deck(); as d) {
      <div class="frame">
        <div class="toolbar">
          <span class="material-symbols-outlined" aria-hidden="true">style</span>
          @if (decks().length > 1) {
            <label class="visually-hidden" for="de-deck">Deck</label>
            <select id="de-deck" class="ue-select deck-pick" (change)="store.openDeckEditor($any($event.target).value)">
              @for (x of decks(); track x.id) { <option [value]="x.id" [selected]="x.id === d.id">{{ x.id }}</option> }
            </select>
          } @else { <strong>{{ d.id }}</strong> }
          <span class="count">{{ faces().length }} kinds · {{ perPack() }} a pack · {{ total() }} cards</span>
          <span class="spacer"></span>
          <button class="ue-btn" type="button" (click)="selectAll()">Select All</button>
          <button class="ue-btn" type="button" [disabled]="!chosen().size" (click)="clear()">Clear</button>
          <button class="ue-btn" type="button" [disabled]="hasJokers()" (click)="addJokers(d)" title="A red and a black joker, drawn as the engine's">
            <span class="material-symbols-outlined" aria-hidden="true">add</span>Jokers</button>
          <label class="zoom" for="de-zoom" title="Card size">
            <span class="material-symbols-outlined" aria-hidden="true">zoom_in</span>
            <input id="de-zoom" type="range" min="48" max="140" step="4" [value]="zoom()" (input)="zoom.set(+$any($event.target).value)" aria-label="Card size" />
          </label>
        </div>

        <div class="gallery" #gallery>
          <div class="sheet" [style.height.px]="layout().height">
            <div class="stage" #stage></div>
            <div class="marks" role="listbox" aria-multiselectable="true" [attr.aria-label]="'The cards of ' + d.id + ' - choose one or more to change them'"
              (keydown)="keys($event)">
              @for (h of layout().headings; track h.title) {
                <button type="button" class="heading" [style.left.px]="h.x" [style.top.px]="h.y" [style.color]="h.tone"
                  [title]="'Choose every ' + h.title + ' card (Shift: as well)'" (click)="chooseGroup(h, $event)">
                  <span class="glyph">{{ h.glyph }}</span>{{ h.title }} <span class="n">{{ h.keys.length }}</span>
                </button>
              }
              @for (c of layout().cards; track c.key) {
                <button type="button" role="option" class="card" [class.on]="chosen().has(c.key)" [class.out]="c.face && !c.face.count"
                  [style.left.px]="c.x - layout().cardW / 2" [style.top.px]="c.y - layout().cardH / 2"
                  [style.width.px]="layout().cardW" [style.height.px]="layout().cardH"
                  [attr.aria-selected]="chosen().has(c.key)" [attr.aria-label]="c.label + (c.face ? ', ' + countWords(c.face.count) : '')"
                  [attr.data-key]="c.key" (click)="choose(c.key, $event)">
                  @if (c.face && c.face.count !== 1) { <span class="badge" [class.zero]="!c.face.count">{{ c.face.count ? '×' + c.face.count : 'out' }}</span> }
                  @if (c.face && d.faces[c.face.key]) { <span class="own" title="Drawn its own way"></span> }
                </button>
              }
            </div>
          </div>
        </div>

        <aside class="inspector" aria-label="The cards chosen">
          <div class="preview" #preview></div>
          <div class="chosen-title">
            @if (chosenBack()) { <strong>The back</strong> <span class="hint">and the deck's look</span> }
            @else if (chosenFaces().length === 1) { <strong>{{ label(d, chosenFaces()[0]) }}</strong> <code>{{ chosenFaces()[0].key }}</code> }
            @else if (chosenFaces().length) { <strong>{{ chosenFaces().length }} cards</strong> <span class="hint">{{ chosenNames() }}</span> }
            @else { <span class="hint">Choose a card - or a suit's heading, or Select All - to change it.</span> }
          </div>

          @if (chosenFaces().length) {
            <details class="cat" open>
              <summary>{{ chosenFaces().length === 1 ? 'This Card' : 'These Cards' }}</summary>
              <div class="props">
                <label for="de-copies">A Pack Holds</label>
                <div class="val">
                  <button class="ue-icon" type="button" aria-label="One fewer of each" (click)="bump(d, -1)">
                    <span class="material-symbols-outlined" aria-hidden="true">remove</span></button>
                  <input id="de-copies" class="ue-input num" type="number" min="0" [max]="maxCopies" [value]="common('count') ?? ''" placeholder="—"
                    (change)="setCount(d, num($event))" />
                  <button class="ue-icon" type="button" aria-label="One more of each" (click)="bump(d, 1)">
                    <span class="material-symbols-outlined" aria-hidden="true">add</span></button>
                  <span class="hint">{{ countHint() }}</span>
                </div>
                <label for="de-kind">Drawn As</label>
                <div class="val">
                  <select id="de-kind" class="ue-select" (change)="setKind(d, $any($event.target).value)">
                    @if (commonFace('kind') === null) { <option value="" selected disabled>mixed</option> }
                    @for (k of kinds; track k.value) { <option [value]="k.value" [selected]="k.value === commonFace('kind')">{{ k.title }}</option> }
                  </select>
                </div>
                @if (anyDrawn()) {
                  <span class="lbl">Picture</span>
                  <div class="val">
                    <button class="ue-btn" type="button" (click)="chooseImage(d)">
                      <span class="material-symbols-outlined" aria-hidden="true">upload</span>{{ commonFace('image') ? 'Replace…' : 'Choose…' }}</button>
                    @if (commonFace('image') !== '') {
                      <button class="ue-btn" type="button" (click)="setFace(d, { image: '' })">Clear</button>
                      @if (commonFace('image'); as img) { <span class="hint">{{ bytes(img) }}</span> } @else { <span class="hint">mixed</span> }
                    }
                  </div>
                  <label for="de-fit">Fit</label>
                  <div class="val">
                    <select id="de-fit" class="ue-select" (change)="setFace(d, { fit: $any($event.target).value })">
                      @if (commonFace('fit') === null) { <option value="" selected disabled>mixed</option> }
                      @for (x of fits; track x.value) { <option [value]="x.value" [selected]="x.value === commonFace('fit')">{{ x.title }}</option> }
                    </select>
                  </div>
                  <label for="de-title">Words</label>
                  <div class="val"><input id="de-title" class="ue-input" [value]="commonFace('title') ?? ''" maxlength="40"
                    [placeholder]="commonFace('title') === null ? 'mixed' : 'none - WILD, {rank}'" (change)="setFace(d, { title: text($event) })" /></div>
                  <label for="de-font">Lettering</label>
                  <div class="val">
                    <select id="de-font" class="ue-select" aria-label="What the words are set in" (change)="setFace(d, { font: $any($event.target).value })">
                      @if (commonFace('font') === null) { <option value="" selected disabled>mixed</option> }
                      @for (x of fonts; track x.value) { <option [value]="x.value" [selected]="x.value === commonFace('font')">{{ x.title }}</option> }
                    </select>
                    <select class="ue-select" aria-label="How heavy the words are" (change)="setFace(d, { weight: $any($event.target).value })">
                      @if (commonFace('weight') === null) { <option value="" selected disabled>mixed</option> }
                      @for (x of weights; track x.value) { <option [value]="x.value" [selected]="x.value === commonFace('weight')">{{ x.title }}</option> }
                    </select>
                  </div>
                  <label for="de-size">Size</label>
                  <div class="val">
                    <input id="de-size" type="range" min="0.1" max="1" step="0.02" [value]="commonFace('size') ?? 0.3"
                      (change)="setFace(d, { size: +$any($event.target).value })" aria-label="How big the words are" />
                    <span class="hint">{{ commonFace('size') === null ? 'mixed' : sizeWords(commonFace('size')!) }}</span>
                  </div>
                  <label for="de-index">Corner</label>
                  <div class="val"><input id="de-index" class="ue-input" [value]="commonFace('index') ?? ''" maxlength="8"
                    [placeholder]="commonFace('index') === null ? 'mixed' : 'its rank'" (change)="setFace(d, { index: text($event) })" />
                    <span class="hint">- for none</span></div>
                  <label for="de-ink">Ink</label>
                  <div class="val">
                    <input id="de-ink" class="ue-color" type="color" [value]="commonFace('ink') || '#1a1a1a'" (change)="setFace(d, { ink: text($event) })" />
                    @if (commonFace('ink') !== '') { <button class="ue-btn" type="button" (click)="setFace(d, { ink: '' })">The suit's</button> }
                  </div>
                  <p class="wide hint tip"><code>{{ '{rank}' }}</code> in Words or Corner is each card's own rank: one setting draws a whole suit's numbers.</p>
                }
              </div>
            </details>
          }

          <details class="cat" [open]="chosenBack() || !chosenFaces().length">
            <summary>The Deck's Look</summary>
            <app-deck-look [deck]="d" prefix="de-" />
          </details>

          @if (problems().length) {
            <ul class="problems" role="alert">
              @for (p of problems(); track p) { <li>{{ p }}</li> }
            </ul>
          }
        </aside>
      </div>
    } @else {
      <p class="empty hint">This scene has no decks. Add one in the Outliner (Decks › + Deck), then open it here.</p>
    }
  `,
  styleUrl: './panels.scss',
  styles: `
    :host { display: block; height: 100%; min-height: 0; background: var(--ue-bg, #1a1a1a); }
    .frame { display: grid; grid-template-columns: minmax(0, 1fr) 380px; grid-template-rows: auto minmax(0, 1fr); height: 100%; min-height: 0; }
    .toolbar { grid-column: 1 / -1; display: flex; align-items: center; gap: 6px; padding: 4px 8px; border-block-end: 1px solid var(--ue-line); background: var(--ue-header); }
    .toolbar .material-symbols-outlined { font-size: 18px; color: var(--ue-text-2); }
    .deck-pick { width: auto; }
    .count { color: var(--ue-text-3); font-size: 11px; white-space: nowrap; }
    .spacer { flex: 1; }
    .zoom { display: flex; align-items: center; gap: 2px; }
    .zoom input { width: 90px; }
    .gallery { overflow-y: auto; overflow-x: hidden; min-height: 0; position: relative; }
    .sheet { position: relative; }
    .stage { position: absolute; inset: 0; }
    .marks { position: absolute; inset: 0; }
    .heading {
      position: absolute; height: 22px; display: flex; align-items: center; gap: 5px; padding: 0 6px; border: 0; border-radius: 3px;
      background: rgb(0 0 0 / 0.28); font: 600 11.5px var(--ue-font, inherit); text-transform: capitalize; cursor: pointer;
      .glyph { font-size: 14px; }
      .n { font-weight: 400; opacity: 0.7; }
      &:hover { background: rgb(0 0 0 / 0.45); }
      &:focus-visible { outline: 1px solid var(--ue-accent); }
    }
    .card {
      position: absolute; padding: 0; margin: 0; border: 0; background: transparent; border-radius: 6px; cursor: pointer;
      &:hover { box-shadow: 0 0 0 2px rgb(255 255 255 / 0.35); }
      &.on { box-shadow: 0 0 0 3px var(--ue-accent, #4aa3ff), 0 0 14px rgb(74 163 255 / 0.55); }
      &:focus-visible { outline: 2px dashed #fff; outline-offset: 3px; }
      &.out { background: repeating-linear-gradient(135deg, rgb(20 20 20 / 0.55) 0 6px, rgb(20 20 20 / 0.35) 6px 12px); }
    }
    .badge {
      position: absolute; top: -7px; right: -7px; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 9px;
      background: var(--ue-accent, #4aa3ff); color: #fff; font: 600 10.5px/18px var(--ue-mono); text-align: center; box-shadow: 0 1px 3px rgb(0 0 0 / 0.5);
      &.zero { background: #8a2b24; }
    }
    .own { position: absolute; bottom: -4px; left: 50%; width: 6px; height: 6px; margin-left: -3px; border-radius: 50%; background: #ffd166; box-shadow: 0 0 0 1px rgb(0 0 0 / 0.5); }
    .inspector { overflow-y: auto; border-inline-start: 1px solid var(--ue-line); background: var(--ue-panel); min-height: 0; }
    .preview { height: 230px; border-block-end: 1px solid var(--ue-line); }
    .chosen-title { display: flex; align-items: baseline; gap: 6px; flex-wrap: wrap; padding: 6px 8px; border-block-end: 1px solid var(--ue-line); min-height: 20px; }
    .chosen-title .hint { margin: 0; }
    .num { width: 52px; }
    .props .val { display: flex; align-items: center; gap: 3px; }
    .tip { margin: 2px 0 4px; }
    .problems { margin: 0; padding: 4px 8px 6px 22px; background: #3a1d1b; color: #ffb4a9; }
    .empty { padding: 16px; }
    @media (prefers-reduced-motion: no-preference) { .card { transition: box-shadow 120ms ease; } }
  `,
})
export class DeckEditor {
  protected readonly store = inject(EditorStore);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly kinds = KINDS;
  protected readonly fits = FITS;
  protected readonly fonts = FONTS;
  protected readonly weights = WEIGHTS;
  protected readonly maxCopies = MAX_COPIES;

  private readonly galleryEl = viewChild<ElementRef<HTMLElement>>('gallery');
  private readonly stageEl = viewChild<ElementRef<HTMLElement>>('stage');
  private readonly previewEl = viewChild<ElementRef<HTMLElement>>('preview');

  /** How wide a card is drawn in the gallery, in pixels. */
  protected readonly zoom = signal(76);
  /** The gallery's width, kept up to date as it is resized. */
  private readonly width = signal(0);
  /** The cards chosen, by face key ('@back' for the back). */
  protected readonly chosen = signal<Set<string>>(new Set());
  /** The last card chosen without Shift: where a Shift-click's range starts. */
  private anchor: string | null = null;

  protected readonly decks = computed(() => this.store.scene()?.decks ?? []);
  protected readonly deck = computed<DeckDoc | null>(() => {
    const all = this.decks();
    return all.find((d) => d.id === this.store.deckEdit()) ?? all[0] ?? null;
  });
  /** Only the deck's id: an edit to the deck is not another deck. */
  private readonly deckId = computed(() => this.deck()?.id ?? '');
  protected readonly faces = computed(() => { const d = this.deck(); return d ? deckFaces(d) : []; });
  protected readonly perPack = computed(() => this.faces().reduce((n, f) => n + f.count, 0));
  protected readonly total = computed(() => this.perPack() * (this.deck()?.packs ?? 1));
  protected readonly problems = computed(() => { const d = this.deck(); return d ? deckProblems(d) : []; });
  protected readonly hasJokers = computed(() => !!this.deck()?.extras.some((x) => x.rank === 'Joker'));
  protected readonly chosenFaces = computed(() => this.faces().filter((f) => this.chosen().has(f.key)));
  protected readonly chosenBack = computed(() => this.chosen().has(BACK) && !this.chosenFaces().length);
  protected readonly chosenNames = computed(() => {
    const d = this.deck();
    const names = this.chosenFaces().map((f) => faceLabel(d ?? undefined, f.suit, f.rank));
    return names.length > 8 ? `${names.slice(0, 8).join(' ')} …` : names.join(' ');
  });
  /** Whether any card chosen is drawn its own way (and so has pictures and words to set). */
  protected readonly anyDrawn = computed(() => { const d = this.deck(); return !!d && this.chosenFaces().some((f) => d.faces[f.key] && d.faces[f.key].kind !== 'standard'); });
  protected readonly countHint = computed(() => {
    const n = this.common('count');
    return n === null ? 'not all the same' : this.countWords(n);
  });

  /** The gallery laid out: the back first, then each suit's cards in rank order, then the extras. */
  protected readonly layout = computed<Layout>(() => {
    const d = this.deck();
    const width = Math.max(240, this.width());
    const cardW = this.zoom();
    const cardH = Math.round(cardW * 1.4);
    const cards: Placed[] = [];
    const headings: Heading[] = [];
    if (!d) return { cards, headings, width, height: 100, cardW, cardH };
    const cols = Math.max(1, Math.floor((width - PAD * 2 + GAP) / (cardW + GAP)));
    let y = PAD;
    const suits = new Map(deckSuits(d).map((s) => [s.id, s]));
    const tone = (color: string | undefined) => (color === 'red' ? '#ff9d92' : color === 'none' ? '#f0cf78' : '#e8e8e8');
    const group = (title: string, glyph: string, color: string, items: { key: string; label: string; face?: FaceInfo }[]) => {
      if (!items.length) return;
      headings.push({ title, glyph, tone: color, keys: items.map((i) => i.key), x: PAD - 4, y });
      y += HEAD;
      items.forEach((item, k) => {
        const col = k % cols;
        const row = Math.floor(k / cols);
        cards.push({ ...item, x: PAD + col * (cardW + GAP) + cardW / 2, y: y + row * (cardH + GAP) + cardH / 2 });
      });
      y += Math.ceil(items.length / cols) * (cardH + GAP) + 6;
    };
    group('Back', '▦', '#cfd8dc', [{ key: BACK, label: 'The back' }]);
    const bySuit = new Map<string, FaceInfo[]>();
    const extras: FaceInfo[] = [];
    for (const f of this.faces()) {
      if (f.extra) extras.push(f);
      else bySuit.set(f.suit, [...(bySuit.get(f.suit) ?? []), f]);
    }
    for (const [suit, list] of bySuit) {
      const s = suits.get(suit);
      group(suit, s?.glyph ?? '', tone(s?.color), list.map((f) => ({ key: f.key, label: faceLabel(d, f.suit, f.rank), face: f })));
    }
    group('Extras', '✦', '#f0cf78', extras.map((f) => ({ key: f.key, label: faceLabel(d, f.suit, f.rank), face: f })));
    return { cards, headings, width, height: y + PAD, cardW, cardH };
  });

  private gallery?: Board;
  private preview?: Board;
  private readonly sprites = new Map<string, CardSprite>();
  private readonly previewSprites: CardSprite[] = [];

  constructor() {
    afterNextRender(() => {
      const host = this.galleryEl()?.nativeElement;
      if (host) {
        const observer = new ResizeObserver(() => this.width.set(host.clientWidth));
        observer.observe(host);
        this.destroyRef.onDestroy(() => observer.disconnect());
        this.width.set(host.clientWidth);
      }
      this.makeBoards();
    });
    // Whatever changes - the deck, the size, the width - the gallery is drawn again from it.
    effect(() => {
      const d = this.deck();
      const layout = this.layout();
      untracked(() => this.drawGallery(d, layout));
    });
    effect(() => {
      const d = this.deck();
      const chosen = this.chosenFaces();
      const back = this.chosen().has(BACK);
      untracked(() => this.drawPreview(d, chosen[0], back && !chosen.length));
    });
    // Another deck: nothing of the last one stays chosen.
    effect(() => {
      this.deckId();
      untracked(() => { this.chosen.set(new Set()); this.anchor = null; });
    });
  }

  // #region Drawing: the gallery and the preview, on felt boards
  private makeBoards(): void {
    const felt = this.store.scene()?.board.background ?? '#13463a';
    const stage = this.stageEl()?.nativeElement;
    if (stage && !this.gallery) {
      const l = this.layout();
      this.gallery = boardIn(stage, { width: l.width, height: l.height, backgroundColor: felt }, this.destroyRef);
    }
    const preview = this.previewEl()?.nativeElement;
    if (preview && !this.preview) {
      this.preview = boardIn(preview, { width: 380, height: 230, backgroundColor: felt }, this.destroyRef);
      this.preview.fit();
    }
    this.drawGallery(this.deck(), this.layout());
    this.drawPreview(this.deck(), this.chosenFaces()[0], this.chosenBack());
  }

  private cardData(d: DeckDoc, f: { suit: string; rank: string }, id: string, faceUp: boolean): Card {
    return { suit: f.suit, rank: f.rank, id, faceUp, deck: d.id } as unknown as Card;
  }

  private drawGallery(d: DeckDoc | null, l: Layout): void {
    const board = this.gallery;
    if (!board) return;
    if (board.width !== l.width || board.height !== l.height) board.resize(l.width, l.height);
    // Shown at one unit a pixel, so the buttons over it line up with the cards.
    board.canvas.style.width = `${l.width}px`;
    board.canvas.style.height = `${l.height}px`;
    const wanted = new Set(l.cards.map((c) => c.key));
    for (const [key, sprite] of this.sprites) {
      if (!wanted.has(key) || !d) { sprite.destroy(); this.sprites.delete(key); }
    }
    if (!d) return;
    const style: CardStyle = { ...deckStyle(d), width: l.cardW };
    for (const c of l.cards) {
      let sprite = this.sprites.get(c.key);
      const back = c.key === BACK;
      if (!sprite) {
        const f = c.face ?? { suit: d.suits[0] ?? '', rank: d.ranks[0] ?? '' };
        sprite = new CardSprite(board, this.cardData(d, f, `editor/${c.key}`, !back), style);
        sprite.setFaceUp(!back);
        this.sprites.set(c.key, sprite);
      } else {
        sprite.restyle(style);
      }
      sprite.setPosition(c.x, c.y);
      sprite.alpha = c.face && !c.face.count ? 0.35 : 1;
    }
  }

  private drawPreview(d: DeckDoc | null, face: FaceInfo | undefined, back: boolean): void {
    const board = this.preview;
    if (!board) return;
    for (const s of this.previewSprites) s.destroy();
    this.previewSprites.length = 0;
    if (!d) return;
    const style = deckStyle(d);
    const f = face ?? this.faces()[0];
    if (!f) return;
    // The chosen card's face, big, and the back beside it - or, the back chosen, the back big and a face beside it.
    const big: CardStyle = { ...style, width: 128 };
    const small: CardStyle = { ...style, width: 92 };
    const front = new CardSprite(board, this.cardData(d, f, `preview/${f.key}`, true), back ? small : big);
    front.setFaceUp(true);
    const rear = new CardSprite(board, this.cardData(d, f, 'preview/back', false), back ? big : small);
    rear.setFaceUp(false);
    if (back) { rear.setPosition(136, 118); front.setPosition(284, 130); }
    else { front.setPosition(132, 118); rear.setPosition(282, 130); }
    this.previewSprites.push(front, rear);
  }
  // #endregion

  // #region Choosing
  protected choose(key: string, event: MouseEvent | KeyboardEvent): void {
    const next = new Set(this.chosen());
    if (event.shiftKey && this.anchor) {
      const order = this.layout().cards.map((c) => c.key);
      const [a, b] = [order.indexOf(this.anchor), order.indexOf(key)].sort((x, y) => x - y);
      for (const k of order.slice(a, b + 1)) next.add(k);
    } else if (event.ctrlKey || event.metaKey) {
      if (next.has(key)) next.delete(key); else next.add(key);
      this.anchor = key;
    } else {
      next.clear();
      next.add(key);
      this.anchor = key;
    }
    // The back is chosen on its own: it has the deck's look, not a card's settings.
    if (next.size > 1) next.delete(BACK);
    this.chosen.set(next);
  }

  protected chooseGroup(h: Heading, event: MouseEvent): void {
    const next = event.shiftKey || event.ctrlKey || event.metaKey ? new Set(this.chosen()) : new Set<string>();
    for (const k of h.keys) next.add(k);
    if (next.size > 1) next.delete(BACK);
    this.chosen.set(next);
    this.anchor = h.keys[0] ?? null;
  }

  protected clear(): void {
    this.chosen.set(new Set());
  }

  protected selectAll(): void {
    this.chosen.set(new Set(this.faces().map((f) => f.key)));
  }

  /** Arrow keys move along the gallery; Escape lets go of everything. */
  protected keys(event: KeyboardEvent): void {
    if (event.key === 'Escape') { this.chosen.set(new Set()); return; }
    const target = event.target as HTMLElement;
    const key = target.dataset['key'];
    if (!key || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    const l = this.layout();
    const at = l.cards.findIndex((c) => c.key === key);
    const here = l.cards[at];
    let next = at;
    if (event.key === 'ArrowLeft') next = Math.max(0, at - 1);
    else if (event.key === 'ArrowRight') next = Math.min(l.cards.length - 1, at + 1);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = l.cards.length - 1;
    else {
      // Up and down: the nearest card in the row above or below.
      const down = event.key === 'ArrowDown';
      const rows = l.cards.filter((c) => (down ? c.y > here.y + 1 : c.y < here.y - 1));
      if (!rows.length) return;
      const rowY = down ? Math.min(...rows.map((c) => c.y)) : Math.max(...rows.map((c) => c.y));
      const row = rows.filter((c) => Math.abs(c.y - rowY) < 1);
      const best = row.reduce((a, b) => (Math.abs(b.x - here.x) < Math.abs(a.x - here.x) ? b : a));
      next = l.cards.indexOf(best);
    }
    event.preventDefault();
    const el = target.parentElement?.querySelector<HTMLElement>(`[data-key="${CSS.escape(l.cards[next].key)}"]`);
    el?.focus();
    el?.scrollIntoView({ block: 'nearest' });
    this.choose(l.cards[next].key, event);
  }
  // #endregion

  // #region Changing the cards chosen
  /** A setting shared by every card chosen, or null where they differ. */
  protected common(field: 'count'): number | null {
    const list = this.chosenFaces();
    if (!list.length) return null;
    const first = list[0][field];
    return list.every((f) => f[field] === first) ? first : null;
  }

  protected commonFace<K extends keyof FaceDoc>(field: K): FaceDoc[K] | null {
    const d = this.deck();
    const list = this.chosenFaces();
    if (!d || !list.length) return null;
    const value = (f: FaceInfo) => (field === 'kind' ? (d.faces[f.key]?.kind ?? 'standard') : (d.faces[f.key]?.[field] ?? newFace('standard')[field])) as FaceDoc[K];
    const first = value(list[0]);
    return list.every((f) => value(f) === first) ? first : null;
  }

  protected setCount(d: DeckDoc, n: number | null): void {
    if (n === null) return;
    this.applyCounts(d, () => n);
  }

  protected bump(d: DeckDoc, by: number): void {
    this.applyCounts(d, (f) => f.count + by);
  }

  private applyCounts(d: DeckDoc, next: (f: FaceInfo) => number): void {
    const counts = { ...d.counts };
    for (const f of this.chosenFaces()) {
      const n = Math.max(0, Math.min(MAX_COPIES, Math.round(next(f))));
      if (n === 1) delete counts[f.key]; else counts[f.key] = n;
    }
    this.store.updateDeck(d.id, { counts });
  }

  protected setKind(d: DeckDoc, kind: FaceDoc['kind']): void {
    const faces = { ...d.faces };
    for (const f of this.chosenFaces()) {
      if (kind === 'standard') { delete faces[f.key]; continue; }
      const had = faces[f.key];
      // Words for many cards at once: each its own rank, unless it says otherwise already.
      faces[f.key] = { ...(had ?? newFace(kind)), kind, ...(kind === 'words' && !had?.title ? { title: '{rank}', fit: 'art' as const } : {}) };
    }
    this.store.updateDeck(d.id, { faces });
  }

  protected setFace(d: DeckDoc, patch: Partial<FaceDoc>): void {
    const faces = { ...d.faces };
    for (const f of this.chosenFaces()) {
      const had = faces[f.key];
      if (!had || had.kind === 'standard') continue;
      faces[f.key] = { ...had, ...patch };
    }
    this.store.updateDeck(d.id, { faces });
  }

  protected async chooseImage(d: DeckDoc): Promise<void> {
    const image = await pickImage(FACE_PX);
    const now = this.deck();
    if (image && now && now.id === d.id) this.setFace(now, { image });
  }

  protected addJokers(d: DeckDoc): void {
    const j = jokerExtras();
    this.store.updateDeck(d.id, { extras: [...d.extras, ...j.extras], faces: { ...d.faces, ...j.faces } });
    this.chosen.set(new Set(j.extras.map((x) => faceKey(x.suit, x.rank))));
  }
  // #endregion

  protected label(d: DeckDoc, f: FaceInfo): string {
    return faceLabel(d, f.suit, f.rank);
  }
  protected countWords(n: number): string {
    return n === 0 ? 'taken out' : n === 1 ? 'one a pack' : `${n} a pack`;
  }
  protected sizeWords(size: number): string {
    return `${Math.round(size * 100)}% of its width`;
  }
  protected bytes(url: string): string {
    return dataSize(url);
  }
  protected text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }
  protected num(event: Event): number | null {
    const raw = (event.target as HTMLInputElement).value;
    const n = Number(raw);
    return raw.trim() && Number.isFinite(n) ? n : null;
  }
}
