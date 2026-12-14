import { type ProjectDoc, cloneProject, newId, readProject } from './project.js';

// Where projects are kept: IndexedDB in this browser, one row per project.
// A project file (.felt.json) is the way one leaves the browser.

const DB = 'felt-studio';
const STORE = 'projects';

export interface ProjectSummary {
  id: string;
  name: string;
  updated: number;
  scenes: number;
  zones: number;
  /** The start scene's layout, small: for a thumbnail. */
  thumb: Thumb;
}

/** A scene's table and where its piles sit, for drawing a thumbnail. */
export interface Thumb {
  width: number;
  height: number;
  background: string;
  places: { x: number; y: number; hand: boolean }[];
}

export function thumbOf(project: ProjectDoc): Thumb {
  const scene = project.scenes.find((s) => s.id === project.start)!;
  return {
    width: scene.board.width, height: scene.board.height, background: scene.board.background,
    places: scene.zones.flatMap((z) => Array.from({ length: z.repeat }, (_, i) => ({
      x: z.x + z.gapX * i, y: z.y + z.gapY * i, hand: z.kind === 'hand',
    }))),
  };
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: 'id' }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = run(t.objectStore(STORE));
      t.oncomplete = () => resolve(req.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally {
    db.close();
  }
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const rows = await tx<unknown[]>('readonly', (s) => s.getAll());
  const out: ProjectSummary[] = [];
  for (const row of rows) {
    try {
      const p = readProject(row);
      out.push({ id: p.id, name: p.name, updated: p.updated, scenes: p.scenes.length,
        zones: p.scenes.reduce((n, s) => n + s.zones.length, 0), thumb: thumbOf(p) });
    } catch { /* a row this studio cannot read is skipped, not lost */ }
  }
  return out.sort((a, b) => b.updated - a.updated);
}

export async function loadProject(id: string): Promise<ProjectDoc | undefined> {
  const row = await tx<unknown>('readonly', (s) => s.get(id));
  return row ? readProject(row) : undefined;
}

export async function saveProject(project: ProjectDoc): Promise<void> {
  await tx('readwrite', (s) => s.put(cloneProject(project)));
}

export async function deleteProject(id: string): Promise<void> {
  await tx('readwrite', (s) => s.delete(id));
}

/** Keeps a copy as a new project, with its own id and name. */
export async function copyProject(project: ProjectDoc, name = `${project.name} (copy)`): Promise<ProjectDoc> {
  const now = Date.now();
  const copy = { ...cloneProject(project), id: newId('p'), name, created: now, updated: now };
  await saveProject(copy);
  return copy;
}

export function projectFileName(project: ProjectDoc): string {
  return `${project.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'project'}.felt.json`;
}

/** Hands the viewer the project as a file to save. */
export function downloadProject(project: ProjectDoc): void {
  download(projectFileName(project), JSON.stringify(project, null, 2), 'application/json');
}

export function download(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** Reads a picked project file into storage as a new project. */
export async function importProjectFile(file: File): Promise<ProjectDoc> {
  const project = readProject(JSON.parse(await file.text()));
  const now = Date.now();
  const imported = { ...project, id: newId('p'), created: now, updated: now };
  await saveProject(imported);
  return imported;
}
