// A scene laid out for the screen it is played on.
//
// A scene has one set of things on its table - its zones, its felt's marks,
// its screen's widgets, its points - and its own layout of them, for any
// screen. A layout (a phone held upright, say) is that same set again, laid
// out for a narrower screen: a bigger or smaller board, each thing moved,
// resized, or - a felt mark - left off. Only what it changes is kept in it;
// everything else is as the scene has it. Which is used is declared too: a
// layout is for screens at most so wide for their height (`maxAspect`), the
// narrowest that fits winning, and the scene's own for any screen wider than
// every layout's.
//
// Nothing in a layout adds or takes away a thing: scripts find the same
// zones, labels and widgets by the same names in every one. A game turned
// from one layout to the other mid-hand goes on: its cards and chips move.
import type { BoardDoc, Dock, LabelDoc, SceneDoc, WidgetDoc, ZoneDoc } from './project.js';

/**
 * A named place on the table that is not a zone - where a player's bank of
 * chips is, where their words are floated - for scripts to put things at:
 * `points.bank2`, and `chips.stack('bank2', { at: 'bank2' })`. Moved by a
 * layout like anything else, and what is put at it moves with it.
 */
export interface PointDoc {
  /** What scripts call it: an identifier, unique in the scene. */
  name: string;
  x: number;
  y: number;
  /** How big what is put there is drawn: chips nearest the player larger. 1 as made. */
  scale: number;
}

/** What a layout may change of a zone: where it is, how its cards lie, how big they are. */
export const ZONE_PLACE = ['x', 'y', 'gapX', 'gapY', 'step', 'maxSpread', 'scale', 'radius', 'rotation', 'fan'] as const;
/** Of a felt mark: where it is, its size and turn, its curve - and whether it is there at all. */
export const LABEL_PLACE = ['x', 'y', 'angle', 'size', 'width', 'height', 'radius', 'arc', 'hidden'] as const;
/** Of a screen widget: which dock it is in, and the style it is drawn in. */
export const WIDGET_PLACE = ['dock', 'style'] as const;
export const POINT_PLACE = ['x', 'y', 'scale'] as const;

export type ZonePlace = Partial<Pick<ZoneDoc, (typeof ZONE_PLACE)[number]>>;
export type LabelPlace = Partial<Pick<LabelDoc, Exclude<(typeof LABEL_PLACE)[number], 'hidden'>> & { hidden: boolean }>;
export type WidgetPlace = Partial<Pick<WidgetDoc, (typeof WIDGET_PLACE)[number]>>;
export type PointPlace = Partial<Pick<PointDoc, (typeof POINT_PLACE)[number]>>;

export interface LayoutDoc {
  id: string;
  /** What it is called, in the editor and to scripts (`layout.name`): Tall. */
  name: string;
  /** It is used on a screen at most this wide for its height: 0.8 for a phone held upright. */
  maxAspect: number;
  /** The table's size in it. */
  board: Pick<BoardDoc, 'width' | 'height'>;
  /** What it changes, by what it changes: a zone by its name, a mark and a widget by id, a point by its name. */
  zones: Record<string, ZonePlace>;
  labels: Record<string, LabelPlace>;
  widgets: Record<string, WidgetPlace>;
  points: Record<string, PointPlace>;
}

export function newLayout(scene: SceneDoc, id: string): LayoutDoc {
  const used = new Set(scene.layouts.map((l) => l.name));
  let name = 'Tall';
  for (let n = 2; used.has(name); n++) name = `Tall ${n}`;
  // Upright: the scene's table turned on its side, to start from.
  return { id, name, maxAspect: 0.8, board: { width: scene.board.height, height: scene.board.width }, zones: {}, labels: {}, widgets: {}, points: {} };
}

/** The layout a screen this wide for its height is shown in: the narrowest that is for it, or none - the scene's own. */
export function layoutFor(scene: Pick<SceneDoc, 'layouts'>, aspect: number): LayoutDoc | undefined {
  let best: LayoutDoc | undefined;
  for (const l of scene.layouts) if (aspect <= l.maxAspect && (!best || l.maxAspect < best.maxAspect)) best = l;
  return best;
}

const pick = <T extends object>(from: T, keys: readonly string[]): Partial<T> =>
  Object.fromEntries(Object.entries(from).filter(([k, v]) => keys.includes(k) && v !== undefined)) as Partial<T>;

/**
 * The scene laid out by a layout, in place: the board its size, each thing
 * changed where the layout says. A mark left off is still there, for scripts
 * to name - just not seen.
 */
