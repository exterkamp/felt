import { DOCKS, type OptionDoc, type WidgetDoc, templateParts } from '../project/project.js';
import type { StatDoc } from '../project/stats.js';
import { type UiStyle, type UiTheme, styleDeclarations } from '../project/ui-theme.js';

// The screen over a game: titles, scores, buttons - the HUD. Plain DOM, laid
// over the area the board is shown in, not painted on the board:
//
// - its words are the browser's, crisp at any size, not resampled with the
//   canvas;
// - its buttons are buttons: focusable, pressed with a key, read by a screen
//   reader;
// - it is laid out by docks - the corners, the edges' middles, the centre -
//   in each of which widgets flow in order, so a phone and a monitor both get
//   a sensible screen without anything placed by hand.
//
// It is the screen, not the table: it does not scale with the board. (Words
// that belong to the table - "DEALER STANDS ON 17" - are labels, on the felt.)
//
// The editor shows it too, in edit mode: templates shown as written, a
// click selects.

/** A widget, as scripts see it. Setting text or value fixes it; `null` goes back to its template. */
export interface WidgetHandle {
  readonly name: string;
  text: string | null;
  value: string | null;
  visible: boolean;
  enabled: boolean;
}

interface Look { text: string | null; value: string | null; visible: boolean; enabled: boolean }

export interface HudOptions {
  /**
   * A page, not the HUD: over everything, with a backdrop, catching every
   * touch so the table cannot be played while it is open; hidden until shown.
   */
  page?: { backdrop: 'dim' | 'solid' | 'clear'; color: string; open?: boolean };
  /** Keep the screen's top and bottom rows off the table: the host is padded, and the board fits between them. */
  reserve?: boolean;
  /** The editor's view: templates as written, a click selects. */
  edit?: { selected: string | null; select(id: string): void };
  /** A widget was pressed (a button) or tapped. */
  press?(id: string): void;
  /** The game's statistics, for statistics tables: each one's title, and its value - this game's or every game's - as shown. */
  stats?: {
    readonly docs: readonly StatDoc[];
    value(id: string, scope: 'game' | 'all'): string;
  };
  /** The player's options, for choice widgets: what each is now, and choosing. */
  options?: {
    readonly docs: readonly OptionDoc[];
    value(id: string): string;
    choose(id: string, value: string): void;
  };
}

export interface Hud {
  /** Each widget's handle, by id. */
  readonly handles: Map<string, WidgetHandle>;
  /** Shows the words: each widget's template results (`<id>:text`, `<id>:value`), where a script has not fixed them. */
  /** New values for its templates; `effects`: a stat's change may float (not while the table is dealt or put back). */
  render(values: Record<string, string>, effects?: boolean): void;
  /** The editor's selection. */
  select(id: string | null): void;
  /** A page: shown or not - shown, it comes to the top. */
  setOpen(open: boolean): void;
  /**
   * Whether a button's action can be done now (an Undo with nothing to undo
   * cannot): unavailable, it is disabled. Apart from its look, so undo never
   * puts back a stale one.
   */
  setAvailable(id: string, available: boolean): void;
  /** Its widgets put in their docks, in their styles, as they now say: the table laid out for another screen. */
  arrange(widgets: readonly Pick<WidgetDoc, 'id' | 'dock' | 'style' | 'accent'>[]): void;
  save(): Record<string, Look>;
  load(saved: Record<string, Look>): void;
  reset(): void;
  destroy(): void;
}

const STYLE_ID = 'felt-hud-style';

