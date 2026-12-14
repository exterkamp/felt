import { type PageDoc, type ProjectDoc, type ScriptLink, type WidgetDoc, newId } from './project.js';

type SceneLike = { id: string; links: readonly ScriptLink[] };

// The game's flow: how a player gets from page to scene to page - a graph
// with the start, every page and every scene as nodes, and as edges every
// way between them: the start, buttons' actions, a scene's won page, and
// the script links a scene or page declares (where its scripts may go with
// showPage / goto - and the only places they can). All of it is the
// project's data, so the graph is exact: every way a player can move is an
// edge. The only thing the graph keeps of its own is where its nodes are.

export type FlowNodeKind = 'start' | 'page' | 'scene';

/** Where a link leaves a node: the start, a scene's win, a button, a script link - or the port to add one. */
export interface FlowPort {
  /** `start`, `won:<scene id>`, `widget:<widget id>`, `link:<link id>`, `add:<node id>`. */
  id: string;
  label: string;
  /** For a button: what it does now, as people read it. */
  note: string;
}

export interface FlowNode {
  /** `start`, or a page's or scene's id. */
  id: string;
  kind: FlowNodeKind;
  title: string;
  /** The start scene, or the page the game opens on. */
  first: boolean;
  ports: FlowPort[];
}

export type FlowEdgeKind = 'start' | 'action' | 'won' | 'script';

export interface FlowEdge {
  id: string;
  from: string;
  /** The port it leaves by. */
  port: string | null;
  to: string;
  kind: FlowEdgeKind;
  label: string;
}

export interface FlowGraph { nodes: FlowNode[]; edges: FlowEdge[] }

/** The size of a node, for laying out and drawing: a header, then a row a port. */
export const NODE_WIDTH = 200;
export const NODE_HEADER = 30;
export const PORT_ROW = 24;
export const nodeHeight = (n: FlowNode) => NODE_HEADER + Math.max(1, n.ports.length) * PORT_ROW + 6;

const buttonsOf = (widgets: readonly WidgetDoc[]) => widgets.filter((w) => w.kind === 'button');

function actionNote(action: string, project: ProjectDoc): string {
  if (!action) return 'script only';
  if (action === 'close') return 'closes the page';
  if (action === 'undo') return 'undo';
  if (action === 'redo') return 'redo';
  if (action.startsWith('show:')) return `→ ${project.pages.find((p) => p.id === action.slice(5))?.name ?? '?'}`;
  if (action.startsWith('scene:')) return `▶ ${project.scenes.find((s) => s.id === action.slice(6))?.name ?? '?'}`;
  if (action.startsWith('tutorial:')) return `Tutorial: ${project.scenes.flatMap((s) => s.tutorials).find((t) => t.id === action.slice(9))?.title ?? "?"}`;
  return action;
}

/** The call a script writes to take a link: showPage(rules), goto('Bonus'). */
export function scriptCall(project: ProjectDoc, to: string): string {
  const page = project.pages.find((p) => p.id === to);
  if (page) return `showPage(${page.name})`;
  const scene = project.scenes.find((s) => s.id === to);
  return scene ? `goto('${scene.name}')` : '(gone)';
}

/** The ports for a node's script links, and the one to add another by. */
function linkPorts(project: ProjectDoc, nodeId: string, links: readonly ScriptLink[]): FlowPort[] {
  return [
    ...links.map((l) => ({ id: `link:${l.id}`, label: scriptCall(project, l.to), note: 'script' })),
    { id: `add:${nodeId}`, label: '+ script link', note: '' },
  ];
}

/**
 * Whether a script may go to a page or scene now: if the scene in play, or a
 * page open over it, has a script link there.
 */
export function mayGo(project: { scenes: readonly SceneLike[]; pages: readonly PageDoc[] }, sceneId: string, openPages: readonly string[], to: string): boolean {
  const scene = project.scenes.find((s) => s.id === sceneId);
  if (scene?.links.some((l) => l.to === to)) return true;
  return project.pages.some((p) => openPages.includes(p.id) && p.links.some((l) => l.to === to));
}

