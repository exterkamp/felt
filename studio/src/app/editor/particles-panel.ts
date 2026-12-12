import { Component, DestroyRef, type ElementRef, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { type Board, PARTICLE_SHAPES, type ParticleShape, burstLength, particlesOf, seedParticles } from '@exterkamp/felt';
import { PARTICLE_PRESETS, type ParticleDoc } from '../../project/particles';
import { styleUsers } from '../../project/ui-theme';
import { boardIn } from '../shared/felt-board';
import { EditorStore } from './editor.store';
import { ColorField } from './ui-design-panel';

const SHAPE_ICON: Record<ParticleShape, string> = {
  dot: 'circle', spark: 'flare', star: 'star', square: 'square', ring: 'radio_button_unchecked', confetti: 'crop_7_5', heart: 'favorite', diamond: 'diamond',
};

type Pair = 'life' | 'speed' | 'size' | 'spin' | 'alpha';
type Single = 'count' | 'spawn' | 'angle' | 'spread' | 'gravity' | 'drag' | 'additive' | 'radius' | 'flutter';

/**
 * Particles: the project's particle effects - confetti, sparks, a puff of
 * dust - each edited with every number the engine's ParticleEffect has, and
 * played on a real felt board as it is edited: over and over, or wherever
 * the preview is clicked. Scripts let one out with burst(at, 'name').
 */
@Component({
  selector: 'app-particles-panel',
  imports: [ColorField],
  template: `
    @if (store.project(); as p) {
      <div class="frame">
        <nav class="list" aria-label="Particle effects">
          <label class="preset">
            <span class="visually-hidden">New effect from a preset</span>
            <select class="ue-select" (change)="store.addParticle($any($event.target).value); $any($event.target).value = ''">
              <option value="" selected disabled>+ New from a preset…</option>
              @for (x of presets; track x.name) { <option [value]="x.name">{{ x.name }}</option> }
            </select>
          </label>
          @for (fx of p.particles; track fx.id) {
            <div class="row" role="button" tabindex="0" [class.sel]="selected()?.id === fx.id" (click)="store.selectParticle(fx.id)" (keydown.enter)="store.selectParticle(fx.id)">
              <span class="material-symbols-outlined swatch" aria-hidden="true" [style.color]="fx.colors[0]">{{ icon[fx.shape] }}</span>
              <span class="name">{{ fx.name }}</span>
              <span class="count">{{ fx.count }}</span>
            </div>
          } @empty {
            <p class="hint">No effects yet: start one from a preset.</p>
          }
        </nav>

        <section class="stage-wrap" aria-label="Preview">
          <div class="bar">
            <button class="ue-btn" type="button" (click)="playNow()" [disabled]="!selected()"><span class="material-symbols-outlined" aria-hidden="true">play_arrow</span>Burst</button>
            <label class="loop"><input class="ue-check" type="checkbox" [checked]="loop()" (change)="loop.set($any($event.target).checked)" />Loop</label>
            <span class="hint">{{ selected() ? 'Click the felt to burst it there. ' + live() + ' particles' : '' }}</span>
          </div>
          <div #stage class="stage" (click)="clicked($event)"></div>
          @if (selected(); as fx) {
            <p class="use">In a script: <code>burst(to, '{{ fx.name }}')</code> - at a zone, a card or {{ '{' }} x, y {{ '}' }}. {{ usedBy() }}</p>
          }
        </section>

        <aside class="props-pane" aria-label="Properties">
          @if (selected(); as fx) {
            <div class="head">
              <label for="p-name" class="visually-hidden">Name</label>
              <input id="p-name" class="ue-input mono" [value]="fx.name" (input)="set(fx, { name: text($event) })" (change)="store.commit()" spellcheck="false" autocomplete="off" />
            </div>
            <details class="cat" open>
              <summary>Particles</summary>
              <div class="props">
                <label for="p-shape">Shape</label>
                <div class="val">
                  <select id="p-shape" class="ue-select" (change)="set(fx, { shape: $any(text($event)) }, true)">
                    @for (sh of shapes; track sh) { <option [value]="sh" [selected]="sh === fx.shape">{{ sh }}</option> }
                  </select>
                </div>
                <label for="p-count">Count</label>
                <div class="val"><input id="p-count" class="ue-input" type="number" min="1" max="400" [value]="fx.count" (input)="one(fx, 'count', $event, 1, 400)" (change)="store.commit()" /></div>
                <label for="p-spawn" title="0: all at once">Let Out Over (ms)</label>
                <div class="val"><input id="p-spawn" class="ue-input" type="number" min="0" max="5000" step="50" [value]="fx.spawn" (input)="one(fx, 'spawn', $event, 0, 5000)" (change)="store.commit()" /></div>
                <span class="lbl" id="p-life">Life (ms)</span>
                <div class="val vec" role="group" aria-labelledby="p-life">
                  <span class="axis" data-axis="↓"><input class="ue-input" type="number" min="50" step="50" aria-label="shortest" [value]="fx.life[0]" (input)="pair(fx, 'life', 0, $event, 50, 10000)" (change)="store.commit()" /></span>
                  <span class="axis" data-axis="↑"><input class="ue-input" type="number" min="50" step="50" aria-label="longest" [value]="fx.life[1]" (input)="pair(fx, 'life', 1, $event, 50, 10000)" (change)="store.commit()" /></span>
                </div>
                <label for="p-radius">Area</label>
                <div class="val"><input id="p-radius" class="ue-input" type="number" min="0" max="400" [value]="fx.radius" (input)="one(fx, 'radius', $event, 0, 400)" (change)="store.commit()" />
                  <span class="hint nowrap">let out within this of the point</span></div>
              </div>
            </details>
            <details class="cat" open>
              <summary>Motion</summary>
              <div class="props">
                <span class="lbl" id="p-speed">Speed</span>
                <div class="val vec" role="group" aria-labelledby="p-speed">
                  <span class="axis" data-axis="↓"><input class="ue-input" type="number" min="0" step="10" aria-label="slowest" [value]="fx.speed[0]" (input)="pair(fx, 'speed', 0, $event, 0, 2000)" (change)="store.commit()" /></span>
                  <span class="axis" data-axis="↑"><input class="ue-input" type="number" min="0" step="10" aria-label="fastest" [value]="fx.speed[1]" (input)="pair(fx, 'speed', 1, $event, 0, 2000)" (change)="store.commit()" /></span>
                </div>
                <label for="p-angle" title="0 right, -90 up, 90 down">Direction (°)</label>
                <div class="val"><input id="p-angle" class="ue-input" type="range" min="-180" max="180" [value]="fx.angle" (input)="one(fx, 'angle', $event, -180, 180)" (change)="store.commit()" />
                  <span class="num">{{ fx.angle }}</span></div>
                <label for="p-spread">Spread (°)</label>
                <div class="val"><input id="p-spread" class="ue-input" type="range" min="0" max="360" [value]="fx.spread" (input)="one(fx, 'spread', $event, 0, 360)" (change)="store.commit()" />
                  <span class="num">{{ fx.spread }}</span></div>
                <label for="p-gravity" title="Negative rises">Gravity</label>
                <div class="val"><input id="p-gravity" class="ue-input" type="range" min="-600" max="1200" step="10" [value]="fx.gravity" (input)="one(fx, 'gravity', $event, -2000, 2000)" (change)="store.commit()" />
                  <span class="num">{{ fx.gravity }}</span></div>
                <label for="p-drag">Drag</label>
                <div class="val"><input id="p-drag" class="ue-input" type="range" min="0" max="0.99" step="0.01" [value]="fx.drag" (input)="one(fx, 'drag', $event, 0, 0.99)" (change)="store.commit()" />
                  <span class="num">{{ fx.drag }}</span></div>
                <span class="lbl" id="p-spin">Spin (°/s)</span>
                <div class="val vec" role="group" aria-labelledby="p-spin">
                  <span class="axis" data-axis="↓"><input class="ue-input" type="number" step="30" aria-label="from" [value]="fx.spin[0]" (input)="pair(fx, 'spin', 0, $event, -2000, 2000)" (change)="store.commit()" /></span>
                  <span class="axis" data-axis="↑"><input class="ue-input" type="number" step="30" aria-label="to" [value]="fx.spin[1]" (input)="pair(fx, 'spin', 1, $event, -2000, 2000)" (change)="store.commit()" /></span>
                </div>
                <label for="p-flutter">Flutter</label>
                <div class="val"><input id="p-flutter" class="ue-input" type="range" min="0" max="40" [value]="fx.flutter" (input)="one(fx, 'flutter', $event, 0, 100)" (change)="store.commit()" />
                  <span class="num">{{ fx.flutter }}</span></div>
              </div>
            </details>
            <details class="cat" open>
              <summary>Look</summary>
              <div class="props">
                <span class="lbl" id="p-size">Size</span>
                <div class="val vec" role="group" aria-labelledby="p-size">
                  <span class="axis" data-axis="▶"><input class="ue-input" type="number" min="0" aria-label="as it starts" [value]="fx.size[0]" (input)="pair(fx, 'size', 0, $event, 0, 200)" (change)="store.commit()" /></span>
                  <span class="axis" data-axis="■"><input class="ue-input" type="number" min="0" aria-label="as it ends" [value]="fx.size[1]" (input)="pair(fx, 'size', 1, $event, 0, 200)" (change)="store.commit()" /></span>
                </div>
                <span class="lbl" id="p-alpha">Opacity</span>
                <div class="val vec" role="group" aria-labelledby="p-alpha">
                  <span class="axis" data-axis="▶"><input class="ue-input" type="number" min="0" max="1" step="0.05" aria-label="as it starts" [value]="fx.alpha[0]" (input)="pair(fx, 'alpha', 0, $event, 0, 1)" (change)="store.commit()" /></span>
                  <span class="axis" data-axis="■"><input class="ue-input" type="number" min="0" max="1" step="0.05" aria-label="as it ends" [value]="fx.alpha[1]" (input)="pair(fx, 'alpha', 1, $event, 0, 1)" (change)="store.commit()" /></span>
                </div>
                <label for="p-add" title="0 covers the felt; 1 adds its light to it">Glow</label>
                <div class="val"><input id="p-add" class="ue-input" type="range" min="0" max="1" step="0.05" [value]="fx.additive" (input)="one(fx, 'additive', $event, 0, 1)" (change)="store.commit()" />
                  <span class="num">{{ fx.additive }}</span></div>
                <span class="lbl">Colours</span>
                <div class="val colors">
                  @for (c of fx.colors; track $index; let i = $index) {
                    <div class="crow">
                      <app-color-field [value]="c" [label]="'Colour ' + (i + 1)" (changed)="color(fx, i, $event)" (done)="store.commit()" />
                      <button class="ue-btn flat icon" type="button" [disabled]="fx.colors.length <= 1" (click)="dropColor(fx, i)" [attr.aria-label]="'Delete colour ' + (i + 1)">
                        <span class="material-symbols-outlined" aria-hidden="true">close</span></button>
                    </div>
                  }
                  <button class="ue-btn flat" type="button" [disabled]="fx.colors.length >= 12" (click)="addColor(fx)"><span class="material-symbols-outlined" aria-hidden="true">add</span>Colour</button>
                </div>
              </div>
            </details>
            <div class="row-actions">
              <button class="ue-btn" type="button" (click)="store.duplicateParticle(fx.id)"><span class="material-symbols-outlined" aria-hidden="true">content_copy</span>Duplicate</button>
              <button class="ue-btn danger" type="button" (click)="store.removeParticle(fx.id)"><span class="material-symbols-outlined" aria-hidden="true">delete</span>Delete</button>
            </div>
          } @else {
            <p class="hint">Select an effect, or start one from a preset.</p>
          }
        </aside>
      </div>
    }
  `,
  styleUrl: './panels.scss',
  styles: `
    :host { display: block; height: 100%; min-height: 0; container-type: size; background: #161616; }
    /* Two columns - the effects and the one picked on the left, the felt on the right - and, given the room, three. */
    .frame { display: grid; grid-template-columns: 270px minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); grid-template-areas: "list stage" "props stage"; height: 100%; min-height: 0; }
    .list { grid-area: list; max-height: 30cqh; overflow-y: auto; border-inline-end: 1px solid var(--ue-line); border-block-end: 1px solid var(--ue-line); background: var(--ue-panel); }
    .stage-wrap { grid-area: stage; display: grid; grid-template-rows: auto minmax(0, 1fr) auto; min-height: 0; min-width: 0; }
    .props-pane { grid-area: props; overflow-y: auto; border-inline-end: 1px solid var(--ue-line); background: var(--ue-panel); }
    @container (width >= 1100px) {
      .frame { grid-template-columns: 180px minmax(0, 1fr) 300px; grid-template-rows: minmax(0, 1fr); grid-template-areas: "list stage props"; }
      .list { max-height: none; border-block-end: 0; }
      .props-pane { border-inline-end: 0; border-inline-start: 1px solid var(--ue-line); }
    }
    .preset { display: block; padding: 4px 6px; }
    .row { display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 8px; cursor: default; }
    .row:hover { background: var(--ue-hover); }
    .row.sel { background: var(--ue-select); color: #fff; }
    .row:focus-visible { outline: 1px solid var(--ue-accent); outline-offset: -1px; }
    .row .name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--ue-mono); font-size: 12px; }
    .row .count { color: var(--ue-text-3); font-size: 11px; }
    .swatch { font-size: 16px; }
    .bar { display: flex; align-items: center; gap: 8px; padding: 4px 8px; border-block-end: 1px solid var(--ue-line); background: var(--ue-header); }
    .loop { display: flex; align-items: center; gap: 4px; }
    .stage { position: relative; min-height: 0; display: grid; place-items: center; overflow: hidden; cursor: crosshair; }
    .use { margin: 0; padding: 6px 10px; font-size: 11.5px; color: var(--ue-text-2); border-block-start: 1px solid var(--ue-line); }
    .head { display: flex; gap: 6px; padding: 6px; border-block-end: 1px solid var(--ue-line); background: var(--ue-header); }
    .head .ue-input { font-weight: 600; }
    .mono { font-family: var(--ue-mono); }
    .num { min-width: 3em; text-align: end; font-variant-numeric: tabular-nums; color: var(--ue-text-2); font-size: 11px; }
    .val input[type='range'] { flex: 1; min-width: 0; }
    .colors { display: grid; gap: 3px; }
    .crow { display: flex; gap: 3px; align-items: center; min-width: 0; }
    .nowrap { white-space: nowrap; padding: 0; overflow: hidden; text-overflow: ellipsis; }
    .hint { padding: 8px; }
  `,
})
export class ParticlesPanel {
  protected readonly store = inject(EditorStore);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly presets = PARTICLE_PRESETS;
  protected readonly shapes = PARTICLE_SHAPES;
  protected readonly icon = SHAPE_ICON;
  protected readonly loop = signal(true);
  /** How many particles are on the preview's felt. */
  protected readonly live = signal(0);
  private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');
  private board?: Board;
  private timer?: ReturnType<typeof setTimeout>;

  /** The effect being edited: the one picked - else none: nothing is chosen for you. */
  protected readonly selected = computed<ParticleDoc | null>(() => this.store.project()?.particles.find((x) => x.id === this.store.particle()) ?? null);
  protected readonly usedBy = computed(() => {
    const p = this.store.project();
    const fx = this.selected();
    if (!p || !fx) return '';
    const users = styleUsers(p, fx.name).filter((u) => u.endsWith('(script)'));
    return users.length ? `Named by ${users.join(', ')}.` : 'No script names it yet.';
  });

  constructor() {
    afterNextRender(() => {
      const felt = this.store.scene()?.board.background ?? '#13463a';
      this.board = boardIn(this.stage(), { width: 480, height: 360, backgroundColor: felt }, this.destroyRef);
      this.board.fit();
    });
    // Every edit plays again, and the loop keeps playing it: what is edited is what is seen.
    effect(() => {
      const fx = this.selected();
      const looping = this.loop();
      untracked(() => this.schedule(fx, looping));
    });
    // The count on the felt, kept up to date while it plays.
    const counting = setInterval(() => { if (this.board) this.live.set(particlesOf(this.board).count); }, 200);
    this.destroyRef.onDestroy(() => { clearTimeout(this.timer); clearInterval(counting); });
  }

  private schedule(fx: ParticleDoc | null, looping: boolean): void {
    clearTimeout(this.timer);
    if (!fx) return;
    // Once now (after the board exists); and again after each has played, while looping.
    const run = () => {
      this.burst(fx, 240, 200);
      if (looping) this.timer = setTimeout(run, burstLength(seedParticles(fx, 0, 0)) + 400);
    };
    this.timer = setTimeout(run, this.board ? 0 : 60);
  }

  private burst(fx: ParticleDoc, x: number, y: number): void {
    if (!this.board) return;
    const particles = particlesOf(this.board);
    void particles.burst(fx, x, y).then(() => this.live.set(particles.count));
    this.live.set(particles.count);
  }

  protected playNow(): void {
    const fx = this.selected();
    if (fx) this.burst(fx, 240, 200);
  }

  protected clicked(event: MouseEvent): void {
    const fx = this.selected();
    if (!fx || !this.board) return;
    const at = this.board.toBoard(event.clientX, event.clientY);
    this.burst(fx, at.x, at.y);
  }

  protected text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected set(fx: ParticleDoc, patch: Partial<ParticleDoc>, commit = false): void {
    this.store.updateParticle(fx.id, patch, commit);
  }

  protected one(fx: ParticleDoc, key: Single, event: Event, min: number, max: number): void {
    const raw = this.text(event);
    const n = Number(raw);
    if (raw === '' || !Number.isFinite(n)) return;
    this.set(fx, { [key]: Math.min(max, Math.max(min, key === 'count' ? Math.round(n) : n)) });
  }

  protected pair(fx: ParticleDoc, key: Pair, index: 0 | 1, event: Event, min: number, max: number): void {
    const raw = this.text(event);
    const n = Number(raw);
    if (raw === '' || !Number.isFinite(n)) return;
    const next: [number, number] = [fx[key][0], fx[key][1]];
    next[index] = Math.min(max, Math.max(min, n));
    this.set(fx, { [key]: next });
  }

  protected color(fx: ParticleDoc, index: number, value: string): void {
    this.set(fx, { colors: fx.colors.map((c, i) => (i === index ? value : c)) });
  }

  protected addColor(fx: ParticleDoc): void {
    this.set(fx, { colors: [...fx.colors, fx.colors[fx.colors.length - 1] ?? '#ffffff'] }, true);
  }

  protected dropColor(fx: ParticleDoc, index: number): void {
    this.set(fx, { colors: fx.colors.filter((_, i) => i !== index) }, true);
  }
}
