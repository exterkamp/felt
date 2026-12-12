// Statistics: every event of every game, recorded - and the numbers a game
// declares over them.
//
// **Events** are what happened, in order: a card picked up, a move and who
// made it, a refused drop, a flip, an undo, a turn, a button pressed, a page
// opened, an option changed, a number in `state` going up or down, a win.
// The runtime records them by itself (EVENTS, below, is every kind and its
// fields); a script adds its own with record('bonus', { points: 5 }). They
// are history: undo does not unrecord a move - an undo is an event of its
// own.
//
// **Statistics** are declared, never inferred: a name scripts and templates
// read (stats.flips, allTime.wins), the event it is over, how it is
// measured (a count, a sum, the least, the most, the last) and, to narrow
// it, one field that must have one value ("move where by is drag"). They
// are worked out from the events: for this game, and over every game kept -
// so a statistic declared today counts the games played last week.

/** One thing that happened. `at`: ms since the game began. */
export interface GameEvent {
  type: string;
  at: number;
  [field: string]: unknown;
}

/** A kind of event the runtime records: its fields, and when. */
export interface EventDoc {
  type: string;
  doc: string;
  /** Its fields: numbers are what a sum, a least or a most can measure. */
  fields: { name: string; kind: 'number' | 'text' | 'list' | 'flag'; doc: string }[];
}

export const EVENTS: readonly EventDoc[] = [
  { type: 'game', doc: 'A game was dealt.', fields: [
    { name: 'scene', kind: 'text', doc: 'the scene' }, { name: 'seed', kind: 'number', doc: 'its deal' }] },
  { type: 'pickup', doc: 'A player picked cards up to drag them.', fields: [
    { name: 'count', kind: 'number', doc: 'how many' }, { name: 'cards', kind: 'list', doc: 'their ids' }, { name: 'from', kind: 'text', doc: 'the zone' }] },
  { type: 'move', doc: 'Cards moved, by a player or a script (not the deal).', fields: [
    { name: 'count', kind: 'number', doc: 'how many' }, { name: 'cards', kind: 'list', doc: 'their ids' },
    { name: 'from', kind: 'text', doc: 'the zone they left' }, { name: 'to', kind: 'text', doc: 'the zone they went to' },
    { name: 'by', kind: 'text', doc: "drag, flick, tap - a player's - or api, a script's" }] },
  { type: 'refuse', doc: "A drop the rules refused: the cards went back.", fields: [
    { name: 'count', kind: 'number', doc: 'how many' }, { name: 'from', kind: 'text', doc: 'where they came from' }, { name: 'to', kind: 'text', doc: "where they were dropped ('' off any zone)" }] },
  { type: 'flip', doc: 'A script turned a card over.', fields: [
    { name: 'card', kind: 'text', doc: 'its id' }, { name: 'faceUp', kind: 'flag', doc: 'which way up it is now' }] },
  { type: 'tap', doc: 'A player tapped the table.', fields: [
    { name: 'card', kind: 'text', doc: "the card's id ('' none)" }, { name: 'zone', kind: 'text', doc: "the zone ('' none)" }] },
  { type: 'spawn', doc: 'A script made a new card.', fields: [{ name: 'card', kind: 'text', doc: 'its id' }, { name: 'to', kind: 'text', doc: 'the zone' }] },
  { type: 'destroy', doc: 'A script took cards out of play.', fields: [{ name: 'count', kind: 'number', doc: 'how many' }] },
  { type: 'undo', doc: 'A player undid.', fields: [{ name: 'steps', kind: 'number', doc: 'steps gone back (past a computer\'s turn, more than one)' }] },
  { type: 'redo', doc: 'A player redid.', fields: [{ name: 'steps', kind: 'number', doc: 'steps gone forward' }] },
  { type: 'turn', doc: "A seat's turn began.", fields: [{ name: 'seat', kind: 'text', doc: 'its name' }, { name: 'ai', kind: 'flag', doc: 'played by the computer' },
    { name: 'round', kind: 'number', doc: 'the round it is in, from 1' }, { name: 'count', kind: 'number', doc: 'turns so far, this one too' }] },
  { type: 'turnEnd', doc: "A seat's turn was over.", fields: [{ name: 'seat', kind: 'text', doc: 'its name' }, { name: 'ai', kind: 'flag', doc: 'played by the computer' }] },
  { type: 'round', doc: 'A round began: the turn came round to the first seat again.', fields: [{ name: 'round', kind: 'number', doc: '2, 3, ...' }] },
  { type: 'phase', doc: 'A turn went on to another of its phases.', fields: [{ name: 'seat', kind: 'text', doc: 'whose turn' }, { name: 'phase', kind: 'text', doc: 'the phase now' }] },
  { type: 'press', doc: 'A button was pressed: on the felt, the screen or a page.', fields: [{ name: 'button', kind: 'text', doc: 'its name' }] },
  { type: 'page', doc: 'A page opened or closed.', fields: [{ name: 'page', kind: 'text', doc: 'its name' }, { name: 'open', kind: 'flag', doc: 'opened, or closed' }] },
  { type: 'option', doc: 'The player changed an option.', fields: [{ name: 'name', kind: 'text', doc: 'the option' }, { name: 'value', kind: 'text', doc: 'its value now' }] },
  { type: 'state', doc: 'A number in state changed: a score, the moves.', fields: [
    { name: 'key', kind: 'text', doc: 'which: score, moves' }, { name: 'from', kind: 'number', doc: 'what it was' },
    { name: 'to', kind: 'number', doc: 'what it is' }, { name: 'delta', kind: 'number', doc: 'by how much: +5, -1' }] },
  { type: 'won', doc: 'The game was won.', fields: [{ name: 'duration', kind: 'number', doc: 'ms from the deal' }, { name: 'moves', kind: 'number', doc: "the players' moves" }] },
  { type: 'lost', doc: 'The game was lost: lose().', fields: [{ name: 'duration', kind: 'number', doc: 'ms from the deal' }, { name: 'moves', kind: 'number', doc: "the players' moves" }] },
  { type: 'record', doc: "A script's own event: record('bonus', { points: 5 }). Its fields are the script's.", fields: [
    { name: 'name', kind: 'text', doc: 'what the script called it' }] },
];

