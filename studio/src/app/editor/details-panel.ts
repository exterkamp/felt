import { Component, computed, inject, signal } from '@angular/core';
import { describeProblem } from '../../project/compile';
import { EMPTY_SCENE, type ZoneDoc, deckSize, nameProblem as problemWith, newZone, zoneNameProblem } from '../../project/project';
import { ACCEPTS_PRESETS, CANTAKE_PRESETS } from '../../project/presets';
import { CodeKeys } from '../shared/code-keys';
import { DeckDetails } from './deck-details';
import { MarkDetails } from './mark-details';
import { PageDetails } from './page-details';
import { WidgetDetails } from './widget-details';
import { ObjectScript } from './object-script';
import { EditorStore } from './editor.store';
import { ReachService } from './reach.service';
import type { ReachRoute } from '../../runtime/reach';

// Details: the selected zone or label, by category, as Unreal's Details
// panel lays out an actor. A property inspector: every keystroke applies at
// once (the board redraws as you type), and leaving a field makes it one
// undo step - so these are plain dense controls bound to the store, not a
// form with a submit.

type ZoneNumber = 'x' | 'y' | 'repeat' | 'gapX' | 'gapY' | 'step' | 'maxSpread' | 'fanLast' | 'fanEvery' | 'radius' | 'rotation' | 'scale';

@Component({
  selector: 'app-details-panel',
  imports: [CodeKeys, ObjectScript, DeckDetails, MarkDetails, WidgetDetails, PageDetails],
  templateUrl: './details-panel.html',
  styleUrl: './panels.scss',
  styles: `
    .laid { display: flex; align-items: center; gap: 6px; margin: 4px 6px; padding: 5px 7px; border-radius: 3px; font-size: 11px;
      color: var(--ue-text-2); background: color-mix(in oklab, #7fd8ff 10%, transparent); border: 1px solid color-mix(in oklab, #7fd8ff 45%, transparent); }
    .laid > .material-symbols-outlined { color: #7fd8ff; font-size: 18px; }
    .laid .grow { flex: 1; min-width: 0; }
    .laid .shown { display: inline-flex; align-items: center; gap: 3px; white-space: nowrap; }
    .head { display: flex; align-items: center; gap: 6px; padding: 6px; border-block-end: 1px solid var(--ue-line); background: var(--ue-header); }
    .head .material-symbols-outlined { color: var(--ue-text-2); }
    .head .ue-input { font-weight: 600; }
    .type { color: var(--ue-text-3); white-space: nowrap; }
    .name-problem { padding: 4px 8px; background: #3a1d1b; }
    .rule-head { display: flex; align-items: center; gap: 6px; }
    .rule-head .sig { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .preset { width: auto; max-width: 9rem; flex: none; }
    .reach { display: grid; gap: 2px; margin: 0; padding: 0; list-style: none; }
    .reach li { display: grid; grid-template-columns: auto 1fr; gap: 1px 6px; align-items: baseline; padding: 3px 6px; border-block-end: 1px solid #1e1e1e; }
    .reach .to { font: 600 11px var(--ue-mono); color: var(--ue-text); }
    .reach .what { color: var(--ue-text-2); font-size: 11px; margin-inline-start: 5px; }
    .reach .why { grid-column: 1 / -1; margin: 0; padding-inline-start: 10px; color: var(--ue-text-3); font-size: 10.5px; }
    .reach .why.doubt { color: #ffb347; }
    .verdict { font: 700 9.5px var(--ue-mono); letter-spacing: 0.04em; padding: 1px 4px; border-radius: 2px; text-transform: uppercase; }
    .verdict.possible { background: #12384a; color: #7fd8ff; }
    .verdict.never { background: #2a2a2a; color: #9a9a9a; }
    .verdict.unknown { background: #45300f; color: #ffb347; }
    .zone-link {
      display: flex; align-items: center; gap: 5px; font: inherit; color: var(--ue-text); text-align: start; cursor: pointer;
      background: none; border: 0; border-block-end: 1px solid #1e1e1e; padding: 3px 6px 3px 16px;
      &:hover { background: var(--ue-hover); }
      .material-symbols-outlined { font-size: 15px; color: #8fa3b5; }
    }
  `,
})
export class DetailsPanel {
  protected readonly store = inject(EditorStore);
  /**
   * With a layout being edited and something it may place selected: what it is, and what the
   * layout keeps of it (null: nothing yet - it is where the scene's own layout has it).
   */
  protected readonly laid = computed(() => {
    const layout = this.store.layout();
    const sel = this.store.selection();
    if (!layout || !sel) return null;
    const book = sel.kind === 'zone' ? layout.zones : sel.kind === 'label' ? layout.labels : sel.kind === 'point' ? layout.points
      : sel.kind === 'widget' && this.store.scene()?.hud.some((w) => w.id === sel.id) ? layout.widgets : null;
    if (!book) return null;
    const kept = (book as Record<string, Record<string, unknown>>)[sel.id];
    return { layout, kind: sel.kind as 'zone' | 'label' | 'point' | 'widget', id: sel.id, kept: kept ? Object.keys(kept) : null };
  });
  protected pointNumber(name: string, key: 'x' | 'y' | 'scale', event: Event): void {
    const n = Number((event.target as HTMLInputElement).value);
    if (Number.isFinite(n) && (key !== 'scale' || n > 0)) this.store.updatePoint(name, { [key]: n });
  }
  protected readonly reach = inject(ReachService);
  /** Where the selected zone's cards can go, and what can come to it - by its rules, worked out as it is made. */
  protected readonly reachHere = computed(() => {
    const z = this.store.zone();
    const result = this.reach.result();
    if (!z || !result) return null;
    const order = { possible: 0, unknown: 1, never: 2 } as const;
    const sort = (list: ReachRoute[]) => [...list].sort((a, b) => order[a.verdict] - order[b.verdict]);
    return {
      sealed: result.sealed[z.id] ?? null,
      out: result.sealed[z.id] ? [] : sort(result.routes.filter((r) => r.from === z.id)),
      in: sort(result.routes.filter((r) => r.to === z.id && r.from !== z.id && r.verdict !== 'never')),
    };
  });
  protected verdictWord(r: ReachRoute): string {
    return r.verdict === 'unknown' ? "can't say" : r.verdict === 'possible' && !r.exact ? 'possible ?' : r.verdict;
  }
  protected reasonText(r: ReachRoute['reasons'][number]): string {
    const at = r.line ? ` - ${r.part === 'script' || !r.zone ? 'script' : `${r.zone} · ${r.part}`}, line ${r.line}` : '';
    return `${r.text}${at}`;
  }
  protected readonly acceptsPresets = ACCEPTS_PRESETS;
  protected readonly canTakePresets = CANTAKE_PRESETS;
  /** The deck the selected zone starts the game holding, if any. */
  protected readonly homeDeck = computed(() => {
    const z = this.store.zone();
    return z ? this.store.scene()?.decks.find((d) => d.startsIn === z.id)?.id ?? '' : '';
  });
  protected readonly sizeOf = deckSize;
  protected readonly seatIndex = computed(() => this.store.scene()?.seats.findIndex((x) => x.id === this.store.seat()?.id) ?? -1);
  protected readonly seatZones = computed(() => (this.store.scene()?.zones ?? []).filter((z) => z.owner === this.store.seat()?.id));
  /** Why the name being typed will not do. */
  protected readonly nameProblem = signal<string | null>(null);

