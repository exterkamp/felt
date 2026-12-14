import { Component, computed, inject, input, signal } from '@angular/core';
import {
  type ExtraDoc, type FaceDoc, type FaceInfo, MAX_COPIES, type RankDoc, STANDARD_RANKS, STANDARD_SUITS, type SuitColorDoc, type SuitDoc,
  deckFaces, deckProblems, deckSuits, faceKey, faceLabel, jokerExtras, newFace,
} from '../../project/deck';
import type { DeckDoc } from '../../project/project';
import { dataSize, pickImage } from '../shared/pick-image';
import { EditorStore } from './editor.store';

const COLORS: { value: SuitColorDoc; title: string }[] = [
  { value: 'red', title: 'Red' }, { value: 'black', title: 'Black' }, { value: 'none', title: 'Neither' },
];
const KINDS: { value: FaceDoc['kind']; title: string }[] = [
  { value: 'standard', title: 'A standard card' }, { value: 'joker', title: 'The joker' },
  { value: 'picture', title: 'A picture' }, { value: 'words', title: 'Words' },
];
const FONTS: { value: FaceDoc['font']; title: string }[] = [
  { value: 'display', title: 'Display (serif)' }, { value: 'sans', title: 'Sans' }, { value: 'body', title: 'Rounded' },
];
const WEIGHTS: { value: FaceDoc['weight']; title: string }[] = [
  { value: 'regular', title: 'Regular' }, { value: 'bold', title: 'Bold' }, { value: 'heavy', title: 'Heavy' },
];
const FITS: { value: FaceDoc['fit']; title: string }[] = [
  { value: 'cover', title: 'Fill the card' }, { value: 'contain', title: 'All of it, on the paper' }, { value: 'art', title: 'The middle, under the corners' },
];

/** Where each kind of face picture is drawn down to: a card's face at its biggest, a suit's glyph. */
const FACE_PX = { width: 500, height: 700 };
const GLYPH_PX = { width: 200, height: 200 };

/**
 * A deck's own suits, ranks and extra cards, how many of each card a pack
 * holds, and how any card is drawn - the joker, a picture, words.
 */
