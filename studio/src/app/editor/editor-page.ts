import { Component, DestroyRef, type OnInit, computed, effect, inject, input, isDevMode, signal, viewChild } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { MatDivider } from '@angular/material/divider';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { MatTooltip } from '@angular/material/tooltip';
import { Router, RouterLink } from '@angular/router';
import { BOARD_PRESETS } from '../../project/project';
import { downloadProject } from '../../project/store';
import { dialogs } from '../shared/dialogs';
import { DetailsPanel } from './details-panel';
import { ReachService } from './reach.service';
import { EditorStore, type Tab } from './editor.store';
import { BuildPanel } from './build-panel';
import { DevicesPanel } from './devices-panel';
import { UiDesignPanel } from './ui-design-panel';
import { ParticlesPanel } from './particles-panel';
import { StatsPanel } from './stats-panel';
import { TutorialPanel } from './tutorial-panel';
import { ChipEditor } from './chip-editor';
import { AnimationEditor } from './animation-editor';
import { DeckEditor } from './deck-editor';
import { FlowPanel } from './flow-panel';
import { OutlinerPanel } from './outliner-panel';
import { OutputLog } from './output-log';
import { ReferencePanel } from './reference-panel';
import { SceneViewport } from './scene-viewport';
import { ScriptPanel } from './script-panel';
import { WorldPanel } from './world-panel';

// The editor, laid out as Unreal Editor is:
//
//   menu bar      File, Edit, Window; the project's name
//   toolbar       save, undo/redo, the scene, Play
//   left drawer   Place, Scenes, Outliner
//   centre        documents (Viewport, Script) over the Output Log
//   right drawer  Details, World Settings, Reference
//   status bar    drawer toggles, counts, saving
//
// Both drawers and the log resize by their splitters and close; the layout
// is remembered in this browser. On a narrow screen the drawers slide over
// the viewport instead, one at a time.

interface Layout { left: boolean; right: boolean; leftW: number; rightW: number; logH: number }
const LAYOUT_KEY = 'felt-studio-layout';
const DEFAULT_LAYOUT: Layout = { left: true, right: true, leftW: 250, rightW: 340, logH: 170 };

function readLayout(): Layout {
  try {
    return { ...DEFAULT_LAYOUT, ...JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? '{}') };
  } catch {
    return DEFAULT_LAYOUT;
  }
}

@Component({
  selector: 'app-editor-page',
  imports: [
    MatMenu, MatMenuItem, MatMenuTrigger, MatTooltip, MatDivider, RouterLink, SceneViewport, OutlinerPanel, DetailsPanel,
    WorldPanel, ReferencePanel, ScriptPanel, OutputLog, FlowPanel, BuildPanel, DevicesPanel, UiDesignPanel, ParticlesPanel, StatsPanel, TutorialPanel, DeckEditor, ChipEditor, AnimationEditor,
  ],
  providers: [EditorStore, ReachService],
  templateUrl: './editor-page.html',
  styleUrl: './editor-page.scss',
  host: { '(window:keydown)': 'onKey($event)' },
})
export class EditorPage implements OnInit {
  /** From the route: /edit/:projectId. */
  readonly projectId = input.required<string>();
  protected readonly store = inject(EditorStore);
  private readonly router = inject(Router);
  private readonly title = inject(Title);
  private readonly ask = dialogs();
  private readonly viewport = viewChild(SceneViewport);

  // #region Layout: drawers, splitters, remembered
  private readonly narrowQuery = matchMedia('(max-width: 900px)');
  protected readonly narrow = signal(this.narrowQuery.matches);
  protected readonly layout = signal<Layout>(readLayout());
  /** On a narrow screen, which drawer is slid out over the viewport, if any. */
  protected readonly overlay = signal<'left' | 'right' | null>(null);
  protected readonly leftOpen = computed(() => (this.narrow() ? this.overlay() === 'left' : this.layout().left));
  protected readonly rightOpen = computed(() => (this.narrow() ? this.overlay() === 'right' : this.layout().right));
  protected readonly columns = computed(() => {
    if (this.narrow()) return 'minmax(0, 1fr)';
    const l = this.layout();
    return `${l.left ? `${l.leftW}px 4px ` : ''}minmax(0, 1fr)${l.right ? ` 4px ${l.rightW}px` : ''}`;
  });
  protected readonly rows = computed(() => (this.store.logOpen() ? `auto minmax(0, 1fr) 4px ${this.layout().logH}px` : 'auto minmax(0, 1fr)'));
  // #endregion