// Structure only: where widgets go, how a button answers a touch, a page's backdrop. How each widget
// looks - font, colours, border, corners, shadow - is its theme style's, set on it (styleDeclarations).
export const HUD_CSS = `
.felt-hud { position: absolute; inset: 0; pointer-events: none; z-index: 3;
  display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr) auto;
  grid-template-areas: "top-left top top-right" "left center right" "bottom-left bottom bottom-right";
  gap: 6px; padding: max(8px, env(safe-area-inset-top)) max(8px, env(safe-area-inset-right)) max(8px, env(safe-area-inset-bottom)) max(8px, env(safe-area-inset-left));
  line-height: 1.25; }
.felt-hud__dock { display: flex; gap: 6px; flex-wrap: wrap; min-width: 0; }
.felt-hud__dock[data-dock$="left"] { justify-content: flex-start; }
.felt-hud__dock[data-dock$="right"] { justify-content: flex-end; }
.felt-hud__dock[data-dock="top"], .felt-hud__dock[data-dock="bottom"] { justify-content: center; }
.felt-hud__dock[data-dock^="top"] { align-items: flex-start; align-content: flex-start; }
.felt-hud__dock[data-dock^="bottom"] { align-items: flex-end; align-content: flex-end; }
.felt-hud__dock[data-dock="left"], .felt-hud__dock[data-dock="right"], .felt-hud__dock[data-dock="center"] {
  flex-direction: column; justify-content: center; }
.felt-hud__dock[data-dock="left"] { align-items: flex-start; }
.felt-hud__dock[data-dock="right"] { align-items: flex-end; }
.felt-hud__dock[data-dock="center"] { align-items: center; }
.felt-hud__w { pointer-events: auto; min-width: 0; max-width: 100%; box-sizing: border-box; }
.felt-hud__w[hidden] { display: none; }
.felt-hud__text { overflow-wrap: anywhere; }
.felt-hud__stat { display: grid; min-width: 4.5em; text-align: center; }
.felt-hud__stat .val { line-height: 1.05; font-variant-numeric: tabular-nums; }
.felt-hud__stat .val.bump { animation: felt-hud-bump 260ms ease-out; }
@keyframes felt-hud-bump { 30% { transform: scale(1.18); } }
.felt-hud__button { cursor: pointer; min-height: 44px; min-width: 44px; }
.felt-hud__button:hover:not(:disabled), .felt-hud__button.is-hover { filter: brightness(1.08); }
.felt-hud__button:active:not(:disabled), .felt-hud__button.is-active { transform: translateY(1px); filter: brightness(0.94); }
.felt-hud__button:disabled, .felt-hud__button.is-disabled { opacity: 0.4; cursor: default; }
.felt-hud__button:focus-visible, .felt-hud__button.is-focus { outline: 2px solid #fff; outline-offset: 2px; }
.felt-hud.edit .felt-hud__w { cursor: pointer; }
.felt-hud.edit .felt-hud__w.felt-hud__later { opacity: 0.45; }
.felt-hud.edit .felt-hud__w.sel { outline: 2px solid #f39c1f; outline-offset: 2px; }
.felt-hud.edit .felt-hud__dock { outline: 1px dashed rgb(255 255 255 / 0.10); min-height: 20px; min-width: 20px; }
.felt-page { pointer-events: auto; z-index: 5; animation: felt-page-in 160ms ease-out; }
.felt-page[hidden] { display: none; }
.felt-page.dim { background: var(--backdrop); }
.felt-page.solid { background: var(--page); }
.felt-page .felt-hud__dock[data-dock="center"] { gap: 10px; flex-wrap: nowrap; min-height: 0; overflow-y: auto; justify-content: safe center;
  overscroll-behavior: contain; scrollbar-width: thin; }
.felt-page .felt-hud__dock[data-dock="center"] .felt-hud__button { min-width: 12em; }
.felt-page .felt-hud__dock[data-dock="center"] .felt-hud__text { text-align: center; }
@keyframes felt-page-in { from { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .felt-page { animation: none; } }
.felt-hud__statboard { display: grid; gap: 6px; max-width: min(100%, 420px); }
.felt-hud__statboard .cap { font-size: 12px; letter-spacing: 0.12em; text-transform: uppercase; opacity: 0.85; text-align: center; }
.felt-hud__statboard table { border-collapse: collapse; width: 100%; font-variant-numeric: tabular-nums; }
.felt-hud__statboard th, .felt-hud__statboard td { padding: 3px 8px; text-align: end; white-space: nowrap; }
.felt-hud__statboard tbody th { text-align: start; font-weight: inherit; opacity: 0.85; white-space: normal; }
.felt-hud__statboard thead th { font-size: 0.75em; letter-spacing: 0.08em; text-transform: uppercase; opacity: 0.6; font-weight: inherit; }
.felt-hud__statboard tbody tr + tr > * { border-block-start: 1px solid rgb(255 255 255 / 0.08); }
.felt-hud__choice { display: grid; gap: 6px; justify-items: center; }
.felt-hud__choice .cap { font-size: 12px; letter-spacing: 0.12em; text-transform: uppercase; opacity: 0.85; color: #f3efe2; }
.felt-hud__choice .segs { display: flex; gap: 4px; flex-wrap: wrap; justify-content: center; }
.felt-hud__choice .seg:not(.on) { opacity: 0.5; filter: saturate(0.4); }
.felt-hud__choice .seg.on { outline: 2px solid currentColor; outline-offset: -4px; }
.felt-hud__float { position: absolute; pointer-events: none; z-index: 6; white-space: nowrap; line-height: 1; will-change: transform, opacity; }
.felt-hud .tpl { color: #9cdcfe; text-decoration: underline dotted; text-underline-offset: 0.12em; }
@media (prefers-reduced-motion: reduce) { .felt-hud__stat .val.bump { animation: none; } .felt-hud__button:active:not(:disabled), .felt-hud__button.is-active { transform: none; } }
`;