export function flowGraph(project: ProjectDoc): FlowGraph {
  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  const firstNode = project.startPage || project.start;

  nodes.push({ id: 'start', kind: 'start', title: 'Start', first: false, ports: [{ id: 'start', label: 'Game opens', note: '' }] });
  edges.push({ id: 'e:start', from: 'start', port: 'start', to: firstNode, kind: 'start', label: '' });

  // A button's action names where it goes: a page to show, or a scene to play.
  const linkButtons = (from: string, widgets: readonly WidgetDoc[]) => {
    for (const w of buttonsOf(widgets)) {
      const port = `widget:${w.id}`;
      if (w.action.startsWith('show:') || w.action.startsWith('scene:')) {
        edges.push({ id: `e:${port}`, from, port, to: w.action.slice(w.action.indexOf(':') + 1), kind: 'action', label: w.text });
      }
      // A tutorial is played in its scene: the button leads there.
      if (w.action.startsWith('tutorial:')) {
        const scene = project.scenes.find((s) => s.tutorials.some((t) => t.id === w.action.slice(9)));
        if (scene) edges.push({ id: `e:${port}`, from, port, to: scene.id, kind: 'action', label: w.text });
      }
    }
  };

  for (const page of project.pages) {
    nodes.push({
      id: page.id, kind: 'page', title: page.name, first: project.startPage === page.id,
      ports: [
        ...buttonsOf(page.widgets).map((w) => ({ id: `widget:${w.id}`, label: w.text || w.name, note: actionNote(w.action, project) })),
        ...linkPorts(project, page.id, page.links),
      ],
    });
    linkButtons(page.id, page.widgets);
    for (const l of page.links) edges.push({ id: `e:link:${l.id}`, from: page.id, port: `link:${l.id}`, to: l.to, kind: 'script', label: scriptCall(project, l.to) });
  }
  for (const scene of project.scenes) {
    nodes.push({
      id: scene.id, kind: 'scene', title: scene.name, first: !project.startPage && project.start === scene.id,
      ports: [
        { id: `won:${scene.id}`, label: 'When won', note: scene.wonPage ? '' : 'the banner' },
        ...buttonsOf(scene.hud).map((w) => ({ id: `widget:${w.id}`, label: w.text || w.name, note: actionNote(w.action, project) })),
        ...linkPorts(project, scene.id, scene.links),
      ],
    });
    if (scene.wonPage) edges.push({ id: `e:won:${scene.id}`, from: scene.id, port: `won:${scene.id}`, to: scene.wonPage, kind: 'won', label: 'won' });
    linkButtons(scene.id, scene.hud);
    for (const l of scene.links) edges.push({ id: `e:link:${l.id}`, from: scene.id, port: `link:${l.id}`, to: l.to, kind: 'script', label: scriptCall(project, l.to) });
  }
  // Edges to something gone are dropped.
  const known = new Set(nodes.map((n) => n.id));
  return { nodes, edges: edges.filter((e) => known.has(e.to)) };
}

export interface Point { x: number; y: number }

/**
 * Lays a graph out in columns, left to right, by how few steps each node is
 * from the start; within a column, in the order they were reached. A node
 * the start never reaches goes in a column of its own at the end. Links
 * back to an earlier column (to the menu, again) are drawn curving back.
 */
export function autoLayout(graph: FlowGraph): Record<string, Point> {
  const depth = new Map<string, number>([['start', 0]]);
  const order: string[] = ['start'];
  for (let i = 0; i < order.length; i++) {
    const at = order[i];
    for (const e of graph.edges) {
      if (e.from !== at || depth.has(e.to)) continue;
      depth.set(e.to, depth.get(at)! + 1);
      order.push(e.to);
    }
  }
  const last = Math.max(0, ...depth.values()) + 1;
  for (const n of graph.nodes) if (!depth.has(n.id)) { depth.set(n.id, last); order.push(n.id); }
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const columnY = new Map<number, number>();
  const out: Record<string, Point> = {};
  for (const id of order) {
    const node = byId.get(id);
    if (!node) continue;
    const d = depth.get(id)!;
    const y = columnY.get(d) ?? 40;
    out[id] = { x: 40 + d * (NODE_WIDTH + 60), y };
    columnY.set(d, y + nodeHeight(node) + 36);
  }
  return out;
}

/** Where a port's link leaves: its row's right edge. A script's link leaves the header. */
export function portAt(node: FlowNode, at: Point, portId: string | null): Point {
  const i = portId === null ? -1 : node.ports.findIndex((p) => p.id === portId);
  return i < 0 ? { x: at.x + NODE_WIDTH, y: at.y + NODE_HEADER / 2 } : { x: at.x + NODE_WIDTH, y: at.y + NODE_HEADER + i * PORT_ROW + PORT_ROW / 2 };
}

/** Where a link arrives: the node's left edge, by its header. */
export function inletAt(at: Point): Point {
  return { x: at.x, y: at.y + NODE_HEADER / 2 };
}