@Component({
  selector: 'app-deck-cards',
  template: `
    @let d = deck();
    <details class="cat" open>
      <summary>Suits of Its Own</summary>
      <div class="list">
        @for (s of d.customSuits; track $index) {
          <div class="row suit-row">
            <input class="ue-input glyph" [value]="s.symbol" maxlength="4" aria-label="Its glyph - a character" title="Its glyph: a character"
              (change)="setSuit(d, $index, { symbol: val($event) })" [disabled]="!!s.image" />
            <input class="ue-input" [value]="s.id" aria-label="Its name, as scripts compare it" title="Its name: card.suit === '{{ s.id }}'"
              autocomplete="off" spellcheck="false" (change)="renameSuit(d, $index, val($event))" />
            <select class="ue-select" aria-label="What colour it counts as" title="What colour it counts as, to a rule" (change)="setSuit(d, $index, { color: $any(val($event)) })">
              @for (c of colors; track c.value) { <option [value]="c.value" [selected]="c.value === s.color">{{ c.title }}</option> }
            </select>
            <input class="ue-color" type="color" [value]="s.ink || '#d8a838'" aria-label="Its ink" title="What it is printed in"
              (change)="setSuit(d, $index, { ink: val($event) })" />
            <button class="ue-icon" type="button" [attr.aria-label]="s.image ? 'Use its glyph, not the picture' : 'A picture for its glyph'"
              [title]="s.image ? 'Picture (' + size(s.image) + ') - press to go back to the glyph' : 'A picture for its glyph - a shape, inked like the four'"
              (click)="suitImage(d, $index, !!s.image)"><span class="material-symbols-outlined" aria-hidden="true">{{ s.image ? 'hide_image' : 'image' }}</span></button>
            <button class="ue-icon" type="button" aria-label="Remove this suit" title="Remove" (click)="removeSuit(d, $index)">
              <span class="material-symbols-outlined" aria-hidden="true">close</span></button>
          </div>
        }
        <button class="ue-btn add" type="button" (click)="addSuit(d)"><span class="material-symbols-outlined" aria-hidden="true">add</span>Suit</button>
        <p class="hint">A fifth suit, or a deck of nothing but its own: named as scripts compare it, a glyph (★ ✿ ⚑) or a picture, and the colour it counts as.</p>
      </div>
    </details>

    <details class="cat" open>
      <summary>Ranks of Its Own</summary>
      <div class="list">
        @for (r of d.customRanks; track $index) {
          <div class="row rank-row">
            <input class="ue-input" [value]="r.id" aria-label="What its corner says" title="What its corner says, and scripts compare"
              autocomplete="off" spellcheck="false" (change)="renameRank(d, $index, val($event))" />
            <label class="inline">worth <input class="ue-input num" type="number" step="0.5" [value]="r.value" aria-label="What rank() answers for it"
              (change)="setRank(d, $index, { value: num($event, r.value) })" /></label>
            <button class="ue-icon" type="button" aria-label="Remove this rank" title="Remove" (click)="removeRank(d, $index)">
              <span class="material-symbols-outlined" aria-hidden="true">close</span></button>
          </div>
        }
        <button class="ue-btn add" type="button" (click)="addRank(d)"><span class="material-symbols-outlined" aria-hidden="true">add</span>Rank</button>
        <p class="hint">A knight worth 11.5 sits between the jack (11) and queen (12); a 0 before the ace. <code>rank(card)</code> answers its worth.</p>
      </div>
    </details>

    <details class="cat" open>
      <summary>Extra Cards</summary>
      <div class="list">
        @for (x of d.extras; track $index) {
          <div class="row extra-row">
            <input class="ue-input" [value]="x.rank" aria-label="Its rank" title="Its rank: what scripts compare" autocomplete="off" spellcheck="false"
              (change)="renameExtra(d, $index, { rank: val($event) })" />
            <input class="ue-input" [value]="x.suit" aria-label="Its suit - any word, or none" title="Its suit: one of the deck's, any word, or none" placeholder="no suit"
              autocomplete="off" spellcheck="false" list="deck-suit-words" (change)="renameExtra(d, $index, { suit: val($event) })" />
            <select class="ue-select" aria-label="What colour it counts as" (change)="setExtra(d, $index, { color: $any(val($event)) })">
              @for (c of colors; track c.value) { <option [value]="c.value" [selected]="c.value === x.color">{{ c.title }}</option> }
            </select>
            <input class="ue-input num" type="number" step="1" [value]="x.value" aria-label="What rank() answers for it" title="What rank() answers for it"
              (change)="setExtra(d, $index, { value: num($event, x.value) })" />
            <button class="ue-icon" type="button" aria-label="Remove this card" title="Remove" (click)="removeExtra(d, $index)">
              <span class="material-symbols-outlined" aria-hidden="true">close</span></button>
          </div>
        }
        <datalist id="deck-suit-words">
          @for (s of suitWords(); track s) { <option [value]="s"></option> }
        </datalist>
        <div class="buttons">
          <button class="ue-btn add" type="button" (click)="addExtra(d)"><span class="material-symbols-outlined" aria-hidden="true">add</span>Card</button>
          <button class="ue-btn add" type="button" [disabled]="hasJokers()" (click)="addJokers(d)"><span class="material-symbols-outlined" aria-hidden="true">add</span>Jokers</button>
        </div>
        <p class="hint">Cards outside the ranks and suits - jokers, a wild, a bonus - one a pack unless Cards says more.</p>
      </div>
    </details>

    <details class="cat" open>
      <summary>Cards <span class="count">{{ faces().length }} kinds · {{ total() }} a pack</span></summary>
      <div class="list">
        <div class="faces" role="listbox" aria-label="Every card in the deck - choose one to change it">
          @for (f of faces(); track f.key) {
            <button type="button" role="option" class="face" [class.red]="f.color === 'red'" [class.none]="f.color === 'none'" [class.out]="!f.count"
              [class.on]="f.key === chosen()" [class.art]="!!d.faces[f.key]" [attr.aria-selected]="f.key === chosen()"
              [title]="label(d, f) + (f.count === 1 ? '' : ' - ' + f.count + ' a pack') + (d.faces[f.key] ? ' - drawn its own way' : '')"
              (click)="chosen.set(f.key)">
              {{ label(d, f) }}@if (f.count !== 1) {<sub>{{ f.count ? '×' + f.count : '✕' }}</sub>}
            </button>
          }
        </div>
        @if (chosenFace(); as f) {
          @let face = d.faces[f.key];
          <div class="props face-props">
            <span class="lbl">Card</span>
            <div class="val"><strong>{{ label(d, f) }}</strong>&nbsp;<code>{{ f.key }}</code></div>
            <label for="k-copies">A Pack Holds</label>
            <div class="val">
              <button class="ue-icon" type="button" aria-label="One fewer" [disabled]="!f.count" (click)="setCount(d, f, f.count - 1)">
                <span class="material-symbols-outlined" aria-hidden="true">remove</span></button>
              <input id="k-copies" class="ue-input num" type="number" min="0" [max]="maxCopies" [value]="f.count" (change)="setCount(d, f, num($event, f.count))" />
              <button class="ue-icon" type="button" aria-label="One more" [disabled]="f.count >= maxCopies" (click)="setCount(d, f, f.count + 1)">
                <span class="material-symbols-outlined" aria-hidden="true">add</span></button>
              <span class="hint">{{ f.count ? (f.count === 1 ? 'one' : f.count + ' copies') : 'taken out' }}</span>
            </div>
            <label for="k-kind">Drawn As</label>
            <div class="val">
              <select id="k-kind" class="ue-select" (change)="setKind(d, f, $any(val($event)))">
                @for (k of kinds; track k.value) { <option [value]="k.value" [selected]="k.value === (face?.kind ?? 'standard')">{{ k.title }}</option> }
              </select>
            </div>
            @if (face && face.kind !== 'standard') {
              <span class="lbl">Picture</span>
              <div class="val">
                <button class="ue-btn" type="button" (click)="faceImage(d, f)">
                  <span class="material-symbols-outlined" aria-hidden="true">upload</span>{{ face.image ? 'Replace…' : 'Choose…' }}</button>
                @if (face.image) {
                  <button class="ue-btn" type="button" (click)="setFace(d, f, { image: '' })">Clear</button>
                  <span class="hint">{{ size(face.image) }}</span>
                }
              </div>
              @if (face.image) {
                <label for="k-fit">Fit</label>
                <div class="val">
                  <select id="k-fit" class="ue-select" (change)="setFace(d, f, { fit: $any(val($event)) })">
                    @for (x of fits; track x.value) { <option [value]="x.value" [selected]="x.value === face.fit">{{ x.title }}</option> }
                  </select>
                </div>
              }
              <label for="k-title">Words</label>
              <div class="val"><input id="k-title" class="ue-input" [value]="face.title" maxlength="40" placeholder="none - WILD, +4"
                (change)="setFace(d, f, { title: val($event) })" /></div>
              <label for="k-font">Lettering</label>
              <div class="val">
                <select id="k-font" class="ue-select" aria-label="What the words are set in" (change)="setFace(d, f, { font: $any(val($event)) })">
                  @for (x of fonts; track x.value) { <option [value]="x.value" [selected]="x.value === face.font">{{ x.title }}</option> }
                </select>
                <select class="ue-select" aria-label="How heavy the words are" (change)="setFace(d, f, { weight: $any(val($event)) })">
                  @for (x of weights; track x.value) { <option [value]="x.value" [selected]="x.value === face.weight">{{ x.title }}</option> }
                </select>
              </div>
              <label for="k-size">Size</label>
              <div class="val">
                <input id="k-size" type="range" min="0.1" max="1" step="0.02" [value]="face.size" aria-label="How big the words are"
                  (change)="setFace(d, f, { size: num($event, face.size) })" />
                <span class="hint">{{ round(face.size * 100) }}%</span>
              </div>
              <label for="k-index">Corner</label>
              <div class="val"><input id="k-index" class="ue-input" [value]="face.index" maxlength="8" [placeholder]="face.kind === 'joker' || (face.image && face.fit === 'cover') ? 'none' : f.rank"
                (change)="setFace(d, f, { index: val($event) })" />
                <span class="hint">- for none</span></div>
              <label for="k-ink">Ink</label>
              <div class="val">
                <input id="k-ink" class="ue-color" type="color" [value]="face.ink || '#1a1a1a'" (change)="setFace(d, f, { ink: val($event) })" />
                @if (face.ink) { <button class="ue-btn" type="button" (click)="setFace(d, f, { ink: '' })">The suit's</button> }
              </div>
            }
          </div>
        } @else {
          <p class="hint">Choose a card to take it out, double it, or draw it its own way.</p>
        }
      </div>
    </details>

    @if (problems().length) {
      <ul class="problems" role="alert">
        @for (p of problems(); track p) { <li>{{ p }}</li> }
      </ul>
    }
  `,
  styleUrl: './panels.scss',
  styles: `
    .list { display: flex; flex-direction: column; gap: 3px; padding: 4px 8px 6px; }
    .row { display: grid; gap: 3px; align-items: center; }
    .suit-row { grid-template-columns: 30px minmax(0, 1fr) 72px 26px 22px 22px; }
    .rank-row { grid-template-columns: minmax(0, 1fr) auto 22px; }
    .extra-row { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 72px 44px 22px; }
    .glyph { text-align: center; font-size: 14px; padding-inline: 0; }
    .num { width: 52px; }
    .inline { display: flex; align-items: center; gap: 4px; color: var(--ue-text-3); }
    .buttons { display: flex; gap: 3px; }
    .add { align-self: flex-start; }
    .hint { margin: 2px 0 0; }
    .count { float: right; color: var(--ue-text-3); font-weight: 400; }
    .faces { display: flex; flex-wrap: wrap; gap: 2px; }
    .face {
      min-width: 30px; height: 22px; padding: 0 3px; font: 11px var(--ue-mono); cursor: pointer; position: relative;
      color: var(--ue-text); background: var(--ue-input); border: 1px solid var(--ue-line-2); border-radius: 2px;
      &.red { color: #ff8a80; }
      &.none { color: #e8c46a; }
      &.out { opacity: 0.4; text-decoration: line-through; }
      &.art::after { content: ''; position: absolute; top: 2px; right: 2px; width: 4px; height: 4px; border-radius: 50%; background: var(--ue-accent); }
      &.on { background: var(--ue-select-2); border-color: var(--ue-select); }
      &:focus-visible { outline: 1px solid var(--ue-accent); }
      sub { font-size: 9px; color: var(--ue-text-3); vertical-align: baseline; margin-inline-start: 1px; }
    }
    .face-props { margin-top: 6px; padding: 0; }
    .face-props .val { display: flex; align-items: center; gap: 3px; }
    .problems { margin: 0; padding: 4px 8px 6px 22px; background: #3a1d1b; color: #ffb4a9; }
  `,
})
export class DeckCards {
  protected readonly store = inject(EditorStore);
  readonly deck = input.required<DeckDoc>();
  protected readonly colors = COLORS;
  protected readonly kinds = KINDS;
  protected readonly fits = FITS;
  protected readonly fonts = FONTS;
  protected readonly weights = WEIGHTS;
  protected readonly round = Math.round;
  protected readonly maxCopies = MAX_COPIES;
  /** The card chosen in Cards, by its face key. */
  protected readonly chosen = signal<string | null>(null);