export function ensureHudStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = HUD_CSS;
  document.head.appendChild(style);
}

/**
 * A template as the editor shows it: its words, and each {expression} as a
 * marked # - about the room a value will take in play, so the screen is laid
 * out in the editor as it will be. The whole template is in the tooltip.
 */
function showTemplate(el: HTMLElement, template: string): void {
  el.replaceChildren(...templateParts(template).map((p) => {
    if (p.text !== undefined) return document.createTextNode(p.text);
    const span = document.createElement('span');
    span.className = 'tpl';
    span.textContent = '#';
    span.title = `{${p.expr}}`;
    return span;
  }));
}

/** Whether a template has anything to work out. */
const live = (template: string) => templateParts(template).some((p) => p.expr !== undefined);

/** Lays a HUD over `host` (the element the board is shown in). */
/** A widget's element - and a stat's caption - drawn in its theme style. */
export function applyStyle(el: HTMLElement, caption: HTMLElement | undefined, theme: UiTheme, doc: Pick<WidgetDoc, 'style' | 'accent'>): void {
  const style = theme.styles.find((s) => s.id === doc.style);
  if (!style) return;
  const { box, caption: cap } = styleDeclarations(theme, style, doc.accent);
  for (const [k, v] of Object.entries(box)) el.style.setProperty(k, v);
  if (caption) for (const [k, v] of Object.entries(cap)) caption.style.setProperty(k, v);
}

/**
 * Words rising off an element and fading - a float, in the DOM over the screen rather than on the board: a
 * stat's "+1". `prefers-reduced-motion`: it fades where it is.
 */
export function floatOff(el: HTMLElement, text: string, theme: UiTheme, style: UiStyle): HTMLElement {
  const words = document.createElement('div');
  words.className = 'felt-hud__float';
  words.textContent = text;
  words.setAttribute('aria-hidden', 'true');
  for (const [k, v] of Object.entries(styleDeclarations(theme, style).box)) words.style.setProperty(k, v);
  const box = el.getBoundingClientRect();
  const holder = el.offsetParent instanceof HTMLElement ? el.offsetParent : document.body;
  const origin = holder.getBoundingClientRect();
  words.style.left = `${box.left - origin.left + box.width / 2}px`;
  words.style.top = `${box.top - origin.top + box.height / 2}px`;
  holder.appendChild(words);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rise = still ? 0 : style.effect.rise;
  const run = words.animate([
    { opacity: 1, transform: 'translate(-50%, -50%) scale(0.6)' },
    { opacity: 1, transform: `translate(-50%, calc(-50% - ${rise * 0.3}px)) scale(1.1)`, offset: 0.15 },
    { opacity: 1, transform: `translate(-50%, calc(-50% - ${rise * 0.66}px)) scale(1)`, offset: 0.66 },
    { opacity: 0, transform: `translate(-50%, calc(-50% - ${rise}px)) scale(1)` },
  ], { duration: style.effect.duration, easing: 'ease-out', fill: 'forwards' });
  run.finished.then(() => words.remove(), () => words.remove());
  return words;
}

