import { Component, computed, inject, output } from '@angular/core';
import type { ZoneDoc } from '../../project/project';
import { STEP_UNTIL, type SpotDoc, type StepDoc, type StepUntil, type TutorialDoc, parseCards, tutorialProblems } from '../../project/tutorial';
import { EditorStore } from './editor.store';

/**
 * Tutorials: the scene's, each a deal and a list of steps. On the left the
 * tutorials and the steps of the one picked; on the right what is picked - a
 * tutorial's deal, or a step: what it says, what it lights, what it waits
 * for, and the script it runs as it begins.
 */
@Component({
  selector: 'app-tutorial-panel',
  template: `
    @if (store.scene(); as scene) {
      <div class="frame">
        <nav class="list" aria-label="Tutorials">
          <div class="group"><span>Tutorials of {{ scene.name }}</span>
            <button class="ue-btn flat icon" type="button" (click)="store.addTutorial()" aria-label="Add a tutorial" title="Add a tutorial">
              <span class="material-symbols-outlined" aria-hidden="true">add</span></button>
          </div>
          @for (t of scene.tutorials; track t.id) {
            <div class="row" role="button" tabindex="0" [class.sel]="tutorial()?.id === t.id && !step()" (click)="store.selectTutorial(t.id)" (keydown.enter)="store.selectTutorial(t.id)">
              <span class="material-symbols-outlined" aria-hidden="true">school</span>
              <span class="name">{{ t.title || t.name }}</span>
              <span class="val">{{ t.steps.length }} step{{ t.steps.length === 1 ? '' : 's' }}</span>
            </div>
            @if (tutorial()?.id === t.id) {
              @for (s of t.steps; track s.id; let i = $index) {
                <div class="row step" role="button" tabindex="0" [class.sel]="step()?.id === s.id" (click)="store.selectTutorial(t.id, s.id)" (keydown.enter)="store.selectTutorial(t.id, s.id)">
                  <span class="num">{{ i + 1 }}</span>
                  <span class="name plain">{{ s.title || firstWords(s.text) || '(nothing said)' }}</span>
                  <span class="material-symbols-outlined until" aria-hidden="true" [title]="'Goes on when ' + untilWords[s.until]">{{ untilIcon[s.until] }}</span>
                </div>
              }
              <button class="ue-btn flat add-step" type="button" (click)="store.addStep(t.id, step()?.id)">
                <span class="material-symbols-outlined" aria-hidden="true">add</span>Step</button>
            }
          } @empty {
            <p class="hint">None yet. A tutorial shows the rules a step at a time - each one lighting what it is about - on a deal you choose.</p>
          }
        </nav>

        <section class="props-pane" aria-label="Properties">
          @if (tutorial(); as t) {
            @if (step(); as s) {
              <div class="head">
                <span class="title">Step {{ stepIndex() + 1 }} of {{ t.steps.length }}</span>
                <span class="spacer"></span>
                <button class="ue-btn flat icon" type="button" [disabled]="stepIndex() === 0" (click)="store.moveStep(t.id, s.id, -1)" aria-label="Move the step up" title="Earlier">
                  <span class="material-symbols-outlined" aria-hidden="true">arrow_upward</span></button>
                <button class="ue-btn flat icon" type="button" [disabled]="stepIndex() === t.steps.length - 1" (click)="store.moveStep(t.id, s.id, 1)" aria-label="Move the step down" title="Later">
                  <span class="material-symbols-outlined" aria-hidden="true">arrow_downward</span></button>
                <button class="ue-btn flat icon" type="button" (click)="store.removeStep(t.id, s.id)" aria-label="Delete the step" title="Delete the step">
                  <span class="material-symbols-outlined" aria-hidden="true">delete</span></button>
              </div>
              <details class="cat" open><summary>Says</summary>
                <div class="props">
                  <label for="st-title">Heading</label>
                  <div class="val"><input id="st-title" class="ue-input" [value]="s.title" (input)="set(t, s, { title: text($event) })" (change)="store.commit()" autocomplete="off" /></div>
                  <label for="st-text">Words</label>
                  <div class="val"><textarea id="st-text" class="ue-input" rows="4" [value]="s.text" (input)="set(t, s, { text: text($event) })" (change)="store.commit()"></textarea></div>
                  <label for="st-hint">What to do</label>
                  <div class="val"><input id="st-hint" class="ue-input" [value]="s.hint" (input)="set(t, s, { hint: text($event) })" (change)="store.commit()" placeholder="Drag the 7♥ onto the 8♠" autocomplete="off" /></div>
                </div>
              </details>
              <details class="cat" open><summary>Lights <span class="count">{{ s.spots.length || 'nothing: all dark' }}</span></summary>
                <div class="props">
                  @for (sp of s.spots; track $index; let i = $index) {
                    <span class="lbl">{{ sp.zone ? 'Zone' : sp.button ? 'Button' : 'Card' }}</span>
                    <div class="val">
                      @if (sp.zone) {
                        <select class="ue-select" [attr.aria-label]="'Lit zone ' + (i + 1)" (change)="setSpot(t, s, i, { zone: text($event), index: -1 })">
                          @for (z of scene.zones; track z.id) { <option [value]="z.id" [selected]="z.id === sp.zone">{{ z.id }}</option> }
                        </select>
                        @if (repeatOf(scene.zones, sp.zone) > 1) {
                          <select class="ue-select narrow" [attr.aria-label]="'Which copy of ' + sp.zone" (change)="setSpot(t, s, i, { index: +text($event) })">
                            <option value="-1" [selected]="sp.index < 0">every</option>
                            @for (n of copies(scene.zones, sp.zone); track n) { <option [value]="n" [selected]="n === sp.index">{{ n + 1 }}</option> }
                          </select>
                        }
                      }
                      @if (sp.button) {
                        <select class="ue-select" [attr.aria-label]="'Lit button ' + (i + 1)" (change)="setSpot(t, s, i, { button: text($event) })">
                          @for (b of scene.buttons; track b.id) { <option [value]="b.name" [selected]="b.name === sp.button">{{ b.name }}</option> }
                        </select>
                      }
                      @if (!sp.zone && !sp.button) {
                        <input class="ue-input mono" [attr.aria-label]="'Lit card ' + (i + 1)" [value]="sp.card" (input)="setSpot(t, s, i, { card: text($event) })" (change)="store.commit()" placeholder="K♠" spellcheck="false" />
                      }
                      <button class="ue-btn flat icon" type="button" (click)="removeSpot(t, s, i)" [attr.aria-label]="'Light it no more'"><span class="material-symbols-outlined" aria-hidden="true">close</span></button>
                    </div>
                  }
                  <div class="wide buttons">
                    <button class="ue-btn" type="button" [disabled]="!scene.zones.length" (click)="addSpot(t, s, { zone: scene.zones[0].id, index: -1, card: '', button: '' })">
                      <span class="material-symbols-outlined" aria-hidden="true">add</span>Zone</button>
                    <button class="ue-btn" type="button" (click)="addSpot(t, s, { zone: '', index: -1, card: 'A♠', button: '' })">
                      <span class="material-symbols-outlined" aria-hidden="true">add</span>Card</button>
                    @if (scene.buttons.length) {
                      <button class="ue-btn" type="button" (click)="addSpot(t, s, { zone: '', index: -1, card: '', button: scene.buttons[0].name })">
                        <span class="material-symbols-outlined" aria-hidden="true">add</span>Button</button>
                    }
                    <span class="spacer"></span>
                    <select class="ue-select narrow" aria-label="The holes' shape" (change)="set(t, s, { shape: $any(text($event)) }, true)">
                      <option value="circle" [selected]="s.shape === 'circle'">Circles</option>
                      <option value="rect" [selected]="s.shape === 'rect'">Boxes</option>
                    </select>
                  </div>
                </div>
              </details>
              <details class="cat" open><summary>Goes on when</summary>
                <div class="props">
                  <label for="st-until">When</label>
                  <div class="val">
                    <select id="st-until" class="ue-select" (change)="set(t, s, { until: $any(text($event)) }, true)">
                      @for (u of untils; track u) { <option [value]="u" [selected]="u === s.until">{{ untilWords[u] }}</option> }
                    </select>
                  </div>
                  @switch (s.until) {
                    @case ('move') {
                      <label for="st-from">From</label>
                      <div class="val">
                        <select id="st-from" class="ue-select" (change)="set(t, s, { from: text($event), fromIndex: -1 }, true)">
                          <option value="" [selected]="!s.from">anywhere</option>
                          @for (z of scene.zones; track z.id) { <option [value]="z.id" [selected]="z.id === s.from">{{ z.id }}</option> }
                        </select>
                        @if (repeatOf(scene.zones, s.from) > 1) {
                          <select class="ue-select narrow" aria-label="Which copy it is from" (change)="set(t, s, { fromIndex: +text($event) }, true)">
                            <option value="-1" [selected]="s.fromIndex < 0">any</option>
                            @for (n of copies(scene.zones, s.from); track n) { <option [value]="n" [selected]="n === s.fromIndex">{{ n + 1 }}</option> }
                          </select>
                        }
                      </div>
                      <label for="st-to">To</label>
                      <div class="val">
                        <select id="st-to" class="ue-select" (change)="set(t, s, { to: text($event), toIndex: -1 }, true)">
                          <option value="" [selected]="!s.to" disabled>a zone…</option>
                          @for (z of scene.zones; track z.id) { <option [value]="z.id" [selected]="z.id === s.to">{{ z.id }}</option> }
                        </select>
                        @if (repeatOf(scene.zones, s.to) > 1) {
                          <select class="ue-select narrow" aria-label="Which copy it goes to" (change)="set(t, s, { toIndex: +text($event) }, true)">
                            <option value="-1" [selected]="s.toIndex < 0">any</option>
                            @for (n of copies(scene.zones, s.to); track n) { <option [value]="n" [selected]="n === s.toIndex">{{ n + 1 }}</option> }
                          </select>
                        }
                      </div>
                      <label for="st-card">Carrying</label>
                      <div class="val"><input id="st-card" class="ue-input mono" [value]="s.card" (input)="set(t, s, { card: text($event) })" (change)="store.commit()" placeholder="any card - or 7♥" spellcheck="false" /></div>
                      <p class="wide hint">Only that move can be made: every other card stays put, and every other zone turns it away.</p>
                    }
                    @case ('tap') {
                      <label for="st-tap">On</label>
                      <div class="val">
                        <select id="st-tap" class="ue-select" (change)="set(t, s, { to: text($event), toIndex: -1 }, true)">
                          <option value="" [selected]="!s.to">anything</option>
                          @for (z of scene.zones; track z.id) { <option [value]="z.id" [selected]="z.id === s.to">{{ z.id }}</option> }
                        </select>
                      </div>
                    }
                    @case ('press') {
                      <label for="st-press">Button</label>
                      <div class="val">
                        <select id="st-press" class="ue-select" (change)="set(t, s, { to: text($event) }, true)">
                          <option value="" [selected]="!s.to">any</option>
                          @for (b of scene.buttons; track b.id) { <option [value]="b.name" [selected]="b.name === s.to">{{ b.name }}</option> }
                        </select>
                      </div>
                    }
                    @case ('wait') {
                      <label for="st-ms">After</label>
                      <div class="val"><input id="st-ms" class="ue-input" type="number" min="0" step="100" [value]="s.ms" (input)="set(t, s, { ms: num($event, 1000) })" (change)="store.commit()" /> ms</div>
                    }
                    @case ('turn') {
                      <p class="wide hint">The computers play now - and only in a step like this one: through every other, a computer whose turn it is waits.</p>
                    }
                    @case ('next') {}
                    @default never;
                  }
                </div>
              </details>
              <details class="cat" [open]="!!s.script.trim()"><summary>Script <span class="count">{{ s.script.trim() ? 'runs as it begins' : 'none' }}</span></summary>
                <div class="props">
                  <div class="wide rule">
                    <span class="sig">async function () - awaited as the step begins: <b>move</b>, <b>flip</b>, <b>wait</b>, <b>nextTurn</b>, the scene's helpers</span>
                    <textarea class="ue-input mono" rows="6" aria-label="The step's script" [value]="s.script" (input)="set(t, s, { script: text($event) })" (change)="store.commit()" spellcheck="false"
                      placeholder="await move(westHand.top, discard);&#10;nextTurn();"></textarea>
                  </div>
                </div>
              </details>
            } @else {
              <div class="head">
                <label for="tu-name" class="visually-hidden">Name</label>
                <input id="tu-name" class="ue-input mono" [value]="t.name" (input)="setT(t, { name: text($event) })" (change)="store.commit()" spellcheck="false" autocomplete="off" />
                <button class="ue-btn play" type="button" (click)="play.emit(t.id)" [disabled]="!t.steps.length" title="Play it from the start">
                  <span class="material-symbols-outlined" aria-hidden="true">play_arrow</span>Play</button>
                <button class="ue-btn flat icon" type="button" (click)="store.removeTutorial(t.id)" aria-label="Delete the tutorial" title="Delete the tutorial">
                  <span class="material-symbols-outlined" aria-hidden="true">delete</span></button>
              </div>
              <details class="cat" open><summary>Tutorial</summary>
                <div class="props">
                  <label for="tu-title">Title</label>
                  <div class="val"><input id="tu-title" class="ue-input" [value]="t.title" (input)="setT(t, { title: text($event) })" (change)="store.commit()" autocomplete="off" /></div>
                  <p class="wide hint">A page's button starts it: its action, Start a tutorial.</p>
                </div>
              </details>
              <details class="cat" open><summary>Deal <span class="count">seed {{ t.seed }}{{ t.arrange.length ? ', ' + t.arrange.length + ' arranged' : '' }}</span></summary>
                <div class="props">
                  <label for="tu-seed">Seed</label>
                  <div class="val">
                    <input id="tu-seed" class="ue-input" type="number" step="1" [value]="t.seed" (input)="setT(t, { seed: num($event, 1) })" (change)="store.commit()" />
                    <button class="ue-btn flat icon" type="button" (click)="setT(t, { seed: reroll() }, true)" aria-label="Another seed" title="Another seed"><span class="material-symbols-outlined" aria-hidden="true">casino</span></button>
                  </div>
                  <p class="wide hint">The deal is the scene's own - its setup() - from this seed, the same every time; then each zone below is given its cards, bottom first, each swapped in from wherever it was. A + after a card turns it up, a - down.</p>
                  @for (a of t.arrange; track $index; let i = $index) {
                    <span class="lbl">
                      <select class="ue-select" [attr.aria-label]="'Arranged zone ' + (i + 1)" (change)="setArrange(t, i, { zone: text($event), index: 0 }, true)">
                        @for (z of scene.zones; track z.id) { <option [value]="z.id" [selected]="z.id === a.zone">{{ z.id }}</option> }
                      </select>
                      @if (repeatOf(scene.zones, a.zone) > 1) {
                        <select class="ue-select narrow" [attr.aria-label]="'Which copy of ' + a.zone" (change)="setArrange(t, i, { index: +text($event) }, true)">
                          @for (n of copies(scene.zones, a.zone); track n) { <option [value]="n" [selected]="n === a.index">{{ n + 1 }}</option> }
                        </select>
                      }
                    </span>
                    <div class="val">
                      <input class="ue-input mono" [attr.aria-label]="'Cards of ' + a.zone" [value]="a.cards" (input)="setArrange(t, i, { cards: text($event) })" (change)="store.commit()" placeholder="3♣- K♠- 7♥" spellcheck="false" />
                      <button class="ue-btn flat icon" type="button" (click)="removeArrange(t, i)" aria-label="Arrange it no more"><span class="material-symbols-outlined" aria-hidden="true">close</span></button>
                    </div>
                    @for (p of parseCards(a.cards).problems; track $index) { <p class="wide error">{{ p }}</p> }
                  }
                  <div class="wide buttons">
                    <button class="ue-btn" type="button" [disabled]="!scene.zones.length" (click)="addArrange(t, scene.zones[0].id)">
                      <span class="material-symbols-outlined" aria-hidden="true">add</span>Zone</button>
                    <button class="ue-btn" type="button" [disabled]="!store.playing()" (click)="capture.emit(t.id)"
                      title="Every zone's cards, as they are in the game being played: dealt like that, as the tutorial begins">
                      <span class="material-symbols-outlined" aria-hidden="true">photo_camera</span>Use the table in play</button>
                  </div>
                </div>
              </details>
              @if (problems().length) {
                <details class="cat" open><summary>Problems <span class="count">{{ problems().length }}</span></summary>
                  @for (p of problems(); track $index) { <p class="error pad">{{ p }}</p> }
                </details>
              }
            }
          } @else {
            <p class="empty">Pick a tutorial, or add one.</p>
          }
        </section>
      </div>
    }
  `,
  styleUrl: './panels.scss',
  styles: `
    :host { display: block; height: 100%; min-height: 0; background: var(--ue-bg, #1a1a1a); }
    .frame { display: grid; grid-template-columns: 260px minmax(0, 1fr); height: 100%; min-height: 0; }
    .list { overflow-y: auto; border-inline-end: 1px solid var(--ue-line); background: var(--ue-panel); }
    .props-pane { overflow-y: auto; background: var(--ue-panel); max-width: 720px; }
    .group { display: flex; align-items: center; justify-content: space-between; padding: 6px 6px 2px 8px; font-size: 10.5px; color: var(--ue-text-3); text-transform: uppercase; letter-spacing: 0.06em; }
    .row { display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 8px; cursor: default; }
    .row:hover { background: var(--ue-hover); }
    .row.sel { background: var(--ue-select); color: #fff; }
    .row:focus-visible { outline: 1px solid var(--ue-accent); outline-offset: -1px; }
    .row .material-symbols-outlined { font-size: 16px; color: var(--ue-text-2); }
    .row .name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
    .row .val { color: var(--ue-text-3); font-size: 11px; }
    .row.step { padding-inline-start: 22px; height: 24px; }
    .row.step .num { width: 16px; color: var(--ue-text-3); font-size: 11px; font-variant-numeric: tabular-nums; text-align: end; }
    .add-step { margin: 2px 0 6px 22px; }
    .head { display: flex; align-items: center; gap: 4px; padding: 6px; border-block-end: 1px solid var(--ue-line); }
    .head .ue-input { flex: 1; }
    .head .title { font-weight: 600; }
    .spacer { flex: 1; }
    .lbl { gap: 3px; padding-inline-start: 8px !important; }
    .lbl .ue-select { min-width: 0; flex: 1; }
    .narrow { flex: none !important; width: 64px; }
    .val > .ue-input, .val > .ue-select, .val > textarea { flex: 1; min-width: 0; }
    .buttons { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
    .pad { padding: 4px 10px; }
  `,
})
export class TutorialPanel {
  protected readonly store = inject(EditorStore);
  /** Play this tutorial, from its deal. */
  readonly play = output<string>();
  /** Take the table in play as this tutorial's deal. */
  readonly capture = output<string>();