/** A link's curve: out to the right, in from the left - curving back round, for one to an earlier column. */
export function edgePath(a: Point, b: Point): string {
  const reach = Math.max(60, Math.abs(b.x - a.x) / 2);
  if (b.x > a.x + 20) return `M ${a.x} ${a.y} C ${a.x + reach} ${a.y}, ${b.x - reach} ${b.y}, ${b.x} ${b.y}`;
  // Backwards: out, down (or up) and round, and in from the left.
  const bend = Math.max(80, Math.abs(a.x - b.x) / 3);
  return `M ${a.x} ${a.y} C ${a.x + bend} ${a.y}, ${a.x + bend} ${Math.max(a.y, b.y) + 70}, ${(a.x + b.x) / 2} ${Math.max(a.y, b.y) + 70}`
    + ` S ${b.x - bend} ${b.y}, ${b.x} ${b.y}`;
}

/** How far a link's curve reaches, right and down - a link curving back goes out past both its ends. */
export function edgeReach(a: Point, b: Point): { right: number; bottom: number } {
  if (b.x > a.x + 20) return { right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y) };
  const bend = Math.max(80, Math.abs(a.x - b.x) / 3);
  return { right: a.x + bend * 0.75, bottom: Math.max(a.y, b.y) + 70 };
}

/**
 * Makes a link: what a port leads to, set in the project. The start leads to
 * a page (the game opens on it) or a scene (the start scene, dealt at
 * once); a scene's win to a page; a button to a page (show it) or a scene
 * (play it, dealt afresh); a script link to either. Answers whether it could.
 */
export function link(project: ProjectDoc, portId: string, to: string): boolean {
  const page = project.pages.find((p) => p.id === to);
  const scene = project.scenes.find((s) => s.id === to);
  if (!page && !scene) return false;
  if (portId === 'start') {
    if (page) project.startPage = page.id;
    else { project.startPage = ''; project.start = scene!.id; }
    return true;
  }
  if (portId.startsWith('won:')) {
    const from = project.scenes.find((s) => s.id === portId.slice(4));
    if (!from || !page) return false;
    from.wonPage = page.id;
    return true;
  }
  // A script link: a new one from a node, or one led somewhere else. One to a place a node has already is no new link.
  if (portId.startsWith('add:')) {
    const holder = linkHolder(project, portId.slice(4));
    if (!holder) return false;
    if (!holder.links.some((l) => l.to === to)) holder.links.push({ id: newId('k'), to });
    return true;
  }
  if (portId.startsWith('link:')) {
    const found = findLink(project, portId.slice(5));
    if (!found) return false;
    if (found.holder.links.some((l) => l !== found.link && l.to === to)) found.holder.links.splice(found.holder.links.indexOf(found.link), 1);
    else found.link.to = to;
    return true;
  }
  if (portId.startsWith('widget:')) {
    const id = portId.slice(7);
    const widget = [...project.pages.flatMap((p) => p.widgets), ...project.scenes.flatMap((s) => s.hud)].find((w) => w.id === id);
    if (!widget) return false;
    // To a page: show it. To a scene: play it, dealt afresh.
    widget.action = page ? `show:${page.id}` : `scene:${scene!.id}`;
    return true;
  }
  return false;
}

/** Takes a link away: a button does nothing (its script still may), a win shows the banner, the game opens on its start scene. */
export function unlink(project: ProjectDoc, portId: string): void {
  if (portId === 'start') { project.startPage = ''; return; }
  if (portId.startsWith('link:')) {
    const found = findLink(project, portId.slice(5));
    if (found) found.holder.links.splice(found.holder.links.indexOf(found.link), 1);
    return;
  }
  if (portId.startsWith('won:')) {
    const scene = project.scenes.find((s) => s.id === portId.slice(4));
    if (scene) scene.wonPage = '';
    return;
  }
  if (!portId.startsWith('widget:')) return;
  const id = portId.slice(7);
  for (const w of [...project.pages.flatMap((p) => p.widgets), ...project.scenes.flatMap((s) => s.hud)]) if (w.id === id) w.action = '';
}

/** The scene or page whose script links these are. */
function linkHolder(project: ProjectDoc, nodeId: string): { links: ScriptLink[] } | undefined {
  return project.scenes.find((s) => s.id === nodeId) ?? project.pages.find((p) => p.id === nodeId);
}

function findLink(project: ProjectDoc, linkId: string): { holder: { links: ScriptLink[] }; link: ScriptLink } | undefined {
  for (const holder of [...project.scenes, ...project.pages]) {
    const link = holder.links.find((l) => l.id === linkId);
    if (link) return { holder, link };
  }
  return undefined;
}
