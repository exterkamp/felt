import type { Rect } from '../core/stack.js';
import { BODY_FONT, DISPLAY_FONT } from '../core/fonts.js';
import type { Board } from '../scene/board.js';
import { announcerOf } from './announce.js';
import { prefersReducedMotion } from './motion.js';

// A spotlight: the whole table dimmed except a hole or two, cut round what a
// step of a tutorial is about - "drag the seven onto the eight" with the
// seven and the eight lit and everything else dark - and a caption beside
// the holes, saying it, with Back and Next.
//
// **Drawn in the DOM, over the canvas**, as toasts are (see toast.ts): a
// layer the board's size in board units, scaled to the canvas as shown. The
// dark is one SVG path, the board's rectangle with each hole cut out of it
// (even-odd), so the holes are really holes: the dark takes the pointer
// everywhere but there, and what is under a hole - the card to drag, the
// pile to tap - is played as ever. Nothing else is reached through it.
//
// **Holes follow what they are round.** A target is a zone (its bounds,
// with room for the next card), a card, or a rectangle in board units, and
// is measured again before every frame the board draws: a hole round a card
// in flight goes with it.
//
// The geometry - a hole's shape round its target, the dark's path, where the
// caption goes so that it covers no hole - is plain functions, below.

/** What a hole is cut round: anything with bounds (a zone), anything with a place and a size (a card), or a rectangle. */
export type SpotTarget =
  | { bounds(): Rect }
  | { readonly x: number; readonly y: number; readonly displayWidth: number; readonly displayHeight: number }
  | Rect;

export type SpotShape = 'circle' | 'rect';

/** A hole, as cut: a circle (cx, cy, r) or a rounded rectangle. */
export type SpotHole =
  | { shape: 'circle'; cx: number; cy: number; r: number }
  | { shape: 'rect'; x: number; y: number; width: number; height: number; radius: number };

export interface SpotStep {
  /** Its heading: "Building down". */
  title?: string;
  /** What it says. */
  text: string;
  /** What is lit. None: the whole table is dark, the caption in the middle (an introduction, a last word). */
  targets?: readonly SpotTarget[];
  /** The holes' shape. Default 'circle'. */
  shape?: SpotShape;
  /** Room round each target, board units. Default 10. */
  pad?: number;
  /** How dark the rest is, 0 to 1. Default 0.62. */
  dim?: number;
  /** "2 of 6", in a corner of the caption. */
  counter?: string;
  /** The Next button's words, or false for none - the step waits on the player instead. Default 'Next'. */
  next?: string | false;
  /** A Back button. */
  back?: boolean;
  /** The words of the way out - 'Skip' - or false for none. Default 'Skip'. */
  skip?: string | false;
  /** A line under the text in the caption's accent: what to do now - "Drag the 7 onto the 8". */
  hint?: string;
  /** The dark takes the pointer, but for the holes. Default true; false lets the whole table be played. */
  block?: boolean;
}

export interface SpotHandlers {
  next?(): void;
  back?(): void;
  skip?(): void;
}

const PAD = 10;
const DIM = 0.62;
const CAPTION_WIDTH = 300;
const MARGIN = 14;
const GAP = 16;

/** A plain rectangle - not a node, which has a width and a height too, but is placed by its middle. */
const isRect = (t: SpotTarget): t is Rect => 'width' in t && 'height' in t && !('bounds' in t) && !('displayWidth' in t);

/** Where a target is on the board, now. */
export function targetRect(target: SpotTarget): Rect {
  if ('bounds' in target && typeof target.bounds === 'function') return target.bounds();
  if (isRect(target)) return { x: target.x, y: target.y, width: target.width, height: target.height };
  const t = target as { x: number; y: number; displayWidth: number; displayHeight: number };
  return { x: t.x - t.displayWidth / 2, y: t.y - t.displayHeight / 2, width: t.displayWidth, height: t.displayHeight };
}

/** The hole round a rectangle: a circle through its corners, or the rectangle grown by `pad`. */
export function holeAround(rect: Rect, shape: SpotShape = 'circle', pad = PAD): SpotHole {
  if (shape === 'circle') {
    return { shape, cx: rect.x + rect.width / 2, cy: rect.y + rect.height / 2, r: Math.hypot(rect.width, rect.height) / 2 + pad };
  }
  return { shape, x: rect.x - pad, y: rect.y - pad, width: rect.width + pad * 2, height: rect.height + pad * 2, radius: Math.min(14, pad + 4) };
}

