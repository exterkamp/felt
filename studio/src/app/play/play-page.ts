import {
  Component, DestroyRef, isDevMode, type ElementRef, Injector, type OnInit, afterNextRender, inject, input, signal, viewChild,
} from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import type { ProjectDoc } from '../../project/project';
import { loadProject } from '../../project/store';
import { boardIn } from '../shared/felt-board';
import { recordsFor } from '../shared/records';
import { PlaySession } from '../shared/play-session';

// A project played on its own, as a player sees it: no editor, just the
// game's start scene, its status line and the buttons every game gets.

@Component({
  selector: 'app-play-page',
  imports: [RouterLink],
  templateUrl: './play-page.html',
  styleUrl: './play-page.scss',
  host: { '(window:keydown)': 'onKey($event)' },
})
export class PlayPage implements OnInit {
  /** From the route: /play/:projectId. */
  readonly projectId = input.required<string>();
  private readonly title = inject(Title);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly stage = viewChild<ElementRef<HTMLElement>>('stage');
  protected readonly project = signal<ProjectDoc | null>(null);
  protected readonly missing = signal(false);
  protected readonly problem = signal<string | null>(null);
  protected readonly session = signal<PlaySession | null>(null);

  constructor() {
    this.destroyRef.onDestroy(() => this.session()?.stop());
  }

  async ngOnInit(): Promise<void> {
    const project = await loadProject(this.projectId()).catch(() => undefined);
    if (!project) { this.missing.set(true); return; }
    this.project.set(project);
    this.title.setTitle(project.name);
    // The stage is in the view once the project is: start on the next render.
    afterNextRender(() => this.start(project), { injector: this.injector });
  }

  private start(project: ProjectDoc): void {
    const stage = this.stage();
    if (!stage) return;
    const scene = project.scenes.find((s) => s.id === project.start) ?? project.scenes[0];
    const board = boardIn(stage, { width: scene.board.width, height: scene.board.height, backgroundColor: scene.board.background }, this.destroyRef);
    const started = PlaySession.start(board, project, (level, text) => (level === 'error' ? console.error : console.log)(`[${project.name}] ${text}`),
      { hud: stage.nativeElement, sceneId: scene.id, records: recordsFor(project.id) });
    if (!started.ok) {
      this.problem.set(`This game's script has a problem - open it in the editor. ${started.problems[0] ?? ''}`);
      return;
    }
    this.session.set(started.session);
    if (isDevMode()) (window as unknown as Record<string, unknown>)['__play'] = { board, session: started.session, project };
  }

  protected onKey(key: KeyboardEvent): void {
    const session = this.session();
    if (!session || !(key.ctrlKey || key.metaKey)) return;
    const letter = key.key.toLowerCase();
    if (letter !== 'z' && letter !== 'y') return;
    key.preventDefault();
    if (key.shiftKey || letter === 'y') session.redo();
    else session.undo();
  }
}
