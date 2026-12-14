import { Component, ElementRef, computed, inject, input, output, viewChildren } from '@angular/core';
import { MARK_FONTS, type MarkFont } from '../../project/project';
import { EFFECT_KINDS, type StyleKind, THEME_PRESETS, type UiStyle, styleDeclarations, styleUsers } from '../../project/ui-theme';
import { ensureHudStyle } from '../../runtime/hud';
import { EditorStore } from './editor.store';

/** A CSS colour as #rrggbb and an alpha 0-1, for a colour picker that cannot hold alpha. */
function split(color: string): { hex: string; alpha: number } | null {
  const hex = /^#([0-9a-f]{6})$/i.exec(color);
  if (hex) return { hex: color.toLowerCase(), alpha: 1 };
  const rgba = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+))?\s*\)$/i.exec(color);
  if (!rgba) return null;
  const h = (n: string) => Math.max(0, Math.min(255, +n)).toString(16).padStart(2, '0');
  return { hex: `#${h(rgba[1])}${h(rgba[2])}${h(rgba[3])}`, alpha: rgba[4] === undefined ? 1 : +rgba[4] };
}
function join(hex: string, alpha: number): string {
  if (alpha >= 1) return hex;
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${Math.round(alpha * 100) / 100})`;
}

/**
 * A colour, any CSS colour: a picker for its hue that keeps its alpha, and
 * the colour as text - for 'transparent', rgba(), anything.
 */
@Component({
  selector: 'app-color-field',
  template: `
    <input class="ue-color pick" type="color" [value]="parts()?.hex ?? '#000000'" [attr.aria-label]="label() + ' colour'"
      (input)="picked($any($event.target).value)" (change)="done.emit()" />
    <input class="ue-input text" [value]="value()" [attr.aria-label]="label() + ' as CSS'" spellcheck="false" autocomplete="off"
      (change)="changed.emit($any($event.target).value.trim()); done.emit()" />
  `,
  styles: `
    :host { display: flex; gap: 3px; width: 100%; min-width: 0; }
    input[type='color'].pick { width: 34px; flex: none; }
    .text { flex: 1; font-family: var(--ue-mono); font-size: 11px; }
  `,
})
export class ColorField {
  readonly value = input.required<string>();
  readonly label = input('');
  readonly changed = output<string>();
  readonly done = output<void>();
  protected readonly parts = computed(() => split(this.value()));
  protected picked(hex: string): void {
    this.changed.emit(join(hex, this.parts()?.alpha ?? 1));
  }
}

const SAMPLE: Record<StyleKind, { text: string; value?: string }> = {
  button: { text: 'Play' }, stat: { text: 'Score', value: '128' }, text: { text: 'The quick brown fox' },
  float: { text: '+1' }, banner: { text: 'You win!' }, glow: { text: '' },
};

/**
 * UI Design: the game's screen look - a theme of tokens, and the named
 * styles its widgets are drawn in - with every style shown on the felt, as
 * the game draws it, in each of its states. Change a style and every widget
 * in it, in every scene and page, changes with it.
 */
@Component({
  selector: 'app-ui-design-panel',
  imports: [ColorField],
  template: `
    @if (store.project(); as p) {
      @let t = p.theme;
      <div class="frame">
      <nav class="list" aria-label="Theme and styles">
        <div class="row theme" role="button" tabindex="0" [class.sel]="!store.uiStyle()" (click)="store.selectStyle(null)" (keydown.enter)="store.selectStyle(null)">
          <span class="material-symbols-outlined" aria-hidden="true">palette</span>Theme
        </div>
        <label class="preset">
          <span class="visually-hidden">Start from a preset</span>
          <select class="ue-select" (change)="preset($any($event.target).value); $any($event.target).value = ''">
            <option value="" selected disabled>Start from a preset…</option>
            @for (x of presets; track x.key) { <option [value]="x.key">{{ x.title }}</option> }
          </select>
        </label>
        @for (g of groups; track g.kind) {
          <div class="group">
            <span>{{ g.title }}</span>
            <button class="ue-btn flat icon" type="button" (click)="store.addStyle(g.kind)" [attr.aria-label]="'Add a ' + g.kind + ' style'" title="Add a style">
              <span class="material-symbols-outlined" aria-hidden="true">add</span></button>
          </div>
          @for (st of stylesOf(g.kind); track st.id) {
            <div class="row" role="button" tabindex="0" [class.sel]="store.uiStyle() === st.id" (click)="store.selectStyle(st.id)" (keydown.enter)="store.selectStyle(st.id)">
              @if (st.kind === 'glow') { <span class="chip glow-chip" [style.box-shadow]="'0 0 6px 2px ' + st.color" [style.border-color]="st.color"></span> }
              @else { <span class="chip" [style]="decl(st).box">{{ st.kind === 'float' ? '+1' : 'Aa' }}</span> }
              <span class="name">{{ st.name }}</span>
              <span class="count" [title]="uses()[st.id] + ' widgets use it'">{{ uses()[st.id] ?? 0 }}</span>
            </div>
          }
        }
      </nav>

      <section class="sheet" [style.background]="felt()" aria-label="Specimens">
        @if (selected(); as st) {
          <h3>{{ st.name }} <span>{{ st.kind }}</span></h3>
          <div class="states">
            @for (state of statesOf(st.kind); track state.key) {
              <figure>
                @switch (st.kind) {
                  @case ('button') {
                    <button type="button" tabindex="-1" [class]="'felt-hud__w felt-hud__button ' + state.cls" [style]="decl(st).box">{{ sample.button.text }}</button>
                  }
                  @case ('stat') {
                    <div class="felt-hud__w felt-hud__stat" [style]="decl(st).box">
                      <span class="cap" [style]="decl(st).caption">{{ sample.stat.text }}</span><span class="val">{{ sample.stat.value }}</span>
                    </div>
                  }
                  @case ('text') { <div class="felt-hud__w felt-hud__text" [style]="decl(st).box">{{ sample.text.text }}</div> }
                  @case ('float') { <div class="float-stage" #stage><span class="float-word" [style]="decl(st).box">{{ sample.float.text }}</span></div> }
                  @case ('banner') { <div class="float-stage banner-stage" #stage><span class="banner-word" [style]="decl(st).box">{{ sample.banner.text }}</span></div> }
                  @case ('glow') {
                    <div class="float-stage" #stage>
                      <span class="glow-card" [style.--glow]="st.color" [class.outline]="st.effect.shape !== 'glow'" [class.soft]="st.effect.shape !== 'outline'"
                        [style.--spread.px]="st.effect.spread"></span>
                    </div>
                  }
                }
                <figcaption>{{ state.title }}</figcaption>
              </figure>
            }
          </div>
          @if (isEffect(st.kind)) {
            <button class="ue-btn play-fx" type="button" (click)="play(st)"><span class="material-symbols-outlined" aria-hidden="true">play_arrow</span>Play It</button>
            <p class="used">{{ effectUse(st) }}</p>
          }
          <p class="used">
            @if (users().length) { Used by {{ users().length }}: {{ users().join(', ') }} } @else { Nothing uses it yet. }
          </p>
        } @else {
          <h3>Theme <span>every style is built on these</span></h3>
        }
        <h4>Every style</h4>
        <div class="all">
          @for (st of widgetStyles(); track st.id) {
            <button type="button" class="spec" [class.sel]="store.uiStyle() === st.id" (click)="store.selectStyle(st.id)" [attr.aria-label]="'Select ' + st.name">
              @switch (st.kind) {
                @case ('button') { <span class="felt-hud__w felt-hud__button as-button" [style]="decl(st).box">{{ st.name }}</span> }
                @case ('stat') {
                  <span class="felt-hud__w felt-hud__stat" [style]="decl(st).box">
                    <span class="cap" [style]="decl(st).caption">{{ st.name }}</span><span class="val">42</span>
                  </span>
                }
                @case ('text') { <span class="felt-hud__w felt-hud__text" [style]="decl(st).box">{{ st.name }}</span> }
              }
            </button>
          }
        </div>
        <h4>A page</h4>
        <div class="page-sample" [style.background]="t.backdrop">
          @if (firstOf('text'); as title) { <div class="felt-hud__w felt-hud__text" [style]="decl(title).box">Paused</div> }
          @for (st of stylesOf('button').slice(0, 2); track st.id) {
            <span class="felt-hud__w felt-hud__button as-button wide" [style]="decl(st).box">{{ $first ? 'Resume' : 'Main Menu' }}</span>
          }
        </div>
      </section>

      <aside class="props-pane" aria-label="Properties">
        @if (selected(); as st) {
          <div class="head">
            <label for="s-name" class="visually-hidden">Name</label>
            <input id="s-name" class="ue-input" [value]="st.name" (input)="set(st, { name: text($event) })" (change)="store.commit()" autocomplete="off" />
            <span class="kind">{{ st.kind }}</span>
          </div>
          <div class="props">
            @if (st.kind !== 'glow') {
            <label for="s-font">Font</label>
            <div class="val">
              <select id="s-font" class="ue-select" (change)="set(st, { font: $any(text($event)) }, true)">
                <option value="heading" [selected]="st.font === 'heading'">Heading ({{ fontName(t.fonts.heading) }})</option>
                <option value="body" [selected]="st.font === 'body'">Body ({{ fontName(t.fonts.body) }})</option>
              </select>
            </div>
            <label for="s-size">Size</label>
            <div class="val"><input id="s-size" class="ue-input" type="number" min="6" max="96" [value]="st.size" (input)="num(st, 'size', $event, 6, 96)" (change)="store.commit()" /></div>
            <label for="s-weight">Weight</label>
            <div class="val">
              <select id="s-weight" class="ue-select" (change)="set(st, { weight: $any(+text($event)) }, true)">
                @for (w of weights; track w) { <option [value]="w" [selected]="w === st.weight">{{ w }}</option> }
              </select>
            </div>
            <label for="s-upper">Capitals</label>
            <div class="val"><input id="s-upper" class="ue-check" type="checkbox" [checked]="st.uppercase" (change)="set(st, { uppercase: checked($event) }, true)" /></div>
            <label for="s-spacing">Letter Spacing</label>
            <div class="val"><input id="s-spacing" class="ue-input" type="number" step="0.02" [value]="st.spacing" (input)="num(st, 'spacing', $event, -0.2, 1)" (change)="store.commit()" /></div>
            }
            <span class="lbl">{{ st.kind === 'stat' ? 'Number' : st.kind === 'glow' ? 'Colour' : 'Words' }}</span>
            <div class="val"><app-color-field [value]="st.color" label="Words" (changed)="set(st, { color: $event })" (done)="store.commit()" /></div>
            @if (st.kind !== 'float' && st.kind !== 'glow') {
            <span class="lbl">Fill</span>
            <div class="val"><app-color-field [value]="st.fill" label="Fill" (changed)="set(st, { fill: $event })" (done)="store.commit()" /></div>
            <span class="lbl">Border</span>
            <div class="val">
              <input class="ue-input bw" type="number" min="0" max="12" aria-label="Border width" [value]="st.borderWidth" (input)="num(st, 'borderWidth', $event, 0, 12)" (change)="store.commit()" />
              <app-color-field [value]="st.border" label="Border" (changed)="set(st, { border: $event })" (done)="store.commit()" />
            </div>
            <label for="s-radius">Corners</label>
            <div class="val">
              <input id="s-radius" class="ue-input" type="number" min="-1" max="60" [value]="st.radius" (input)="num(st, 'radius', $event, -1, 60)" (change)="store.commit()" />
              <span class="hint nowrap">{{ st.radius < 0 ? "the theme's (" + t.radius + ')' : 'its own' }}</span>
            </div>
            <span class="lbl" id="s-pad">Padding</span>
            <div class="val vec" role="group" aria-labelledby="s-pad">
              <span class="axis" data-axis="X"><input class="ue-input" type="number" min="0" aria-label="across" [value]="st.padX" (input)="num(st, 'padX', $event, 0, 80)" (change)="store.commit()" /></span>
              <span class="axis" data-axis="Y"><input class="ue-input" type="number" min="0" aria-label="down" [value]="st.padY" (input)="num(st, 'padY', $event, 0, 80)" (change)="store.commit()" /></span>
            </div>
            }
            @if (isEffect(st.kind)) {
              <label for="s-dur">Lasts (ms)</label>
              <div class="val"><input id="s-dur" class="ue-input" type="number" min="100" max="10000" step="50" [value]="st.effect.duration" (input)="fx(st, 'duration', $event, 100, 10000)" (change)="store.commit()" /></div>
            }
            @if (st.kind === 'float') {
              <label for="s-rise">Rises</label>
              <div class="val"><input id="s-rise" class="ue-input" type="number" min="0" max="300" [value]="st.effect.rise" (input)="fx(st, 'rise', $event, 0, 300)" (change)="store.commit()" /></div>
            }
            @if (st.kind === 'banner') {
              <label for="s-place">Where</label>
              <div class="val">
                <select id="s-place" class="ue-select" (change)="set(st, { effect: { ...st.effect, place: $any(text($event)) } }, true)">
                  @for (pl of places; track pl) { <option [value]="pl" [selected]="pl === st.effect.place">{{ pl }}</option> }
                </select>
              </div>
            }
            @if (st.kind === 'glow') {
              <label for="s-shape">Shape</label>
              <div class="val">
                <select id="s-shape" class="ue-select" (change)="set(st, { effect: { ...st.effect, shape: $any(text($event)) } }, true)">
                  <option value="glow" [selected]="st.effect.shape === 'glow'">A soft glow</option>
                  <option value="outline" [selected]="st.effect.shape === 'outline'">An outline</option>
                  <option value="both" [selected]="st.effect.shape === 'both'">Both</option>
                </select>
              </div>
              <label for="s-spread">Spread</label>
              <div class="val"><input id="s-spread" class="ue-input" type="number" min="0" max="40" [value]="st.effect.spread" (input)="fx(st, 'spread', $event, 0, 40)" (change)="store.commit()" /></div>
            }
            @if (st.kind !== 'glow') {
            <label for="s-shadow">Shadow</label>
            <div class="val"><input id="s-shadow" class="ue-check" type="checkbox" [checked]="st.shadow" (change)="set(st, { shadow: checked($event) }, true)" />
              <span class="hint nowrap">the theme's ({{ t.shadow }})</span></div>
            }
          </div>
          <div class="row-actions">
            <button class="ue-btn" type="button" (click)="store.duplicateStyle(st.id)"><span class="material-symbols-outlined" aria-hidden="true">content_copy</span>Duplicate</button>
            <button class="ue-btn danger" type="button" (click)="store.removeStyle(st.id)" [title]="users().length ? 'In use: give its widgets another style first' : 'Delete it'">
              <span class="material-symbols-outlined" aria-hidden="true">delete</span>Delete</button>
          </div>
        } @else {
          <div class="head"><span class="title">Theme</span></div>
          <div class="props">
            <label for="t-heading">Heading Font</label>
            <div class="val">
              <select id="t-heading" class="ue-select" (change)="store.updateTheme({ fonts: { ...t.fonts, heading: $any(text($event)) } }, true)">
                @for (f of fonts; track f[0]) { <option [value]="f[0]" [selected]="f[0] === t.fonts.heading">{{ f[1].title }}</option> }
              </select>
            </div>
            <label for="t-body">Body Font</label>
            <div class="val">
              <select id="t-body" class="ue-select" (change)="store.updateTheme({ fonts: { ...t.fonts, body: $any(text($event)) } }, true)">
                @for (f of fonts; track f[0]) { <option [value]="f[0]" [selected]="f[0] === t.fonts.body">{{ f[1].title }}</option> }
              </select>
            </div>
            <span class="lbl">Muted Words</span>
            <div class="val"><app-color-field [value]="t.muted" label="Muted words" (changed)="store.updateTheme({ muted: $event })" (done)="store.commit()" /></div>
            <span class="lbl">Page Backdrop</span>
            <div class="val"><app-color-field [value]="t.backdrop" label="Page backdrop" (changed)="store.updateTheme({ backdrop: $event })" (done)="store.commit()" /></div>
            <label for="t-radius">Corners</label>
            <div class="val"><input id="t-radius" class="ue-input" type="number" min="0" max="60" [value]="t.radius"
              (input)="themeRadius($event)" (change)="store.commit()" /></div>
            <label for="t-shadow">Shadow</label>
            <div class="val">
              <select id="t-shadow" class="ue-select" (change)="store.updateTheme({ shadow: $any(text($event)) }, true)">
                <option value="soft" [selected]="t.shadow === 'soft'">Soft</option>
                <option value="strong" [selected]="t.shadow === 'strong'">Strong</option>
              </select>
            </div>
            <p class="wide hint" style="margin:0">Fonts, muted words, corners and shadow are shared by every style that takes them.
              A preset (left) replaces the whole theme - one undo takes it back.</p>
          </div>
        }
      </aside>
      </div>
    }
  `,
  styleUrl: './panels.scss',
  styles: `
    :host { display: block; height: 100%; min-height: 0; container-type: size; background: #161616; }
    /* Two columns - the styles and the one picked on the left, the specimens on the right - and, given the room, three. */
    .frame { display: grid; grid-template-columns: 250px minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); grid-template-areas: "list sheet" "props sheet"; height: 100%; min-height: 0; }
    .list { grid-area: list; max-height: 45cqh; border-block-end: 1px solid var(--ue-line); } .sheet { grid-area: sheet; }
    .props-pane { grid-area: props; border-inline-end: 1px solid var(--ue-line); }
    @container (width >= 1100px) {
      .frame { grid-template-columns: 200px minmax(0, 1fr) 280px; grid-template-rows: minmax(0, 1fr); grid-template-areas: "list sheet props"; }
      .list { max-height: none; border-block-end: 0; }
      .props-pane { border-inline-end: 0; border-inline-start: 1px solid var(--ue-line); }
    }
    .list { overflow-y: auto; border-inline-end: 1px solid var(--ue-line); background: var(--ue-panel); }
    .row { display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 8px; cursor: default; }
    .row:hover { background: var(--ue-hover); }
    .row.sel { background: var(--ue-select); color: #fff; }
    .row:focus-visible { outline: 1px solid var(--ue-accent); outline-offset: -1px; }
    .row.theme { font-weight: 600; height: 30px; }
    .row .name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .row .count { color: var(--ue-text-3); font-size: 11px; font-variant-numeric: tabular-nums; }
    .chip { display: inline-grid; place-items: center; width: 26px; height: 18px; padding: 0 !important; font-size: 11px !important;
      min-height: 0 !important; box-shadow: none !important; }
    .preset { display: block; padding: 4px 6px; }
    .group { display: flex; align-items: center; justify-content: space-between; padding: 6px 6px 2px 8px; font-size: 10.5px; color: var(--ue-text-3);
      text-transform: uppercase; letter-spacing: 0.06em; }
    .sheet { overflow-y: auto; padding: 14px 18px 24px; color: #f3efe2; }
    h3 { margin: 0 0 12px; font: 600 15px Roboto, sans-serif; }
    h3 span, h4 { color: rgb(255 255 255 / 0.55); font: 500 11px Roboto, sans-serif; text-transform: uppercase; letter-spacing: 0.08em; }
    h4 { margin: 22px 0 8px; }
    .states { display: flex; flex-wrap: wrap; gap: 18px; align-items: flex-end; }
    figure { margin: 0; display: grid; gap: 6px; justify-items: center; }
    figcaption { font: 11px Roboto, sans-serif; color: rgb(255 255 255 / 0.55); }
    .used { font: 11.5px Roboto, sans-serif; color: rgb(255 255 255 / 0.65); margin: 14px 0 0; }
    .all { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
    .spec { background: none; border: 0; padding: 4px; border-radius: 6px; cursor: pointer; }
    .spec.sel { outline: 2px solid var(--ue-orange); }
    .spec:focus-visible { outline: 2px solid var(--ue-accent); }
    .as-button { display: inline-grid; place-items: center; }
    .float-stage { position: relative; display: grid; place-items: center; min-width: 140px; min-height: 96px; }
    .banner-stage { min-width: 220px; }
    .float-word { line-height: 1; white-space: nowrap; }
    .banner-word { white-space: nowrap; }
    .glow-card { width: 52px; height: 74px; border-radius: 5px; background: #f7f3e8; border: 2px solid transparent; }
    .glow-card.soft { box-shadow: 0 0 var(--spread) calc(var(--spread) / 2) var(--glow); }
    .glow-card.outline { border-color: var(--glow); }
    .glow-chip { background: transparent !important; border: 1px solid; }
    .play-fx { margin-top: 10px; }
    .page-sample { display: grid; justify-items: center; gap: 10px; padding: 24px; border-radius: 8px; max-width: 420px; }
    .page-sample .wide { min-width: 12em; }
    .props-pane { overflow-y: auto; background: var(--ue-panel); }
    .head { display: flex; align-items: center; gap: 6px; padding: 6px; border-block-end: 1px solid var(--ue-line); background: var(--ue-header); }
    .head .ue-input { font-weight: 600; }
    .title { font-weight: 600; }
    .kind { color: var(--ue-text-3); }
    .bw { width: 44px; flex: none; }
    .nowrap { white-space: nowrap; padding: 0; overflow: hidden; text-overflow: ellipsis; }
  `,
})
export class UiDesignPanel {
  protected readonly store = inject(EditorStore);
  protected readonly presets = THEME_PRESETS;
  protected readonly sample = SAMPLE;
  protected readonly weights = [400, 500, 600, 700] as const;
  protected readonly fonts = Object.entries(MARK_FONTS) as [MarkFont, { title: string }][];
  protected readonly groups: { kind: StyleKind; title: string }[] = [
    { kind: 'button', title: 'Buttons' }, { kind: 'stat', title: 'Stats' }, { kind: 'text', title: 'Texts' },
    { kind: 'float', title: 'Floats - effects' }, { kind: 'banner', title: 'Banners - effects' }, { kind: 'glow', title: 'Glows - effects' },
  ];

  constructor() {
    // The specimens are drawn with the game's own structure: its stylesheet in the page.
    ensureHudStyle();
  }

  protected readonly selected = computed(() => this.store.project()?.theme.styles.find((s) => s.id === this.store.uiStyle()) ?? null);
  protected readonly felt = computed(() => this.store.scene()?.board.background ?? '#13463a');
  /** How many widgets each style draws - every scene's screen and every page's. */
  protected readonly uses = computed(() => {
    const p = this.store.project();
    return Object.fromEntries((p?.theme.styles ?? []).map((st) => [st.id, styleUsers(p!, st.id).length]));
  });
  protected readonly users = computed(() => {
    const p = this.store.project();
    const id = this.store.uiStyle();
    return p && id ? styleUsers(p, id) : [];
  });


  protected readonly places = ['top', 'center', 'bottom'] as const;
  private readonly stages = viewChildren<ElementRef<HTMLElement>>('stage');

  protected isEffect(kind: StyleKind): boolean {
    return (EFFECT_KINDS as readonly string[]).includes(kind);
  }

  protected widgetStyles(): UiStyle[] {
    return this.store.project()?.theme.styles.filter((s) => !this.isEffect(s.kind)) ?? [];
  }

  /** How a script sets it off. */
  protected effectUse(st: UiStyle): string {
    return st.kind === 'float' ? `In a script: float('+1', zones.home[0], '${st.id}'). Or a stat's On Rise / On Fall.`
      : st.kind === 'banner' ? `In a script: banner('You win!', '${st.id}').`
        : `In a script: glow(zones.stock, '${st.id}').`;
  }

  /** Plays the effect over its specimen, as the game will. */
  protected play(st: UiStyle): void {
    const stage = this.stages()[0]?.nativeElement;
    const word = stage?.firstElementChild as HTMLElement | null;
    if (!stage || !word) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const d = st.effect.duration;
    if (st.kind === 'float') {
      const r = still ? 0 : st.effect.rise;
      word.animate([
        { opacity: 1, transform: 'translateY(0) scale(0.6)' }, { opacity: 1, transform: `translateY(${-r * 0.3}px) scale(1.1)`, offset: 0.15 },
        { opacity: 1, transform: `translateY(${-r * 0.66}px) scale(1)`, offset: 0.66 }, { opacity: 0, transform: `translateY(${-r}px)` },
      ], { duration: d, easing: 'ease-out' });
    } else if (st.kind === 'banner') {
      word.animate([{ opacity: 0, transform: still ? 'none' : 'scale(0.85)' }, { opacity: 1, transform: 'none', offset: 0.12 },
        { opacity: 1, transform: 'none', offset: 0.88 }, { opacity: 0, transform: 'none' }], { duration: d });
    } else {
      word.animate([{ filter: 'brightness(1)', opacity: 0.35 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.7 }, { opacity: 0.35 }], { duration: d });
    }
  }

  protected fx(st: UiStyle, key: 'duration' | 'rise' | 'spread', event: Event, min: number, max: number): void {
    const n = Number(this.text(event));
    if (this.text(event) !== '' && Number.isFinite(n)) this.store.updateStyle(st.id, { effect: { ...st.effect, [key]: Math.min(max, Math.max(min, n)) } });
  }

  protected stylesOf(kind: StyleKind): UiStyle[] {
    return this.store.project()?.theme.styles.filter((s) => s.kind === kind) ?? [];
  }

  protected firstOf(kind: StyleKind): UiStyle | undefined {
    return this.stylesOf(kind)[0];
  }

  protected decl(st: UiStyle) {
    return styleDeclarations(this.store.project()!.theme, st);
  }

  protected statesOf(kind: StyleKind): { key: string; title: string; cls: string }[] {
    return kind === 'button'
      ? [{ key: 'n', title: 'Normal', cls: '' }, { key: 'h', title: 'Hover', cls: 'is-hover' }, { key: 'a', title: 'Pressed', cls: 'is-active' },
        { key: 'd', title: 'Disabled', cls: 'is-disabled' }, { key: 'f', title: 'Focused', cls: 'is-focus' }]
      : [{ key: 'n', title: kind === 'stat' ? 'A caption and its number' : 'Its words', cls: '' }];
  }

  protected fontName(key: MarkFont): string {
    return MARK_FONTS[key]?.title.replace(/ \(.*/, '') ?? key;
  }

  protected text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  protected set(st: UiStyle, patch: Partial<UiStyle>, commit = false): void {
    this.store.updateStyle(st.id, patch, commit);
  }

  protected num(st: UiStyle, key: 'size' | 'spacing' | 'borderWidth' | 'radius' | 'padX' | 'padY', event: Event, min: number, max: number): void {
    const raw = this.text(event);
    const n = Number(raw);
    if (raw === '' || !Number.isFinite(n)) return;
    this.store.updateStyle(st.id, { [key]: Math.min(max, Math.max(min, n)) });
  }

  protected themeRadius(event: Event): void {
    const n = Number(this.text(event));
    if (Number.isFinite(n)) this.store.updateTheme({ radius: Math.min(60, Math.max(0, n)) });
  }

  protected preset(key: string): void {
    this.store.applyThemePreset(key);
  }
}
