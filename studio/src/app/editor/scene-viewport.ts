import {
  Component, DestroyRef, type ElementRef, afterNextRender, computed, effect, inject, signal, untracked, viewChild,
} from '@angular/core';
import { MatTooltip } from '@angular/material/tooltip';
import { type Board, CARD_HEIGHT, CARD_WIDTH, routeMap } from '@exterkamp/felt';
import { instanceAt, instanceIds } from '../../project/project';
import { cardText } from '../../project/tutorial';
import { previewScene } from '../../runtime/game';
import { type Hud, createHud } from '../../runtime/hud';
import { boardIn } from '../shared/felt-board';
import { recordsFor } from '../shared/records';
import { PlaySession } from '../shared/play-session';
import { EditorStore, type Selection } from './editor.store';
import { ReachService } from './reach.service';

// The scene, on a real felt board: in edit mode, its layout with a few
// sample cards in every zone, and a handle over each zone and label to
// select and drag; in play mode, the game itself.

interface Handle {
  key: string;
  sel: Selection;
  x: number; y: number; w: number; h: number;
  tag: string | null;
  selected: boolean;
  copy: boolean;
  label: boolean;
  /** The seat colour of an owned zone. */
  color: string | null;
  /** Turned, in degrees: a label's rotation. */
  angle: number;
  /** A point: drawn as a target, not a box. */
  point?: boolean;
}

const SNAPS = [0, 5, 10, 20];

/** One arrow of the edit-mode route map, in board units. */
interface RouteLine {
  key: string;
  path: string;
  /** Where its label sits. */
  lx: number; ly: number;
  label: string;
  /** Everything about it, for the tooltip. */
  title: string;
  unknown: boolean;
}

@Component({
  selector: 'app-scene-viewport',
  imports: [MatTooltip],
  templateUrl: './scene-viewport.html',
  styleUrl: './scene-viewport.scss',
})
export class SceneViewport {
  protected readonly store = inject(EditorStore);
  private readonly destroyRef = inject(DestroyRef);
  private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');
  private readonly wrap = viewChild.required<ElementRef<HTMLElement>>('wrap');
  protected readonly snaps = SNAPS;
  protected readonly reach = inject(ReachService);

  private board: Board | undefined;
  private disposePreview: (() => void) | undefined;
  private frame = 0;
  /** Where the canvas sits in the stage, and units-to-pixels: the handles follow it. */
  protected readonly overlay = signal({ left: 0, top: 0, width: 0, height: 0, scale: 1 });
  protected readonly session = signal<PlaySession | null>(null);
  /** While playing: an arrow from every zone to every zone its cards could go to now, by the rules. */
  protected readonly showRoutes = signal(false);
  /** The table's centre lines, shown while a drag is held on one. */
  protected readonly guides = signal<{ x: boolean; y: boolean }>({ x: false, y: false });

