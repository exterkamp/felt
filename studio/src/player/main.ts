import { createBoard, fontsReady, setCardAssetBase } from '@exterkamp/felt';
import { type SceneFunction, fromCompiled } from '../project/compile.js';
import type { ProjectDoc } from '../project/project.js';
import { Session } from '../runtime/session.js';
import { recordStore } from '../runtime/records.js';

// The player: an exported game, on its own page - no studio, no framework.
// Built once, with the studio, into player.js (scripts/build-player.mjs);
// every exported game carries the one it was made with. It plays game.js -
// the project, and its scenes' scripts already compiled to code - and puts
// around it only what the project's build settings say: the status line,
// the win banner, undo keys, a full-screen button.

export interface GameModule {
  project: ProjectDoc;
  scenes: Record<string, SceneFunction>;
}

/** Plays the game - or, if it cannot start (no WebGL2, a broken file), says why on the page, not only in the console. */
export async function play(game: GameModule, root: HTMLElement): Promise<void> {
  try {
    await start(game, root);
  } catch (error) {
    console.error(error);
    const message = error instanceof Error ? error.message : String(error);
    const why = /webgl/i.test(message)
      ? 'it needs WebGL2, which this browser or computer does not offer. Try another browser, or turn on hardware acceleration.'
      : message;
    root.querySelector('#stage')?.replaceChildren(Object.assign(document.createElement('p'), {
      className: 'felt-problem', textContent: `${game.project?.build?.title ?? 'The game'} cannot start: ${why}`,
    }));
  }
}

async function start(game: GameModule, root: HTMLElement): Promise<void> {
  const { project } = game;
  const settings = project.build;
  const stage = root.querySelector<HTMLElement>('#stage')!;
  const status = root.querySelector<HTMLOutputElement>('#status')!;
  status.hidden = !settings.statusLine;

  // The art is beside the page, wherever the page is.
  setCardAssetBase('./cards');
  // The board is drawn in the real faces, not a fallback measured wrongly.
  await fontsReady();

  const start = project.scenes.find((s) => s.id === project.start)!;
  const board = createBoard({ parent: stage, width: start.board.width, height: start.board.height, backgroundColor: start.board.background });
  const compiled = Object.fromEntries(Object.entries(game.scenes).map(([id, fn]) => [id, fromCompiled(fn)]));
  const started = Session.start(board, project, (level, text) => (level === 'error' ? console.error : console.info)(text),
    // Every game recorded in this browser - not a studio's device preview of it.
    { hud: stage, compiled, records: document.querySelector('meta[name="felt-preview"]') ? undefined : recordStore(project.id) });
  if (!started.ok) {
    stage.replaceChildren(Object.assign(document.createElement('p'), {
      className: 'felt-problem', textContent: `${settings.title} could not start:\n${started.problems.join('\n')}`,
    }));
    return;
  }
  const session = started.session;

  // The felt around the table follows the scene in play, when the surround is the felt.
  const theme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  const surround = (felt: string) => {
    if (settings.surround !== 'felt') return;
    document.documentElement.style.background = felt;
    document.body.style.background = felt;
    theme?.setAttribute('content', felt);
  };
  surround(session.view.scene?.board.background ?? start.board.background);
  session.onChange((view) => { if (view.scene) surround(view.scene.board.background); });

  // What the session says, shown: the status line, and the banner for a win with no page of its own.
  let banner: HTMLElement | undefined;
  session.onChange((view) => {
    status.textContent = view.status;
    if (view.won && !banner) {
      banner = document.createElement('div');
      banner.className = 'felt-banner';
      banner.setAttribute('role', 'status');
      const again = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Play Again' });
      again.addEventListener('click', () => void session.newGame());
      banner.append(Object.assign(document.createElement('span'), { textContent: view.won }), again);
      stage.appendChild(banner);
      again.focus();
    } else if (!view.won && banner) {
      banner.remove();
      banner = undefined;
    }
  });

  if (settings.undoKeys) {
    window.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z') return;
      e.preventDefault();
      if (e.shiftKey) session.redo();
      else session.undo();
    });
  }

  if (settings.fullscreenButton && document.fullscreenEnabled) {
    const button = Object.assign(document.createElement('button'), { id: 'fullscreen', type: 'button' });
    // Drawn, not a character: no font the game ships has a full-screen glyph.
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5');
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '2');
    svg.appendChild(path);
    button.appendChild(svg);
    button.setAttribute('aria-label', 'Full screen');
    button.addEventListener('click', () => {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void document.documentElement.requestFullscreen();
    });
    stage.appendChild(button);
  }

  // For checking an export in a real browser.
  (window as unknown as Record<string, unknown>)['__felt'] = { session, board, project };
}