/** A hole's box. */
export function holeBox(hole: SpotHole): Rect {
  return hole.shape === 'circle'
    ? { x: hole.cx - hole.r, y: hole.cy - hole.r, width: hole.r * 2, height: hole.r * 2 }
    : { x: hole.x, y: hole.y, width: hole.width, height: hole.height };
}

const n = (v: number) => String(Math.round(v * 100) / 100);

/** The dark: the board's rectangle, each hole cut out of it - an SVG path to fill even-odd. */
export function darkPath(width: number, height: number, holes: readonly SpotHole[]): string {
  let d = `M0 0H${n(width)}V${n(height)}H0Z`;
  for (const h of holes) {
    if (h.shape === 'circle') {
      d += `M${n(h.cx - h.r)} ${n(h.cy)}a${n(h.r)} ${n(h.r)} 0 1 0 ${n(h.r * 2)} 0a${n(h.r)} ${n(h.r)} 0 1 0 ${n(-h.r * 2)} 0Z`;
    } else {
      const r = Math.min(h.radius, h.width / 2, h.height / 2);
      d += `M${n(h.x + r)} ${n(h.y)}H${n(h.x + h.width - r)}a${n(r)} ${n(r)} 0 0 1 ${n(r)} ${n(r)}V${n(h.y + h.height - r)}`
        + `a${n(r)} ${n(r)} 0 0 1 ${n(-r)} ${n(r)}H${n(h.x + r)}a${n(r)} ${n(r)} 0 0 1 ${n(-r)} ${n(-r)}V${n(h.y + r)}`
        + `a${n(r)} ${n(r)} 0 0 1 ${n(r)} ${n(-r)}Z`;
    }
  }
  return d;
}

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * Where the caption goes: below the holes, else above, else beside them -
 * the first place it fits on the board covering none of them; failing all,
 * wherever covers the least. With no holes, the middle of the board.
 */
export function placeCaption(board: { width: number; height: number }, holes: readonly SpotHole[], caption: { width: number; height: number },
  margin = MARGIN, gap = GAP): { x: number; y: number; side: 'middle' | 'below' | 'above' | 'right' | 'left' } {
  const w = Math.min(caption.width, board.width - margin * 2);
  const h = caption.height;
  const clampX = (x: number) => Math.max(margin, Math.min(board.width - margin - w, x));
  const clampY = (y: number) => Math.max(margin, Math.min(board.height - margin - h, y));
  if (!holes.length) return { x: clampX((board.width - w) / 2), y: clampY((board.height - h) / 2), side: 'middle' };
  const boxes = holes.map(holeBox);
  const all = {
    x: Math.min(...boxes.map((b) => b.x)), y: Math.min(...boxes.map((b) => b.y)),
    right: Math.max(...boxes.map((b) => b.x + b.width)), bottom: Math.max(...boxes.map((b) => b.y + b.height)),
  };
  const cx = (all.x + all.right) / 2;
  const cy = (all.y + all.bottom) / 2;
  const tries = [
    { side: 'below' as const, x: clampX(cx - w / 2), y: all.bottom + gap },
    { side: 'above' as const, x: clampX(cx - w / 2), y: all.y - gap - h },
    { side: 'right' as const, x: all.right + gap, y: clampY(cy - h / 2) },
    { side: 'left' as const, x: all.x - gap - w, y: clampY(cy - h / 2) },
  ];
  const fits = (t: { x: number; y: number }) => t.x >= margin - 0.5 && t.y >= margin - 0.5
    && t.x + w <= board.width - margin + 0.5 && t.y + h <= board.height - margin + 0.5;
  const covered = (t: { x: number; y: number }) => boxes.filter((b) => overlaps({ x: t.x, y: t.y, width: w, height: h }, b)).length;
  const clean = tries.find((t) => fits(t) && !covered(t));
  if (clean) return clean;
  // Nowhere clean: on the board, covering as few holes as can be.
  const onBoard = tries.map((t) => ({ ...t, x: clampX(t.x), y: clampY(t.y) }));
  onBoard.sort((a, b) => covered(a) - covered(b));
  return onBoard[0];
}

