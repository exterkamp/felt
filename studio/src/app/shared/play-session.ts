import { signal } from '@angular/core';
import type { Board } from '@exterkamp/felt';
import type { ProjectDoc, SceneDoc } from '../../project/project';
import type { Game } from '../../runtime/game';
import { type Log, Session, type SessionOptions, type SessionView } from '../../runtime/session';

export type { LogLevel } from '../../runtime/session';

/**
 * The studio's hold on a game being played: the framework-free Session
 * (runtime/session.ts), with what it shows as Angular signals. The editor's
 * play mode and the standalone player page both use one.
 */
export class PlaySession {
  readonly status = signal('');
  readonly canUndo = signal(false);
  readonly canRedo = signal(false);
  /** The win message, while the "you win" banner shows. */
  readonly won = signal<string | null>(null);
  /** Whose turn it is, in a game with seats: their title and colour, and whether a computer is thinking. */
  readonly turn = signal<SessionView['turn']>(null);
  /** The scene in play. */
  readonly scene = signal<SceneDoc | null>(null);
  /** The tutorial running, and its step. */
  readonly tutorial = signal<SessionView['tutorial']>(null);

  private constructor(private readonly core: Session) {
    const show = (v: SessionView) => {
      this.status.set(v.status);
      this.canUndo.set(v.canUndo);
      this.canRedo.set(v.canRedo);
      this.won.set(v.won);
      this.turn.set(v.turn);
      this.scene.set(v.scene);
      this.tutorial.set(v.tutorial);
    };
    show(core.view);
    core.onChange(show);
  }

  get game(): Game {
    return this.core.game;
  }

  static start(board: Board, project: ProjectDoc, log: Log, options: SessionOptions = {}):
    { ok: true; session: PlaySession } | { ok: false; problems: string[] } {
    const started = Session.start(board, project, log, options);
    return started.ok ? { ok: true, session: new PlaySession(started.session) } : started;
  }

  goto(name: string): void { this.core.goto(name); }
  startTutorial(id: string): boolean { return this.core.tutorial(id); }
  newGame(): Promise<void> { return this.core.newGame(); }
  undo(): void { this.core.undo(); }
  redo(): void { this.core.redo(); }
  stop(): void { this.core.stop(); }
}
