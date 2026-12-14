import {
  START_JS, assetsFor, desktopMain, desktopPackage, desktopReadme, exportProblems, gameModule, indexHtml, slugOf, webReadme,
} from '../../project/export';
import type { ProjectDoc } from '../../project/project';
import { type ZipEntry, zip } from '../../project/zip';

// An export, made in the browser: the game's own files written, the shared
// ones (the player, the art, the fonts) fetched from the studio's own
// server - only those the game uses - and all of it zipped, to download.

export type ExportKind = 'web' | 'desktop';

export interface ExportMade {
  ok: true;
  /** The zip's file name: klondike-web.zip. */
  name: string;
  bytes: Uint8Array;
  /** What is in it, for telling. */
  files: number;
}

async function fetchBytes(path: string): Promise<Uint8Array> {
  const response = await fetch(`/${path}`);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

/** The game's files, as a web build: index.html at the top. */
async function webFiles(project: ProjectDoc): Promise<ZipEntry[]> {
  const text = new TextEncoder();
  const available = await (await fetch('/player/files.json')).json() as string[];
  const assets = assetsFor(project, available);
  const fetched = await Promise.all([
    fetchBytes('player/player.js').then((data) => ({ path: 'player.js', data })),
    ...assets.map((path) => fetchBytes(path).then((data) => ({ path, data }))),
  ]);
  return [
    { path: 'index.html', data: text.encode(indexHtml(project)) },
    { path: 'start.js', data: text.encode(START_JS) },
    { path: 'game.js', data: text.encode(gameModule(project)) },
    { path: 'README.md', data: text.encode(webReadme(project)) },
    ...fetched,
  ];
}

/** Exports a game - or answers why it cannot be, yet. */
export async function makeExport(project: ProjectDoc, kind: ExportKind): Promise<ExportMade | { ok: false; problems: string[] }> {
  const problems = exportProblems(project);
  if (problems.length) return { ok: false, problems };
  const slug = slugOf(project.build.title);
  const web = await webFiles(project);
  const text = new TextEncoder();
  const entries: ZipEntry[] = kind === 'web'
    ? web.map((f) => ({ path: `${slug}-web/${f.path}`, data: f.data }))
    : [
      { path: `${slug}-desktop/package.json`, data: text.encode(desktopPackage(project)) },
      { path: `${slug}-desktop/main.js`, data: text.encode(desktopMain(project)) },
      { path: `${slug}-desktop/README.md`, data: text.encode(desktopReadme(project)) },
      ...web.filter((f) => f.path !== 'README.md').map((f) => ({ path: `${slug}-desktop/game/${f.path}`, data: f.data })),
    ];
  return { ok: true, name: `${slug}-${kind}.zip`, bytes: zip(entries), files: entries.length };
}

/** Hands the zip to the browser to save. */
export function download(made: ExportMade): void {
  const url = URL.createObjectURL(new Blob([made.bytes as BlobPart], { type: 'application/zip' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: made.name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
