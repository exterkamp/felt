import { Component, DestroyRef, type ElementRef, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { type Board, ChipMotion, ChipSet, type ChipStack, type Pieces, chipViewOf, createPieces, paintFelt, seeded } from '@exterkamp/felt';
import {
  CHIP_MOTION_DEFAULTS, CHIP_PHYSICS_DEFAULTS, CHIP_PRESETS, type ChipDenomDoc, type ChipMotionDoc, type ChipPhysicsDoc, type ChipsDoc,
  chipProblems, denomination, nextDenomination,
} from '../../project/chips';
import { boardIn } from '../shared/felt-board';
import { EditorStore } from './editor.store';

// The Chip Editor: the project's chips, on a table you can play on.
//
// On the left, the set - every denomination, its colours and its edge. In
// the middle a live table drawn by the engine with exactly these chips: a
// stack of each, a bank, a bet circle and a pot, and every chip draggable,
// flickable and tossable by hand. On the right how chips look (size,
// thickness, the angle they are seen at), how they move (flight, arc,
// stagger, the drop and the rock they land with) and the physics they knock
// and fall under. A change to the set rebuilds the table; everything else
// is felt on the next move.

/** The table's width in units; its height is the space's shape, so chips are as big as they can be. */
const W = 600;

interface Slider { key: string; label: string; min: number; max: number; step: number; unit?: string }

const LOOK: Slider[] = [
  { key: 'diameter', label: 'Size', min: 24, max: 80, step: 1, unit: 'units' },
  { key: 'thickness', label: 'Thickness', min: 0.04, max: 0.2, step: 0.005, unit: '× size' },
  { key: 'view', label: 'View Angle', min: 20, max: 90, step: 1, unit: '°' },
];
const MOTION: Slider[] = [
  { key: 'flight', label: 'Flight', min: 60, max: 1200, step: 10, unit: 'ms' },
  { key: 'arc', label: 'Arc', min: 0, max: 120, step: 1, unit: 'units' },
  { key: 'stagger', label: 'Stagger', min: 0, max: 300, step: 5, unit: 'ms' },
  { key: 'drop', label: 'Drop', min: 0, max: 40, step: 0.5, unit: 'units' },
  { key: 'wobble', label: 'Wobble', min: 0, max: 3, step: 0.05 },
];
const PHYSICS: Slider[] = [
  { key: 'gravity', label: 'Gravity', min: 1000, max: 25000, step: 100, unit: 'u/s²' },
  { key: 'bounceFelt', label: 'Bounce: Felt', min: 0, max: 0.8, step: 0.01 },
  { key: 'bounceChip', label: 'Bounce: Chip', min: 0, max: 0.8, step: 0.01 },
  { key: 'frictionFelt', label: 'Friction: Felt', min: 0, max: 1.5, step: 0.01 },
  { key: 'frictionChip', label: 'Friction: Chip', min: 0.05, max: 1.5, step: 0.01 },
  { key: 'knock', label: 'Knock', min: 0, max: 2, step: 0.05 },
];

@Component({
  selector: 'app-chip-editor',
  template: `
    @if (chips(); as c) {
      <div class="frame">
        <div class="toolbar">
          <span class="material-symbols-outlined" aria-hidden="true">toll</span>
          <strong>Chips</strong>
          <span class="count">{{ c.denominations.length }} denominations</span>
          <span class="spacer"></span>
          <label class="visually-hidden" for="ce-preset">Start from a set</label>
          <select id="ce-preset" class="ue-select preset" (change)="usePreset($any($event.target).value); $any($event.target).value = ''">
            <option value="">Start from a set…</option>
            @for (p of presets; track p.id) { <option [value]="p.id">{{ p.name }}</option> }
          </select>
          <label class="sticky" for="ce-sticky" title="Thrown chips: sticky stacks gather them into a stack again where they land; normal ones leave each chip where it fell">
            Thrown stacks
            <select id="ce-sticky" class="ue-select" [value]="sticky() ? 'sticky' : 'normal'" (change)="setSticky($any($event.target).value === 'sticky')">
              <option value="normal">Normal: scatter</option>
              <option value="sticky">Sticky: gather</option>
            </select>
          </label>
          <button class="ue-btn" type="button" (click)="rebuild()" title="A fresh table: every chip back where it began">
            <span class="material-symbols-outlined" aria-hidden="true">restart_alt</span>Reset Table</button>
        </div>

        <aside class="set" aria-label="The chip set">
          <div class="rows" role="listbox" aria-label="Denominations">
            @for (d of c.denominations; track $index) {
              <button type="button" role="option" class="row" [class.on]="chosen() === $index" [attr.aria-selected]="chosen() === $index"
                (click)="chosen.set($index)">
                <span class="swatch" [style.background]="d.color" [style.border-color]="d.spot">
                  <span class="inlay" [style.background]="d.inlay" [style.color]="d.ink">{{ face(d) }}</span>
                </span>
                <span class="value">{{ d.value }}</span>
                @if (d.label) { <span class="hint">“{{ d.label }}”</span> }
              </button>
            }
          </div>
          <button class="ue-btn add" type="button" (click)="add()"><span class="material-symbols-outlined" aria-hidden="true">add</span>Denomination</button>
          @if (problems().length) {
            <ul class="problems">@for (p of problems(); track p) { <li>{{ p }}</li> }</ul>
          }
          @if (picked(); as d) {
            <details class="cat" open>
              <summary>This Chip</summary>
              <div class="props">
                <label for="ce-value">Worth</label>
                <input id="ce-value" class="ue-input" type="number" min="1" [value]="d.value" (change)="setDenom('value', +$any($event.target).value)" />
                <label for="ce-label">Printed</label>
                <input id="ce-label" class="ue-input" type="text" [value]="d.label" placeholder="the value" maxlength="6"
                  (change)="setDenom('label', $any($event.target).value)" />
                <label for="ce-color">Body</label>
                <input id="ce-color" class="ue-color" type="color" [value]="d.color" (input)="setDenom('color', $any($event.target).value, false)" (change)="setDenom('color', $any($event.target).value)" />
                <label for="ce-spot">Edge Spots</label>
                <input id="ce-spot" class="ue-color" type="color" [value]="d.spot" (input)="setDenom('spot', $any($event.target).value, false)" (change)="setDenom('spot', $any($event.target).value)" />
                <label for="ce-inlay">Middle</label>
                <input id="ce-inlay" class="ue-color" type="color" [value]="d.inlay" (input)="setDenom('inlay', $any($event.target).value, false)" (change)="setDenom('inlay', $any($event.target).value)" />
                <label for="ce-ink">Words</label>
                <input id="ce-ink" class="ue-color" type="color" [value]="d.ink" (input)="setDenom('ink', $any($event.target).value, false)" (change)="setDenom('ink', $any($event.target).value)" />
                <label for="ce-stripes">Spots</label>
                <div class="val">
                  <input id="ce-stripes" type="range" min="2" max="16" step="1" [value]="d.stripes"
                    (input)="setDenom('stripes', +$any($event.target).value, false)" (change)="setDenom('stripes', +$any($event.target).value)" />
                  <span class="readout">{{ d.stripes }}</span>
                </div>
              </div>
              <div class="actions">
                <button class="ue-btn" type="button" [disabled]="c.denominations.length < 2" (click)="remove()">
                  <span class="material-symbols-outlined" aria-hidden="true">delete</span>Remove</button>
              </div>
            </details>
          }
        </aside>

        <section class="table" aria-label="A table to try the chips on">
          <div class="stage" #stage></div>
          <div class="play" role="toolbar" aria-label="Try them">
            <button class="ue-btn" type="button" (click)="drop(1)" title="One chip from the bank into the bet">Drop</button>
            <button class="ue-btn" type="button" (click)="drop(10)" title="Ten at once, landing one after another">Drop Ten</button>
            <button class="ue-btn" type="button" (click)="toss()" title="A chip flipped off the thumb into the pot">Toss</button>
            <button class="ue-btn" type="button" (click)="collect()" title="The bet swept into the pot">Bet to Pot</button>
            <button class="ue-btn" type="button" (click)="payOut()" title="The pot paid back to the bank">Pay Out</button>
            <span class="sep"></span>
            <button class="ue-btn" type="button" (click)="knock(0.35)" title="A shove at the top of the tallest stack">Nudge</button>
            <button class="ue-btn" type="button" (click)="knock(1)" title="Knock the tallest stack over">Knock Over</button>
            <button class="ue-btn" type="button" (click)="squareUp()" title="Every chip back in its column">Square Up</button>
          </div>
          <p class="hint note">{{ note() }}</p>
        </section>

        <aside class="tuning" aria-label="How chips look and move">
          <details class="cat" open>
            <summary>Look</summary>
            <div class="props">
              @for (s of look; track s.key) {
                <label [for]="'ce-' + s.key">{{ s.label }}</label>
                <div class="val">
                  <input [id]="'ce-' + s.key" type="range" [min]="s.min" [max]="s.max" [step]="s.step" [value]="lookValue(c, s.key)"
                    (input)="setLook(s.key, +$any($event.target).value, false)" (change)="setLook(s.key, +$any($event.target).value)" />
                  <span class="readout">{{ lookValue(c, s.key) }}{{ s.unit === '°' ? '°' : '' }}</span>
                </div>
              }
            </div>
          </details>
          <details class="cat" open>
            <summary>Motion <button class="ue-link" type="button" (click)="defaults('motion'); $event.preventDefault()">Defaults</button></summary>
            <div class="props">
              @for (s of motion; track s.key) {
                <label [for]="'ce-' + s.key">{{ s.label }}</label>
                <div class="val">
                  <input [id]="'ce-' + s.key" type="range" [min]="s.min" [max]="s.max" [step]="s.step" [value]="$any(c.motion)[s.key]"
                    (input)="setMotion(s.key, +$any($event.target).value, false)" (change)="setMotion(s.key, +$any($event.target).value)" />
                  <span class="readout">{{ $any(c.motion)[s.key] }}</span>
                </div>
              }
            </div>
            <p class="hint tip">A chip flies to {{ c.motion.drop }} units over its place, is let fall onto the chip under it, and rocks.</p>
          </details>
          <details class="cat" open>
            <summary>Physics <button class="ue-link" type="button" (click)="defaults('physics'); $event.preventDefault()">Defaults</button></summary>
            <div class="props">
              @for (s of physics; track s.key) {
                <label [for]="'ce-' + s.key">{{ s.label }}</label>
                <div class="val">
                  <input [id]="'ce-' + s.key" type="range" [min]="s.min" [max]="s.max" [step]="s.step" [value]="$any(c.physics)[s.key]"
                    (input)="setPhysics(s.key, +$any($event.target).value, false)" (change)="setPhysics(s.key, +$any($event.target).value)" />
                  <span class="readout">{{ $any(c.physics)[s.key] }}</span>
                </div>
              }
            </div>
            <p class="hint tip">Drag a chip and the ones on it come too. Flick one hard and it is tossed. A stack comes apart past {{ slideAngle(c) }}° - friction's angle.</p>
          </details>
        </aside>
      </div>
    }
  `,
  styleUrl: './panels.scss',
  styles: `
    :host { display: block; height: 100%; min-height: 0; background: var(--ue-bg, #1a1a1a); }
    .frame { display: grid; grid-template-columns: 200px minmax(0, 1fr) 270px; grid-template-rows: auto minmax(0, 1fr); height: 100%; min-height: 0; }
    .toolbar { grid-column: 1 / -1; display: flex; align-items: center; gap: 6px; padding: 4px 8px; border-block-end: 1px solid var(--ue-line); background: var(--ue-header); }
    .toolbar .material-symbols-outlined { font-size: 18px; color: var(--ue-text-2); }
    .count { color: var(--ue-text-3); font-size: 11px; }
    .spacer { flex: 1; }
    .preset { width: auto; }
    .sticky { display: flex; align-items: center; gap: 4px; font-size: 11px; color: var(--ue-text-2); }
    .sticky select { width: auto; }
    .set, .tuning { overflow-y: auto; min-height: 0; background: var(--ue-panel); }
    .set { border-inline-end: 1px solid var(--ue-line); }
    .tuning { border-inline-start: 1px solid var(--ue-line); }
    .rows { display: flex; flex-direction: column; padding: 4px; gap: 2px; }
    .row {
      display: flex; align-items: center; gap: 8px; padding: 3px 6px; border: 0; border-radius: 3px; background: transparent; color: inherit;
      font: inherit; text-align: start; cursor: pointer;
      &:hover { background: rgb(255 255 255 / 0.06); }
      &.on { background: var(--ue-select, #1f4e8c); }
      &:focus-visible { outline: 1px solid var(--ue-accent); }
    }
    .swatch { width: 26px; height: 26px; border-radius: 50%; border: 3px dashed; display: grid; place-items: center; flex: none; box-sizing: border-box; }
    .inlay { width: 14px; height: 14px; border-radius: 50%; display: grid; place-items: center; font: 700 7px var(--ue-mono); }
    .value { font: 600 12px var(--ue-mono); min-width: 36px; }
    .add { margin: 2px 6px 6px; }
    .actions { display: flex; gap: 4px; padding: 4px 8px 8px; }
    .val { display: flex; align-items: center; gap: 6px; }
    .val input[type=range] { flex: 1; min-width: 0; }
    .readout { font: 11px var(--ue-mono); color: var(--ue-text-2); min-width: 42px; text-align: end; }
    .ue-color { width: 44px; height: 20px; padding: 0; border: 1px solid var(--ue-line); background: none; }
    .table { display: grid; grid-template-rows: minmax(0, 1fr) auto auto; min-height: 0; min-width: 0; }
    .stage { min-height: 0; display: grid; place-items: center; padding: 8px; overflow: hidden; }
    .play { display: flex; flex-wrap: wrap; gap: 4px; padding: 6px 8px; border-block-start: 1px solid var(--ue-line); background: var(--ue-header); }
    .sep { width: 10px; }
    .note { margin: 0; padding: 4px 10px 8px; min-height: 16px; }
    .problems { margin: 0 6px 6px; padding: 4px 8px 6px 22px; background: #3a1d1b; color: #ffb4a9; }
    .tip { margin: 2px 8px 6px; }
    summary .ue-link { margin-inline-start: 8px; font-size: 11px; background: none; border: 0; color: var(--ue-accent); cursor: pointer; padding: 0; }
  `,
})
export class ChipEditor {
  readonly store = inject(EditorStore);
  private readonly destroyRef = inject(DestroyRef);
  private readonly stage = viewChild<ElementRef<HTMLElement>>('stage');

  readonly presets = CHIP_PRESETS;
  readonly look = LOOK;
  readonly motion = MOTION;
  readonly physics = PHYSICS;

  readonly chips = computed(() => this.store.project()?.chips ?? null);
  readonly chosen = signal(0);
  readonly picked = computed(() => this.chips()?.denominations[this.chosen()] ?? null);
  readonly problems = computed(() => { const c = this.chips(); return c ? chipProblems(c) : []; });
  readonly note = signal('Drag a chip, flick it, or throw a stack hard - or try the buttons below.');
  /** Whether the table's stacks are sticky: thrown chips gather again where they land. */
  readonly sticky = signal(false);

  /** What rebuilds the table: the set, and the size and thickness of a chip. */
  private readonly design = computed(() => {
    const c = this.chips();
    return c ? JSON.stringify([c.denominations, c.diameter, c.thickness]) : '';
  });

  private board?: Board;
  private pieces?: Pieces;
  private rack: ChipStack[] = [];
  private bank?: ChipStack;
  private bet?: ChipStack;
  private pot?: ChipStack;
  private readonly random = seeded(11);

  constructor() {
    afterNextRender(() => this.rebuild());
    // The set changed: a fresh table with the new chips.
    effect(() => {
      this.design();
      untracked(() => { if (this.board) this.rebuild(); });
    });
    // Look, motion and physics: felt at once, on the table as it is.
    effect(() => {
      const c = this.chips();
      if (c) untracked(() => this.apply(c));
    });
  }

  // --- the table ---------------------------------------------------------------------

  /** A fresh table: a stack of every denomination, a bank of some of each, an empty bet and pot. */
  rebuild(): void {
    const host = this.stage()?.nativeElement;
    const c = untracked(() => this.chips());
    if (!host || !c || chipProblems(c).length) return;
    this.board?.destroy();
    host.replaceChildren();
    const box = host.getBoundingClientRect();
    const H = Math.round(Math.min(1000, Math.max(440, W * ((box.height - 16) / Math.max(1, box.width - 16)))));
    const low = H - 110;
    const BANK = { x: 110, y: low }, BET = { x: 300, y: low }, POT = { x: 490, y: low };
    const board = boardIn(host, { width: W, height: H, backgroundColor: '#13463a' }, this.destroyRef);
    this.board = board;
    const set = new ChipSet(c.denominations.map(denomination));
    const pieces = createPieces(board, { set, diameter: c.diameter, thickness: c.thickness });
    this.pieces = pieces;
    for (const [at, name] of [[BANK, 'BANK'], [BET, 'BET'], [POT, 'POT']] as const) {
      paintFelt(board, { shape: 'ellipse', width: name === 'POT' ? 120 : 96, stroke: 1.5, ...(name === 'POT' ? { dash: [5, 4] } : {}) },
        { ...at, color: name === 'POT' ? 'rgba(255, 209, 102, 0.45)' : 'rgba(207, 234, 208, 0.3)' });
      paintFelt(board, { text: name, size: 11, spacing: 0.3 }, { x: at.x, y: at.y + 72, color: 'rgba(207, 234, 208, 0.5)' });
    }
    // The rack: a stack of each, tallest for the smallest, as a float holds them.
    const values = [...c.denominations].sort((a, b) => a.value - b.value);
    const gap = Math.min(130, (W - 100) / Math.max(1, values.length - 1));
    const left = (W - gap * (values.length - 1)) / 2;
    this.rack = values.map((d, i) => pieces.stack({
      id: `rack-${i}`, x: values.length === 1 ? W / 2 : left + i * gap, y: Math.min(H * 0.38, 230), messy: 0.35,
      chips: Array(Math.max(5, 18 - i * 2)).fill(d.value),
    }));
    this.bank = pieces.stack({ id: 'bank', x: BANK.x, y: BANK.y, messy: 0.5,
      chips: values.slice(0, 4).flatMap((d) => Array(6).fill(d.value)) });
    this.bet = pieces.stack({ id: 'bet', x: BET.x, y: BET.y });
    this.pot = pieces.stack({ id: 'pot', x: POT.x, y: POT.y, messy: 1 });
    pieces.draggable({ toss: true });
    for (const s of pieces.stacks) s.sticky = this.sticky();
    this.apply(c);
    (window as unknown as { __chipEditor?: unknown }).__chipEditor = { board, pieces, rack: this.rack, bank: this.bank, bet: this.bet, pot: this.pot, motion: () => ChipMotion.of(board) };
  }

  /** The look, motion and physics, on the live table. */
  private apply(c: ChipsDoc): void {
    const board = this.board;
    const pieces = this.pieces;
    if (!board || !pieces) return;
    chipViewOf(board).elevation = c.view;
    pieces.landing.drop = c.motion.drop;
    pieces.landing.wobble = c.motion.wobble;
    const world = ChipMotion.of(board).world;
    world.gravity = c.physics.gravity;
    world.bounceTable = c.physics.bounceFelt;
    world.bounceChip = c.physics.bounceChip;
    world.frictionTable = c.physics.frictionFelt;
    world.frictionChip = c.physics.frictionChip;
    board.touch();
  }

  private moveOptions(): { duration: number; arc: number; stagger: number } {
    const m = this.chips()!.motion;
    return { duration: m.flight, arc: m.arc, stagger: m.stagger };
  }

  async drop(n: number): Promise<void> {
    if (!this.pieces || !this.bank || !this.bet) return;
    if (this.bank.empty) { this.note.set('The bank is empty: Pay Out, or Reset Table.'); return; }
    const chips = this.bank.chips.slice(-n).reverse();
    this.note.set(`${chips.length} into the bet.`);
    await this.pieces.move(chips, this.bet, this.moveOptions());
    this.note.set(`The bet holds ${this.bet.value} in ${this.bet.count} chips.`);
  }

  toss(): void {
    if (!this.pieces || !this.bank || !this.pot || this.bank.empty) return;
    void this.pieces.toss(this.bank.chips.at(-1)!, this.pot).then(() => this.note.set(`The pot holds ${this.pot!.value}.`));
  }

  collect(): void {
    if (!this.pieces || !this.bet || !this.pot || this.bet.empty) return;
    void this.pieces.move(this.bet, this.pot, this.moveOptions()).then(() => this.note.set(`The pot holds ${this.pot!.value}.`));
  }

  payOut(): void {
    if (!this.pieces || !this.pot || !this.bank || this.pot.empty) return;
    void this.pieces.move(this.pot, this.bank, this.moveOptions()).then(() => this.note.set(`The bank holds ${this.bank!.value}.`));
  }

  knock(force: number): void {
    if (!this.pieces) return;
    const stack = [...this.rack].filter((s) => !s.empty).sort((a, b) => b.count - a.count)[0];
    if (!stack) return;
    const angle = (this.random() - 0.5) * 1.6 + Math.PI / 2;
    const strength = force * (this.chips()?.physics.knock ?? 1);
    this.note.set(force < 0.5 ? 'A nudge.' : 'Over it goes.');
    void this.pieces.knock(stack, { x: stack.x + Math.cos(angle) * 100, y: stack.y + Math.sin(angle) * 100 }, strength)
      .then(() => this.note.set(force < 0.5 ? 'It rocked, and stood - or not.' : 'Where they fell. Square Up stacks them again.'));
  }

  squareUp(): void {
    for (const s of this.pieces?.stacks ?? []) s.squareUp(320);
    this.note.set('Squared up.');
  }

  setSticky(on: boolean): void {
    this.sticky.set(on);
    for (const s of this.pieces?.stacks ?? []) s.sticky = on;
    this.note.set(on ? 'Sticky: a thrown stack comes back together where it lands.' : 'Normal: a thrown stack scatters, each chip where it fell.');
  }

  // --- the set -----------------------------------------------------------------------

  face(d: ChipDenomDoc): string {
    return d.label || (d.value >= 1000 ? `${d.value / 1000}K` : String(d.value));
  }

  setDenom<K extends keyof ChipDenomDoc>(key: K, value: ChipDenomDoc[K], commit = true): void {
    const i = this.chosen();
    this.store.editChips((c) => { const d = c.denominations[i]; if (d) d[key] = value; }, commit);
  }

  add(): void {
    this.store.editChips((c) => { c.denominations.push(nextDenomination(c.denominations)); });
    this.chosen.set((this.chips()?.denominations.length ?? 1) - 1);
  }

  remove(): void {
    const i = this.chosen();
    this.store.editChips((c) => { if (c.denominations.length > 1) c.denominations.splice(i, 1); });
    this.chosen.set(Math.max(0, i - 1));
  }

  usePreset(id: string): void {
    const preset = CHIP_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    this.store.editChips((c) => { c.denominations = preset.make(); });
    this.chosen.set(0);
  }

  // --- look, motion, physics -----------------------------------------------------------

  lookValue(c: ChipsDoc, key: string): number {
    return key === 'diameter' ? c.diameter : key === 'thickness' ? c.thickness : c.view;
  }

  setLook(key: string, value: number, commit = true): void {
    this.store.editChips((c) => {
      if (key === 'diameter') c.diameter = value;
      else if (key === 'thickness') c.thickness = value;
      else c.view = value;
    }, commit);
  }

  setMotion(key: string, value: number, commit = true): void {
    this.store.editChips((c) => { (c.motion as unknown as Record<string, number>)[key] = value; }, commit);
  }

  setPhysics(key: string, value: number, commit = true): void {
    this.store.editChips((c) => { (c.physics as unknown as Record<string, number>)[key] = value; }, commit);
  }

  defaults(part: 'motion' | 'physics'): void {
    this.store.editChips((c) => {
      if (part === 'motion') c.motion = { ...CHIP_MOTION_DEFAULTS } as ChipMotionDoc;
      else c.physics = { ...CHIP_PHYSICS_DEFAULTS } as ChipPhysicsDoc;
    });
  }

  slideAngle(c: ChipsDoc): number {
    return Math.round((Math.atan(c.physics.frictionChip) * 180) / Math.PI);
  }
}
