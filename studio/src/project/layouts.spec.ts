import { describe, expect, it } from 'vitest';
import { applyLayout, layoutFor, laidOut, readLayout, readPoint, splitPatch, type LayoutDoc } from './layouts';
import { type SceneDoc, newProject, newScene, readProject } from './project';
import { compileScene, describeProblem } from './compile';

const BOARD = { width: 1280, height: 860, background: '#123' };
const layout = (over: Partial<LayoutDoc> = {}): LayoutDoc => ({
  id: 'ly1', name: 'Tall', maxAspect: 0.8, board: { width: 600, height: 1000 }, zones: {}, labels: {}, widgets: {}, points: {}, ...over,
});

function scene(): SceneDoc {
  const s = newScene('Table', BOARD);
  s.points.push({ name: 'bank', x: 100, y: 700, scale: 1 });
  return s;
}

describe('layouts', () => {
  it('a screen gets the narrowest layout it fits, or the scene\'s own', () => {
    const s = scene();
    s.layouts = [layout({ id: 'a', name: 'Tall', maxAspect: 0.8 }), layout({ id: 'b', name: 'Narrow', maxAspect: 0.5 })];
    expect(layoutFor(s, 0.4)?.name).toBe('Narrow');
    expect(layoutFor(s, 0.6)?.name).toBe('Tall');
    expect(layoutFor(s, 0.8)?.name).toBe('Tall');
    expect(layoutFor(s, 1.2)).toBeUndefined();
  });

  it('lays out only what it changes, on a copy: board, zones, points, widgets; a hidden mark is still there, unseen', () => {
    const s = scene();
    s.labels = [{ id: 'l1', name: 'sign', kind: 'text', x: 10, y: 10, angle: 0, opacity: 1, color: '#fff', text: 'Hi', size: 12, font: 'body', bold: false,
      spacing: 0, arc: 0, shape: 'rect', width: 1, height: 1, radius: 0, stroke: 0, dashed: false, src: '', script: '' }];
    const zone = s.zones[0];
    const l = layout({ zones: { [zone.id]: { x: 300, scale: 1.5 } }, labels: { l1: { hidden: true, y: 40 } }, points: { bank: { x: 300, scale: 1.4 } } });
    const out = laidOut(s, l);
    expect(out.board).toEqual({ ...BOARD, width: 600, height: 1000 });
    expect(out.zones[0]).toMatchObject({ x: 300, y: zone.y, scale: 1.5, id: zone.id });
    expect(out.labels[0]).toMatchObject({ name: 'sign', y: 40, opacity: 0 });
    expect(out.points[0]).toEqual({ name: 'bank', x: 300, y: 700, scale: 1.4 });
    expect(s.zones[0].x).toBe(zone.x);
    expect(s.board.width).toBe(1280);
    // None: the scene as it is.
    expect(laidOut(s, undefined)).toBe(s);
  });

  it('a layout may move and resize things, never rename or rewrite them', () => {
    const s = scene();
    const z = s.zones[0];
    applyLayout(s, readLayout({ name: 'Tall', zones: { [z.id]: { id: 'other', accepts: 'true', x: 5 } }, widgets: { w: { dock: 'nowhere', text: 'x' } } }, BOARD, 'id'));
    expect(s.zones[0]).toMatchObject({ id: z.id, accepts: z.accepts, x: 5 });
  });

  it('reads what was saved, keeping only sensible places', () => {
    const l = readLayout({ name: '', maxAspect: 'wide', board: { width: 20 }, zones: { a: { x: 4, y: 'no', scale: -2, fan: 'sideways' } },
      labels: { b: { hidden: 'yes', size: 9 } }, widgets: { c: { dock: 'top', style: 'statSmall' } } }, BOARD, 'new');
    expect(l).toMatchObject({ id: 'new', name: 'Layout', maxAspect: 0.8, board: { width: 100, height: 860 } });
    expect(l.zones).toEqual({ a: { x: 4 } });
    expect(l.labels).toEqual({ b: { size: 9 } });
    expect(l.widgets).toEqual({ c: { dock: 'top', style: 'statSmall' } });
    expect(readPoint({ name: 'bank', x: 3, scale: 9 })).toEqual({ name: 'bank', x: 3, y: 0, scale: 3 });
    expect(readPoint({ x: 3 })).toBeUndefined();
  });

  it('survives a save and a load, and an older project has none', () => {
    const p = newProject('Test');
    p.scenes[0].points.push({ name: 'bank', x: 1, y: 2, scale: 1.2 });
    p.scenes[0].layouts.push(layout({ points: { bank: { x: 9 } } }));
    const back = readProject(JSON.parse(JSON.stringify(p)));
    expect(back.scenes[0].points).toEqual(p.scenes[0].points);
    expect(back.scenes[0].layouts).toEqual(p.scenes[0].layouts);
    const old = JSON.parse(JSON.stringify(p));
    delete old.scenes[0].points;
    delete old.scenes[0].layouts;
    expect(readProject(old).scenes[0]).toMatchObject({ points: [], layouts: [] });
  });

  it('a point a script cannot name is a problem', () => {
    const s = scene();
    s.points.push({ name: '2bad', x: 0, y: 0, scale: 1 }, { name: 'bank', x: 0, y: 0, scale: 1 });
    const result = compileScene(s);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems.map(describeProblem).join(' ')).toMatch(/"2bad".*Two points are called "bank"/s);
  });

  it('splits an edit into the place a layout keeps and what is the thing\'s own', () => {
    expect(splitPatch({ x: 1, id: 'a', scale: 2 }, ['x', 'scale'])).toEqual({ place: { x: 1, scale: 2 }, own: { id: 'a' } });
  });
});
