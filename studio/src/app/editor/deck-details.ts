import { Component, computed, inject, signal } from '@angular/core';
import { DECK_THEMES, DECK_THEME_LABELS } from '@exterkamp/felt/core';
import { ALL_RANKS, ALL_SUITS, DECK_PRESETS, type DeckDoc, deckSize, nameProblem } from '../../project/project';
import { EditorStore } from './editor.store';
import { ObjectScript } from './object-script';

const SUIT_MARKS: Record<string, string> = { spades: '♠', hearts: '♥', diamonds: '♦', clubs: '♣' };

/**
 * Details for a deck: its name, what is in it, how its cards look, the zone
 * it starts in, and its script.
 */
@Component({
  selector: 'app-deck-details',
  imports: [ObjectScript],
  template: `
    @if (store.deck(); as d) {
      <div class="head">
        <span class="material-symbols-outlined" aria-hidden="true">style</span>
        <label for="k-name" class="visually-hidden">Name</label>
        <input id="k-name" class="ue-input" [value]="d.id" (input)="rename(d, $event)" (change)="store.commit(); problem.set(null)"
          autocomplete="off" autocapitalize="off" spellcheck="false" />
        <span class="type">Deck · {{ size() }} cards</span>
      </div>
      @if (problem(); as p) { <p class="error name-problem" role="alert">{{ p }}</p> }

      <details class="cat" open>
        <summary>Contents</summary>
        <div class="props">
          <label for="k-preset">Kind</label>
          <div class="val">
            <select id="k-preset" class="ue-select" (change)="choosePreset(d, $event)">
              @for (p of presets; track p.key) { <option [value]="p.key" [selected]="p.key === preset()">{{ p.title }}</option> }
              <option value="custom" disabled [selected]="preset() === 'custom'">Custom</option>
            </select>
          </div>
          <label for="k-packs">Packs</label>
          <div class="val"><input id="k-packs" class="ue-input" type="number" min="1" max="8" [value]="d.packs" (change)="packs(d, $event)" /></div>
          <span class="lbl" id="k-ranks">Ranks</span>
          <div class="val toggles" role="group" aria-labelledby="k-ranks">
            @for (r of ranks; track r) {
              <button type="button" class="tog" [class.on]="d.ranks.includes(r)" [attr.aria-pressed]="d.ranks.includes(r)" (click)="toggle(d, 'ranks', r)">{{ r }}</button>
            }
          </div>
          <span class="lbl" id="k-suits">Suits</span>
          <div class="val toggles" role="group" aria-labelledby="k-suits">
            @for (x of suits; track x) {
              <button type="button" class="tog suit" [class.red]="x === 'hearts' || x === 'diamonds'" [class.on]="d.suits.includes(x)"
                [attr.aria-pressed]="d.suits.includes(x)" [attr.aria-label]="x" (click)="toggle(d, 'suits', x)">{{ marks[x] }}</button>
            }
          </div>
        </div>
      </details>

      <details class="cat" open>
        <summary>Look</summary>
        <div class="props">
          <label for="k-theme">Theme</label>
          <div class="val">
            <select id="k-theme" class="ue-select" (change)="store.updateDeck(d.id, { theme: $any($event.target).value })">
              @for (t of themes; track t) { <option [value]="t" [selected]="t === d.theme">{{ themeLabels[t] }}</option> }
            </select>
          </div>
          <label for="k-back">Back</label>
          <div class="val"><input id="k-back" class="ue-color" type="color" [value]="d.back"
            (input)="store.updateDeck(d.id, { back: $any($event.target).value }, false)" (change)="store.commit()" /></div>
        </div>
      </details>

      <details class="cat" open>
        <summary>Play</summary>
        <div class="props">
          <label for="k-home">Starts In</label>
          <div class="val">
            <select id="k-home" class="ue-select" (change)="store.updateDeck(d.id, { startsIn: $any($event.target).value })">
              <option value="" [selected]="!d.startsIn">Nowhere - the script deals it</option>
              @for (z of store.scene()?.zones ?? []; track z.id) {
                @if (z.repeat === 1) { <option [value]="z.id" [selected]="z.id === d.startsIn">{{ z.id }}</option> }
              }
            </select>
          </div>
          <p class="wide hint" style="margin:0">
            Its home gets it shuffled before <code>setup()</code>. In scripts: <code>{{ d.id }}.cards()</code> to deal it again,
            <code>{{ d.id }}.fresh()</code> for a new set (another pack, a new shoe), <code>spawn(&#123; suit, rank &#125;, zone, &#123; deck: {{ d.id }} &#125;)</code>
            for one card, <code>destroy(card)</code> to take one out of play. Its cards' <code>card.deck</code> is <code>'{{ d.id }}'</code>.
          </p>
        </div>
      </details>

      <app-object-script [ref]="{ kind: 'deck', id: d.id }" [script]="d.script" />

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
    .toggles { flex-wrap: wrap; gap: 2px; }
    .tog {
      min-width: 22px; height: 20px; padding: 0 3px; font: 11px var(--ue-mono); cursor: pointer;
      color: var(--ue-text-3); background: var(--ue-input); border: 1px solid var(--ue-line-2); border-radius: 2px;
      &.on { color: #fff; background: var(--ue-select-2); border-color: var(--ue-select); }
      &.suit { font-size: 13px; }
      &.suit.red.on { color: #ff8a80; }
      &:focus-visible { outline: 1px solid var(--ue-accent); }
    }
  `,
})
export class DeckDetails {
  protected readonly store = inject(EditorStore);
  protected readonly presets = DECK_PRESETS;
  protected readonly ranks = ALL_RANKS;
  protected readonly suits = ALL_SUITS;
  protected readonly marks = SUIT_MARKS;
  protected readonly themes = DECK_THEMES;
  protected readonly themeLabels = DECK_THEME_LABELS as Record<string, string>;
  protected readonly problem = signal<string | null>(null);