  protected readonly handles = computed<Handle[]>(() => {
    const s = this.store.scene();
    const sel = this.store.selection();
    if (!s) return [];
    const out: Handle[] = [];
    for (const z of s.zones) {
      for (let i = 0; i < z.repeat; i++) {
        const { x, y } = instanceAt(z, i);
        const seat = s.seats.find((x) => x.id === z.owner);
        const marks = seat ? ` · ${seat.id}${z.hidden ? ' 🔒' : ''}` : '';
        out.push({
          key: `z:${z.id}:${i}`, sel: { kind: 'zone', id: z.id },
          x: x - CARD_WIDTH / 2, y: y - CARD_HEIGHT / 2, w: CARD_WIDTH, h: CARD_HEIGHT,
          tag: i === 0 ? `${z.repeat > 1 ? `${z.id} ×${z.repeat}` : z.id}${marks}` : null,
          selected: sel?.kind === 'zone' && sel.id === z.id, copy: i > 0, label: false, color: seat?.color ?? null, angle: 0,
        });
      }
    }
    for (const l of s.labels) {
      // Words: about as wide as they are long (a curve's chord is shorter, but near enough to grab); a shape or picture: its size.
      const lines = l.text.split('\n');
      const w = l.kind === 'text' ? Math.max(20, Math.max(...lines.map((t) => t.length)) * l.size * (0.68 + l.spacing)) : l.width;
      const h = l.kind === 'text' ? l.size * 1.4 * lines.length + Math.min(60, Math.abs(l.arc) ? w * w / (8 * Math.abs(l.arc)) : 0)
        : l.kind === 'shape' && l.shape === 'line' ? Math.max(8, l.stroke + 6) : l.height;
      out.push({
        key: `l:${l.id}`, sel: { kind: 'label', id: l.id }, x: l.x - w / 2, y: l.y - h / 2, w, h,
        tag: l.name || null, selected: sel?.kind === 'label' && sel.id === l.id, copy: false, label: true, color: null, angle: l.angle,
      });
    }
    // Points: a small target each, its name beside it - what is put at it in play is drawn there.
    for (const p of s.points) {
      const r = 12;
      out.push({
        key: `p:${p.name}`, sel: { kind: 'point', id: p.name }, x: p.x - r, y: p.y - r, w: r * 2, h: r * 2,
        tag: p.name, selected: sel?.kind === 'point' && sel.id === p.name, copy: false, label: false, color: null, angle: 0, point: true,
      });
    }
    for (const b of s.buttons) {
      out.push({
        key: `b:${b.id}`, sel: { kind: 'button', id: b.id }, x: b.x - b.width / 2, y: b.y - b.height / 2, w: b.width, h: b.height,
        tag: b.name, selected: sel?.kind === 'button' && sel.id === b.id, copy: false, label: true, color: null, angle: 0,
      });
    }
    return out;
  });

  /**
   * The route map, in edit mode: an arrow from each zone to each one the rules let its cards go to (possible: solid;
   * can't say: dashed) - all of them, or with a zone selected, only its own, both ways.
   */
  protected readonly routeLines = computed<RouteLine[]>(() => {
    const result = this.reach.result();
    const s = this.store.scene();
    if (!this.reach.show() || !result || !s) return [];
    const sel = this.store.selection();
    const focus = sel?.kind === 'zone' ? sel.id : null;
    // In screen pixels, over the board as it is shown: lines and words keep their size however small the board is drawn.
    const k = this.overlay().scale;
    const cardH = CARD_HEIGHT * k;
    const centre = (id: string, i?: number) => {
      const z = s.zones.find((d) => d.id === id)!;
      const at = Array.from({ length: z.repeat }, (_, n) => instanceAt(z, n)).map((p) => ({ x: p.x * k, y: p.y * k }));
      if (i !== undefined) return at[Math.min(i, at.length - 1)];
      return { x: at.reduce((n, p) => n + p.x, 0) / at.length, y: at.reduce((n, p) => n + p.y, 0) / at.length };
    };
    const shown = result.routes.filter((r) => r.verdict !== 'never' && (!focus || r.from === focus || r.to === focus));
    return shown.map((r) => {
      const label = `${r.verdict === 'unknown' ? "can't say" : r.summary.split(' · ')[0].replace(/ \(\d+ of \d+\)$/, '')}${r.verdict === 'possible' && !r.exact ? ' ?' : ''}`;
      const doubts = r.reasons.filter((x) => !x.note).map((x) => `• ${x.text}${x.line ? ` (line ${x.line})` : ''}`);
      const title = [`${r.from} → ${r.to}: ${r.verdict === 'unknown' ? "can't say" : r.summary}`, ...doubts].join('\n');
      if (r.from === r.to) {
        // Pile to pile of one repeated zone: a hop over the top, from the first to the second.
        const a = centre(r.from, 0);
        const b = centre(r.from, 1);
        const top = Math.min(a.y, b.y) - cardH / 2;
        const path = `M ${a.x} ${top} Q ${(a.x + b.x) / 2} ${top - 46} ${b.x} ${top - 4}`;
        return { key: `${r.from}>${r.to}`, path, lx: (a.x + b.x) / 2, ly: top - 30, label, title, unknown: r.verdict === 'unknown' };
      }
      const a = centre(r.from);
      const b = centre(r.to);
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const dx = (b.x - a.x) / len;
      const dy = (b.y - a.y) / len;
      // Beside the arrow back, not on it; and stopping short of the zone, where the head shows.
      const ox = -dy * 6;
      const oy = dx * 6;
      const sx = a.x + dx * 14 + ox;
      const sy = a.y + dy * 14 + oy;
      const ex = b.x - dx * Math.max(14, cardH * 0.35) + ox;
      const ey = b.y - dy * Math.max(14, cardH * 0.35) + oy;
      return { key: `${r.from}>${r.to}`, path: `M ${sx} ${sy} L ${ex} ${ey}`, lx: (sx + ex) / 2 + ox * 1.8, ly: (sy + ey) / 2 + oy * 1.8,
        label, title, unknown: r.verdict === 'unknown' };
    });
  });

