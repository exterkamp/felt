// Whose turn it is: seats in an order, the turn passing round them.
//
// Pure data and rules, no board - a game (or a server, or a test) keeps
// one and asks it. It knows:
//
// - **the order**: the seats as given, played clockwise (direction 1) or,
//   after `reverse()`, the other way round.
// - **passing**: `pass()` to the next seat in the direction of play,
//   `pass(seat)` to that one, `pass({ skip: 1 })` past the next one (an
//   eight, a skip card), `again()` for the same seat's next turn.
// - **rounds**: a round begins each time the turn comes round to the lead
//   seat - lands on it or is passed over it - so a skip over the lead still
//   counts. The first turn is round 1.
// - **phases**: a turn's steps, declared - draw, play, discard - starting
//   over at the first with every turn. `nextPhase()` goes on to the next,
//   and never past the last: the game says when the turn is over.
//
// Every change is told, in order, to whoever listens: the turn that ends,
// a round that begins, the turn that begins, a phase. `save()` and `load()`
// are plain data, for undo and saved games; loading tells nobody.

export interface TurnsOptions {
  /** Whose turn comes first: a seat's index. Default 0. */
  first?: number;
  /** Whose turn begins each round: a seat's index. Default: the first. */
  lead?: number;
  /** The steps of every turn, in order. Default none. */
  phases?: readonly string[];
}

/** Everything a Turns is, as plain data. */
export interface TurnsSave {
  index: number;
  direction: 1 | -1;
  round: number;
  /** Turns begun since the first, that one included. */
  count: number;
  /** The phase's index; -1 without phases. */
  phase: number;
}

/** What one pass did. */
export interface TurnChange<S> {
  from: S;
  to: S;
  /** The round it began, if passing began one. */
  round: number | undefined;
  /** Seats passed over on the way, not counting the one it landed on. */
  skipped: S[];
}

export type TurnEvents<S> = {
  /** A seat's turn is over: told before anything of the next. */
  end: { seat: S };
  /** A round has begun: before its first turn's `start`. */
  round: { round: number; seat: S };
  /** A seat's turn begins - the first one too, on `begin()`. */
  start: { seat: S; round: number; count: number };
  /** The turn went on to another of its phases. */
  phase: { seat: S; phase: string; index: number };
  /** The direction of play changed. */
  reverse: { direction: 1 | -1 };
};

export type PassTo<S> = S | { skip?: number } | undefined;

export class Turns<S> {
  readonly seats: readonly S[];
  readonly phases: readonly string[];
  /** Whose turn begins each round, by index. */
  readonly lead: number;
  private readonly first: number;
  private at: number;
  private dir: 1 | -1 = 1;
  private rounds = 1;
  private begun = 1;
  private step: number;
  private readonly listeners: { [K in keyof TurnEvents<S>]: Set<(e: TurnEvents<S>[K]) => void> } = {
    end: new Set(), round: new Set(), start: new Set(), phase: new Set(), reverse: new Set(),
  };

  constructor(seats: readonly S[], options: TurnsOptions = {}) {
    if (!seats.length) throw new Error('Turns: there must be a seat to take one.');
    if (new Set(seats).size !== seats.length) throw new Error('Turns: a seat is in the order twice.');
    const first = options.first ?? 0;
    const lead = options.lead ?? first;
    for (const [what, i] of [['first', first], ['lead', lead]] as const) {
      if (!Number.isInteger(i) || i < 0 || i >= seats.length) throw new Error(`Turns: the ${what} seat, ${i}, is not one of the ${seats.length}.`);
    }
    const phases = options.phases ?? [];
    if (new Set(phases).size !== phases.length) throw new Error('Turns: two phases have one name.');
    this.seats = [...seats];
    this.phases = [...phases];
    this.first = first;
    this.lead = lead;
    this.at = first;
    this.step = phases.length ? 0 : -1;
  }

  /** The seat whose turn it is. */
  get current(): S { return this.seats[this.at]; }
  get index(): number { return this.at; }
  /** 1, the seats' order; -1, the other way round. */
  get direction(): 1 | -1 { return this.dir; }
  /** The round this turn is in, from 1. */
  get round(): number { return this.rounds; }
  /** Turns begun, from 1: this is the count-th. */
  get count(): number { return this.begun; }
  /** The turn's phase; undefined without phases. */
  get phase(): string | undefined { return this.phases[this.step]; }
  get phaseIndex(): number { return this.step; }

  /** Whose turn comes `steps` turns on, in the direction of play (1, the next). */
  after(steps = 1): S {
    const n = this.seats.length;
    return this.seats[(((this.at + steps * this.dir) % n) + n) % n];
  }

