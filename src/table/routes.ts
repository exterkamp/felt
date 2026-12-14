import type { Card } from '../core/cards.js';
import type { Board } from '../scene/board.js';
import type { Sprite } from '../scene/sprite.js';
import type { Table, Zone } from './table.js';

// Where cards can go, right now: every move a player's hand could make,
// asked of the zones' own rules - the same `takes` (drag, canTake) a drag
// asks when it picks up, the same `accepts` a drop asks - and nothing else.
//
// `routes(table)` answers them as data. `routeMap(board).show(table)` draws
// them on the felt, an arrow from each zone to each zone its cards could go
// to, labelled with which cards - a debugging view, to see at a glance that
// two hands are joined when they should not be, or a foundation takes
// nothing. It follows the table as it plays: whenever the board draws, it
// asks again (a little after, so an animation does not ask every frame).

/** Cards that could go from one zone to another, by the rules as they are now. */
export interface CardRoute {
  from: Zone;
  to: Zone;
  /** The card each move picks up, in its zone's order - with a run, the card the run starts at. */
  cards: Card[];
}

/** Every move a player could make now: from each zone, of each card it lets go, to each zone that takes it. */
export function routes(table: Table): CardRoute[] {
  const out: CardRoute[] = [];
  for (const from of table.zones) {
    const lifts = from.list.map((sprite) => from.takes(sprite)).filter((c) => c !== undefined);
    if (!lifts.length) continue;
    for (const to of table.zones) {
      if (to === from) continue;
      const cards = lifts.filter((lift) => to.accepts(lift.map((s) => s.card), from)).map((lift) => lift[0].card);
      if (cards.length) out.push({ from, to, cards });
    }
  }
  return out;
}

export interface RouteMapOptions {
  /** Colours, one per zone the arrows leave from, in turn. CSS colours. */
  colors?: readonly string[];
  /** Name the cards on each arrow (up to `names` of them), or just count them. Default 3. */
  names?: number;
}

const COLORS = ['#ffd166', '#7fd8ff', '#7dff9a', '#ff8fab', '#c3a6ff', '#ffa94d', '#63e6be', '#f783ac'];
const SUIT_MARKS: Record<string, string> = { spades: '♠', hearts: '♥', diamonds: '♦', clubs: '♣' };
/** Over the cards at rest, under any in flight or in the hand. */
const DEPTH = 900_000;
/** A pair of arrows between two zones, one each way, kept this far apart. */
const APART = 5;
/** How long after the board draws the map asks again, ms. */
const SETTLE = 120;

const rgb = (css: string) => {
  const h = /^#([0-9a-f]{6})$/i.exec(css)?.[1];
  return h ? Number.parseInt(h, 16) : 0xffffff;
};

/** A card as an arrow names it: Q♠, 10♥. */
const short = (card: Card) => `${card.rank}${SUIT_MARKS[card.suit] ?? card.suit}`;

/**
 * A board's map of where cards can go: a board service,
 * `RouteMap.of(board)`, drawing one table's routes while it is shown.
 */
export class RouteMap {
  private table: Table | undefined;
  private options: Required<RouteMapOptions> = { colors: COLORS, names: 3 };
  private sprites: Sprite[] = [];
  private drawn = '';
  private pending: ReturnType<typeof setTimeout> | undefined;
  private current: CardRoute[] = [];

  private constructor(readonly board: Board) {
    // Something changed, or it would not be drawing: look again once it has settled.
    board.beforeRender(() => {
      if (this.table && this.pending === undefined) this.pending = setTimeout(() => { this.pending = undefined; this.refresh(); }, SETTLE);
    });
    board.on('destroy', () => this.hide());
  }

  /** The board's map. One each. */
  static of(board: Board): RouteMap {
    let map = board.services.get('routeMap') as RouteMap | undefined;
    if (!map) {
      map = new RouteMap(board);
      board.services.set('routeMap', map);
    }
    return map;
  }

  /** The table it is showing, if it is. */
  get shown(): Table | undefined { return this.table; }

  /** The routes it last drew. */
  get routes(): readonly CardRoute[] { return this.current; }

  /** Draws a table's routes, and keeps them up to date as it plays. */
  show(table: Table, options: RouteMapOptions = {}): void {
    this.table = table;
    this.options = { colors: options.colors?.length ? options.colors : COLORS, names: options.names ?? 3 };
    this.drawn = '';
    this.refresh();
  }