  protected readonly ruleProblems = computed(() => {
    const z = this.store.zone();
    const compiled = this.store.compiled();
    if (!z || !compiled || compiled.ok) return { accepts: [], canTake: [] };
    const of = (part: 'accepts' | 'canTake') => compiled.problems.filter((p) => p.zone === z.id && p.part === part).map(describeProblem);
    return { accepts: of('accepts'), canTake: of('canTake') };
  });

  private value(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected zoneNumber(z: ZoneDoc, key: ZoneNumber, event: Event, min = -Infinity, max = Infinity): void {
    const n = Number(this.value(event));
    if (this.value(event) === '' || !Number.isFinite(n)) return;
    const clamped = Math.min(max, Math.max(min, key === 'repeat' ? Math.round(n) : n));
    this.store.updateZone(z.id, { [key]: clamped });
  }

  protected zoneText(z: ZoneDoc, key: 'label' | 'accepts' | 'canTake', event: Event): void {
    this.store.updateZone(z.id, { [key]: this.value(event) });
  }

  protected zoneChoice<K extends 'kind' | 'facing' | 'drag' | 'fan'>(z: ZoneDoc, key: K, event: Event): void {
    const value = this.value(event) as ZoneDoc[K];
    // A pile fans in units, a hand in degrees: a new kind starts from its own spacing.
    const spacing = key === 'kind' ? (({ step, maxSpread }) => ({ step, maxSpread }))(newZone(EMPTY_SCENE, value as ZoneDoc['kind'], 0, 0)) : {};
    this.store.updateZone(z.id, { [key]: value, ...spacing }, true);
  }

  protected rename(z: ZoneDoc, event: Event): void {
    const name = this.value(event);
    const scene = this.store.scene();
    const problem = scene ? problemWith(name, scene, z, 'A zone', this.store.project()?.pages) : null;
    this.nameProblem.set(problem ?? null);
    if (!problem) this.store.updateZone(z.id, { id: name });
  }

  /** Writes a ready-made rule into the zone's rule, as one undo step. */
  protected preset(z: ZoneDoc, part: 'accepts' | 'canTake', event: Event): void {
    const select = event.target as HTMLSelectElement;
    const chosen = (part === 'accepts' ? ACCEPTS_PRESETS : CANTAKE_PRESETS)[Number(select.value)];
    select.value = '';
    if (chosen) this.store.updateZone(z.id, { [part]: chosen.code }, true);
  }

  protected owner(z: ZoneDoc, event: Event): void {
    const owner = this.value(event);
    this.store.updateZone(z.id, owner ? { owner } : { owner, hidden: false }, true);
  }

  /** A name for `self`: applied once it will do, else the problem shown. */
  private named(self: object | null, name: string, apply: () => void, allowEmpty = false): void {
    const scene = this.store.scene();
    if (!scene || !self) return;
    const problem = allowEmpty && !name ? undefined : problemWith(name, scene, self, 'It', this.store.project()?.pages);
    this.nameProblem.set(problem ?? null);
    if (!problem) apply();
  }

  protected buttonName(id: string, event: Event): void {
    const name = this.value(event).trim();
    this.named(this.store.button(), name, () => this.store.updateButton(id, { name }));
  }

  protected seatName(id: string, event: Event): void {
    const name = this.value(event).trim();
    this.named(this.store.seat(), name, () => this.store.updateSeat(id, { id: name }));
  }

  protected buttonNumber(id: string, key: 'x' | 'y' | 'width' | 'height', event: Event): void {
    const n = Number(this.value(event));
    if (this.value(event) === '' || !Number.isFinite(n)) return;
    const min = key === 'width' ? 20 : key === 'height' ? 16 : -Infinity;
    this.store.updateButton(id, { [key]: Math.max(min, n) });
  }

  protected toHex(color: string): string {
    if (/^#[0-9a-f]{6}$/i.test(color)) return color;
    if (/^#[0-9a-f]{3}$/i.test(color)) return `#${[...color.slice(1)].map((c) => c + c).join('')}`;
    return '#7fae86';
  }
}
