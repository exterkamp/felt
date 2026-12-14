import { type StepDoc, type TutorialDoc, newStep, newTutorial } from '../../project/tutorial';
import { computed } from '@angular/core';
import { patchState, signalStore, withComputed, withHooks, withMethods, withState } from '@ngrx/signals';
import { compileScene } from '../../project/compile';
import {
  type ButtonDoc, type DeckDoc, type LabelDoc, type ProjectDoc, type SceneDoc, type SeatDoc, type ZoneDoc, cloneProject,
  type BuildSettings, type MarkKind, type ObjectRef, type OptionDoc, type PageDoc, type WidgetDoc, newOption, styleKindOf, findObjectIn, removeReferences, newPage, newPageWidget, pageOf, projectObjects, type WidgetKind, findObject, freshZoneName, newButton, newDeck, newLabel, newWidget, newId, newScene, newSeat, newZone, objectKey, readProject, sceneObjects,
} from '../../project/project';
import { link as flowLink, unlink as flowUnlink } from '../../project/flow';
import type { ChipsDoc } from '../../project/chips';
import type { ClipDoc } from '../../project/animations';
import { PARTICLE_PRESETS, type ParticleDoc, particleFrom } from '../../project/particles';
import { type StatDoc, newStat } from '../../project/stats';
import { DEFAULT_STYLE, type StyleKind, THEME_PRESETS, type UiStyle, type UiTheme, copyStyle, feltTheme, styleUsers } from '../../project/ui-theme';
import { type HookDoc, type ObjectKind, hookStub } from '../../project/hooks';
import { loadProject, saveProject } from '../../project/store';
import type { BoardDoc } from '../../project/project';
import {
  LABEL_PLACE, type LayoutDoc, POINT_PLACE, type PointDoc, WIDGET_PLACE, ZONE_PLACE, laidOut, newLayout, splitPatch,
} from '../../project/layouts';

// The editor's state, one per open editor: the project being edited, which
// scene and what in it is selected, undo, saving, and the console.
//
// Every edit goes through `edit()`: it copies the project, changes the copy,
// and puts it back - so the signals see a new project and everything that
// shows it redraws. Undo keeps whole-project snapshots, one per finished
// edit; the steps of a drag or of typing are made with `commit: false` and
// committed when they finish.

/** The right drawer's tabs. */
export type Tab = 'details' | 'world' | 'reference' | 'build';
/**
 * The centre's document tabs: the viewport, the scene's script, or an
 * object's script by its key (`zone:discard`).
 */
export type Doc = 'viewport' | 'script' | 'flow' | 'devices' | 'ui' | 'particles' | 'stats' | 'tutorials' | 'decks' | 'chips' | 'animations' | `${ObjectKind}:${string}`;
export type Selection = { kind: 'zone' | 'label' | 'button' | 'seat' | 'deck' | 'widget' | 'page' | 'point'; id: string };
export type LogLevel = 'info' | 'error' | 'system';
export interface ConsoleLine { id: number; level: LogLevel; text: string }

interface EditorState {
  project: ProjectDoc | null;
  missing: boolean;
  sceneId: string;
  selection: Selection | null;
  tab: Tab;
  doc: Doc;
  /** Object scripts open as tabs, by key, in the order opened. */
  openDocs: string[];
  /** The Output Log drawer under the centre. */
  logOpen: boolean;
  snap: number;
  snapshots: string[];
  at: number;
  save: 'saved' | 'editing' | 'saving' | 'failed';
  lines: ConsoleLine[];
  unseenErrors: number;
  playing: boolean;
  /** The page being edited, shown over the viewport: new screen widgets go on it. Null: the scene's own screen. */
  pageId: string | null;
  /** What Play plays: the game from its start (start scene, opening page), or the scene being edited, dealt. */
  playFrom: 'start' | 'scene';
  /** In the UI Design tab: the style being edited, or null for the theme's tokens. */
  uiStyle: string | null;
  /** In the Particles tab: the effect being edited. */
  particle: string | null;
  /** In the Statistics tab: the statistic being edited. */
  stat: string | null;
  /** In the Tutorials tab: the scene's tutorial being edited, and the step of it (null: the tutorial's own settings). */
  tutorial: string | null;
  step: string | null;
  /** In the Deck Editor tab: the scene's deck being edited (null: its first). */
  deckEdit: string | null;
  /**
   * The layout being edited (World Settings › Layouts), by id: the viewport
   * shows the scene as it lays it out, and moving or resizing anything is
   * kept in it. Null: the scene's own layout.
   */
  layoutId: string | null;
}

const initial: EditorState = {
  project: null, missing: false, sceneId: '', selection: null, tab: 'details', doc: 'viewport', openDocs: [], logOpen: false, snap: 5, snapshots: [], at: 0,
  save: 'saved', lines: [], unseenErrors: 0, playing: false, pageId: null, playFrom: 'start', uiStyle: null, particle: null, stat: null, tutorial: null, step: null, deckEdit: null, layoutId: null,
};