  /** Takes the arrows off. */
  hide(): void {
    this.table = undefined;
    if (this.pending !== undefined) clearTimeout(this.pending);
    this.pending = undefined;
    this.clear();
    this.current = [];
    this.drawn = '';
  }

  /** Asks the rules again now - after a change the board did not draw, a turn passing. */
  refresh(): void {
    const table = this.table;
    if (!table) return;
    const found = routes(table);
    const ends = (r: CardRoute) => [r.from, r.to].map((z) => this.middle(z)).map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join('>');
    const key = found.map((r) => `${r.from.id}>${r.to.id}@${ends(r)}:${r.cards.map((c) => c.id).join(',')}`).join('|');
    this.current = found;
    if (key === this.drawn) return;
    this.drawn = key;
    this.draw(found);
  }

  private middle(zone: Zone): { x: number; y: number } {
    const r = zone.bounds();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }

  private clear(): void {
    for (const s of this.sprites) s.destroy();
    this.sprites = [];
  }

  private draw(found: readonly CardRoute[]): void {
    this.clear();
    const board = this.board;
    const zones = this.table?.zones ?? [];
    const { colors, names } = this.options;
    const colorOf = (zone: Zone) => rgb(colors[Math.max(0, zones.indexOf(zone)) % colors.length]);
    for (const route of found) {
      // One card that can go: from the card itself (a column's top, not its middle). More: from the zone.
      const one = route.cards.length === 1 ? route.from.list.find((sp) => sp.card.id === route.cards[0].id) : undefined;
      const a = one ? { x: one.x, y: one.y } : this.middle(route.from);
      const b = this.middle(route.to);
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length < 1) continue;
      const dx = (b.x - a.x) / length;
      const dy = (b.y - a.y) / length;
      // To the right of the way it goes, so the arrow back lies beside it, not on it.
      const ox = -dy * APART;
      const oy = dx * APART;
      const start = { x: a.x + dx * (one ? 0 : 10) + ox, y: a.y + dy * (one ? 0 : 10) + oy };
      const end = { x: b.x - dx * 16 + ox, y: b.y - dy * 16 + oy };
      const span = Math.hypot(end.x - start.x, end.y - start.y);
      const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
      const tint = colorOf(route.from);

      const shaft = board.graphic(16, 4, (pen, w, h) => { pen.fillStyle = '#fff'; pen.fillRect(0, 0, w, h); }, {
        key: 'route-shaft', x: start.x, y: start.y, width: Math.max(1, span - 10), height: 3,
        originX: 0, originY: 0.5, angle, tint, alpha: 0.9, depth: DEPTH });
      const head = board.graphic(14, 12, (pen, w, h) => {
        pen.fillStyle = '#fff';
        pen.beginPath();
        pen.moveTo(0, 0); pen.lineTo(w, h / 2); pen.lineTo(0, h); pen.closePath();
        pen.fill();
      }, { key: 'route-head', x: end.x, y: end.y, originX: 1, originY: 0.5, angle, tint, depth: DEPTH + 1 });
      const dot = board.graphic(9, 9, (pen, w, h) => {
        pen.fillStyle = '#fff';
        pen.beginPath(); pen.arc(w / 2, h / 2, w / 2, 0, Math.PI * 2); pen.fill();
      }, { key: 'route-dot', x: start.x, y: start.y, tint, depth: DEPTH + 1 });

      const list = route.cards;
      const label = list.length <= names ? list.map(short).join(' ') : `${list.length} cards`;
      const text = board.text(label, { size: 13, weight: 'bold', color: colors[Math.max(0, zones.indexOf(route.from)) % colors.length] },
        { depth: DEPTH + 3 });
      const at = { x: start.x + (end.x - start.x) * 0.5 + ox * 1.6, y: start.y + (end.y - start.y) * 0.5 + oy * 1.6 };
      text.setPosition(at.x, at.y);
      const pill = board.graphic(Math.ceil(text.width) + 4, 19, (pen, w, h) => {
        pen.fillStyle = 'rgba(10, 14, 20, 0.82)';
        pen.beginPath(); pen.roundRect(0, 0, w, h, 5); pen.fill();
      }, { key: `route-pill-${Math.ceil(text.width)}`, x: at.x, y: at.y, depth: DEPTH + 2 });
      this.sprites.push(shaft, head, dot, pill, text);
    }
  }
}

/** The board's route map: `routeMap(board).show(table)`. */
export function routeMap(board: Board): RouteMap {
  return RouteMap.of(board);
}