/**
 * The board's spotlight: one each, made on first use (`spotlightOf(board)`).
 * Shows one step at a time; `hide()` takes it all away.
 */
export class Spotlight {
  /** The box over the canvas, exactly where the canvas is shown. */
  readonly overlay: HTMLElement;
  /** Inside it, the board's own size in board units, scaled to the canvas. */
  readonly layer: HTMLElement;
  private readonly svg: SVGSVGElement;
  private readonly dark: SVGPathElement;
  private readonly rings: SVGGElement;
  private readonly caption: HTMLElement;
  private step: SpotStep | undefined;
  private handlers: SpotHandlers = {};
  private drawn = '';
  private destroyed = false;
  private readonly resize?: ResizeObserver;
  private readonly unlisten: (() => void)[] = [];

  constructor(readonly board: Board) {
    const overlay = document.createElement('div');
    overlay.className = 'felt-spotlight';
    Object.assign(overlay.style, {
      position: 'absolute', left: '0', top: '0', width: '0', height: '0', pointerEvents: 'none', overflow: 'hidden', zIndex: '6', display: 'none',
    } as Partial<CSSStyleDeclaration>);
    const layer = document.createElement('div');
    layer.className = 'felt-spotlight__board';
    Object.assign(layer.style, {
      position: 'absolute', left: '0', top: '0', width: `${board.width}px`, height: `${board.height}px`, transformOrigin: '0 0',
    } as Partial<CSSStyleDeclaration>);
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('width', String(board.width));
    svg.setAttribute('height', String(board.height));
    svg.setAttribute('viewBox', `0 0 ${board.width} ${board.height}`);
    Object.assign(svg.style, { position: 'absolute', left: '0', top: '0', pointerEvents: 'none', overflow: 'visible' } as Partial<CSSStyleDeclaration>);
    const dark = document.createElementNS(NS, 'path');
    dark.setAttribute('fill-rule', 'evenodd');
    dark.style.transition = prefersReducedMotion() ? 'none' : 'd 260ms ease, fill-opacity 200ms ease';
    const rings = document.createElementNS(NS, 'g');
    rings.setAttribute('class', 'felt-spotlight__rings');
    svg.append(dark, rings);
    // The words: a real box of text and buttons, the page's to read and to tab to.
    const caption = document.createElement('div');
    caption.className = 'felt-spotlight__caption';
    caption.setAttribute('role', 'dialog');
    caption.setAttribute('aria-label', 'Tutorial');
    Object.assign(caption.style, {
      position: 'absolute', boxSizing: 'border-box', width: `${CAPTION_WIDTH}px`, padding: '14px 16px 12px', borderRadius: '12px',
      background: '#fbf7ec', color: '#1d2a24', boxShadow: '0 10px 30px rgba(0,0,0,0.45)', font: `17px/1.4 ${BODY_FONT}`, pointerEvents: 'auto',
      transition: prefersReducedMotion() ? 'none' : 'left 260ms ease, top 260ms ease, opacity 160ms ease',
    } as Partial<CSSStyleDeclaration>);
    layer.append(svg, caption);
    overlay.appendChild(layer);
    board.canvas.after(overlay);
    this.overlay = overlay;
    this.layer = layer;
    this.svg = svg;
    this.dark = dark;
    this.rings = rings;
    this.caption = caption;
    if (!document.getElementById('felt-spotlight-style')) {
      const style = document.createElement('style');
      style.id = 'felt-spotlight-style';
      style.textContent = SPOTLIGHT_CSS;
      document.head.appendChild(style);
    }

    if (typeof ResizeObserver !== 'undefined') {
      this.resize = new ResizeObserver(() => this.align());
      this.resize.observe(board.parent);
      this.resize.observe(board.canvas);
    }
    const onResize = () => this.align();
    window.addEventListener('resize', onResize);
    this.unlisten.push(() => window.removeEventListener('resize', onResize));
    const onKey = (e: KeyboardEvent) => this.key(e);
    window.addEventListener('keydown', onKey);
    this.unlisten.push(() => window.removeEventListener('keydown', onKey));
    const onRebuilt = () => { board.canvas.after(this.overlay); this.align(); };
    board.on('rebuilt', onRebuilt);
    this.unlisten.push(() => board.off('rebuilt', onRebuilt));
    // Holes follow their targets: measured before every frame drawn, redrawn only when they moved.
    board.beforeRender(() => { if (this.step) this.layout(); });
    board.once('destroy', () => this.destroy());
    this.align();
  }