  protected readonly faces = computed(() => deckFaces(this.deck()));
  protected readonly total = computed(() => this.faces().reduce((n, f) => n + f.count, 0));
  protected readonly chosenFace = computed(() => this.faces().find((f) => f.key === this.chosen()));
  protected readonly problems = computed(() => deckProblems(this.deck()));
  protected readonly hasJokers = computed(() => this.deck().extras.some((x) => x.rank === 'Joker'));
  /** Suits an extra might take: the deck's, and the jokers' colours. */
  protected readonly suitWords = computed(() => [...new Set([...deckSuits(this.deck()).map((s) => s.id), 'red', 'black'])]);

  protected val(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }
  protected num(event: Event, fallback: number): number {
    const n = Number((event.target as HTMLInputElement).value);
    return Number.isFinite(n) ? n : fallback;
  }
  protected size(url: string): string {
    return dataSize(url);
  }
  protected label(d: DeckDoc, f: FaceInfo): string {
    return faceLabel(d, f.suit, f.rank);
  }

  // #region Own suits
  protected addSuit(d: DeckDoc): void {
    const names = ['stars', 'crowns', 'moons', 'flags', 'roses', 'bells'];
    const id = names.find((n) => !this.suitTaken(d, n)) ?? this.fresh('suit', (n) => this.suitTaken(d, n));
    const glyph = { stars: '★', crowns: '♛', moons: '☾', flags: '⚑', roses: '✿', bells: '♪' }[id] ?? '◆';
    const suit: SuitDoc = { id, symbol: glyph, image: '', color: 'none', ink: '' };
    this.store.updateDeck(d.id, { customSuits: [...d.customSuits, suit], suits: [...d.suits, id] });
  }
  private suitTaken(d: DeckDoc, id: string): boolean {
    return STANDARD_SUITS.includes(id) || d.customSuits.some((s) => s.id === id) || d.extras.some((x) => x.suit === id);
  }
  protected setSuit(d: DeckDoc, i: number, patch: Partial<SuitDoc>): void {
    this.store.updateDeck(d.id, { customSuits: d.customSuits.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
  }
  protected async suitImage(d: DeckDoc, i: number, clear: boolean): Promise<void> {
    if (clear) { this.setSuit(d, i, { image: '' }); return; }
    const image = await pickImage(GLYPH_PX);
    if (image) this.setSuit(d, i, { image });
  }
  protected renameSuit(d: DeckDoc, i: number, raw: string): void {
    const id = raw.trim();
    const old = d.customSuits[i].id;
    if (!id || id === old) return;
    this.store.updateDeck(d.id, {
      customSuits: d.customSuits.map((s, k) => (k === i ? { ...s, id } : s)),
      suits: d.suits.map((s) => (s === old ? id : s)),
      extras: d.extras.map((x) => (x.suit === old ? { ...x, suit: id } : x)),
      ...rekey(d, (suit, rank) => [suit === old ? id : suit, rank]),
    });
  }
  protected removeSuit(d: DeckDoc, i: number): void {
    const old = d.customSuits[i].id;
    this.store.updateDeck(d.id, {
      customSuits: d.customSuits.filter((_, k) => k !== i),
      suits: d.suits.filter((s) => s !== old),
      ...rekey(d, (suit, rank) => (suit === old && !d.extras.some((x) => x.suit === old && x.rank === rank) ? null : [suit, rank])),
    });
  }
  // #endregion

  // #region Own ranks
  protected addRank(d: DeckDoc): void {
    const taken = (n: string) => STANDARD_RANKS.includes(n) || d.customRanks.some((r) => r.id === n);
    const rank: RankDoc = !taken('C') ? { id: 'C', value: 11.5 } : !taken('0') ? { id: '0', value: 0 } : { id: this.fresh('R', taken), value: 14 };
    this.store.updateDeck(d.id, { customRanks: [...d.customRanks, rank], ranks: [...d.ranks, rank.id] });
  }
  protected setRank(d: DeckDoc, i: number, patch: Partial<RankDoc>): void {
    this.store.updateDeck(d.id, { customRanks: d.customRanks.map((r, k) => (k === i ? { ...r, ...patch } : r)) });
  }
  protected renameRank(d: DeckDoc, i: number, raw: string): void {
    const id = raw.trim();
    const old = d.customRanks[i].id;
    if (!id || id === old) return;
    this.store.updateDeck(d.id, {
      customRanks: d.customRanks.map((r, k) => (k === i ? { ...r, id } : r)),
      ranks: d.ranks.map((r) => (r === old ? id : r)),
      ...rekey(d, (suit, rank) => [suit, rank === old && !d.extras.some((x) => x.rank === old && x.suit === suit) ? id : rank]),
    });
  }
  protected removeRank(d: DeckDoc, i: number): void {
    const old = d.customRanks[i].id;
    this.store.updateDeck(d.id, {
      customRanks: d.customRanks.filter((_, k) => k !== i),
      ranks: d.ranks.filter((r) => r !== old),
      ...rekey(d, (suit, rank) => (rank === old && !d.extras.some((x) => x.rank === old && x.suit === suit) ? null : [suit, rank])),
    });
  }
  // #endregion

  // #region Extras
  protected addExtra(d: DeckDoc): void {
    const taken = (n: string) => d.extras.some((x) => x.rank === n && x.suit === '');
    const rank = !taken('Wild') ? 'Wild' : this.fresh('Card', taken);
    const extra: ExtraDoc = { rank, suit: '', color: 'none', value: 0 };
    this.store.updateDeck(d.id, { extras: [...d.extras, extra], faces: { ...d.faces, [faceKey('', rank)]: newFace('words') } });
    this.chosen.set(faceKey('', rank));
  }
  protected addJokers(d: DeckDoc): void {
    const j = jokerExtras();
    this.store.updateDeck(d.id, { extras: [...d.extras, ...j.extras], faces: { ...d.faces, ...j.faces } });
  }
  protected setExtra(d: DeckDoc, i: number, patch: Partial<ExtraDoc>): void {
    this.store.updateDeck(d.id, { extras: d.extras.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
  }
  /** A new rank or suit for an extra: its count and face go with it. */
  protected renameExtra(d: DeckDoc, i: number, patch: { rank?: string; suit?: string }): void {
    const old = d.extras[i];
    const next = { ...old, rank: (patch.rank ?? old.rank).trim(), suit: (patch.suit ?? old.suit).trim() };
    if (!next.rank) return;
    const from = faceKey(old.suit, old.rank);
    const to = faceKey(next.suit, next.rank);
    if (to !== from && this.chosen() === from) this.chosen.set(to);
    this.store.updateDeck(d.id, {
      extras: d.extras.map((x, k) => (k === i ? next : x)),
      ...rekey(d, (suit, rank) => (faceKey(suit, rank) === from ? [next.suit, next.rank] : [suit, rank])),
    });
  }
  protected removeExtra(d: DeckDoc, i: number): void {
    const old = faceKey(d.extras[i].suit, d.extras[i].rank);
    this.store.updateDeck(d.id, {
      extras: d.extras.filter((_, k) => k !== i),
      ...rekey(d, (suit, rank) => (faceKey(suit, rank) === old ? null : [suit, rank])),
    });
  }
  // #endregion

  // #region One card: its count and its face
  protected setCount(d: DeckDoc, f: FaceInfo, n: number): void {
    const count = Math.max(0, Math.min(MAX_COPIES, Math.round(n)));
    const counts = { ...d.counts };
    if (count === 1) delete counts[f.key]; else counts[f.key] = count;
    this.store.updateDeck(d.id, { counts });
  }
  protected setKind(d: DeckDoc, f: FaceInfo, kind: FaceDoc['kind']): void {
    const faces = { ...d.faces };
    if (kind === 'standard') delete faces[f.key];
    else faces[f.key] = { ...(faces[f.key] ?? newFace(kind)), kind, ...(kind === 'words' && !faces[f.key]?.title ? { title: f.rank.toUpperCase() } : {}) };
    this.store.updateDeck(d.id, { faces });
  }
  protected setFace(d: DeckDoc, f: FaceInfo, patch: Partial<FaceDoc>): void {
    const face = d.faces[f.key];
    if (!face) return;
    this.store.updateDeck(d.id, { faces: { ...d.faces, [f.key]: { ...face, ...patch } } });
  }
  protected async faceImage(d: DeckDoc, f: FaceInfo): Promise<void> {
    const image = await pickImage(FACE_PX);
    // Read again: the deck may have changed while the picker was open.
    const now = this.deck();
    if (image && now.faces[f.key]) this.setFace(now, f, { image });
  }
  // #endregion

  private fresh(base: string, taken: (n: string) => boolean): string {
    for (let n = 1; ; n++) if (!taken(`${base}${n}`)) return `${base}${n}`;
  }
}

/** A deck's counts and faces, their keys moved (or dropped, for null) - for a suit, rank or card renamed or removed. */
function rekey(d: DeckDoc, move: (suit: string, rank: string) => [string, string] | null): Pick<DeckDoc, 'counts' | 'faces'> {
  const counts: Record<string, number> = {};
  const faces: Record<string, FaceDoc> = {};
  const to = (key: string) => {
    const bar = key.indexOf('|');
    const moved = move(key.slice(0, bar), key.slice(bar + 1));
    return moved ? faceKey(moved[0], moved[1]) : null;
  };
  for (const [k, v] of Object.entries(d.counts)) { const t = to(k); if (t) counts[t] = v; }
  for (const [k, v] of Object.entries(d.faces)) { const t = to(k); if (t) faces[t] = v; }
  return { counts, faces };
}
