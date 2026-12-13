import type { Board } from '@exterkamp/felt';
import { type CompiledScene, compileScene, describeProblem } from '../project/compile.js';
import type { ProjectDoc, SceneDoc } from '../project/project.js';
import { type Game, type OptionsHost, startGame } from './game.js';
import type { RecordStore } from './records.js';
import { TutorialRun } from './tutorial-run.js';

// A project being played on a board: the game of the scene in play, and
// what a page around it shows of it - the status line, whether undo and
// redo can go, whose turn it is, the win. The game opens on the project's
// opening page when it has one (dealing only when told to); `goto` plays
// another scene on the same board.
//
// No framework: the studio wraps it in Angular signals (app/shared/
// play-session.ts); an exported game uses it as it is (player/main.ts).

export type LogLevel = 'info' | 'error' | 'system';
export type Log = (level: LogLevel, text: string) => void;

/** What a page around the game shows of it. */
export interface SessionView {
  status: string;
  canUndo: boolean;
  canRedo: boolean;
  /** The win message, while the "you win" banner shows. */
  won: string | null;
  /** Whose turn it is, in a game with seats. */
  turn: { title: string; color: string; ai: boolean; thinking: boolean } | null;
  /** The scene in play. */
  scene: SceneDoc | null;
  /** The tutorial running: its name, title, and the step showing (from 0) of how many. */
  tutorial: { id: string; title: string; step: number; of: number } | null;
}

export interface SessionOptions {
  /** Where the screen's widgets and pages go: the element the board is shown in. */
  hud?: HTMLElement;
  /** The scene to play; none, the start scene. */
  sceneId?: string;
  /** Deal at once, even if the project opens on a page. */
  deal?: boolean;
  /** Each scene's compiled scripts, by scene id: an exported game's, written as code. None: compiled here. */
  compiled?: Readonly<Record<string, CompiledScene>>;
  /** Where its games and their events are kept. None: nothing is recorded (a device preview). */
  records?: RecordStore;
  /** Run this tutorial (by id) at once, in place of the opening page or a deal. */
  tutorial?: string;
}

export class Session {
  private state: SessionView = { status: '', canUndo: false, canRedo: false, won: null, turn: null, scene: null, tutorial: null };
  private running: TutorialRun | undefined;
  private readonly listeners = new Set<(view: SessionView) => void>();
  private stopped = false;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private current!: Game;

  private constructor(private readonly board: Board, private readonly project: ProjectDoc, private readonly log: Log,
    private readonly options: SessionOptions) {
    this.playerOptions = playerOptions(project);
  }

  /** The player's options, kept on this device for this game - every scene's, for every game played of it. */
  private readonly playerOptions: OptionsHost;

  get game(): Game {
    return this.current;
  }

  get view(): SessionView {
    return this.state;
  }