  /** The step showing, if one is. */
  get shown(): SpotStep | undefined { return this.step; }

  /** Shows a step - the dark, its holes, its caption - in place of any before it. */
  show(step: SpotStep, handlers: SpotHandlers = {}): void {
    if (this.destroyed) return;
    this.step = step;
    this.handlers = handlers;
    this.overlay.style.display = '';
    this.layer.style.width = `${this.board.width}px`;
    this.layer.style.height = `${this.board.height}px`;
    this.svg.setAttribute('width', String(this.board.width));
    this.svg.setAttribute('height', String(this.board.height));
    this.svg.setAttribute('viewBox', `0 0 ${this.board.width} ${this.board.height}`);
    this.dark.setAttribute('fill', '#000');
    this.dark.setAttribute('fill-opacity', String(step.dim ?? DIM));
    this.dark.style.pointerEvents = step.block === false ? 'none' : 'auto';
    this.fill(step);
    this.drawn = '';
    this.align();
    this.layout();
    const said = [step.title, step.text, step.hint].filter(Boolean).join('. ');
    if (said) announcerOf(this.board.engine).announce(said, { politeness: 'polite' });
    (this.caption.querySelector<HTMLButtonElement>('[data-act="next"]'))?.focus({ preventScroll: true });
  }

  /** Takes the spotlight away. */
  hide(): void {
    this.step = undefined;
    this.handlers = {};
    this.overlay.style.display = 'none';
    this.caption.replaceChildren();
    this.rings.replaceChildren();
    this.drawn = '';
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.hide();
    this.resize?.disconnect();
    for (const off of this.unlisten) off();
    this.overlay.remove();
    this.board.services.delete('felt:spotlight');
  }

  /** Puts the layer exactly over the canvas, at the scale the canvas is shown. */
  align(): void {
    if (this.destroyed) return;
    const canvas = this.board.canvas;
    const scale = canvas.offsetWidth / this.board.width;
    if (!(scale > 0)) return;
    Object.assign(this.overlay.style, {
      left: `${canvas.offsetLeft}px`, top: `${canvas.offsetTop}px`, width: `${canvas.offsetWidth}px`, height: `${canvas.offsetHeight}px`,
    });
    this.layer.style.transform = `scale(${scale})`;
  }

  /** The holes where their targets are now, and the caption out of their way. */
  private layout(): void {
    const step = this.step;
    if (!step) return;
    const holes = (step.targets ?? []).map((t) => holeAround(targetRect(t), step.shape ?? 'circle', step.pad ?? PAD));
    const key = JSON.stringify(holes) + this.caption.offsetHeight;
    if (key === this.drawn) return;
    this.drawn = key;
    this.dark.setAttribute('d', darkPath(this.board.width, this.board.height, holes));
    const NS = 'http://www.w3.org/2000/svg';
    this.rings.replaceChildren(...holes.map((h) => {
      const ring = h.shape === 'circle' ? document.createElementNS(NS, 'circle') : document.createElementNS(NS, 'rect');
      if (h.shape === 'circle') { ring.setAttribute('cx', n(h.cx)); ring.setAttribute('cy', n(h.cy)); ring.setAttribute('r', n(h.r)); }
      else {
        ring.setAttribute('x', n(h.x)); ring.setAttribute('y', n(h.y)); ring.setAttribute('width', n(h.width)); ring.setAttribute('height', n(h.height));
        ring.setAttribute('rx', n(h.radius));
      }
      ring.setAttribute('class', 'felt-spotlight__ring');
      return ring;
    }));
    const at = placeCaption(this.board, holes, { width: CAPTION_WIDTH, height: this.caption.offsetHeight || 140 });
    this.caption.style.width = `${Math.min(CAPTION_WIDTH, this.board.width - MARGIN * 2)}px`;
    this.caption.style.left = `${at.x}px`;
    this.caption.style.top = `${at.y}px`;
    this.caption.dataset['side'] = at.side;
  }