export function applyLayout(scene: SceneDoc, layout: LayoutDoc | undefined): void {
  if (!layout) return;
  scene.board = { ...scene.board, ...layout.board };
  for (const z of scene.zones) Object.assign(z, pick(layout.zones[z.id] ?? {}, ZONE_PLACE));
  for (const l of scene.labels) {
    const place = layout.labels[l.id];
    if (!place) continue;
    const { hidden, ...rest } = pick(place, LABEL_PLACE) as LabelPlace;
    Object.assign(l, rest);
    if (hidden) l.opacity = 0;
  }
  for (const w of scene.hud) Object.assign(w, pick(layout.widgets[w.id] ?? {}, WIDGET_PLACE));
  for (const p of scene.points) Object.assign(p, pick(layout.points[p.name] ?? {}, POINT_PLACE));
}

/** A copy of the scene as a layout has it (none: as it is). */
export function laidOut(scene: SceneDoc, layout: LayoutDoc | undefined): SceneDoc {
  if (!layout) return scene;
  const copy = structuredClone(scene);
  applyLayout(copy, layout);
  return copy;
}

/**
 * An edit to something, split: what a layout keeps of it (its place) and
 * what is the thing's own, in every layout (its name, its rules, its words).
 */
export function splitPatch<T extends object>(patch: Partial<T>, keys: readonly string[]): { place: Partial<T>; own: Partial<T> } {
  const place: Partial<T> = {};
  const own: Partial<T> = {};
  for (const [k, v] of Object.entries(patch)) (keys.includes(k) ? place : own)[k as keyof T] = v as T[keyof T];
  return { place, own };
}

// --- reading what was saved --------------------------------------------------

const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});
const DOCK_NAMES: readonly Dock[] = ['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right'];

/** Only the keys a place may have, each of the type it must be. */
function readPlace(raw: unknown, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(record(raw))) {
    if (!keys.includes(k)) continue;
    if (k === 'hidden') { if (typeof v === 'boolean') out[k] = v; continue; }
    if (k === 'dock') { if (DOCK_NAMES.includes(v as Dock)) out[k] = v; continue; }
    if (k === 'fan') { if (['none', 'up', 'down', 'left', 'right'].includes(v as string)) out[k] = v; continue; }
    if (k === 'style') { if (typeof v === 'string') out[k] = v; continue; }
    if (k === 'scale') { if (typeof v === 'number' && v > 0) out[k] = Math.max(0.25, Math.min(3, v)); continue; }
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
  }
  return out;
}
const readPlaces = <T>(raw: unknown, keys: readonly string[]): Record<string, T> =>
  Object.fromEntries(Object.entries(record(raw)).map(([k, v]) => [k, readPlace(v, keys) as T]));

export function readPoint(raw: unknown): PointDoc | undefined {
  const r = record(raw);
  if (typeof r['name'] !== 'string' || !r['name']) return undefined;
  return { name: r['name'], x: num(r['x'], 0), y: num(r['y'], 0), scale: Math.max(0.25, Math.min(3, num(r['scale'], 1))) };
}

export function readLayout(raw: unknown, board: BoardDoc, id: string): LayoutDoc {
  const r = record(raw);
  const b = record(r['board']);
  return {
    id: typeof r['id'] === 'string' && r['id'] ? r['id'] : id,
    name: typeof r['name'] === 'string' && r['name'] ? r['name'] : 'Layout',
    maxAspect: Math.max(0.1, Math.min(10, num(r['maxAspect'], 0.8))),
    board: { width: Math.max(100, num(b['width'], board.width)), height: Math.max(100, num(b['height'], board.height)) },
    zones: readPlaces(r['zones'], ZONE_PLACE),
    labels: readPlaces(r['labels'], LABEL_PLACE),
    widgets: readPlaces(r['widgets'], WIDGET_PLACE),
    points: readPlaces(r['points'], POINT_PLACE),
  };
}

/** What is wrong with a scene's layouts and points, said plainly. */
export function layoutProblems(scene: SceneDoc): string[] {
  const out: string[] = [];
  const names = new Set<string>();
  for (const p of scene.points) {
    if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(p.name)) out.push(`The point "${p.name}" needs a name a script can use: letters, digits and _, not starting with a digit.`);
    if (names.has(p.name)) out.push(`Two points are called "${p.name}".`);
    names.add(p.name);
  }
  const layoutNames = new Set<string>();
  for (const l of scene.layouts) {
    if (layoutNames.has(l.name)) out.push(`Two layouts are called "${l.name}".`);
    layoutNames.add(l.name);
  }
  return out;
}