export type Measure = 'count' | 'sum' | 'min' | 'max' | 'last';

/** A number declared over the events. */
export interface StatDoc {
  id: string;
  /** What scripts and templates read: stats.flips, allTime.flips. An identifier, unique. */
  name: string;
  /** What a player reads. */
  title: string;
  /** The kind of event it is over (EVENTS), or record:<name> for a script's own. */
  event: string;
  measure: Measure;
  /** For a sum, least, most or last: the event's numeric field. '' for a count. */
  field: string;
  /** Only events whose field has this value: { field: 'by', value: 'drag' }. Field '' for every one. */
  where: { field: string; value: string };
}

export function newStat(name: string, id: string): StatDoc {
  return { id, name, title: name, event: 'move', measure: 'count', field: '', where: { field: '', value: '' } };
}

/** Whether an event is one a statistic is over. */
export function counts(stat: StatDoc, e: GameEvent): boolean {
  if (stat.event.startsWith('record:')) {
    if (e.type !== 'record' || e['name'] !== stat.event.slice('record:'.length)) return false;
  } else if (e.type !== stat.event) return false;
  return !stat.where.field || String(e[stat.where.field] ?? '') === stat.where.value;
}

/** A statistic over one game's events; undefined when nothing it measures happened (a least of nothing). */
export function measure(stat: StatDoc, events: readonly GameEvent[]): number | undefined {
  let out: number | undefined = stat.measure === 'count' || stat.measure === 'sum' ? 0 : undefined;
  for (const e of events) {
    if (!counts(stat, e)) continue;
    if (stat.measure === 'count') { out = (out ?? 0) + 1; continue; }
    const v = Number(e[stat.field]);
    if (!Number.isFinite(v)) continue;
    out = stat.measure === 'sum' ? (out ?? 0) + v
      : stat.measure === 'min' ? Math.min(out ?? v, v)
        : stat.measure === 'max' ? Math.max(out ?? v, v)
          : v;
  }
  return out;
}

/** Over every game: counts and sums added, the least of the leasts, the most of the mosts, the last game's last. */
export function across(stat: StatDoc, games: readonly (readonly GameEvent[])[]): number | undefined {
  let out: number | undefined = stat.measure === 'count' || stat.measure === 'sum' ? 0 : undefined;
  for (const events of games) {
    const v = measure(stat, events);
    if (v === undefined) continue;
    out = stat.measure === 'count' || stat.measure === 'sum' ? (out ?? 0) + v
      : stat.measure === 'min' ? Math.min(out ?? v, v)
        : stat.measure === 'max' ? Math.max(out ?? v, v)
          : v;
  }
  return out;
}

const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/** What is wrong with a project's statistics. */
export function statProblems(list: readonly StatDoc[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const s of list) {
    const label = `The statistic "${s.name}"`;
    if (!IDENT.test(s.name)) out.push(`${label}: its name must be a name scripts can use (stats.${s.name}).`);
    if (seen.has(s.name)) out.push(`Two statistics are named "${s.name}".`);
    seen.add(s.name);
    const doc = EVENTS.find((e) => e.type === s.event);
    if (!doc && !/^record:[A-Za-z_$][\w$]*$/.test(s.event)) out.push(`${label}: it is over "${s.event}", which is no kind of event.`);
    if (s.measure !== 'count') {
      if (!s.field) out.push(`${label}: a ${s.measure} needs a field to measure.`);
      else if (doc && !doc.fields.some((f) => f.name === s.field && f.kind === 'number')) out.push(`${label}: "${s.field}" is not a number of a ${s.event} event.`);
    }
    if (s.where.field && doc && !doc.fields.some((f) => f.name === s.where.field)) out.push(`${label}: a ${s.event} event has no field "${s.where.field}".`);
  }
  return out;
}

const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);

export function readStat(raw: Record<string, unknown>, id: string): StatDoc {
  const where = (raw['where'] && typeof raw['where'] === 'object' ? raw['where'] : {}) as Record<string, unknown>;
  const m = raw['measure'];
  return {
    id: str(raw['id'], id), name: str(raw['name'], 'stat'), title: str(raw['title'], ''), event: str(raw['event'], 'move'),
    measure: m === 'sum' || m === 'min' || m === 'max' || m === 'last' ? m : 'count', field: str(raw['field'], ''),
    where: { field: str(where['field'], ''), value: str(where['value'], '') },
  };
}

/** A number as a player reads it: a duration field in m:ss, anything else as it is. */
export function showStat(stat: StatDoc, value: number | undefined): string {
  if (value === undefined) return '-';
  if (stat.field === 'duration') {
    const s = Math.round(value / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }
  return String(Math.round(value * 100) / 100);
}