export function createHud(host: HTMLElement, widgets: readonly WidgetDoc[], theme: UiTheme, options: HudOptions = {}): Hud {
  let effectsNow = false;
  ensureHudStyle();
  const root = document.createElement('div');
  root.className = `felt-hud${options.edit ? ' edit' : ''}${options.page ? ` felt-page ${options.page.backdrop}` : ''}`;
  if (options.page) {
    // A page is a modal screen: a dialog, named by its first words.
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', widgets.find((w) => w.kind === 'text')?.text.replace(/\{[^}]*\}/g, '').trim() || 'Menu');
    root.style.setProperty('--page', options.page.color);
    root.style.setProperty('--backdrop', theme.backdrop);
    root.hidden = !options.page.open;
  } else {
    root.setAttribute('role', 'region');
    root.setAttribute('aria-label', 'Game');
  }
  const docks = new Map(DOCKS.map((dock) => {
    const el = document.createElement('div');
    el.className = 'felt-hud__dock';
    el.dataset['dock'] = dock;
    el.style.gridArea = dock;
    root.appendChild(el);
    return [dock, el];
  }));

  const hiddenAtStart = new Set(widgets.filter((w) => w.hidden && !options.edit).map((w) => w.id));
  /** A widget as it starts: as declared - shown, unless it is hidden at the start (never in the editor). */
  const fresh = (id?: string): Look => ({ text: null, value: null, visible: !id || !hiddenAtStart.has(id), enabled: true });
  const looks = new Map<string, Look>();
  const unavailable = new Set<string>();
  const views = new Map<string, { el: HTMLElement; words: HTMLElement; number?: HTMLElement; doc: WidgetDoc; segments?: HTMLButtonElement[];
    cells?: { id: string; game?: HTMLElement; all?: HTMLElement }[] }>();
  const handles = new Map<string, WidgetHandle>();
  let last: Record<string, string> = {};

  for (const doc of widgets) {
    looks.set(doc.id, fresh(doc.id));
    const el = document.createElement(doc.kind === 'button' ? 'button' : 'div');
    el.className = `felt-hud__w felt-hud__${doc.kind}`;
    el.dataset['widget'] = doc.id;
    // Hidden at the start: in the editor, there - faded - so it can be picked and changed.
    if (options.edit && doc.hidden) el.classList.add('felt-hud__later');
    let words: HTMLElement = el;
    let number: HTMLElement | undefined;
    if (doc.kind === 'stat') {
      words = document.createElement('span');
      words.className = 'cap';
      number = document.createElement('span');
      number.className = 'val';
      el.append(words, number);
    }
    if (doc.kind === 'button') (el as HTMLButtonElement).type = 'button';
    // A choice: its caption, and a segment for each of its option's values - each a button in its style, the one chosen pressed.
    let segments: HTMLButtonElement[] | undefined;
    if (doc.kind === 'choice') {
      const option = options.options?.docs.find((o) => o.id === doc.option);
      el.setAttribute('role', 'group');
      words = document.createElement('span');
      words.className = 'cap';
      const row = document.createElement('div');
      row.className = 'segs';
      segments = (option?.choices ?? []).map((c) => {
        const seg = document.createElement('button');
        seg.type = 'button';
        seg.className = 'felt-hud__button seg';
        seg.textContent = c.title || c.value;
        seg.dataset['value'] = c.value;
        applyStyle(seg, undefined, theme, doc);
        seg.addEventListener('click', (event) => {
          event.stopPropagation();
          if (options.edit) { options.edit.select(doc.id); return; }
          if (option) options.options?.choose(option.id, c.value);
        });
        return seg;
      });
      row.append(...segments);
      el.append(words, row);
      el.setAttribute('aria-labelledby', `${doc.id}-cap`);
      words.id = `${doc.id}-cap`;
    } else applyStyle(el, doc.kind === 'stat' ? words : undefined, theme, doc);
    // A statistics table: its caption, then a row for each statistic it names, in order - a cell for this game, every game, or both.
    let cells: { id: string; game?: HTMLElement; all?: HTMLElement }[] | undefined;
    if (doc.kind === 'statboard') {
      words = document.createElement('div');
      words.className = 'cap';
      const table = document.createElement('table');
      const head = table.createTHead().insertRow();
      const th = (text: string) => { const c = document.createElement('th'); c.scope = 'col'; c.textContent = text; head.appendChild(c); };
      th('');
      if (doc.columns !== 'all') th('This game');
      if (doc.columns !== 'game') th('Every game');
      const body = table.createTBody();
      cells = doc.stats.map((id) => {
        const row = body.insertRow();
        const name = document.createElement('th');
        name.scope = 'row';
        name.textContent = options.stats?.docs.find((d) => d.id === id)?.title || options.stats?.docs.find((d) => d.id === id)?.name || id;
        row.appendChild(name);
        return { id, game: doc.columns !== 'all' ? row.insertCell() : undefined, all: doc.columns !== 'game' ? row.insertCell() : undefined };
      });
      el.append(words, table);
    }
    el.addEventListener('click', (event) => {
      if (options.edit) {
        event.preventDefault();
        options.edit.select(doc.id);
        return;
      }
      options.press?.(doc.id);
    });
    docks.get(doc.dock)!.appendChild(el);
    views.set(doc.id, { el, words, number, doc, segments, cells });

    const update = (change: Partial<Look>) => {
      looks.set(doc.id, { ...looks.get(doc.id)!, ...change });
      draw(doc.id);
    };
    handles.set(doc.id, {
      name: doc.name,
      get text() { return looks.get(doc.id)!.text ?? words.textContent ?? ''; },
      set text(v) { update({ text: v === null || v === undefined ? null : String(v) }); },
      get value() { return looks.get(doc.id)!.value ?? number?.textContent ?? ''; },
      set value(v) { update({ value: v === null || v === undefined ? null : String(v) }); },
      get visible() { return looks.get(doc.id)!.visible; },
      set visible(v) { update({ visible: !!v }); },
      get enabled() { return looks.get(doc.id)!.enabled; },
      set enabled(v) { update({ enabled: !!v }); },
    });
  }

  function draw(id: string): void {
    const view = views.get(id);
    const look = looks.get(id);
    if (!view || !look) return;
    const { el, words, number, doc } = view;
    el.hidden = !look.visible && !options.edit;
    if (doc.kind === 'button') (el as HTMLButtonElement).disabled = (!look.enabled || unavailable.has(id)) && !options.edit;
    if (view.cells) {
      for (const c of view.cells) {
        const game = options.edit ? '-' : options.stats?.value(c.id, 'game') ?? '-';
        const all = options.edit ? '-' : options.stats?.value(c.id, 'all') ?? '-';
        if (c.game && c.game.textContent !== game) c.game.textContent = game;
        if (c.all && c.all.textContent !== all) c.all.textContent = all;
      }
    }
    if (view.segments) {
      const now = options.options?.value(doc.option) ?? '';
      for (const seg of view.segments) {
        const on = seg.dataset['value'] === now;
        seg.setAttribute('aria-pressed', String(on));
        seg.classList.toggle('on', on);
      }
    }
    if (options.edit) {
      // As written, with each live part a marked #; the whole template in its tooltip.
      showTemplate(words, doc.text);
      if (number) showTemplate(number, doc.value);
      el.title = doc.kind === 'stat' ? `${doc.text}: ${doc.value}` : doc.text;
      return;
    }
    // Words with {expressions} show nothing until worked out - never the template itself, not even for a frame.
    const text = look.text ?? last[`${id}:text`] ?? (live(doc.text) ? '' : doc.text);
    if (words.textContent !== text) words.textContent = text;
    if (number) {
      const value = look.value ?? last[`${id}:value`] ?? (live(doc.value) ? '' : doc.value);
      if (number.textContent !== value) {
        const had = number.textContent !== '';
        const before = number.textContent ?? '';
        number.textContent = value;
        // A number that changes says so - a small bump - and, by its declared rise or fall styles, floats the change.
        if (had) { number.classList.remove('bump'); void number.offsetWidth; number.classList.add('bump'); }
        if (had && effectsNow) floatChange(el, doc, before, value);
      }
    }
  }

  /** "+1" or "-3" rising off a stat, in the float style its widget names for a rise or a fall. */
  function floatChange(el: HTMLElement, doc: WidgetDoc, before: string, after: string): void {
    // Its first number: "12", "12 / 52", "Score: 12" - the one that counts.
    const first = (text: string) => Number(/-?\d+(?:\.\d+)?/.exec(text)?.[0] ?? NaN);
    const a = first(before);
    const b = first(after);
    if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return;
    const style = theme.styles.find((s) => s.id === (b > a ? doc.onRise : doc.onFall) && s.kind === 'float');
    if (!style) return;
    const delta = Math.round((b - a) * 100) / 100;
    floatOff(el, `${delta > 0 ? '+' : ''}${delta}`, theme, style);
  }

  host.appendChild(root);
  for (const id of views.keys()) draw(id);

  // Room for the top and bottom rows: the host's padding, which the board fits inside.
  let watch: ResizeObserver | undefined;
  let stopPad = () => {};
  /** Forgets the room kept for the rows, and keeps it again as they are now. */
  let repad = () => {};
  const before = { top: host.style.paddingTop, bottom: host.style.paddingBottom };
  if (options.reserve && !options.page && typeof ResizeObserver !== 'undefined') {
    const row = (prefix: string) => Math.max(0, ...DOCKS.filter((d) => d.startsWith(prefix)).map((d) => {
      const el = docks.get(d)!;
      return el.childElementCount ? el.offsetHeight : 0;
    }));
    // The room kept never shrinks while the screen keeps its size: a stat's number growing a digit and
    // wrapping a row may push the board once, but the board never jumps back and forth as numbers change.
    let kept = { top: 0, bottom: 0, w: 0, h: 0 };
    const pad = () => {
      const size = { w: host.clientWidth, h: host.clientHeight };
      if (size.w !== kept.w || Math.abs(size.h - kept.h) > 40) kept = { top: 0, bottom: 0, ...size };
      const top = (kept.top = Math.max(kept.top, row('top')));
      const bottom = (kept.bottom = Math.max(kept.bottom, row('bottom')));
      host.style.paddingTop = top ? `${top + 12}px` : before.top;
      host.style.paddingBottom = bottom ? `${bottom + 12}px` : before.bottom;
    };
    // On the next frame, not in the observer's own callback: the board observes the host too, and would loop.
    let frame = 0;
    watch = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(pad);
    });
    stopPad = () => cancelAnimationFrame(frame);
    repad = () => { kept = { top: 0, bottom: 0, w: 0, h: 0 }; pad(); };
    for (const d of DOCKS) if (d.startsWith('top') || d.startsWith('bottom')) watch.observe(docks.get(d)!);
    pad();
  }

  return {
    handles,
    render(values, effects = false) {
      last = values;
      effectsNow = effects;
      for (const id of views.keys()) draw(id);
      effectsNow = false;
    },
    select(id) {
      for (const [wid, view] of views) view.el.classList.toggle('sel', wid === id);
    },
    arrange(list) {
      for (const w of list) {
        const view = views.get(w.id);
        if (!view) continue;
        docks.get(w.dock)?.appendChild(view.el);
        if (view.doc.kind !== 'choice') applyStyle(view.el, view.doc.kind === 'stat' ? view.words : undefined, theme, w);
        draw(w.id);
      }
      repad();
    },
    setAvailable(id, available) {
      if (available ? !unavailable.delete(id) : unavailable.has(id)) return;
      if (!available) unavailable.add(id);
      draw(id);
    },
    setOpen(open) {
      if (!options.page) return;
      if (open) {
        host.appendChild(root); // on top of any page open already
        root.hidden = false;
        // Focus its first button, for the keyboard.
        if (!options.edit) (root.querySelector('button:not(:disabled)') as HTMLElement | null)?.focus({ preventScroll: true });
      } else {
        root.hidden = true;
      }
    },
    save: () => Object.fromEntries([...looks].map(([id, look]) => [id, { ...look }])),
    load(saved) {
      for (const id of looks.keys()) looks.set(id, { ...fresh(id), ...saved[id] });
      for (const id of views.keys()) draw(id);
    },
    reset() {
      for (const id of looks.keys()) looks.set(id, fresh(id));
      for (const id of views.keys()) draw(id);
    },
    destroy() {
      watch?.disconnect();
      stopPad();
      if (options.reserve) { host.style.paddingTop = before.top; host.style.paddingBottom = before.bottom; }
      root.remove();
    },
  };
}