  /** Tells the first turn's start - the game calls it once its deal is done. */
  begin(): void {
    this.emit('start', { seat: this.current, round: this.rounds, count: this.begun });
  }

  /**
   * Ends the turn and passes it: to the next seat in the direction of play,
   * to a seat named, or past `skip` seats. Answers what it did; undefined,
   * and nothing changed, for a seat not at the table.
   */
  pass(to?: PassTo<S>): TurnChange<S> | undefined {
    const n = this.seats.length;
    let target: number;
    if (to !== undefined && typeof to === 'object' && to !== null && !this.seats.includes(to as S) && 'skip' in (to as object)) {
      const skip = (to as { skip?: number }).skip ?? 0;
      if (!Number.isInteger(skip) || skip < 0) return undefined;
      target = (((this.at + (1 + skip) * this.dir) % n) + n) % n;
      return this.go(target, 1 + skip);
    }
    if (to === undefined) target = (((this.at + this.dir) % n) + n) % n;
    else {
      target = this.seats.indexOf(to as S);
      if (target < 0) return undefined;
    }
    // Walking the direction of play from here to there: at least one step, a whole way round to oneself.
    let steps = ((((target - this.at) * this.dir) % n) + n) % n;
    if (steps === 0) steps = n;
    return this.go(target, steps);
  }

  /** The same seat's turn again: this one ends and another of its own begins. No round begins. */
  again(): TurnChange<S> {
    const seat = this.current;
    this.emit('end', { seat });
    this.begun++;
    this.step = this.phases.length ? 0 : -1;
    this.emit('start', { seat, round: this.rounds, count: this.begun });
    return { from: seat, to: seat, round: undefined, skipped: [] };
  }

  /** Turns the direction of play round. */
  reverse(): void {
    this.dir = this.dir === 1 ? -1 : 1;
    this.emit('reverse', { direction: this.dir });
  }

  /** On to the turn's next phase. Answers it - or undefined at the last, which stays. */
  nextPhase(): string | undefined {
    if (this.step < 0 || this.step >= this.phases.length - 1) return undefined;
    this.step++;
    this.emit('phase', { seat: this.current, phase: this.phases[this.step], index: this.step });
    return this.phases[this.step];
  }

  /** To a phase by name - back too. False for one that is not declared. */
  setPhase(name: string): boolean {
    const i = this.phases.indexOf(name);
    if (i < 0) return false;
    if (i === this.step) return true;
    this.step = i;
    this.emit('phase', { seat: this.current, phase: name, index: i });
    return true;
  }

  /** As it was made: the first seat's turn, round 1, the order's direction. Tells nobody. */
  reset(): void {
    this.load({ index: this.first, direction: 1, round: 1, count: 1, phase: this.phases.length ? 0 : -1 });
  }

  save(): TurnsSave {
    return { index: this.at, direction: this.dir, round: this.rounds, count: this.begun, phase: this.step };
  }

  /** Back to a saved position. Tells nobody: it is not a turn passing. */
  load(saved: TurnsSave): void {
    const n = this.seats.length;
    this.at = Number.isInteger(saved.index) && saved.index >= 0 && saved.index < n ? saved.index : this.first;
    this.dir = saved.direction === -1 ? -1 : 1;
    this.rounds = Math.max(1, Math.floor(saved.round) || 1);
    this.begun = Math.max(1, Math.floor(saved.count) || 1);
    this.step = this.phases.length ? Math.min(this.phases.length - 1, Math.max(0, Math.floor(saved.phase) || 0)) : -1;
  }

  on<K extends keyof TurnEvents<S>>(type: K, listener: (e: TurnEvents<S>[K]) => void): () => void {
    this.listeners[type].add(listener);
    return () => { this.listeners[type].delete(listener); };
  }

  private go(target: number, steps: number): TurnChange<S> {
    const n = this.seats.length;
    const from = this.current;
    const skipped: S[] = [];
    let crossed = false;
    for (let k = 1; k <= steps; k++) {
      const i = (((this.at + k * this.dir) % n) + n) % n;
      if (i === this.lead) crossed = true;
      if (k < steps) skipped.push(this.seats[i]);
    }
    this.emit('end', { seat: from });
    this.at = target;
    this.begun++;
    this.step = this.phases.length ? 0 : -1;
    let round: number | undefined;
    if (crossed) {
      round = ++this.rounds;
      this.emit('round', { round, seat: this.current });
    }
    this.emit('start', { seat: this.current, round: this.rounds, count: this.begun });
    return { from, to: this.current, round, skipped };
  }

  private emit<K extends keyof TurnEvents<S>>(type: K, event: TurnEvents<S>[K]): void {
    for (const l of [...this.listeners[type]]) l(event);
  }
}