  /** Which scripts have problems: 'script' for the scene's, an object's key, and each rule's zone's key. */
  protected readonly problemParts = computed(() => {
    const c = this.store.compiled();
    if (!c || c.ok) return new Set<string>();
    return new Set(c.problems.map((p) => (p.part === 'script' ? 'script' : p.part === 'object' ? p.object! : `zone:${p.zone}`)));
  });

  protected readonly saveText = computed(() => ({
    saved: 'All saved', editing: 'Unsaved changes', saving: 'Saving…', failed: 'Save failed!',
  })[this.store.save()]);
  protected readonly counts = computed(() => {
    const s = this.store.scene();
    return s ? `${s.zones.length} zones · ${s.zones.reduce((n, z) => n + z.repeat, 0)} piles · ${s.labels.length} labels` : '';
  });

  constructor() {
    // The page's title follows the project's name.
    effect(() => {
      const name = this.store.project()?.name;
      if (name !== undefined) this.title.setTitle(`${name} — felt studio`);
    });
    // The layout is kept in this browser.
    effect(() => {
      try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(this.layout())); } catch { /* private mode: not remembered */ }
    });
    const onNarrow = (e: MediaQueryListEvent) => { this.narrow.set(e.matches); this.overlay.set(null); };
    this.narrowQuery.addEventListener('change', onNarrow);
    inject(DestroyRef).onDestroy(() => this.narrowQuery.removeEventListener('change', onNarrow));
  }

  ngOnInit(): void {
    void this.store.load(this.projectId());
    // For the smoke test and the console, in development only.
    if (isDevMode()) (window as unknown as Record<string, unknown>)['__editor'] = { store: this.store, viewport: this.viewport };
  }

  // #region Drawers
  protected toggleDrawer(side: 'left' | 'right'): void {
    if (this.narrow()) {
      this.overlay.update((o) => (o === side ? null : side));
      return;
    }
    this.layout.update((l) => ({ ...l, [side]: !l[side] }));
  }

  protected showTab(tab: Tab): void {
    this.store.setTab(tab);
    if (!this.rightOpen()) this.toggleDrawer('right');
  }

  /** Drags a splitter: the left or right drawer's width, or the log's height. */
  protected split(event: PointerEvent, which: 'leftW' | 'rightW' | 'logH'): void {
    if (event.button !== 0) return;
    event.preventDefault();
    const start = { x: event.clientX, y: event.clientY, size: this.layout()[which] };
    const target = event.target as HTMLElement;
    target.setPointerCapture(event.pointerId);
    const limits = { leftW: [160, 520], rightW: [240, 640], logH: [60, 600] } as const;
    const move = (e: PointerEvent) => {
      const delta = which === 'leftW' ? e.clientX - start.x : which === 'rightW' ? start.x - e.clientX : start.y - e.clientY;
      const [min, max] = limits[which];
      this.layout.update((l) => ({ ...l, [which]: Math.round(Math.min(max, Math.max(min, start.size + delta))) }));
    };
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  }

  /** Arrow keys on a focused splitter move it, for the keyboard. */
  protected splitKey(event: KeyboardEvent, which: 'leftW' | 'rightW' | 'logH'): void {
    const sign = { ArrowLeft: which === 'leftW' ? -1 : 1, ArrowRight: which === 'leftW' ? 1 : -1, ArrowUp: 1, ArrowDown: -1 }[event.key];
    if (!sign) return;
    event.preventDefault();
    this.layout.update((l) => ({ ...l, [which]: Math.max(60, l[which] + sign * 16) }));
  }
  // #endregion

  protected togglePlay(): void {
    this.store.setDoc('viewport');
    this.viewport()?.togglePlay();
  }

  /** Plays one of the scene's tutorials, from its deal, in the viewport. */
  protected playTutorial(id: string): void {
    this.store.setDoc('viewport');
    this.viewport()?.playTutorial(id);
  }

  /** The game in play's table becomes a tutorial's deal: every zone's cards, as they lie. */
  protected captureTable(id: string): void {
    const arrange = this.viewport()?.captureTable();
    if (!arrange) { this.store.log('error', 'Nothing is being played: Play the scene, play to where the tutorial should begin, then take its table.'); return; }
    this.store.updateTutorial(id, { arrange }, true);
    this.store.log('system', `The tutorial deals the table as it is now: ${arrange.length} zone${arrange.length === 1 ? '' : 's'} arranged.`);
  }

  protected exportFile(): void {
    this.store.commit();
    const p = this.store.project();
    if (p) downloadProject(p);
  }

  protected async playAlone(): Promise<void> {
    await this.store.saveNow();
    void this.router.navigate(['/play', this.projectId()]);
  }

  protected async addScene(): Promise<void> {
    const s = this.store.scene();
    const preset = Object.entries(BOARD_PRESETS).find(([, p]) => p.width === s?.board.width && p.height === s?.board.height)?.[0] ?? 'portrait';
    const answer = await this.ask.nameAndTable({
      title: 'New scene', name: `Scene ${(this.store.project()?.scenes.length ?? 0) + 1}`, preset, action: 'Add scene',
    });
    if (!answer) return;
    this.viewport()?.stop();
    this.store.addScene(answer.name || 'Scene', { ...BOARD_PRESETS[answer.preset], background: s?.board.background ?? '#13463a' });
  }

  protected switchScene(id: string): void {
    this.viewport()?.stop();
    this.store.switchScene(id);
  }

  protected undo(): void {
    this.viewport()?.stop();
    this.store.undo();
  }

  protected redo(): void {
    this.viewport()?.stop();
    this.store.redo();
  }

  // #region Keys
  protected onKey(key: KeyboardEvent): void {
    const mod = key.ctrlKey || key.metaKey;
    const letter = key.key.toLowerCase();
    if (mod && key.key === 'Enter') { key.preventDefault(); this.togglePlay(); return; }
    if (mod && letter === 's') { key.preventDefault(); this.store.commit(); void this.store.saveNow(); return; }
    const target = key.target as HTMLElement | null;
    const typing = !!target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
    if (typing || document.querySelector('.cdk-overlay-container .mat-mdc-dialog-container')) return;
    // While playing, ctrl+z is the game's.
    if (this.store.playing()) {
      const session = this.viewport();
      if (mod && (letter === 'z' || letter === 'y')) {
        key.preventDefault();
        if (key.shiftKey || letter === 'y') session?.redoGame();
        else session?.undoGame();
      }
      return;
    }
    if (mod && (letter === 'z' || letter === 'y')) {
      key.preventDefault();
      if (key.shiftKey || letter === 'y') this.redo();
      else this.undo();
      return;
    }
    if (mod && letter === 'd') { key.preventDefault(); this.store.duplicateSelected(); return; }
    if (key.key === 'Escape') { this.store.select(null); return; }
    const thing = this.store.selected();
    if (!thing) return;
    if (key.key === 'Delete' || key.key === 'Backspace') { key.preventDefault(); this.store.removeSelected(); return; }
    if (thing.x === undefined || thing.y === undefined) return;
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const dir = arrows[key.key];
    if (!dir) return;
    key.preventDefault();
    const by = (key.shiftKey ? 10 : 1) * (this.store.snap() || 1);
    this.store.moveSelected(thing.x + dir[0] * by, thing.y + dir[1] * by);
    clearTimeout(this.nudgeTimer);
    this.nudgeTimer = setTimeout(() => this.store.commit(), 500);
  }
  private nudgeTimer: ReturnType<typeof setTimeout> | undefined;
  // #endregion
}