  protected readonly sceneSize = computed(() => {
    const s = this.store.scene();
    return s ? `${s.board.width} × ${s.board.height}` : '';
  });
  /** "column ×7 · 35, 190" for whatever is selected. */
  protected readonly selectionInfo = computed(() => {
    const z = this.store.zone();
    if (z) return `${z.id}${z.repeat > 1 ? ` ×${z.repeat}` : ''} · ${z.x}, ${z.y}${this.deckHere(z.id)}`;
    const l = this.store.label();
    if (l) return `${l.name ? `${l.name} · ` : ''}${l.kind === 'text' ? `text "${l.text.split('\n')[0]}"` : l.kind === 'shape' ? l.shape : 'image'} · ${l.x}, ${l.y}${l.angle ? ` · ${l.angle}°` : ''}`;
    const b = this.store.button();
    if (b) return `${b.name} · button · ${b.x}, ${b.y}`;
    const seat = this.store.seat();
    if (seat) return `seat ${seat.id} · ${seat.kind === 'ai' ? 'computer' : 'person'}`;
    const deck = this.store.deck();
    if (deck) return `deck ${deck.id}${deck.startsIn ? ` · starts in ${deck.startsIn}` : ''}`;
    const pt = this.store.point();
    if (pt) return `point ${pt.name} · ${pt.x}, ${pt.y} · ×${pt.scale}`;
    const w = this.store.widget();
    return w ? `screen ${w.kind} ${w.name} · ${w.dock}` : null;
  });

  private deckHere(zoneId: string): string {
    const d = this.store.scene()?.decks.find((x) => x.startsIn === zoneId);
    return d ? ` · starts with ${d.id}` : '';
  }

  constructor() {
    afterNextRender(() => {
      const s = this.store.scene()!;
      this.board = boardIn(this.stage(), { width: s.board.width, height: s.board.height, backgroundColor: s.board.background }, this.destroyRef);
      const ro = new ResizeObserver(() => this.placeOverlay());
      ro.observe(this.board.canvas);
      ro.observe(this.wrap().nativeElement);
      this.destroyRef.onDestroy(() => ro.disconnect());
      this.schedulePreview();
    });
    // The board is outside Angular: redraw it whenever the scene changes.
    effect(() => {
      this.store.scene();
      this.store.page();
      this.store.project()?.theme;
      if (this.store.playing()) return;
      untracked(() => this.schedulePreview());
    });
    // The route map follows the game in play: a new scene's table, and the rules asked again as turns pass.
    effect(() => {
      const session = this.session();
      const on = this.showRoutes();
      session?.scene();
      session?.turn();
      session?.status();
      untracked(() => {
        if (!this.board) return;
        const map = routeMap(this.board);
        if (!session || !on) { map.hide(); return; }
        if (map.shown !== session.game.table) map.show(session.game.table);
        else map.refresh();
      });
    });
    // The selected widget is outlined on the screen.
    effect(() => {
      const sel = this.store.selection();
      untracked(() => { for (const h of [this.hud, this.pageHud]) h?.select(sel?.kind === 'widget' ? sel.id : null); });
    });
    this.destroyRef.onDestroy(() => {
      this.disposeHud();
      cancelAnimationFrame(this.frame);
      this.session()?.stop();
      this.disposePreview?.();
    });
  }

