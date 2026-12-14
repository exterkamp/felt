import { Component, type ElementRef, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import {
  type FlowEdge, type FlowNode, NODE_HEADER, NODE_WIDTH, PORT_ROW, type Point, autoLayout, edgePath, edgeReach, flowGraph, inletAt, nodeHeight, portAt,
} from '../../project/flow';
import { EditorStore } from './editor.store';

/**
 * The game's flow, as a graph: the start, every page and every scene, and
 * the links between them - a button's action, a scene's won page, and the
 * script links that are the only ways a script's showPage or goto can go. Drag from a port to a node to link them (or
 * click the port, then the node); drop on empty space for a new page there.
 * A selected link goes with Delete. Drag nodes about; Auto Layout puts them
 * in columns from the start. As Unreal shows a Blueprint's graph.
 */
@Component({
  selector: 'app-flow-panel',
  template: `
    <div class="bar" role="toolbar" aria-label="Flow">
      <button class="ue-btn" type="button" (click)="layout()"><span class="material-symbols-outlined" aria-hidden="true">account_tree</span>Auto Layout</button>
      <button class="ue-btn" type="button" (click)="fit()"><span class="material-symbols-outlined" aria-hidden="true">fit_screen</span>Fit</button>
      <button class="ue-btn" type="button" (click)="newPage()"><span class="material-symbols-outlined" aria-hidden="true">add</span>Page</button>
      @if (selectedEdge(); as e) {
        <button class="ue-btn danger" type="button" (click)="unlinkSelected()" title="Remove this link (Delete)">
          <span class="material-symbols-outlined" aria-hidden="true">link_off</span>Unlink</button>
      }
      <span class="spacer"></span>
      <span class="legend"><i class="k-start"></i>start <i class="k-action"></i>button <i class="k-won"></i>won <i class="k-script"></i>script link</span>
    </div>
    <div class="canvas" #canvas tabindex="0" aria-label="The game's flow: pages and scenes, and the links between them"
      (pointerdown)="panStart($event)" (wheel)="zoomAt($event)" (keydown)="key($event)">
      <div class="layer" [style.transform]="'translate(' + view().x + 'px,' + view().y + 'px) scale(' + view().zoom + ')'">
        <svg class="edges" [attr.width]="extent().w" [attr.height]="extent().h" aria-hidden="true">
          <defs>
            @for (k of kinds; track k) {
              <marker [attr.id]="'arrow-' + k" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" [attr.class]="'tip k-' + k" />
              </marker>
            }
          </defs>
          @for (e of drawn(); track e.edge.id) {
            <g [class.sel]="selectedEdgeId() === e.edge.id">
              <path class="hit" [attr.d]="e.d" (pointerdown)="pickEdge($event, e.edge)" />
              <path [attr.class]="'edge k-' + e.edge.kind" [attr.d]="e.d" [attr.marker-end]="'url(#arrow-' + e.edge.kind + ')'" />
              @if (e.edge.kind === 'script') { <text class="elabel" [attr.x]="e.mid.x" [attr.y]="e.mid.y - 4">{{ e.edge.label }}</text> }
            </g>
          }
          @if (linking(); as l) {
            @if (l.at) { <path class="edge drafting" [attr.d]="l.d" /> }
          }
        </svg>
        @for (n of graph().nodes; track n.id) {
          @let at = pos()[n.id];
          <div class="node" [attr.data-node]="n.id" [class]="'node k-' + n.kind" [class.first]="n.first" [class.target]="linking() && n.kind !== 'start'"
            [class.current]="isCurrent(n)" [style.left.px]="at.x" [style.top.px]="at.y" [style.width.px]="nodeWidth" [style.height.px]="height(n)">
            <div class="head" tabindex="0" role="button" [attr.aria-label]="describe(n)"
              (pointerdown)="nodeStart($event, n)" (dblclick)="open(n)" (keydown.enter)="enterNode(n)">
              <span class="material-symbols-outlined" aria-hidden="true">{{ icons[n.kind] }}</span>
              <span class="title">{{ n.title }}</span>
              @if (n.first) { <span class="badge" title="The game opens here">first</span> }
            </div>
            @for (p of n.ports; track p.id; let i = $index) {
              <div class="row" [class.add]="p.id.startsWith('add:')" [style.height.px]="rowHeight">
                <span class="plabel">{{ p.label }}</span>
                @if (p.note) { <span class="note">{{ p.note }}</span> }
                <button type="button" class="port" [class.on]="linking()?.port === p.id" [attr.aria-label]="'Link ' + p.label + ' from ' + n.title"
                  (pointerdown)="linkStart($event, n, p.id)" (keydown.enter)="linkByKey(n, p.id)"></button>
              </div>
            }
          </div>
        }
      </div>
      @if (linking(); as l) {
        <div class="hint" role="status">Linking from “{{ l.label }}”: drop on a page or scene - or on empty space for a new page. Esc cancels.</div>
      }
    </div>
  `,
  styles: `
    :host { display: flex; flex-direction: column; height: 100%; min-height: 0; background: #161616; }
    .bar { display: flex; gap: 4px; align-items: center; padding: 3px 6px; background: var(--ue-header); border-block-end: 1px solid var(--ue-line); flex-wrap: wrap; }
    .spacer { flex: 1; }
    .legend { display: inline-flex; gap: 8px; align-items: center; color: var(--ue-text-3); font-size: 11px; }
    .legend i { display: inline-block; width: 14px; height: 0; border-top: 2px solid; margin-inline-end: 2px; vertical-align: middle; }
    .canvas {
      position: relative; flex: 1; min-height: 0; overflow: hidden; cursor: grab; touch-action: none; outline: none;
      background: radial-gradient(circle, #2a2a2a 1px, transparent 1.2px) 0 0 / 20px 20px, #141414;
    }
    .canvas:focus-visible { box-shadow: inset 0 0 0 1px var(--ue-accent); }
    .layer { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
    svg.edges { position: absolute; left: 0; top: 0; overflow: visible; }
    .edge { fill: none; stroke-width: 2; pointer-events: none; }
    .hit { fill: none; stroke: transparent; stroke-width: 14; cursor: pointer; pointer-events: stroke; }
    g.sel .edge { stroke-width: 3.5; filter: drop-shadow(0 0 3px #fff8); }
    .drafting { stroke: #fff; stroke-dasharray: 5 4; }
    /* A link's colour says what makes it: the line's stroke, its arrowhead's fill, the legend's swatch. */
    .k-start { --k: #e8e8e8; } .k-action { --k: #5aa2ff; } .k-won { --k: #6fd17d; } .k-script { --k: #c58af9; }
    path.edge { stroke: var(--k); }
    path.tip { fill: var(--k); stroke: none; }
    .legend i { border-color: var(--k); }
    .row.add .plabel { color: var(--ue-text-3); font-style: italic; }
    .elabel { fill: #9a9a9a; font: 10px var(--ue-mono); text-anchor: middle; pointer-events: none; }
    .node {
      position: absolute; box-sizing: border-box; background: #262626; border: 1px solid #0a0a0a; border-radius: 6px;
      box-shadow: 0 4px 14px rgb(0 0 0 / 0.5); cursor: default; overflow: hidden;
    }
    .node .head {
      display: flex; align-items: center; gap: 5px; height: ${NODE_HEADER}px; padding: 0 8px; cursor: move;
      color: #fff; font-weight: 600; font-size: 12px; border-radius: 5px 5px 0 0;
      &:focus-visible { outline: 1px solid #fff; outline-offset: -2px; }
      .material-symbols-outlined { font-size: 16px; }
      .title { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    }
    .node.k-page .head { background: linear-gradient(#5b3d86, #47306b); }
    .node.k-scene .head { background: linear-gradient(#26645a, #1d4e46); }
    .node.k-start .head { background: linear-gradient(#5a5a5a, #444); }
    .node.k-start { border-radius: 16px; }
    .node.first { box-shadow: 0 0 0 2px #f2c230, 0 4px 14px rgb(0 0 0 / 0.5); }
    .node.current { border-color: var(--ue-orange); }
    .node.target:hover { box-shadow: 0 0 0 2px #fff, 0 4px 14px rgb(0 0 0 / 0.5); }
    .badge { font-size: 9.5px; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; color: #1a1000; background: #f2c230; padding: 0 4px; border-radius: 2px; }
    .row { position: relative; display: flex; align-items: center; gap: 6px; padding: 0 16px 0 8px; font-size: 11.5px; color: var(--ue-text); }
    .plabel { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .note { margin-inline-start: auto; color: var(--ue-text-3); font-size: 10.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .port {
      position: absolute; right: -1px; top: 50%; width: 12px; height: 12px; margin-top: -6px; padding: 0; border-radius: 50%;
      background: #1a1a1a; border: 2px solid #9a9a9a; cursor: crosshair;
      &:hover, &.on { background: #fff; border-color: #fff; }
      &:focus-visible { outline: 2px solid var(--ue-accent); }
    }
    .hint { position: absolute; left: 50%; bottom: 10px; transform: translateX(-50%); padding: 4px 10px; border-radius: 4px; background: rgb(0 0 0 / 0.8); color: #ddd; font-size: 11.5px; pointer-events: none; }
  `,
})
export class FlowPanel {
  protected readonly store = inject(EditorStore);
  private readonly canvas = viewChild.required<ElementRef<HTMLElement>>('canvas');
  protected readonly nodeWidth = NODE_WIDTH;
  protected readonly rowHeight = PORT_ROW;
  protected readonly kinds = ['start', 'action', 'won', 'script'];
  protected readonly icons = { start: 'play_circle', page: 'web', scene: 'landscape' } as const;
  protected readonly height = nodeHeight;

  protected readonly view = signal({ x: 0, y: 0, zoom: 1 });
  /** A node being dragged: where it is now, before it is saved. */
  private readonly dragging = signal<Record<string, Point>>({});
  protected readonly selectedEdgeId = signal<string | null>(null);
  /** A link being made: from which port, and where the pointer is (none while waiting for a click). */
  protected readonly linking = signal<{ port: string; label: string; from: Point; at: Point | null; d: string } | null>(null);

  protected readonly graph = computed(() => {
    const p = this.store.project();
    return p ? flowGraph(p) : { nodes: [], edges: [] };
  });
  /** Where each node is: put by hand, else laid out. */
  protected readonly pos = computed<Record<string, Point>>(() => ({
    ...autoLayout(this.graph()), ...(this.store.project()?.flow ?? {}), ...this.dragging(),
  }));
  protected readonly drawn = computed(() => {
    const byId = new Map(this.graph().nodes.map((n) => [n.id, n]));
    const pos = this.pos();
    return this.graph().edges.flatMap((edge) => {
      const from = byId.get(edge.from);
      if (!from || !pos[edge.from] || !pos[edge.to]) return [];
      const a = portAt(from, pos[edge.from], edge.port);
      const b = inletAt(pos[edge.to]);
      return [{ edge, d: edgePath(a, b), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, reach: edgeReach(a, b) }];
    });
  });
  protected readonly extent = computed(() => {
    const pos = this.pos();
    const nodes = this.graph().nodes;
    return {
      w: Math.max(400, ...nodes.map((n) => (pos[n.id]?.x ?? 0) + NODE_WIDTH + 200)),
      h: Math.max(300, ...nodes.map((n) => (pos[n.id]?.y ?? 0) + nodeHeight(n) + 200)),
    };
  });
  protected readonly selectedEdge = computed(() => this.graph().edges.find((e) => e.id === this.selectedEdgeId()) ?? null);

  constructor() {
    // The whole graph in view, to begin with.
    afterNextRender(() => this.fit());
  }

  protected isCurrent(n: FlowNode): boolean {
    return (n.kind === 'scene' && n.id === this.store.scene()?.id) || (n.kind === 'page' && n.id === this.store.pageId());
  }

  protected describe(n: FlowNode): string {
    const out = this.graph().edges.filter((e) => e.from === n.id).length;
    const inn = this.graph().edges.filter((e) => e.to === n.id).length;
    return `${n.kind === 'start' ? 'Start' : `${n.kind} ${n.title}`}${n.first ? ', where the game opens' : ''}: ${out} links out, ${inn} in`;
  }

  // #region The graph's own coordinates
  private toGraph(e: { clientX: number; clientY: number }): Point {
    const r = this.canvas().nativeElement.getBoundingClientRect();
    const v = this.view();
    return { x: (e.clientX - r.left - v.x) / v.zoom, y: (e.clientY - r.top - v.y) / v.zoom };
  }

  /** Follows the pointer from a press until it is let go; `done` hears whether it moved. */
  private track(event: PointerEvent, move: (e: PointerEvent) => void, done: (moved: boolean, e: PointerEvent) => void): void {
    const start = { x: event.clientX, y: event.clientY };
    let moved = false;
    const id = event.pointerId;
    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 4) return;
      moved = true;
      move(e);
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      done(moved, e);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }
  // #endregion

  // #region Panning and zooming
  protected panStart(event: PointerEvent): void {
    if (event.button !== 0 || (event.target as HTMLElement).closest('.node, .hit')) return;
    const l = this.linking();
    if (l && !l.at) {
      // Waiting for a click to finish a link: a click on empty space makes a page there.
      this.finishLink(null, this.toGraph(event));
      return;
    }
    this.selectedEdgeId.set(null);
    const start = { ...this.view(), cx: event.clientX, cy: event.clientY };
    this.track(event, (e) => this.view.set({ ...this.view(), x: start.x + e.clientX - start.cx, y: start.y + e.clientY - start.cy }), () => {});
  }

  protected zoomAt(event: WheelEvent): void {
    event.preventDefault();
    const v = this.view();
    const zoom = Math.min(1.6, Math.max(0.35, v.zoom * (event.deltaY < 0 ? 1.1 : 1 / 1.1)));
    const r = this.canvas().nativeElement.getBoundingClientRect();
    const px = event.clientX - r.left;
    const py = event.clientY - r.top;
    // The point under the pointer stays under it.
    this.view.set({ zoom, x: px - (px - v.x) * zoom / v.zoom, y: py - (py - v.y) * zoom / v.zoom });
  }

  /** Every node in view. */
  fit(): void {
    const pos = this.pos();
    const nodes = this.graph().nodes;
    if (!nodes.length) return;
    const minX = Math.min(...nodes.map((n) => pos[n.id].x));
    const minY = Math.min(...nodes.map((n) => pos[n.id].y));
    const maxX = Math.max(...nodes.map((n) => pos[n.id].x + NODE_WIDTH));
    const maxY = Math.max(...nodes.map((n) => pos[n.id].y + nodeHeight(n)));
    // Room, too, for links that curve back round: out to the right, and under.
    const right = Math.max(maxX, ...this.drawn().map((d) => d.reach.right)) + 10;
    const bottom = Math.max(maxY, ...this.drawn().map((d) => d.reach.bottom)) + 10;
    const r = this.canvas().nativeElement.getBoundingClientRect();
    const zoom = Math.min(1.2, Math.max(0.35, Math.min((r.width - 40) / (right - minX), (r.height - 40) / (bottom - minY))));
    this.view.set({ zoom, x: (r.width - (right - minX) * zoom) / 2 - minX * zoom, y: (r.height - (bottom - minY) * zoom) / 2 - minY * zoom });
  }
  // #endregion

  // #region Nodes
  protected nodeStart(event: PointerEvent, n: FlowNode): void {
    if (event.button !== 0) return;
    event.stopPropagation();
    const l = this.linking();
    if (l && !l.at) { this.finishLink(n.id, null); return; }
    const from = this.pos()[n.id];
    const grab = this.toGraph(event);
    this.track(event, (e) => {
      const p = this.toGraph(e);
      this.dragging.set({ [n.id]: { x: Math.round(from.x + p.x - grab.x), y: Math.round(from.y + p.y - grab.y) } });
    }, (moved) => {
      if (moved) this.store.placeFlow(this.dragging(), true);
      else this.choose(n);
      this.dragging.set({});
    });
  }

  /** A click on a node: it is selected in the editor. */
  private choose(n: FlowNode): void {
    if (n.kind === 'page') this.store.select({ kind: 'page', id: n.id });
    else if (n.kind === 'scene' && n.id !== this.store.scene()?.id) this.store.switchScene(n.id);
  }

  /** A double-click: off to it - the page to edit over the viewport, the scene to play. */
  protected open(n: FlowNode): void {
    if (n.kind === 'page') { this.store.editPage(n.id); this.store.setDoc('viewport'); }
    if (n.kind === 'scene') { this.store.switchScene(n.id); this.store.setDoc('viewport'); }
  }

  protected enterNode(n: FlowNode): void {
    if (this.linking()) this.finishLink(n.id, null);
    else this.open(n);
  }
  // #endregion

  // #region Links
  protected linkStart(event: PointerEvent, n: FlowNode, port: string): void {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    const from = portAt(n, this.pos()[n.id], port);
    const label = n.ports.find((p) => p.id === port)?.label ?? '';
    this.linking.set({ port, label, from, at: null, d: '' });
    this.track(event, (e) => {
      const at = this.toGraph(e);
      this.linking.set({ port, label, from, at, d: edgePath(from, at) });
    }, (moved, e) => {
      // Let go on a node: linked to it. On nothing: a new page there. Not moved at all: waits for a click.
      if (!moved) return;
      const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      const target = el?.closest('[data-node]')?.getAttribute('data-node') ?? null;
      this.finishLink(target, target ? null : this.toGraph(e));
    });
  }

  protected linkByKey(n: FlowNode, port: string): void {
    const from = portAt(n, this.pos()[n.id], port);
    this.linking.set({ port, label: n.ports.find((p) => p.id === port)?.label ?? '', from, at: null, d: '' });
  }

  private finishLink(target: string | null, emptyAt: Point | null): void {
    const l = this.linking();
    this.linking.set(null);
    if (!l) return;
    if (target === 'start') return;
    if (target) {
      if (!this.store.linkFlow(l.port, target)) {
        this.store.log('error', `"${l.label}" cannot lead there: a scene's win leads to a page; the start, buttons and script links, to a page or a scene.`);
      }
      return;
    }
    if (emptyAt && !l.port.startsWith('start')) this.store.addPageInFlow({ x: Math.round(emptyAt.x), y: Math.round(emptyAt.y - NODE_HEADER / 2) }, l.port);
  }

  protected pickEdge(event: PointerEvent, edge: FlowEdge): void {
    event.stopPropagation();
    this.selectedEdgeId.set(edge.id);
    this.canvas().nativeElement.focus();
  }

  protected unlinkSelected(): void {
    const e = this.selectedEdge();
    if (!e || !e.port) return;
    this.store.unlinkFlow(e.port);
    this.selectedEdgeId.set(null);
  }
  // #endregion

  protected key(event: KeyboardEvent): void {
    if (event.key === 'Escape') { this.linking.set(null); this.selectedEdgeId.set(null); return; }
    if ((event.key === 'Delete' || event.key === 'Backspace') && this.selectedEdge()) {
      event.preventDefault();
      event.stopPropagation();
      this.unlinkSelected();
    }
  }

  protected layout(): void {
    this.store.clearFlow();
    this.fit();
  }

  protected newPage(): void {
    const pos = this.pos();
    const maxX = Math.max(0, ...Object.values(pos).map((p) => p.x));
    this.store.addPageInFlow({ x: maxX + NODE_WIDTH + 90, y: 40 }, null);
  }
}
