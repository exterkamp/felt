import { describe, expect, it } from 'vitest';
import { cardHelpers } from '../runtime/helpers';
import { type SceneFunction, fromCompiled } from './compile';
import { blackjack, crazyEights, klondike } from './examples';
import {
  ELECTRON_BUILDER_VERSION, ELECTRON_VERSION, assetsFor, desktopMain, desktopPackage, exportProblems, gameModule, indexHtml, slugOf,
} from './export';
import { crc32, zip } from './zip';

const bytes = (s: string) => new TextEncoder().encode(s);

describe('the zip writer', () => {
  it('reckons CRC-32 as everyone does', () => {
    expect(crc32(bytes('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it('writes local headers, a central directory and its end, for every file', () => {
    const out = zip([{ path: 'a.txt', data: bytes('hello') }, { path: 'dir/b.txt', data: bytes('world!') }], new Date(2026, 11, 11, 9, 30));
    const view = new DataView(out.buffer);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    const end = out.length - 22;
    expect(view.getUint32(end, true)).toBe(0x06054b50);
    expect(view.getUint16(end + 10, true)).toBe(2);
    const directory = view.getUint32(end + 16, true);
    expect(view.getUint32(directory, true)).toBe(0x02014b50);
    // Stored: the bytes are there as they were.
    expect(new TextDecoder().decode(out.slice(30 + 5, 30 + 10))).toBe('hello');
  });
});

describe('an export', () => {
  it('names files plainly', () => {
    expect(slugOf('Crazy Eights!')).toBe('crazy-eights');
    expect(slugOf('  ')).toBe('game');
  });

  it('is refused while the project has a problem', () => {
    const p = klondike();
    expect(exportProblems(p)).toEqual([]);
    p.scenes[0].script += '\nfunction (';
    expect(exportProblems(p)[0]).toMatch(/^Table: Scene script/);
  });

  it('writes game.js as a real module: the project, and each scene\'s scripts as code that runs', async () => {
    const p = klondike();
    const source = gameModule(p);
    expect(source).not.toMatch(/new Function|eval\(/);
    const game = await import(/* @vite-ignore */ `data:text/javascript;base64,${btoa(unescape(encodeURIComponent(source)))}`) as {
      project: typeof p; scenes: Record<string, SceneFunction>;
    };
    expect(game.project.name).toBe('Klondike');
    const ran = fromCompiled(game.scenes[p.scenes[0].id]).run({ ...cardHelpers, state: { moves: 3 } }, {});
    expect(Object.keys(ran.hooks).filter((k) => ran.hooks[k as keyof typeof ran.hooks])).toEqual(['setup', 'onTap', 'onMove', 'isWon', 'onWin', 'onOption']);
    expect(Object.keys(ran.rules)).toEqual(['waste', 'foundation', 'column']);
  });

  it('takes only the art its decks use, and every font and licence', () => {
    const available = [
      'cards/art/casino/back.webp', 'cards/art/classic/back.webp', 'cards/court/king-spades.svg', 'cards/court/ATTRIBUTION.md',
      'cards/suits/heart.svg', 'fonts/jost-latin.woff2', 'fonts/OFL.txt',
    ];
    const p = crazyEights();
    p.scenes[0].decks[0].theme = 'classic';
    expect(assetsFor(p, available)).toEqual([
      'cards/art/classic/back.webp', 'cards/court/king-spades.svg', 'cards/court/ATTRIBUTION.md', 'cards/suits/heart.svg',
      'fonts/jost-latin.woff2', 'fonts/OFL.txt',
    ]);
    expect(assetsFor(blackjack(), available)).toContain('cards/art/casino/back.webp');
  });

  it('makes a page with the game\'s title and colours, relative paths, and no inline script', () => {
    const p = klondike();
    p.build.title = 'Klondike <Deluxe>';
    const html = indexHtml(p);
    expect(html).toContain('<title>Klondike &lt;Deluxe&gt;</title>');
    // Surrounded by its own felt: the start scene's, to the edges - no shadow round the table.
    expect(html).toContain(`background: ${p.scenes[0].board.background}`);
    expect(html).toContain('<html lang="en" class="surround-felt">');
    // Or by a colour of its own, with the table shadowed on it.
    p.build.surround = 'color';
    const colored = indexHtml(p);
    expect(colored).toContain(`background: ${p.build.background}`);
    expect(colored).toContain('class="surround-color"');
    expect(colored).toContain('.surround-color #stage canvas { box-shadow');
    expect(html).toContain('<script type="module" src="./start.js"></script>');
    expect(html).toContain("script-src 'self'");
    expect(html).not.toMatch(/src="\/|url\('\//);
    expect(html.match(/<script/g)).toHaveLength(1);
  });

  it('makes a desktop app: pinned Electron, its window as declared, only its own files served', () => {
    const p = klondike();
    p.build.window = { width: 600, height: 900, resizable: false };
    const pkg = JSON.parse(desktopPackage(p));
    expect(pkg.devDependencies).toEqual({ electron: ELECTRON_VERSION, 'electron-builder': ELECTRON_BUILDER_VERSION });
    expect(pkg).toMatchObject({ main: 'main.js', productName: 'Klondike', build: { appId: p.build.appId, files: ['main.js', 'game/**'] } });
    const main = desktopMain(p);
    expect(main).toContain('width: 600, height: 900, resizable: false');
    expect(main).toContain("win.loadURL('app://game/index.html')");
    expect(main).toContain('file.startsWith(GAME + path.sep)');
  });
});