  // #region The edit-mode picture
  private schedulePreview(): void {
    if (!this.board || this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      if (!this.session()) this.rebuildPreview();
    });
  }

  private fitBoard(): void {
    const s = this.store.scene();
    const board = this.board;
    if (!s || !board) return;
    if (board.width !== s.board.width || board.height !== s.board.height) board.resize(s.board.width, s.board.height);
    board.setBackground(s.board.background);
  }

  private rebuildPreview(): void {
    this.disposePreview?.();
    this.disposePreview = undefined;
    this.disposeHud();
    const s = this.store.scene();
    if (!s || !this.board) return;
    this.fitBoard();
    try {
      // A picture still loading redraws the handles when it arrives (its size is known then).
      this.disposePreview = previewScene(this.board, s, () => this.placeOverlay());
    } catch (error) {
      this.store.log('error', `The scene could not be drawn: ${String(error)}`);
    }
    // The screen over it, as it will be in play - templates as written; a click selects.
    const theme = this.store.project()!.theme;
    // Choices show each option as it starts.
    const docs = this.store.project()!.options;
    const asStarts = { docs, value: (id: string) => docs.find((o) => o.id === id)?.initial ?? '', choose: () => undefined };
    this.hud = createHud(this.stage().nativeElement, s.hud, theme, {
      edit: { selected: null, select: (id) => this.store.select({ kind: 'widget', id }) }, reserve: s.hudLayout === 'around', options: asStarts, stats: { docs: this.store.project()!.stats, value: () => '-' },
    });
    // The page being edited, over all of it, as it will open in play.
    const page = this.store.page();
    if (page) {
      this.pageHud = createHud(this.stage().nativeElement, page.widgets, theme, {
        edit: { selected: null, select: (id) => this.store.select({ kind: 'widget', id }) },
        page: { backdrop: page.backdrop, color: page.color, open: true }, options: asStarts, stats: { docs: this.store.project()!.stats, value: () => '-' },
      });
    }
    const sel = this.store.selection();
    for (const h of [this.hud, this.pageHud]) h?.select(sel?.kind === 'widget' ? sel.id : null);
    this.placeOverlay();
  }

  private hud: Hud | undefined;
  private pageHud: Hud | undefined;
  private disposeHud(): void {
    this.hud?.destroy();
    this.pageHud?.destroy();
    this.hud = undefined;
    this.pageHud = undefined;
  }

  private placeOverlay(): void {
    const s = this.store.scene();
    if (!this.board || !s) return;
    const c = this.board.canvas.getBoundingClientRect();
    const w = this.wrap().nativeElement.getBoundingClientRect();
    if (!c.width) return;
    this.overlay.set({ left: c.left - w.left, top: c.top - w.top, width: c.width, height: c.height, scale: c.width / s.board.width });
  }
  // #endregion

  // #region Dragging handles
  protected grab(event: PointerEvent, handle: Handle): void {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    this.store.select(handle.sel);
    const thing = this.store.selected();
    if (thing?.x === undefined || thing.y === undefined) return;
    const start = { x: event.clientX, y: event.clientY, ox: thing.x, oy: thing.y };
    const scale = this.overlay().scale;
    let moved = false;
    const pointer = event.pointerId;
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      const dx = (e.clientX - start.x) / scale;
      const dy = (e.clientY - start.y) / scale;
      if (!moved && Math.hypot(dx, dy) * scale < 3) return;
      moved = true;
      // Within a few pixels of the table's centre line, it is caught there, and the line shows.
      const s = this.store.scene();
      let x = start.ox + dx;
      let y = start.oy + dy;
      const catchAt = 6 / scale;
      const zone = this.store.zone();
      const spanX = zone ? zone.gapX * (zone.repeat - 1) / 2 : 0;
      const spanY = zone ? zone.gapY * (zone.repeat - 1) / 2 : 0;
      const onX = !!s && !e.altKey && Math.abs(x + spanX - s.board.width / 2) < catchAt;
      const onY = !!s && !e.altKey && Math.abs(y + spanY - s.board.height / 2) < catchAt;
      if (onX) x = s!.board.width / 2 - spanX;
      if (onY) y = s!.board.height / 2 - spanY;
      this.guides.set({ x: onX, y: onY });
      this.store.moveSelected(x, y, false, onX || onY);
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      this.guides.set({ x: false, y: false });
      if (moved) this.store.commit();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  protected backgroundDown(event: PointerEvent): void {
    if ((event.target as HTMLElement).closest('.handle') || this.session()) return;
    if (this.store.selection()) this.store.select(null);
  }
  // #endregion

  // #region Play mode
  /** Plays the scene in place, or stops. Answers whether it is now playing. */
  togglePlay(): boolean {
    if (this.session()) {
      this.stop();
      return false;
    }
    const s = this.store.scene();
    if (!s || !this.board) return false;
    this.store.commit();
    this.disposePreview?.();
    this.disposePreview = undefined;
    this.fitBoard();
    this.disposeHud();
    // As the toolbar's Play From says: the game from its start, as a player would have it - or this scene, dealt.
    const project = this.store.project()!;
    const fromStart = this.store.playFrom() === 'start';
    const started = PlaySession.start(this.board, project, (level, text) => this.store.log(level, text),
      { hud: this.stage().nativeElement, sceneId: fromStart ? project.start : s.id, deal: !fromStart, records: recordsFor(project.id) });
    if (!started.ok) {
      for (const p of started.problems) this.store.log('error', p);
      this.store.setLogOpen(true);
      this.rebuildPreview();
      return false;
    }
    this.session.set(started.session);
    this.store.setPlaying(true);
    this.store.log('system', `▶ Playing "${s.name}" (seed ${started.session.game.seed})`);
    return true;
  }

  /** Plays a tutorial of the scene's: playing stops first, if it was. */
  playTutorial(id: string): boolean {
    if (this.session()) this.stop();
    const s = this.store.scene();
    if (!s || !this.board || !s.tutorials.some((t) => t.id === id)) return false;
    this.store.commit();
    this.disposePreview?.();
    this.disposePreview = undefined;
    this.fitBoard();
    this.disposeHud();
    const project = this.store.project()!;
    const started = PlaySession.start(this.board, project, (level, text) => this.store.log(level, text),
      { hud: this.stage().nativeElement, sceneId: s.id, tutorial: id, records: recordsFor(project.id) });
    if (!started.ok) {
      for (const p of started.problems) this.store.log('error', p);
      this.store.setLogOpen(true);
      this.rebuildPreview();
      return false;
    }
    this.session.set(started.session);
    this.store.setPlaying(true);
    return true;
  }

  /** The table in play, every zone copy's cards with their facing - a tutorial's deal. None while nothing is played. */
  captureTable(): { zone: string; index: number; cards: string }[] | undefined {
    const session = this.session();
    const scene = session?.scene();
    if (!session || !scene) return undefined;
    return scene.zones.flatMap((z) => instanceIds(z).map((copy, index) => {
      const zone = session.game.table.zone(copy);
      return { zone: z.id, index, cards: (zone?.list ?? []).map((c) => cardText(c.card, true)).join(' ') };
    }));
  }

  undoGame(): void { this.session()?.undo(); }
  redoGame(): void { this.session()?.redo(); }

  stop(): void {
    const session = this.session();
    if (!session) return;
    session.stop();
    this.session.set(null);
    this.store.setPlaying(false);
    this.rebuildPreview();
  }
  // #endregion

  protected setSnap(value: string): void {
    this.store.setSnap(Number(value));
  }
}