  protected readonly untils = Object.keys(STEP_UNTIL) as StepUntil[];
  protected readonly untilWords = STEP_UNTIL;
  protected readonly untilIcon: Record<StepUntil, string> = { next: 'arrow_forward', move: 'pan_tool', tap: 'touch_app', press: 'smart_button', turn: 'smart_toy', wait: 'timer' };
  protected readonly parseCards = parseCards;

  protected readonly tutorial = computed<TutorialDoc | null>(() => this.store.scene()?.tutorials.find((t) => t.id === this.store.tutorial())
    ?? this.store.scene()?.tutorials[0] ?? null);
  protected readonly step = computed<StepDoc | null>(() => this.tutorial()?.steps.find((s) => s.id === this.store.step()) ?? null);
  protected readonly stepIndex = computed(() => this.tutorial()?.steps.findIndex((s) => s.id === this.store.step()) ?? -1);
  protected readonly problems = computed(() => {
    const scene = this.store.scene();
    const t = this.tutorial();
    if (!scene || !t) return [];
    return tutorialProblems({ ...scene, tutorials: [t] }).map((p) => p.replace(/^The scene "[^"]*", its tutorial "[^"]*"(, )?/, '').replace(/^: /, ''));
  });

  protected text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }
  protected num(event: Event, fallback: number): number {
    const v = Number((event.target as HTMLInputElement).value);
    return Number.isFinite(v) ? Math.floor(v) : fallback;
  }
  protected firstWords(text: string): string {
    return text.length > 32 ? `${text.slice(0, 30)}…` : text;
  }
  protected reroll(): number {
    return Math.floor(Math.random() * 1e6);
  }
  protected repeatOf(zones: readonly ZoneDoc[], id: string): number {
    return zones.find((z) => z.id === id)?.repeat ?? 1;
  }
  protected copies(zones: readonly ZoneDoc[], id: string): number[] {
    return Array.from({ length: this.repeatOf(zones, id) }, (_, i) => i);
  }

  protected setT(t: TutorialDoc, patch: Partial<TutorialDoc>, commit = false): void {
    this.store.updateTutorial(t.id, patch, commit);
  }
  protected set(t: TutorialDoc, s: StepDoc, patch: Partial<StepDoc>, commit = false): void {
    this.store.updateStep(t.id, s.id, patch, commit);
  }
  protected setSpot(t: TutorialDoc, s: StepDoc, i: number, patch: Partial<SpotDoc>): void {
    this.set(t, s, { spots: s.spots.map((x, j) => (j === i ? { ...x, ...patch } : x)) }, patch.card === undefined);
  }
  protected addSpot(t: TutorialDoc, s: StepDoc, spot: SpotDoc): void {
    this.set(t, s, { spots: [...s.spots, spot] }, true);
  }
  protected removeSpot(t: TutorialDoc, s: StepDoc, i: number): void {
    this.set(t, s, { spots: s.spots.filter((_, j) => j !== i) }, true);
  }
  protected setArrange(t: TutorialDoc, i: number, patch: Partial<TutorialDoc['arrange'][number]>, commit = false): void {
    this.setT(t, { arrange: t.arrange.map((x, j) => (j === i ? { ...x, ...patch } : x)) }, commit);
  }
  protected addArrange(t: TutorialDoc, zone: string): void {
    this.setT(t, { arrange: [...t.arrange, { zone, index: 0, cards: '' }] }, true);
  }
  protected removeArrange(t: TutorialDoc, i: number): void {
    this.setT(t, { arrange: t.arrange.filter((_, j) => j !== i) }, true);
  }
}
