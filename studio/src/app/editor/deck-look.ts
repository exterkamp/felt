import { Component, inject, input } from '@angular/core';
import { DECK_THEMES, DECK_THEME_LABELS } from '@exterkamp/felt/core';
import type { DeckDoc } from '../../project/project';
import { dataSize, pickImage } from '../shared/pick-image';
import { EditorStore } from './editor.store';

/**
 * How a deck's cards look, all of them: the theme, the back (a colour, or a
 * picture over it), the face layout, the paper and the two inks. In Details
 * and in the Deck Editor alike - `prefix` keeps the two sets of ids apart.
 */
@Component({
  selector: 'app-deck-look',
  template: `
    @let d = deck();
    @let p = prefix();
    <div class="props">
      <label [for]="p + 'theme'">Theme</label>
      <div class="val">
        <select [id]="p + 'theme'" class="ue-select" (change)="store.updateDeck(d.id, { theme: $any($event.target).value })">
          @for (t of themes; track t) { <option [value]="t" [selected]="t === d.theme">{{ themeLabels[t] }}</option> }
        </select>
      </div>
      <label [for]="p + 'back'">Back</label>
      <div class="val"><input [id]="p + 'back'" class="ue-color" type="color" [value]="d.back"
        (input)="store.updateDeck(d.id, { back: $any($event.target).value }, false)" (change)="store.commit()" /></div>
      <span class="lbl">Back Picture</span>
      <div class="val">
        <button class="ue-btn" type="button" (click)="backImage(d)">
          <span class="material-symbols-outlined" aria-hidden="true">upload</span>{{ d.backImage ? 'Replace…' : 'Choose…' }}</button>
        @if (d.backImage) {
          <button class="ue-btn" type="button" (click)="store.updateDeck(d.id, { backImage: '' })">The theme's</button>
          <span class="hint">{{ bytes(d.backImage) }}</span>
        } @else { <span class="hint">the theme's pattern</span> }
      </div>
      <label [for]="p + 'face'">Faces</label>
      <div class="val">
        <select [id]="p + 'face'" class="ue-select" (change)="store.updateDeck(d.id, { faceStyle: $any($event.target).value })">
          @for (f of faceStyles; track f.value) { <option [value]="f.value" [selected]="f.value === d.faceStyle">{{ f.title }}</option> }
        </select>
      </div>
      @for (c of stockColors; track c.key) {
        <label [for]="p + c.key">{{ c.title }}</label>
        <div class="val">
          <input [id]="p + c.key" class="ue-color" type="color" [value]="d[c.key] || c.fallback"
            (input)="setStock(d, c.key, $any($event.target).value, false)" (change)="store.commit()" />
          @if (d[c.key]) { <button class="ue-btn" type="button" (click)="setStock(d, c.key, '')">The theme's</button> }
          @else { <span class="hint">the theme's</span> }
        </div>
      }
    </div>
  `,
  styleUrl: './panels.scss',
  styles: `:host { display: block; }`,
})
export class DeckLook {
  protected readonly store = inject(EditorStore);
  readonly deck = input.required<DeckDoc>();
  /** Put before every id in it: one per place it is shown. */
  readonly prefix = input('k-');
  protected readonly themes = DECK_THEMES;
  protected readonly themeLabels = DECK_THEME_LABELS as Record<string, string>;
  protected readonly faceStyles = [
    { value: 'mobile', title: 'Mobile - one big pip' }, { value: 'standard', title: 'Standard - a printed card' }, { value: 'jumbo', title: 'Jumbo - big corners' },
  ];
  protected readonly stockColors: { key: 'paper' | 'redInk' | 'blackInk'; title: string; fallback: string }[] = [
    { key: 'paper', title: 'Paper', fallback: '#fdfdfd' }, { key: 'redInk', title: 'Red Ink', fallback: '#cf2436' }, { key: 'blackInk', title: 'Black Ink', fallback: '#1a1a1a' },
  ];

  protected bytes(url: string): string {
    return dataSize(url);
  }

  protected setStock(d: DeckDoc, key: 'paper' | 'redInk' | 'blackInk', value: string, commit = true): void {
    this.store.updateDeck(d.id, { [key]: value }, commit);
  }

  protected async backImage(d: DeckDoc): Promise<void> {
    const image = await pickImage({ width: 500, height: 700 });
    if (image) this.store.updateDeck(d.id, { backImage: image });
  }
}
