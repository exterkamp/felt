import { compileSceneSource, describeProblem } from './compile.js';
import { type ProjectDoc, projectProblems } from './project.js';
import { clashProblems } from './clashes.js';

// A game, exported: the files that make it stand on its own - on the web
// (any static host, at any path) and, wrapped, as a desktop app. Pure: this
// says what the files are; the studio fetches the shared ones (the player,
// the art, the fonts) and zips them.
//
//   index.html      the page: the stage, the game's title and colours
//   start.js        plays game.js with player.js
//   player.js       felt and the studio's runtime, built with the studio
//   game.js         this game: its project, and its scenes' scripts as code
//   cards/ fonts/   the art and lettering it uses, and their licences
//
// Every path is relative, so the game works wherever it is put. Scripts are
// written as code, not compiled when played: the page needs no eval, and
// runs under a strict content security policy.

/** The pinned versions a desktop app is built with: the same, every time. */
export const ELECTRON_VERSION = '45.4.1';
export const ELECTRON_BUILDER_VERSION = '26.18.1';

/** A name for files and folders: `crazy-eights`. */
export function slugOf(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'game';
}

/**
 * Why a project cannot be exported yet - its scripts' problems, any
 * reference to nothing, and any animation with chips through each other - or none.
 */
export function exportProblems(project: ProjectDoc): string[] {
  const out = [...projectProblems(project), ...clashProblems(project)];
  for (const scene of project.scenes) {
    const made = compileSceneSource(scene, project.pages);
    if (!made.ok) out.push(...made.problems.map((p) => `${scene.name}: ${describeProblem(p)}`));
  }
  return out;
}

/** game.js: the project, and each scene's scripts compiled to a function. */
export function gameModule(project: ProjectDoc): string {
  const scenes = project.scenes.map((scene) => {
    const made = compileSceneSource(scene, project.pages);
    if (!made.ok) throw new Error(`The scene "${scene.name}" does not compile.`);
    return `  ${JSON.stringify(scene.id)}: function (__api, __things, __selves, __fail) {\n${made.source}\n},`;
  });
  return `// ${project.build.title} - made in felt studio.
// The game: its project, and each scene's scripts, compiled to code.
export const project = ${JSON.stringify(project)};

export const scenes = {
${scenes.join('\n')}
};
`;
}

/**
 * The art and lettering files the game uses, out of all there are (paths
 * under cards/ and fonts/): the court portraits and suit glyphs every card
 * is painted with, the backs of the deck themes its decks are in, every
 * font, and every licence.
 */