export const EditorStore = signalStore(
  withState<EditorState>(initial),
  withComputed((store) => {
    /** The scene as it is kept: its own layout. */
    const declared = computed<SceneDoc | null>(() => {
      const p = store.project();
      return p ? p.scenes.find((s) => s.id === store.sceneId()) ?? p.scenes[0] : null;
    });
    /** The layout being edited, if one is (and the scene has it). */
    const layout = computed<LayoutDoc | null>(() => declared()?.layouts.find((l) => l.id === store.layoutId()) ?? null);
    /** The scene as it is shown and edited: laid out by the layout being edited, if one is. */
    const scene = computed<SceneDoc | null>(() => {
      const s = declared();
      return s ? laidOut(s, layout() ?? undefined) : null;
    });
    return {
      scene, declared, layout,
      point: computed<PointDoc | null>(() => {
        const sel = store.selection();
        return sel?.kind === 'point' ? scene()?.points.find((x) => x.name === sel.id) ?? null : null;
      }),
      zone: computed<ZoneDoc | null>(() => {
        const sel = store.selection();
        return sel?.kind === 'zone' ? scene()?.zones.find((z) => z.id === sel.id) ?? null : null;
      }),
      label: computed<LabelDoc | null>(() => {
        const sel = store.selection();
        return sel?.kind === 'label' ? scene()?.labels.find((l) => l.id === sel.id) ?? null : null;
      }),
      button: computed<ButtonDoc | null>(() => {
        const sel = store.selection();
        return sel?.kind === 'button' ? scene()?.buttons.find((b) => b.id === sel.id) ?? null : null;
      }),
      seat: computed<SeatDoc | null>(() => {
        const sel = store.selection();
        return sel?.kind === 'seat' ? scene()?.seats.find((x) => x.id === sel.id) ?? null : null;
      }),
      widget: computed<WidgetDoc | null>(() => {
        const sel = store.selection();
        if (sel?.kind !== 'widget') return null;
        return scene()?.hud.find((w) => w.id === sel.id) ?? pageOf(store.project()!, sel.id)?.widgets.find((w) => w.id === sel.id) ?? null;
      }),
      /** The page being edited, if one is. */
      page: computed<PageDoc | null>(() => store.project()?.pages.find((p) => p.id === store.pageId()) ?? null),
      /** The page selected, for its details. */
      selectedPage: computed<PageDoc | null>(() => {
        const sel = store.selection();
        return sel?.kind === 'page' ? store.project()?.pages.find((p) => p.id === sel.id) ?? null : null;
      }),
      deck: computed<DeckDoc | null>(() => {
        const sel = store.selection();
        return sel?.kind === 'deck' ? scene()?.decks.find((d) => d.id === sel.id) ?? null : null;
      }),
      /** The object scripts open as tabs that still name something in this scene. */
      docs: computed(() => {
        const s = scene();
        if (!s) return [];
        const objects = new Map(projectObjects(store.project()!, s).map((o) => [objectKey(o), o]));
        return store.openDocs().filter((k) => objects.has(k)).map((k) => objects.get(k)!);
      }),
      /** The document showing: the chosen one, or the viewport if its object has gone (undo, a scene switch). */
      activeDoc: computed<Doc>(() => {
        const doc = store.doc();
        if (doc === 'viewport' || doc === 'script' || doc === 'flow' || doc === 'devices' || doc === 'ui' || doc === 'particles' || doc === 'stats' || doc === 'tutorials' || doc === 'decks' || doc === 'chips' || doc === 'animations') return doc;
        const s = scene();
        return s && projectObjects(store.project()!, s).some((o) => objectKey(o) === doc) ? doc : 'viewport';
      }),
      canUndo: computed(() => store.at() > 0),
      canRedo: computed(() => store.at() < store.snapshots().length - 1),
      /** The scene's script and rules, compiled: ok, or the problems. */
      compiled: computed(() => {
        const s = scene();
        return s ? compileScene(s, store.project()?.pages ?? []) : null;
      }),
    };
  }),
  withMethods((store) => {
    let saveTimer: ReturnType<typeof setTimeout> | undefined;
    let saving: Promise<void> = Promise.resolve();
    let lineId = 0;

    function saveNow(): Promise<void> {
      clearTimeout(saveTimer);
      saveTimer = undefined;
      const project = store.project();
      if (!project) return saving;
      const copy = { ...cloneProject(project), updated: Date.now() };
      patchState(store, { save: 'saving' });
      saving = saving.then(() => saveProject(copy)).then(
        () => { if (!saveTimer) patchState(store, { save: 'saved' }); },
        (error) => {
          patchState(store, { save: 'failed' });
          log('error', `Saving failed: ${String(error)}`);
        },
      );
      return saving;
    }
    function scheduleSave(): void {
      patchState(store, { save: 'editing' });
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => void saveNow(), 400);
    }
    function log(level: LogLevel, text: string): void {
      const lines = [...store.lines(), { id: ++lineId, level, text }].slice(-500);
      const unseen = level === 'error' && !store.logOpen() ? store.unseenErrors() + 1 : store.unseenErrors();
      patchState(store, { lines, unseenErrors: unseen });
    }
    /** Records the project as it now is as one undo step, if it changed. */
    function commit(): void {
      const project = store.project();
      if (!project) return;
      const now = JSON.stringify(project);
      const snapshots = store.snapshots().slice(0, store.at() + 1);
      if (snapshots[snapshots.length - 1] === now) return;
      snapshots.push(now);
      if (snapshots.length > 200) snapshots.shift();
      patchState(store, { snapshots, at: snapshots.length - 1 });
    }
    /** Changes the project: a copy, edited, put back. */
    function edit(change: (project: ProjectDoc, scene: SceneDoc) => void, options: { commit?: boolean } = {}): void {
      const current = store.project();
      if (!current) return;
      const project = cloneProject(current);
      const scene = project.scenes.find((s) => s.id === store.sceneId()) ?? project.scenes[0];
      change(project, scene);
      patchState(store, { project });
      scheduleSave();
      if (options.commit !== false) commit();
    }
    function travel(by: -1 | 1): void {
      commit();
      const at = store.at() + by;
      if (at < 0 || at >= store.snapshots().length) return;
      const project = readProject(JSON.parse(store.snapshots()[at]));
      const sceneId = project.scenes.some((s) => s.id === store.sceneId()) ? store.sceneId() : project.start;
      patchState(store, { project, at, sceneId });
      const sel = store.selection();
      if (sel && !selected()) patchState(store, { selection: null });
      scheduleSave();
    }
    /**
     * Selects something. A page, or a widget on one, shows that page over the
     * viewport; anything of the scene's goes back to the scene.
     */
    function select(selection: Selection | null): void {
      const project = store.project();
      const pageId = !selection ? store.pageId()
        : selection.kind === 'page' ? selection.id
          : selection.kind === 'widget' && project ? pageOf(project, selection.id)?.id ?? null
            : null;
      patchState(store, selection ? { selection, tab: 'details', pageId } : { selection });
    }
    /** An open script tab follows its object's new name. */
    function renameDoc(from: string, to: string): void {
      if (from === to) return;
      patchState(store, {
        openDocs: store.openDocs().map((k) => (k === from ? to : k)),
        doc: (store.doc() === from ? to : store.doc()) as Doc,
      });
    }
    function moveTo(x: number, y: number, commitNow: boolean, exact: boolean): void {
      const sel = store.selection();
      if (!sel) return;
      const at = exact ? { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 } : { x: snapTo(x), y: snapTo(y) };
      if (sel.kind === 'zone' || sel.kind === 'label' || sel.kind === 'point') { edit((_, s) => place(s, sel.kind as Placed, sel.id, at), { commit: commitNow }); return; }
      if (sel.kind === 'button') edit((_, s) => { Object.assign(s.buttons.find((t) => t.id === sel.id) ?? {}, at); }, { commit: commitNow });
    }
    type Placed = 'zone' | 'label' | 'point' | 'widget';
    const PLACE_KEYS: Record<Placed, readonly string[]> = { zone: ZONE_PLACE, label: LABEL_PLACE, point: POINT_PLACE, widget: WIDGET_PLACE };
    /**
     * A change to a thing of the scene's: where it is (and its size) kept in the layout being
     * edited, if one is - everything else, and everything with no layout being edited, the thing's own.
     */
    function place(s: SceneDoc, kind: Placed, id: string, patch: Record<string, unknown>): void {
      const thing = (kind === 'zone' ? s.zones.find((z) => z.id === id) : kind === 'label' ? s.labels.find((l) => l.id === id)
        : kind === 'point' ? s.points.find((x) => x.name === id) : s.hud.find((w) => w.id === id)) as Record<string, unknown> | undefined;
      if (!thing) return;
      const layout = s.layouts.find((l) => l.id === store.layoutId());
      if (!layout) { Object.assign(thing, patch); return; }
      const { place: where, own } = splitPatch(patch, PLACE_KEYS[kind]);
      Object.assign(thing, own);
      const book = (kind === 'zone' ? layout.zones : kind === 'label' ? layout.labels : kind === 'point' ? layout.points : layout.widgets) as Record<string, Record<string, unknown>>;
      if (Object.keys(where).length) book[id] = { ...book[id], ...where };
    }
    /** A thing renamed: what every layout keeps of it, under its new name. */
    function renamePlaces(s: SceneDoc, kind: 'zone' | 'point', from: string, to: string): void {
      for (const l of s.layouts) {
        const book = (kind === 'zone' ? l.zones : l.points) as Record<string, unknown>;
        if (from in book) { book[to] = book[from]; delete book[from]; }
      }
    }
    /** The widgets drawn in a style, by name: every scene's screen and every page's. */
    function stylesUsers(p: ProjectDoc, id: string): string[] {
      return styleUsers(p, id);
    }
    /** The list a widget is in: the scene's screen, or a page's. */
    function widgetsHolding(p: ProjectDoc, s: SceneDoc, id: string): WidgetDoc[] {
      return s.hud.some((w) => w.id === id) ? s.hud : p.pages.find((page) => page.widgets.some((w) => w.id === id))?.widgets ?? [];
    }
    /** The selected thing, whatever kind it is. */
    const selected = (): { x?: number; y?: number } | null =>
      (store.zone() ?? store.label() ?? store.button() ?? store.seat() ?? store.deck() ?? store.widget() ?? store.point()) as { x?: number; y?: number } | null;
    const snapTo = (v: number) => (store.snap() ? Math.round(v / store.snap()) * store.snap() : Math.round(v));

    return {
      saveNow, log, commit, edit, select, snapTo, selected,
      undo: () => travel(-1),
      redo: () => travel(1),
      async load(id: string): Promise<void> {
        const project = await loadProject(id).catch(() => undefined);
        if (!project) { patchState(store, { missing: true }); return; }
        patchState(store, { project, sceneId: project.start, snapshots: [JSON.stringify(project)], at: 0 });
        log('system', `Opened "${project.name}".`);
      },
      setTab: (tab: Tab) => patchState(store, { tab }),
      setDoc: (doc: Doc) => patchState(store, { doc }),
      /** Opens an object's script as a document tab, and shows it. */
      openScript(ref: ObjectRef): void {
        const key = objectKey(ref);
        const openDocs = store.openDocs().includes(key) ? store.openDocs() : [...store.openDocs(), key];
        patchState(store, { openDocs, doc: key as Doc });
      },
      closeDoc(key: string): void {
        const openDocs = store.openDocs().filter((k) => k !== key);
        patchState(store, store.doc() === key ? { openDocs, doc: 'viewport' } : { openDocs });
      },
      /** Changes an object's own script. */
      updateScript(ref: ObjectRef, script: string, commitNow = false): void {
        edit((p, s) => {
          const thing = findObjectIn(p, s, ref);
          if (thing) thing.script = script;
        }, { commit: commitNow });
      },
      /** Adds a hook's empty function to an object's (or the scene's) script, and opens it. */
      addHook(ref: ObjectRef | null, hook: HookDoc): void {
        const s = store.scene();
        if (!s) return;
        const current = ref ? findObjectIn(store.project()!, s, ref)?.script ?? '' : s.script;
        const next = `${current.trimEnd()}${current.trim() ? '\n\n' : ''}${hookStub(hook)}`;
        if (ref) {
          edit((p, scene) => { const thing = findObjectIn(p, scene, ref); if (thing) thing.script = next; });
          const key = objectKey(ref);
          patchState(store, { openDocs: store.openDocs().includes(key) ? store.openDocs() : [...store.openDocs(), key], doc: key as Doc });
        } else {
          edit((_, scene) => { scene.script = next; });
          patchState(store, { doc: 'script' });
        }
      },
      setLogOpen(logOpen: boolean): void {
        patchState(store, logOpen ? { logOpen, unseenErrors: 0 } : { logOpen });
      },
      setSnap: (snap: number) => patchState(store, { snap }),
      setPlaying: (playing: boolean) => patchState(store, { playing }),
      setPlayFrom: (playFrom: 'start' | 'scene') => patchState(store, { playFrom }),
      clearConsole: () => patchState(store, { lines: [], unseenErrors: 0 }),
      switchScene(sceneId: string): void {
        // Object scripts belong to their scene: their tabs close with it.
        patchState(store, { sceneId, selection: null, openDocs: [], doc: store.doc() === 'script' ? 'script' : 'viewport' });
      },
      rename(name: string): void {
        edit((p) => { p.name = name; }, { commit: false });
      },

      // --- scenes ------------------------------------------------------------
      addScene(name: string, board: BoardDoc): void {
        const scene = newScene(name, board);
        edit((p) => { p.scenes.push(scene); });
        patchState(store, { sceneId: scene.id, selection: null });
      },
      /**
       * Deletes the scene being edited - not the start scene (another must be
       * made the start first, on purpose) - and every reference to it, said.
       */
      deleteScene(): void {
        const s = store.scene();
        const p = store.project();
        if (!s || !p || p.scenes.length < 2) return;
        if (p.start === s.id) {
          log('error', `"${s.name}" is the start scene: make another scene the start first (World Settings › Start Scene), then delete it.`);
          return;
        }
        let said: string[] = [];
        edit((project) => {
          project.scenes = project.scenes.filter((x) => x.id !== s.id);
          said = removeReferences(project, s.id);
        });
        for (const line of said) log('system', `Deleting "${s.name}": ${line}.`);
        patchState(store, { sceneId: store.project()!.start, selection: null, tab: 'world' });
      },
      updateScene(patch: Partial<Pick<SceneDoc, 'name' | 'script' | 'hudLayout' | 'firstSeat' | 'phases' | 'viewer' | 'mirror'>>, commitNow = false): void {
        edit((_, s) => { Object.assign(s, patch); }, { commit: commitNow });
      },
      /** The board: its size kept in the layout being edited, if one is; its colour, the scene's. */
      updateBoard(patch: Partial<BoardDoc>, commitNow = false): void {
        edit((_, s) => {
          const layout = s.layouts.find((l) => l.id === store.layoutId());
          const { place: size, own } = splitPatch(patch, ['width', 'height']);
          if (layout) layout.board = { ...layout.board, ...size };
          s.board = { ...s.board, ...own, ...(layout ? {} : size) };
        }, { commit: commitNow });
      },

      // --- layouts and points ------------------------------------------------------
      /** Edits the scene as a layout lays it out (null: its own layout). */
      editLayout(id: string | null): void {
        patchState(store, { layoutId: id });
      },
      /** A new layout - upright, for a phone held up - being edited. */
      addLayout(): void {
        const s = store.declared();
        if (!s) return;
        const layout = newLayout(s, newId('ly'));
        edit((_, scene) => { scene.layouts.push(layout); });
        patchState(store, { layoutId: layout.id, tab: 'world' });
        log('system', `A new layout, "${layout.name}", for screens at most ${layout.maxAspect} as wide as they are tall: move and resize things in the viewport, and they are kept in it.`);
      },
      updateLayout(id: string, patch: Partial<Pick<LayoutDoc, 'name' | 'maxAspect'>>, commitNow = false): void {
        edit((_, s) => { Object.assign(s.layouts.find((l) => l.id === id) ?? {}, patch); }, { commit: commitNow });
      },
      removeLayout(id: string): void {
        edit((_, s) => { s.layouts = s.layouts.filter((l) => l.id !== id); });
        if (store.layoutId() === id) patchState(store, { layoutId: null });
      },
      /** Takes back what a layout changes of a thing: it is where the scene's own layout has it. */
      unplace(kind: Placed, id: string): void {
        edit((_, s) => {
          const layout = s.layouts.find((l) => l.id === store.layoutId());
          if (!layout) return;
          const book = (kind === 'zone' ? layout.zones : kind === 'label' ? layout.labels : kind === 'point' ? layout.points : layout.widgets) as Record<string, unknown>;
          delete book[id];
        });
      },
      /** A new point in the middle of the table, selected. */
      addPoint(): void {
        const s = store.scene();
        if (!s) return;
        const used = new Set(s.points.map((x) => x.name));
        let name = 'point';
        for (let n = 2; used.has(name); n++) name = `point${n}`;
        const at = { name, x: snapTo(s.board.width / 2), y: snapTo(s.board.height / 2), scale: 1 };
        // Where it is shown: in the layout being edited, that is where it is kept.
        edit((_, scene) => {
          scene.points.push({ ...at });
          const layout = scene.layouts.find((l) => l.id === store.layoutId());
          if (layout) layout.points[name] = { x: at.x, y: at.y };
        });
        select({ kind: 'point', id: name });
      },
      /** Changes a point. Renamed, it keeps its places in every layout, and stays selected. */
      updatePoint(name: string, patch: Partial<PointDoc>, commitNow = false): void {
        edit((_, s) => {
          place(s, 'point', name, patch);
          if (patch.name && patch.name !== name) renamePlaces(s, 'point', name, patch.name);
        }, { commit: commitNow });
        const sel = store.selection();
        if (patch.name && sel?.kind === 'point' && sel.id === name) patchState(store, { selection: { kind: 'point', id: patch.name } });
      },
      makeStart(): void {
        edit((p, s) => { p.start = s.id; });
      },

      // --- zones and labels ------------------------------------------------------
      addZone(kind: 'pile' | 'hand'): void {
        const s = store.scene();
        if (!s) return;
        // The middle of the table - or the next free place to the right of it, then below.
        let x = snapTo(s.board.width / 2);
        let y = snapTo(kind === 'hand' ? s.board.height - 90 : s.board.height / 2);
        const taken = (px: number, py: number) => s.zones.some((z) => Array.from({ length: z.repeat }, (_, i) => i)
          .some((i) => Math.abs(z.x + z.gapX * i - px) < 50 && Math.abs(z.y + z.gapY * i - py) < 70));
        for (let tries = 0; taken(x, y) && tries < 40; tries++) {
          x += 80;
          if (x > s.board.width - 40) { x = snapTo(60); y += 110; }
        }
        const zone = newZone(s, kind, x, y);
        edit((_, scene) => { scene.zones.push(zone); });
        select({ kind: 'zone', id: zone.id });
      },
      /** Paints something new on the felt - words, a shape or a picture - in the middle, on top of the other labels. */
      addLabel(kind: MarkKind = 'text', patch: Partial<LabelDoc> = {}): void {
        const s = store.scene();
        if (!s) return;
        const label: LabelDoc = { ...newLabel(kind, snapTo(s.board.width / 2), snapTo(kind === 'text' ? 30 : s.board.height / 2)), ...patch };
        edit((_, scene) => { scene.labels.push(label); });
        select({ kind: 'label', id: label.id });
      },
      /** Puts a widget on the screen - the page being edited, or the scene's own - at the end of its dock. */
      addWidget(kind: WidgetKind): void {
        const s = store.scene();
        const editing = store.page();
        if (!s) return;
        const widget = editing ? newPageWidget(editing, kind) : newWidget(s, kind);
        edit((p, scene) => {
          if (editing) p.pages.find((x) => x.id === editing.id)?.widgets.push(widget);
          else scene.hud.push(widget);
        });
        select({ kind: 'widget', id: widget.id });
      },
      updateWidget(id: string, patch: Partial<WidgetDoc>, commitNow = false): void {
        edit((p, s) => {
          const w = widgetsHolding(p, s, id).find((x) => x.id === id);
          if (!w) return;
          // A widget of the scene's screen is placed by the layout being edited; a page's is the same in every layout.
          if (s.hud.includes(w)) place(s, 'widget', id, patch);
          else Object.assign(w, patch);
          // A new kind is drawn in a style of its kind: its own kind's first style, said, if its style was another kind's.
          if (patch.kind) {
            const want = styleKindOf(w.kind);
            if (p.theme.styles.find((x) => x.id === w.style)?.kind !== want) {
              w.style = DEFAULT_STYLE[want];
              log('system', `"${w.name}" is a ${w.kind} now, drawn in the ${p.theme.styles.find((x) => x.id === w.style)?.name ?? w.style} style.`);
            }
            if (w.kind !== 'choice') w.option = '';
            if (w.kind !== 'statboard') w.stats = [];
          }
        }, { commit: commitNow });
      },
      /** Moves a widget earlier or later among those in its dock. Moved to another dock, it goes last there. */
      moveWidget(id: string, by: -1 | 1): void {
        edit((p, s) => {
          const list = widgetsHolding(p, s, id);
          const w = list.find((x) => x.id === id);
          if (!w) return;
          const mates = list.filter((x) => x.dock === w.dock);
          const other = mates[mates.indexOf(w) + by];
          if (!other) return;
          const a = list.indexOf(w);
          const b = list.indexOf(other);
          [list[a], list[b]] = [list[b], list[a]];
        });
      },

      // --- pages ----------------------------------------------------------------
      /**
       * A new page, opened for editing: a title, and a Play button that plays
       * the scene being edited. Whether the game opens on it is set on purpose
       * (its details, or the Flow tab), never by being first.
       */
      addPage(): void {
        const p = store.project();
        const s = store.scene();
        if (!p || !s) return;
        const page = newPage(p, p.pages.length ? 'page' : 'mainMenu');
        page.widgets.push({ ...newPageWidget(page, 'text'), text: p.pages.length ? 'Page' : p.name });
        page.widgets.push({ ...newPageWidget(page, 'button'), name: 'play', text: 'Play', action: `scene:${s.id}` });
        edit((project) => { project.pages.push(page); });
        patchState(store, { pageId: page.id, selection: { kind: 'page', id: page.id }, tab: 'details' });
      },
      updatePage(id: string, patch: Partial<PageDoc>, commitNow = false): void {
        edit((p) => {
          const page = p.pages.find((x) => x.id === id);
          if (page) Object.assign(page, patch);
        }, { commit: commitNow });
      },
      /** Shows a page over the viewport to edit - or none, back to the scene. */
      editPage(id: string | null): void {
        patchState(store, id ? { pageId: id, selection: { kind: 'page', id }, tab: 'details' } : { pageId: null, selection: null });
      },
      /** The page the game opens on; '' to deal at once. */
      setStartPage(id: string): void {
        edit((p) => { p.startPage = id; });
      },
      // --- player options and particle effects ----------------------------------------
      /** A new player option, named freshly, with two choices to rename. */
      addOption(): void {
        const p = store.project();
        if (!p) return;
        let n = 1;
        while (p.options.some((o) => o.name === `option${n}`)) n++;
        edit((project) => { project.options.push(newOption(`option${n}`)); });
      },
      updateOption(id: string, patch: Partial<OptionDoc>, commitNow = false): void {
        edit((p) => { const o = p.options.find((x) => x.id === id); if (o) Object.assign(o, patch); }, { commit: commitNow });
      },
      /** Deletes an option - not while a choice sets it, a scene is mirrored by it, or a script reads it: those are named. */
      removeOption(id: string): void {
        const p = store.project();
        const o = p?.options.find((x) => x.id === id);
        if (!p || !o) return;
        const read = new RegExp(`options\\.${o.name}\\b|setOption\\(\\s*['"\`]${o.name}['"\`]`);
        const users = [
          ...p.pages.flatMap((g) => g.widgets.filter((w) => w.kind === 'choice' && w.option === id).map((w) => `${g.name}.${w.name}`)),
          ...p.scenes.flatMap((sc) => sc.hud.filter((w) => w.kind === 'choice' && w.option === id).map((w) => `${sc.name}.${w.name}`)),
          ...p.scenes.filter((sc) => sc.mirror.option === id).map((sc) => `${sc.name} (mirrored by it)`),
          ...p.scenes.filter((sc) => [sc.script, ...sc.zones.map((z) => z.script), ...sc.labels.map((l) => l.script), ...sc.buttons.map((b) => b.script),
            ...sc.seats.map((x) => x.script), ...sc.hud.map((w) => w.script)].some((t) => read.test(t))).map((sc) => `${sc.name} (its scripts)`),
          ...p.pages.filter((g) => [g.script, ...g.widgets.map((w) => w.script)].some((t) => read.test(t))).map((g) => `${g.name} (its scripts)`),
        ];
        if (users.length) {
          log('error', `The option "${o.name}" is used by ${users.join(', ')}: take those away first.`);
          patchState(store, { logOpen: true });
          return;
        }
        edit((project) => { project.options = project.options.filter((x) => x.id !== id); });
      },
      /** A new statistic - a count of moves, to change - selected in the Statistics tab. */
      addStat(): void {
        const p = store.project();
        if (!p) return;
        let n = 1;
        while (p.stats.some((x) => x.name === `stat${n}`)) n++;
        const made = newStat(`stat${n}`, newId('st'));
        edit((project) => { project.stats.push(made); });
        patchState(store, { stat: made.id, doc: 'stats' });
      },
      updateStat(id: string, patch: Partial<StatDoc>, commitNow = false): void {
        edit((p) => { const x = p.stats.find((e) => e.id === id); if (x) Object.assign(x, patch); }, { commit: commitNow });
      },
      /** Deletes a statistic - not while a script or a template reads it (stats.x, allTime.x): those are named. */
      removeStat(id: string): void {
        const p = store.project();
        const st = p?.stats.find((x) => x.id === id);
        if (!p || !st) return;
        const read = new RegExp(`\\b(stats|allTime)\\.${st.name}\\b`);
        const texts: [string, string][] = [
          ...p.scenes.flatMap((sc) => [[sc.name, sc.script], ...sc.zones.map((z) => [`${sc.name}.${z.id}`, z.script]), ...sc.labels.map((l) => [`${sc.name}.${l.name || 'label'}`, `${l.script} ${l.text}`]),
            ...sc.buttons.map((b) => [`${sc.name}.${b.name}`, b.script]), ...sc.seats.map((x) => [`${sc.name}.${x.id}`, x.script]),
            ...sc.hud.map((w) => [`${sc.name}.${w.name}`, `${w.script} ${w.text} ${w.value}`])] as [string, string][]),
          ...p.pages.flatMap((g) => [[g.name, g.script], ...g.widgets.map((w) => [`${g.name}.${w.name}`, `${w.script} ${w.text} ${w.value}`])] as [string, string][]),
        ];
        const users = [
          ...texts.filter(([, t]) => read.test(t)).map(([n]) => n),
          ...p.scenes.flatMap((sc) => sc.hud.filter((w) => w.kind === 'statboard' && w.stats.includes(id)).map((w) => `${sc.name}.${w.name} (its table)`)),
          ...p.pages.flatMap((g) => g.widgets.filter((w) => w.kind === 'statboard' && w.stats.includes(id)).map((w) => `${g.name}.${w.name} (its table)`)),
        ];
        if (users.length) {
          log('error', `The statistic "${st.name}" is read by ${users.join(', ')}: take those away first.`);
          patchState(store, { logOpen: true });
          return;
        }
        edit((project) => { project.stats = project.stats.filter((x) => x.id !== id); });
        patchState(store, { stat: null });
      },
      selectStat(id: string | null): void {
        patchState(store, { stat: id });
      },

      // --- tutorials ---------------------------------------------------------------
      /** A new tutorial of the scene's, with a first step, selected in the Tutorials tab. */
      addTutorial(): void {
        const s = store.scene();
        if (!s) return;
        let n = 1;
        const name = () => (n === 1 ? 'howToPlay' : `howToPlay${n}`);
        while (s.tutorials.some((t) => t.name === name())) n++;
        const made = newTutorial(newId('tu'), name());
        made.steps.push({ ...newStep(newId('st')), title: 'Welcome', text: `How to play ${s.name}.` });
        edit((_, scene) => { scene.tutorials.push(made); });
        patchState(store, { tutorial: made.id, step: null, doc: 'tutorials' });
      },
      /**
       * Changes the project's chips: the set, their look, motion or physics.
       * `commitNow` false for a slider being dragged: one undo step when it stops.
       */
      editChips(change: (chips: ChipsDoc) => void, commitNow = true): void {
        edit((project) => change(project.chips), { commit: commitNow });
      },
      /**
       * Changes the project's animations: its clips, their tracks and keys.
       * `commitNow` false for a key being dragged: one undo step when it is let go.
       */
      editAnimations(change: (clips: ClipDoc[]) => void, commitNow = true): void {
        edit((project) => change(project.animations), { commit: commitNow });
      },
      /** Opens the Deck Editor on a deck of the scene's. */
      openDeckEditor(id: string | null = null): void {
        patchState(store, { deckEdit: id, doc: 'decks' });
      },
      selectTutorial(id: string | null, step: string | null = null): void {
        patchState(store, { tutorial: id, step });
      },
      updateTutorial(id: string, patch: Partial<TutorialDoc>, commitNow = false): void {
        edit((_, s) => { const t = s.tutorials.find((x) => x.id === id); if (t) Object.assign(t, patch); }, { commit: commitNow });
      },
      /** Deletes a tutorial; a button that started it does nothing now, and is said. */
      removeTutorial(id: string): void {
        edit((p, s) => {
          s.tutorials = s.tutorials.filter((t) => t.id !== id);
          for (const w of [...p.pages.flatMap((g) => g.widgets), ...p.scenes.flatMap((x) => x.hud)]) {
            if (w.action === `tutorial:${id}`) { w.action = ''; log('system', `The button "${w.text || w.name}" started that tutorial: it now does nothing.`); }
          }
        });
        patchState(store, { tutorial: null, step: null });
      },
      /** A step after `after` (or at the end), selected. */
      addStep(tutorialId: string, after?: string): void {
        const made = newStep(newId('st'));
        edit((_, s) => {
          const t = s.tutorials.find((x) => x.id === tutorialId);
          if (!t) return;
          const at = after ? t.steps.findIndex((x) => x.id === after) + 1 : t.steps.length;
          t.steps.splice(at || t.steps.length, 0, made);
        });
        patchState(store, { tutorial: tutorialId, step: made.id });
      },
      updateStep(tutorialId: string, stepId: string, patch: Partial<StepDoc>, commitNow = false): void {
        edit((_, s) => {
          const st = s.tutorials.find((x) => x.id === tutorialId)?.steps.find((x) => x.id === stepId);
          if (st) Object.assign(st, patch);
        }, { commit: commitNow });
      },
      moveStep(tutorialId: string, stepId: string, by: -1 | 1): void {
        edit((_, s) => {
          const steps = s.tutorials.find((x) => x.id === tutorialId)?.steps;
          const at = steps?.findIndex((x) => x.id === stepId) ?? -1;
          if (!steps || at < 0 || at + by < 0 || at + by >= steps.length) return;
          [steps[at], steps[at + by]] = [steps[at + by], steps[at]];
        });
      },
      removeStep(tutorialId: string, stepId: string): void {
        edit((_, s) => {
          const t = s.tutorials.find((x) => x.id === tutorialId);
          if (t) t.steps = t.steps.filter((x) => x.id !== stepId);
        });
        patchState(store, { step: null });
      },
      /** A new particle effect from a preset, selected in the Particles tab. */
      addParticle(preset: string): void {
        const p = store.project();
        const from = PARTICLE_PRESETS.find((x) => x.name === preset);
        if (!p || !from) return;
        const made = particleFrom(from, p.particles.map((x) => x.name), newId('fx'));
        edit((project) => { project.particles.push(made); });
        patchState(store, { particle: made.id, doc: 'particles' });
      },
      duplicateParticle(id: string): void {
        const p = store.project();
        const from = p?.particles.find((x) => x.id === id);
        if (!p || !from) return;
        const made = particleFrom(from, p.particles.map((x) => x.name), newId('fx'));
        edit((project) => { project.particles.splice(project.particles.findIndex((x) => x.id === id) + 1, 0, made); });
        patchState(store, { particle: made.id });
      },
      updateParticle(id: string, patch: Partial<ParticleDoc>, commitNow = false): void {
        edit((p) => { const x = p.particles.find((e) => e.id === id); if (x) Object.assign(x, patch); }, { commit: commitNow });
      },
      /** Deletes an effect - not while a script names it in quotes: burst(to, 'confetti'). */
      removeParticle(id: string): void {
        const p = store.project();
        const fx = p?.particles.find((x) => x.id === id);
        if (!p || !fx) return;
        const users = styleUsers(p, fx.name).filter((u) => u.endsWith('(script)'));
        if (users.length) {
          log('error', `The particle effect "${fx.name}" is named by ${users.join(', ')}: take those away first.`);
          patchState(store, { logOpen: true });
          return;
        }
        edit((project) => { project.particles = project.particles.filter((x) => x.id !== id); });
        patchState(store, { particle: null });
      },
      selectParticle(id: string | null): void {
        patchState(store, { particle: id });
      },

      // --- the UI theme -------------------------------------------------------------
      /** Opens a style (or, null, the theme's tokens) in the UI Design tab. */
      editStyle(id: string | null): void {
        patchState(store, { uiStyle: id, doc: 'ui' });
      },
      selectStyle(id: string | null): void {
        patchState(store, { uiStyle: id });
      },
      updateTheme(patch: Partial<UiTheme>, commitNow = false): void {
        edit((p) => { p.theme = { ...p.theme, ...patch }; }, { commit: commitNow });
      },
      updateStyle(id: string, patch: Partial<UiStyle>, commitNow = false): void {
        edit((p) => {
          const st = p.theme.styles.find((x) => x.id === id);
          if (st) Object.assign(st, patch);
        }, { commit: commitNow });
      },
      /** A new style of a kind - a copy of its kind's first, to start from - selected. */
      addStyle(kind: StyleKind): void {
        const p = store.project();
        if (!p) return;
        const from = p.theme.styles.find((x) => x.kind === kind) ?? feltTheme().styles.find((x) => x.kind === kind)!;
        const made = { ...copyStyle(p.theme, from), name: `New ${kind}` };
        edit((project) => { project.theme.styles.push(made); });
        patchState(store, { uiStyle: made.id });
      },
      duplicateStyle(id: string): void {
        const p = store.project();
        const from = p?.theme.styles.find((x) => x.id === id);
        if (!p || !from) return;
        const made = copyStyle(p.theme, from);
        edit((project) => { project.theme.styles.splice(project.theme.styles.findIndex((x) => x.id === id) + 1, 0, made); });
        patchState(store, { uiStyle: made.id });
      },
      /** Deletes a style - not while any widget is drawn in it: those are named, and it stays. */
      removeStyle(id: string): void {
        const p = store.project();
        if (!p) return;
        const users = stylesUsers(p, id);
        if (users.length) {
          log('error', `The style is used by ${users.length} widget${users.length === 1 ? '' : 's'} (${users.slice(0, 4).join(', ')}${users.length > 4 ? '…' : ''}): give them another style first.`);
          patchState(store, { logOpen: true });
          return;
        }
        edit((project) => { project.theme.styles = project.theme.styles.filter((x) => x.id !== id); });
        patchState(store, { uiStyle: null });
      },
      /**
       * A whole theme from a preset - tokens and styles - as one undo step. Styles the preset has keep their
       * ids (so widgets keep theirs); styles of the project's own it lacks are kept as they are.
       */
      applyThemePreset(key: string): void {
        const preset = THEME_PRESETS.find((t) => t.key === key);
        if (!preset) return;
        const next = preset.make();
        edit((p) => {
          const own = p.theme.styles.filter((x) => !next.styles.some((n) => n.id === x.id));
          p.theme = { ...next, styles: [...next.styles, ...own] };
        });
        log('system', `The theme is now ${preset.title.split(' - ')[0]}.`);
      },

      /** The project's build settings: how it is exported. */
      updateBuild(patch: Partial<BuildSettings>, commitNow = false): void {
        edit((p) => { p.build = { ...p.build, ...patch }; }, { commit: commitNow });
      },

      // --- the flow graph ---------------------------------------------------------
      /** Puts flow nodes where they were dragged (or laid out). */
      placeFlow(at: Record<string, { x: number; y: number }>, commitNow = false): void {
        edit((p) => { p.flow = { ...p.flow, ...at }; }, { commit: commitNow });
      },
      /** Forgets where nodes were put: the graph is laid out afresh. */
      clearFlow(): void {
        edit((p) => { p.flow = {}; });
      },
      /** A link from a port (the start, a scene's win, a button) to a page or scene. Answers whether it could be made. */
      linkFlow(port: string, to: string): boolean {
        const p = store.project();
        if (!p) return false;
        const trial = cloneProject(p);
        if (!flowLink(trial, port, to)) return false;
        edit((project) => { flowLink(project, port, to); });
        return true;
      },
      unlinkFlow(port: string): void {
        edit((project) => { flowUnlink(project, port); });
      },
      /** A new page at a place in the graph - linked from a port, if one was being dragged. */
      addPageInFlow(at: { x: number; y: number }, fromPort: string | null): void {
        const p = store.project();
        if (!p) return;
        const page = newPage(p, 'page');
        page.widgets.push({ ...newPageWidget(page, 'text'), text: 'Page' });
        page.widgets.push({ ...newPageWidget(page, 'button'), name: 'back', text: 'Back', action: 'close' });
        edit((project) => {
          project.pages.push(page);
          project.flow = { ...project.flow, [page.id]: at };
          if (fromPort) flowLink(project, fromPort, page.id);
        });
        patchState(store, { selection: { kind: 'page', id: page.id }, tab: 'details' });
      },
      /** The page this scene shows when it is won; '' for the banner. */
      setWonPage(id: string): void {
        edit((_, s) => { s.wonPage = id; });
      },
      /** A label's place in the stack: to the bottom, down one, up one, or to the top. */
      layer(id: string, to: 'back' | 'backward' | 'forward' | 'front'): void {
        edit((_, s) => {
          const at = s.labels.findIndex((l) => l.id === id);
          if (at < 0) return;
          const [label] = s.labels.splice(at, 1);
          const index = { back: 0, backward: Math.max(0, at - 1), forward: Math.min(s.labels.length, at + 1), front: s.labels.length }[to];
          s.labels.splice(index, 0, label);
        });
      },
      /** Centres the selection on the table, across or down. */
      centreSelected(axis: 'x' | 'y'): void {
        const s = store.scene();
        const thing = selected();
        if (!s || thing?.x === undefined || thing.y === undefined) return;
        const mid = axis === 'x' ? s.board.width / 2 : s.board.height / 2;
        const zone = store.zone();
        // A zone with copies is centred as a row (or column) of them.
        const span = zone ? (axis === 'x' ? zone.gapX : zone.gapY) * (zone.repeat - 1) : 0;
        const at = mid - span / 2;
        moveTo(axis === 'x' ? at : thing.x, axis === 'y' ? at : thing.y, true, true);
      },
      addButton(): void {
        const s = store.scene();
        if (!s) return;
        const button = newButton(s, snapTo(s.board.width / 2), snapTo(s.board.height - 30));
        edit((_, scene) => { scene.buttons.push(button); });
        select({ kind: 'button', id: button.id });
      },
      addSeat(): void {
        const s = store.scene();
        if (!s) return;
        const seat = newSeat(s);
        edit((_, scene) => { scene.seats.push(seat); });
        select({ kind: 'seat', id: seat.id });
      },
      /** Changes a zone. Renaming it (a new `id`) keeps it selected, and the deck still starts in it. */
      updateZone(id: string, patch: Partial<ZoneDoc>, commitNow = false): void {
        edit((_, s) => {
          const zone = s.zones.find((z) => z.id === id);
          place(s, 'zone', id, patch);
          if (patch.id && patch.id !== id) renamePlaces(s, 'zone', id, patch.id);
          if (patch.id) for (const d of s.decks) if (d.startsIn === id) d.startsIn = patch.id;
          // Its tutorials name it too: they follow the new name.
          if (patch.id) {
            for (const t of s.tutorials) {
              for (const a of t.arrange) if (a.zone === id) a.zone = patch.id;
              for (const st of t.steps) {
                if (st.from === id) st.from = patch.id;
                if (st.to === id) st.to = patch.id;
                for (const sp of st.spots) if (sp.zone === id) sp.zone = patch.id;
              }
            }
          }
          // A deck starts in one zone: given copies, a zone is no deck's home - said, not silently.
          if (zone && zone.repeat > 1) {
            for (const d of s.decks) {
              if (d.startsIn === zone.id) { d.startsIn = ''; log('system', `"${zone.id}" has copies now: the deck "${d.id}" starts nowhere (a deck starts in one zone).`); }
            }
          }
        }, { commit: commitNow });
        const sel = store.selection();
        if (patch.id && sel?.kind === 'zone' && sel.id === id) patchState(store, { selection: { kind: 'zone', id: patch.id } });
        if (patch.id) renameDoc(`zone:${id}`, `zone:${patch.id}`);
      },
      updateLabel(id: string, patch: Partial<LabelDoc>, commitNow = false): void {
        edit((_, s) => place(s, 'label', id, patch), { commit: commitNow });
      },
      updateButton(id: string, patch: Partial<ButtonDoc>, commitNow = false): void {
        edit((_, s) => {
          const button = s.buttons.find((b) => b.id === id);
          if (button) Object.assign(button, patch);
        }, { commit: commitNow });
      },
      /** Changes a seat. Renaming it keeps it selected and its zones its own. */
      updateSeat(id: string, patch: Partial<SeatDoc>, commitNow = false): void {
        edit((_, s) => {
          const seat = s.seats.find((x) => x.id === id);
          if (seat) Object.assign(seat, patch);
          if (patch.id) {
            for (const z of s.zones) if (z.owner === id) z.owner = patch.id;
            if (s.firstSeat === id) s.firstSeat = patch.id;
            if (s.viewer === id) s.viewer = patch.id;
          }
        }, { commit: commitNow });
        const sel = store.selection();
        if (patch.id && sel?.kind === 'seat' && sel.id === id) patchState(store, { selection: { kind: 'seat', id: patch.id } });
        if (patch.id) renameDoc(`seat:${id}`, `seat:${patch.id}`);
      },
      /** Moves a seat earlier or later in the turn order. */
      moveSeat(id: string, by: -1 | 1): void {
        edit((_, s) => {
          const at = s.seats.findIndex((x) => x.id === id);
          const to = at + by;
          if (at < 0 || to < 0 || to >= s.seats.length) return;
          [s.seats[at], s.seats[to]] = [s.seats[to], s.seats[at]];
        });
      },
      addDeck(): void {
        const s = store.scene();
        if (!s) return;
        const deck = newDeck(s);
        edit((_, scene) => { scene.decks.push(deck); });
        select({ kind: 'deck', id: deck.id });
      },
      /** Changes a deck. Renaming it keeps it selected, and its script's tab open. */
      updateDeck(id: string, patch: Partial<DeckDoc>, commitNow = true): void {
        edit((_, s) => {
          const deck = s.decks.find((d) => d.id === id);
          if (deck) Object.assign(deck, patch);
        }, { commit: commitNow });
        const sel = store.selection();
        if (patch.id && sel?.kind === 'deck' && sel.id === id) patchState(store, { selection: { kind: 'deck', id: patch.id } });
        if (patch.id) renameDoc(`deck:${id}`, `deck:${patch.id}`);
        if (patch.id && store.deckEdit() === id) patchState(store, { deckEdit: patch.id });
      },
      /** Which deck a zone starts the game holding: one, or none. */
      setDeckHome(zoneId: string, deckId: string): void {
        edit((_, s) => {
          for (const d of s.decks) {
            if (d.id === deckId) d.startsIn = zoneId;
            else if (d.startsIn === zoneId) d.startsIn = '';
          }
        });
      },
      /** Moves the selection to a place (in board units, snapped). */
      /** Moves the selection to a place (in board units): snapped to the grid, unless `exact` (a guide caught it). */
      moveSelected: (x: number, y: number, commitNow = false, exact = false) => moveTo(x, y, commitNow, exact),
      removeSelected(): void {
        const sel = store.selection();
        if (!sel) return;
        if (sel.kind === 'page') patchState(store, { pageId: null });
        // What else changes with it - every reference to it goes too - is said in the log.
        const said: string[] = [];
        edit((p, s) => {
          if (sel.kind === 'zone') {
            s.zones = s.zones.filter((z) => z.id !== sel.id);
            for (const d of s.decks) if (d.startsIn === sel.id) { d.startsIn = ''; said.push(`the deck "${d.id}" starts nowhere now`); }
          } else if (sel.kind === 'label') {
            s.labels = s.labels.filter((l) => l.id !== sel.id);
          } else if (sel.kind === 'button') {
            s.buttons = s.buttons.filter((b) => b.id !== sel.id);
          } else if (sel.kind === 'deck') {
            s.decks = s.decks.filter((d) => d.id !== sel.id);
          } else if (sel.kind === 'widget') {
            const list = widgetsHolding(p, s, sel.id);
            list.splice(list.findIndex((w) => w.id === sel.id), 1);
          } else if (sel.kind === 'point') {
            s.points = s.points.filter((x) => x.name !== sel.id);
            for (const l of s.layouts) delete l.points[sel.id];
          } else if (sel.kind === 'page') {
            p.pages = p.pages.filter((x) => x.id !== sel.id);
            said.push(...removeReferences(p, sel.id));
          } else {
            s.seats = s.seats.filter((x) => x.id !== sel.id);
            if (s.firstSeat === sel.id) { s.firstSeat = ''; said.push('there is no first turn: choose one (World Settings › Turns)'); }
            if (s.viewer === sel.id) { s.viewer = 'turn'; said.push('the screen shows whoever\'s turn it is'); }
            for (const z of s.zones) {
              if (z.owner === sel.id) { z.owner = ''; z.hidden = false; said.push(`the zone "${z.id}" is everyone's, and not hidden`); }
            }
          }
        });
        for (const line of said) log('system', `Deleting it: ${line}.`);
        if (sel.kind !== 'point') {
          const key = objectKey(sel as ObjectRef);
          patchState(store, { openDocs: store.openDocs().filter((k) => k !== key) });
          if (store.doc() === key) patchState(store, { doc: 'viewport' });
        }
        select(null);
      },
      duplicateSelected(): void {
        const sel = store.selection();
        const s = store.scene();
        if (!sel || !s) return;
        if (sel.kind === 'zone') {
          const z = store.zone();
          if (!z) return;
          const copy = { ...z, id: freshZoneName(s, z.id), x: z.x + 20, y: z.y + 20 };
          edit((_, scene) => { scene.zones.push(copy); });
          select({ kind: 'zone', id: copy.id });
        } else if (sel.kind === 'label') {
          const l = store.label();
          if (!l) return;
          const copy = { ...l, id: newId('l'), name: l.name ? freshZoneName(s, l.name) : '', y: l.y + 24 };
          edit((_, scene) => { scene.labels.push(copy); });
          select({ kind: 'label', id: copy.id });
        } else if (sel.kind === 'button') {
          const b = store.button();
          if (!b) return;
          const copy = { ...b, id: newId('b'), name: freshZoneName(s, b.name), y: b.y - b.height - 8 };
          edit((_, scene) => { scene.buttons.push(copy); });
          select({ kind: 'button', id: copy.id });
        } else if (sel.kind === 'widget') {
          const w = store.widget();
          if (!w) return;
          const onPage = pageOf(store.project()!, w.id);
          const copy = { ...w, id: newId('w'), name: onPage ? newPageWidget(onPage, w.kind).name : freshZoneName(s, w.name) };
          edit((p, scene) => {
            const list = widgetsHolding(p, scene, w.id);
            list.splice(list.findIndex((x) => x.id === w.id) + 1, 0, copy);
          });
          select({ kind: 'widget', id: copy.id });
        } else if (sel.kind === 'page') {
          const page = store.selectedPage();
          const p = store.project();
          if (!page || !p) return;
          const copy: PageDoc = { ...newPage(p, page.name), backdrop: page.backdrop, color: page.color,
            widgets: page.widgets.map((w) => ({ ...w, id: newId('w') })), script: page.script };
          edit((project) => { project.pages.push(copy); });
          patchState(store, { pageId: copy.id, selection: { kind: 'page', id: copy.id } });
        } else if (sel.kind === 'deck') {
          const d = store.deck();
          if (!d) return;
          const fresh = newDeck(s);
          const copy = { ...d, id: fresh.id, back: fresh.back, startsIn: '' };
          edit((_, scene) => { scene.decks.push(copy); });
          select({ kind: 'deck', id: copy.id });
        } else {
          const seat = store.seat();
          if (!seat) return;
          const copy = { ...newSeat(s), kind: seat.kind };
          edit((_, scene) => { scene.seats.push(copy); });
          select({ kind: 'seat', id: copy.id });
        }
      },
    };
  }),
  withHooks({
    // Whatever is waiting to be saved is written when the editor closes.
    onDestroy(store) {
      if (store.save() === 'editing') void store.saveNow();
    },
  }),
);
