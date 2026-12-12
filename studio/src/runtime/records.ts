import type { GameEvent } from '../project/stats.js';

// Every game played, with every event of it, kept in this browser by the
// project's id - in IndexedDB, which holds far more than localStorage's few
// megabytes. Saved as the game goes, so a tab closed mid-game keeps what was
// played. Where there is no IndexedDB (a private window that refuses it, a
// test), in memory for the session only - said by `kept`.

export interface GameRecord {
  id: string;
  /** The project's id: whose game it was. */
  project: string;
  scene: string;
  seed: number;
  /** Epoch ms. */
  started: number;
  /** Epoch ms; null while it is being played (or the tab closed on it). */
  ended: number | null;
  won: boolean;
  /** How it ended, if it did: won (isWon, win()) or lost (lose()). */
  result?: 'won' | 'lost';
  events: GameEvent[];
  /** Stopped recording at MAX_EVENTS: a game that long keeps its first. */
  truncated?: boolean;
}

/** The most events one game keeps. */
export const MAX_EVENTS = 20_000;

export interface RecordStore {
  /** Every game kept, oldest first - this session's included. */
  games(): readonly GameRecord[];
  /** Resolves once the games kept before have been read. */
  readonly ready: Promise<void>;
  /** Kept in IndexedDB (true), or in memory only. */
  readonly kept: boolean;
  /** Keeps a game: its record as it is now. */
  save(game: GameRecord): void;
  /** Forgets every game of the project. */
  clear(): Promise<void>;
  /** Hears the games change. Answers a function that stops it. */
  onChange(listener: () => void): () => void;
}

const DB = 'felt-records';
const STORE = 'games';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore(STORE, { keyPath: 'id' });
      store.createIndex('project', 'project');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** A project's games, read from (and kept in) this browser. */
export function recordStore(project: string): RecordStore {
  const games = new Map<string, GameRecord>();
  const listeners = new Set<() => void>();
  const changed = () => { for (const l of listeners) l(); };
  let db: IDBDatabase | undefined;
  const can = typeof indexedDB !== 'undefined';
  const ready = !can ? Promise.resolve() : open().then((made) => {
    db = made;
    return new Promise<void>((resolve) => {
      const req = made.transaction(STORE).objectStore(STORE).index('project').getAll(project);
      req.onsuccess = () => {
        for (const g of req.result as GameRecord[]) if (!games.has(g.id)) games.set(g.id, g);
        changed();
        resolve();
      };
      req.onerror = () => resolve();
    });
  }).catch(() => { db = undefined; });

  return {
    ready,
    get kept() { return !!db; },
    games: () => [...games.values()].sort((a, b) => a.started - b.started),
    save(game) {
      games.set(game.id, game);
      changed();
      if (!db) return;
      try {
        // A copy: the record goes on growing as it is played.
        db.transaction(STORE, 'readwrite').objectStore(STORE).put(structuredClone(game));
      } catch { /* kept in memory */ }
    },
    async clear() {
      games.clear();
      changed();
      if (!db) return;
      const store = db.transaction(STORE, 'readwrite').objectStore(STORE);
      await new Promise<void>((resolve) => {
        const req = store.index('project').openCursor(IDBKeyRange.only(project));
        req.onsuccess = () => {
          const cursor = req.result;
          if (!cursor) { resolve(); return; }
          cursor.delete();
          cursor.continue();
        };
        req.onerror = () => resolve();
      });
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