  private fill(step: SpotStep): void {
    const el = (tag: string, cls: string, text?: string) => {
      const e = document.createElement(tag);
      e.className = `felt-spotlight__${cls}`;
      if (text !== undefined) e.textContent = text;
      return e;
    };
    const parts: HTMLElement[] = [];
    if (step.counter) parts.push(el('div', 'counter', step.counter));
    if (step.title) {
      const t = el('div', 'title', step.title);
      t.style.font = `700 21px/1.2 ${DISPLAY_FONT}`;
      parts.push(t);
    }
    parts.push(el('div', 'text', step.text));
    if (step.hint) parts.push(el('div', 'hint', step.hint));
    const bar = el('div', 'bar');
    const button = (act: 'next' | 'back' | 'skip', words: string) => {
      const b = el('button', act, words) as HTMLButtonElement;
      b.type = 'button';
      b.dataset['act'] = act;
      b.addEventListener('click', (e) => { e.stopPropagation(); this.press(act); });
      return b;
    };
    const skip = step.skip ?? 'Skip';
    if (skip !== false) bar.append(button('skip', skip));
    const spacer = el('span', 'spacer');
    bar.append(spacer);
    if (step.back) bar.append(button('back', 'Back'));
    const next = step.next ?? 'Next';
    if (next !== false) bar.append(button('next', next));
    parts.push(bar);
    this.caption.replaceChildren(...parts);
  }

  private press(act: 'next' | 'back' | 'skip'): void {
    const step = this.step;
    if (!step) return;
    if (act === 'next' && step.next === false) return;
    if (act === 'back' && !step.back) return;
    if (act === 'skip' && step.skip === false) return;
    this.handlers[act]?.();
  }

  private key(e: KeyboardEvent): void {
    if (!this.step || e.defaultPrevented) return;
    const target = e.target as HTMLElement | null;
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    // Enter on a focused button is that button's own click.
    if (target?.tagName === 'BUTTON' && e.key === 'Enter') return;
    const act = e.key === 'ArrowRight' || e.key === 'Enter' ? 'next' : e.key === 'ArrowLeft' ? 'back' : e.key === 'Escape' ? 'skip' : undefined;
    if (!act) return;
    e.preventDefault();
    this.press(act);
  }
}

const SPOTLIGHT_CSS = `
.felt-spotlight__ring { fill: none; stroke: #ffd166; stroke-width: 3; animation: felt-spot-pulse 1.4s ease-in-out infinite; }
@keyframes felt-spot-pulse { 0%, 100% { stroke-opacity: 0.95; } 50% { stroke-opacity: 0.35; } }
@media (prefers-reduced-motion: reduce) { .felt-spotlight__ring { animation: none; } }
.felt-spotlight__counter { float: right; font-size: 13px; opacity: 0.6; margin-inline-start: 8px; }
.felt-spotlight__title { margin-bottom: 4px; }
.felt-spotlight__text { white-space: pre-line; }
.felt-spotlight__hint { margin-top: 8px; font-weight: 600; color: #8a5a00; }
.felt-spotlight__bar { display: flex; align-items: center; gap: 8px; margin-top: 12px; }
.felt-spotlight__spacer { flex: 1; }
.felt-spotlight__bar button { font: 600 15px/1 inherit; font-family: inherit; border-radius: 8px; padding: 9px 14px; cursor: pointer; border: 0; }
.felt-spotlight__next { background: #1f6b4a; color: #fff; }
.felt-spotlight__back { background: #e6dfcb; color: #1d2a24; }
.felt-spotlight__skip { background: none; color: #1d2a24; opacity: 0.7; padding-inline: 4px !important; }
.felt-spotlight__bar button:focus-visible { outline: 3px solid #ffd166; outline-offset: 2px; }
`;

/** The board's spotlight, made (with its layer over the canvas) on first use. */
export function spotlightOf(board: Board): Spotlight {
  let spot = board.services.get('felt:spotlight') as Spotlight | undefined;
  if (!spot) board.services.set('felt:spotlight', (spot = new Spotlight(board)));
  return spot;
}