export function assetsFor(project: ProjectDoc, available: readonly string[]): string[] {
  const themes = new Set(project.scenes.flatMap((s) => s.decks.map((d) => d.theme)));
  return available.filter((path) => {
    if (path.startsWith('fonts/')) return true;
    if (path.startsWith('cards/court/') || path.startsWith('cards/suits/')) return true;
    const theme = /^cards\/art\/([^/]+)\//.exec(path)?.[1];
    return theme !== undefined && themes.has(theme);
  });
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/**
 * How the studio's device previews load the page: its relative paths (cards,
 * fonts) from the studio (`base`), and its start script from memory (a blob:
 * URL) - so the policy lets blob: scripts in, there and only there. The rest
 * of the page is the export's, exactly.
 */
export interface PreviewPage { base: string; start: string }

/** index.html: the page the game is played in. */
export function indexHtml(project: ProjectDoc, preview?: PreviewPage): string {
  const b = project.build;
  const scripts = preview ? "'self' blob:" : "'self'";
  // The page's colour before the game starts: the start scene's felt, or the chosen colour. The player keeps it
  // to the scene in play's felt after.
  const start = project.scenes.find((x) => x.id === project.start);
  const around = b.surround === 'felt' && start ? start.board.background : b.background;
  return `<!doctype html>
<html lang="en" class="surround-${b.surround}">
<head>
<meta charset="utf-8">
${preview ? `<base href="${escapeHtml(preview.base)}">\n<meta name="felt-preview" content="1">\n` : ''}<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${escapeHtml(b.title)}</title>
<meta name="description" content="${escapeHtml(b.description)}">
<meta name="theme-color" content="${escapeHtml(around)}">
<link rel="icon" href="data:,">
<meta name="generator" content="felt studio">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src ${scripts}">
<style>
@font-face { font-family: 'Cinzel'; src: url('./fonts/cinzel-latin.woff2') format('woff2'); font-weight: 400 900; font-display: block; }
@font-face { font-family: 'Jost'; src: url('./fonts/jost-latin.woff2') format('woff2'); font-weight: 300 700; font-display: block; }
@font-face { font-family: 'Archivo'; src: url('./fonts/archivo-latin.woff2') format('woff2'); font-weight: 500 700; font-display: block; }
@font-face { font-family: 'Schoolbell'; src: url('./fonts/schoolbell-latin.woff2') format('woff2'); font-weight: 400; font-display: block; }
html, body { margin: 0; height: 100%; overflow: hidden; background: ${around}; color: #f3efe2; color-scheme: dark;
  font: 500 15px/1.3 "Jost", "Helvetica Neue", Arial, sans-serif; }
/* The page's width, not the canvas's: a column sized to its content would size itself to the board, which fits itself
   to the column - and on a narrow phone settles wider than the screen. */
#game { position: fixed; inset: 0; display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; }
#stage { position: relative; min-width: 0; min-height: 0; overflow: hidden; display: flex; align-items: center; justify-content: center; touch-action: none; padding: 6px; }
/* A table on a colour of its own sits on it, shadowed; on its own felt it runs on to the edges - no edge to shadow. */
.surround-color #stage canvas { box-shadow: 0 6px 30px rgb(0 0 0 / 0.55); }
/* The status line takes the same room whatever it says - two lines' worth, longer cut short - so a message
   coming or going never moves the board. */
#status { box-sizing: border-box; height: calc(2.6em + 4px + max(6px, env(safe-area-inset-bottom)));
  padding: 4px 12px max(6px, env(safe-area-inset-bottom)); text-align: center; color: #cfd8d2; overflow: hidden;
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
#status[hidden] { display: none; }
.felt-banner { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 6; display: grid; gap: 12px; justify-items: center;
  padding: 18px 28px; border-radius: 10px; background: rgb(8 14 11 / 0.86); box-shadow: 0 10px 40px rgb(0 0 0 / 0.6);
  font: 600 26px "Cinzel", Georgia, serif; }
.felt-banner button, #fullscreen { font: 600 15px "Jost", sans-serif; cursor: pointer; border: 0; border-radius: 8px; }
.felt-banner button { min-height: 44px; padding: 0 22px; background: #f2c230; color: #17120a; }
#fullscreen { position: absolute; right: 8px; bottom: 8px; z-index: 7; width: 40px; height: 40px; display: grid; place-items: center; background: rgb(0 0 0 / 0.45); color: #fff; }
button:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
.felt-problem { margin: auto; max-width: 32em; padding: 24px; white-space: pre-wrap; }
</style>
<script type="module" src="${preview ? escapeHtml(preview.start) : './start.js'}"></script>
</head>
<body>
<main id="game"><div id="stage"></div><output id="status" aria-live="polite"></output></main>
<noscript>${escapeHtml(b.title)} needs JavaScript.</noscript>
</body>
</html>
`;
}

/** start.js: plays the game. A file, not an inline script, so the page's security policy can forbid those. */
export const START_JS = `import { play } from './player.js';
import * as game from './game.js';

play(game, document.getElementById('game'));
`;

/** The desktop app's main process: one window, the game in it, served from inside the app. */
export function desktopMain(project: ProjectDoc): string {
  const w = project.build.window;
  return `// ${project.build.title} - the desktop app: one window, with the game in it.
// The game is served from inside the app on its own scheme (app://), not
// file://, so it is a page like any other: modules load, paths resolve.
const { app, BrowserWindow, net, protocol } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const GAME = path.join(__dirname, 'game');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

app.whenReady().then(() => {
  protocol.handle('app', (request) => {
    const file = path.normalize(path.join(GAME, decodeURIComponent(new URL(request.url).pathname)));
    // Only the game's own files.
    if (file !== GAME && !file.startsWith(GAME + path.sep)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  const win = new BrowserWindow({
    width: ${w.width}, height: ${w.height}, resizable: ${w.resizable},
    title: ${JSON.stringify(project.build.title)}, backgroundColor: ${JSON.stringify(project.build.background)},
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.loadURL('app://game/index.html');
});

app.on('window-all-closed', () => app.quit());
`;
}

/** The desktop app's package.json: how to run it, and how to build installers. */
export function desktopPackage(project: ProjectDoc): string {
  const b = project.build;
  return `${JSON.stringify({
    name: slugOf(b.title),
    productName: b.title,
    version: b.version,
    description: b.description || b.title,
    author: '',
    private: true,
    main: 'main.js',
    scripts: { start: 'electron .', dist: 'electron-builder' },
    devDependencies: { electron: ELECTRON_VERSION, 'electron-builder': ELECTRON_BUILDER_VERSION },
    build: {
      appId: b.appId,
      productName: b.title,
      files: ['main.js', 'game/**'],
      directories: { output: 'dist' },
      mac: { category: 'public.app-category.card-games' },
      win: { target: 'nsis' },
      linux: { target: 'AppImage', category: 'Game' },
    },
  }, null, 2)}\n`;
}

export function desktopReadme(project: ProjectDoc): string {
  const b = project.build;
  return `# ${b.title}

${b.description || 'A card game made in felt studio.'}

This is the game as a desktop app: Electron ${ELECTRON_VERSION}, with the game in \`game/\`.

    npm install        # Electron and electron-builder, once
    npm start          # play it (the first start downloads Electron itself)
    npm run dist       # build an installer for this computer, into dist/

An installer is built for the system it is built on: macOS on a Mac
(a .dmg), Windows on Windows (an .exe), Linux on Linux (an AppImage).

\`game/\` is the same as the web export: it can also be put on any web host.
`;
}

export function webReadme(project: ProjectDoc): string {
  const b = project.build;
  return `# ${b.title}

${b.description || 'A card game made in felt studio.'}

Put this folder on any web host, at any path - GitHub Pages, Netlify, itch.io
(as an HTML5 game: upload the zip), a folder on a server. Open index.html
from the host, not from disk: a browser will not load a page's modules
from file://. To try it on this computer, serve the folder:

    npx serve .        # or: python3 -m http.server

The card art's and fonts' licences are beside them, in cards/ and fonts/.
`;
}