  /** Hears every change to the view. Answers a function that stops it. */
  onChange(listener: (view: SessionView) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private set(change: Partial<SessionView>): void {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener(this.state);
  }

  /** Starts a project on a board, or answers its problems. */
  static start(board: Board, project: ProjectDoc, log: Log, options: SessionOptions = {}):
    { ok: true; session: Session } | { ok: false; problems: string[] } {
    const session = new Session(board, project, log, options);
    // The scene asked for - or, asked for none, the start scene. A project's start is always one of its scenes.
    const scene = project.scenes.find((s) => s.id === (options.sceneId ?? project.start));
    if (!scene) return { ok: false, problems: [`There is no scene ${options.sceneId ?? project.start} to play.`] };
    const problems = session.play(scene);
    if (problems) return { ok: false, problems };
    if (options.tutorial) session.tutorial(options.tutorial);
    else if (project.startPage && !options.deal) session.game.showPage(project.startPage);
    else void session.newGame();
    return { ok: true, session };
  }

  /** Ends the game in play (if any) and starts `scene`'s on the board - not dealt. Answers its problems, if it has any. */
  private play(scene: SceneDoc): string[] | undefined {
    // Compiled first: a scene with problems does not cost the game in play.
    let compiled = this.options.compiled?.[scene.id];
    if (!compiled) {
      const made = compileScene(scene, this.project.pages);
      if (!made.ok) return made.problems.map(describeProblem);
      compiled = made.scene;
    }
    // The old game leaves first - its table, paint and screen - so the new one's has the board to itself.
    this.current?.destroy();
    const started = startGame(scene, {
      board: this.board,
      log: this.log,
      hud: this.options.hud,
      say: (text) => this.set({ status: text }),
      // Scripts' waits end with the session: an awaiting script stops there.
      wait: (ms) => new Promise<void>((resolve) => {
        if (this.stopped) return;
        const t = setTimeout(() => { this.timers.delete(t); if (!this.stopped) resolve(); }, ms);
        this.timers.add(t);
      }),
      won: (message) => this.set({ won: message }),
      lost: (message) => this.set({ won: message }),
      changed: () => {
        const game = this.current;
        if (!game) return;
        const seat = game.turn;
        this.set({
          // Not through a tutorial: its steps go one way.
          canUndo: game.history.canUndo && !game.thinking && !this.running,
          canRedo: game.history.canRedo && !game.thinking && !this.running,
          turn: seat ? { title: seat.title, color: seat.color, ai: seat.ai, thinking: game.thinking } : null,
        });
      },
      // A scene, by its name or id: played next, once this hook is done.
      goto: (name) => queueMicrotask(() => this.goto(name)),
      tutorial: (id) => queueMicrotask(() => this.tutorial(id)),
      options: this.playerOptions,
      particles: this.project.particles,
      chips: this.project.chips,
      animations: this.project.animations,
      records: this.options.records ? { store: this.options.records, stats: this.project.stats, project: this.project.id } : undefined,
    }, undefined, this.project.pages, this.project.scenes, compiled, this.project.theme);
    if (!started.ok) return started.problems;
    this.current = started.game;
    if (this.board.width !== scene.board.width || this.board.height !== scene.board.height) this.board.resize(scene.board.width, scene.board.height);
    this.board.setBackground(scene.board.background);
    this.set({ scene, won: null, status: '' });
    return undefined;
  }

  /**
   * Runs a tutorial: its scene played on its own deal, a step at a time. Once
   * it is over - done, or skipped - a game of that scene is dealt afresh.
   */
  tutorial(id: string): boolean {
    if (this.stopped) return false;
    const scene = this.project.scenes.find((s) => s.tutorials.some((t) => t.id === id || t.name === id));
    const doc = scene?.tutorials.find((t) => t.id === id || t.name === id);
    if (!scene || !doc) { this.log('error', `There is no tutorial "${id}".`); return false; }
    this.endTutorial();
    if (this.view.scene?.id !== scene.id || !this.current) {
      const problems = this.play(scene);
      if (problems) { for (const p of problems) this.log('error', p); return false; }
    }
    this.log('system', `▶ ${scene.name} · ${doc.title || doc.name}`);
    this.set({ won: null });
    const run = new TutorialRun(this.current, scene, doc, {
      board: this.board,
      wait: (ms) => new Promise<void>((resolve) => {
        if (this.stopped) return;
        const t = setTimeout(() => { this.timers.delete(t); if (!this.stopped) resolve(); }, ms);
        this.timers.add(t);
      }),
      changed: (step) => { if (this.running === run) this.set({ tutorial: step < 0 ? null : { id: doc.id, title: doc.title, step, of: doc.steps.length } }); },
      done: () => {
        if (this.running !== run) return;
        this.running = undefined;
        this.set({ tutorial: null });
        void this.newGame();
      },
    });
    this.running = run;
    this.set({ canUndo: false, canRedo: false, tutorial: { id: doc.id, title: doc.title, step: -1, of: doc.steps.length } });
    void run.start();
    return true;
  }

  /** The tutorial running, if one is. */
  get tutorialRun(): TutorialRun | undefined { return this.running; }

  private endTutorial(): void {
    this.running?.stop();
    this.running = undefined;
    if (this.state.tutorial) this.set({ tutorial: null });
  }

  /** Plays a scene of the project, dealt afresh, on the same board. */
  goto(name: string): void {
    if (this.stopped) return;
    this.endTutorial();
    const scene = this.project.scenes.find((s) => s.name === name || s.id === name);
    if (!scene) { this.log('error', `goto: there is no scene "${name}".`); return; }
    const problems = this.play(scene);
    if (problems) { for (const p of problems) this.log('error', p); return; }
    this.log('system', `▶ ${scene.name}`);
    void this.newGame();
  }

  newGame(): Promise<void> {
    this.endTutorial();
    this.set({ won: null });
    return this.current.newGame();
  }

  undo(): void {
    if (this.running) return;
    this.set({ won: null });
    void this.current.undo();
  }

  redo(): void {
    if (this.running) return;
    void this.current.redo();
  }

  stop(): void {
    if (this.stopped) return;
    this.endTutorial();
    this.stopped = true;
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    this.current.destroy();
  }
}

/**
 * A game's player options, kept in this browser by the game's id: what the
 * player chose, or what each starts as. A value no longer one of an
 * option's choices (the game was changed since) is not used.
 */
export function playerOptions(project: Pick<ProjectDoc, 'id' | 'options'>): OptionsHost {
  const key = `felt-options:${project.id}`;
  let saved: Record<string, string> = {};
  try { saved = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, string>; } catch { saved = {}; }
  const docs = project.options;
  return {
    docs,
    value(id) {
      const doc = docs.find((d) => d.id === id);
      if (!doc) return '';
      const mine = saved[id];
      return mine !== undefined && doc.choices.some((c) => c.value === mine) ? mine : doc.initial;
    },
    set(id, value) {
      saved = { ...saved, [id]: value };
      try { localStorage.setItem(key, JSON.stringify(saved)); } catch { /* kept for this session only */ }
    },
  };
}