  protected readonly size = computed(() => {
    const d = this.store.deck();
    return d ? deckSize(d) : 0;
  });
  protected readonly preset = computed(() => {
    const d = this.store.deck();
    if (!d || d.suits.length !== 4) return 'custom';
    return DECK_PRESETS.find((p) => p.ranks.length === d.ranks.length && p.ranks.every((r) => d.ranks.includes(r)))?.key ?? 'custom';
  });

  protected rename(d: DeckDoc, event: Event): void {
    const name = (event.target as HTMLInputElement).value.trim();
    const scene = this.store.scene();
    const problem = scene ? nameProblem(name, scene, d, 'A deck', this.store.project()?.pages) ?? null : null;
    this.problem.set(problem);
    if (!problem) this.store.updateDeck(d.id, { id: name }, false);
  }

  protected choosePreset(d: DeckDoc, event: Event): void {
    const chosen = DECK_PRESETS.find((p) => p.key === (event.target as HTMLSelectElement).value);
    if (chosen) this.store.updateDeck(d.id, { ranks: [...chosen.ranks], suits: [...ALL_SUITS] });
  }

  protected packs(d: DeckDoc, event: Event): void {
    const n = Math.round(Number((event.target as HTMLInputElement).value));
    if (Number.isFinite(n)) this.store.updateDeck(d.id, { packs: Math.min(8, Math.max(1, n)) });
  }

  /** Turns a rank or suit in or out of the deck - never the last one. */
  protected toggle(d: DeckDoc, key: 'ranks' | 'suits', value: string): void {
    const all = key === 'ranks' ? ALL_RANKS : ALL_SUITS;
    const has = d[key].includes(value);
    if (has && d[key].length === 1) return;
    this.store.updateDeck(d.id, { [key]: all.filter((v) => (v === value ? !has : d[key].includes(v))) });
  }
}
