import { type Board, type Card, type CardSprite, type SpotTarget, type TableMove, type Zone, spotlightOf } from '@exterkamp/felt';
import type { SceneDoc } from '../project/project.js';
import { type CardSpec, type StepDoc, type TutorialDoc, copyId, isCard, parseCard, parseCards } from '../project/tutorial.js';
import type { Coach, Game } from './game.js';

// A tutorial, played: its deal dealt, then its steps one at a time - each
// lit on the board's spotlight (felt's ui/spotlight.ts), its script run, and
// the game told what the player may do till it is done (a Coach): nothing
// but read, in a step that waits for Next; only the move asked for, in one
// that waits for a move. The computers play only in a step that waits for
// them, so what they do is seen when it is talked about.

export interface TutorialHost {
  board: Board;
  /** Resolves after `ms`, unless the game has ended. */
  wait(ms: number): Promise<void>;
  /** The step showing changed: its number from 0, or -1 when it is over. */
  changed?(step: number): void;
  /** It is over: every step done, or skipped. */
  done(how: 'finished' | 'skipped'): void;
}

/** The deal a tutorial asks for: its arrangement, by the table's zone ids, its cards read. */
export function tutorialDeal(scene: Pick<SceneDoc, 'zones'>, tutorial: TutorialDoc): { zone: string; cards: CardSpec[] }[] {
  return tutorial.arrange.flatMap((a) => {
    const z = scene.zones.find((x) => x.id === a.zone);
    return z ? [{ zone: copyId(z.id, a.index, z.repeat), cards: parseCards(a.cards).cards }] : [];
  });
}

const POLL = 120;

export class TutorialRun {
  private at = -1;
  /** Each step shown takes a new token: what an old step was waiting on is let go. */
  private token = 0;
  private over = false;
  private held: (() => void)[] = [];
  private scripting = false;
  private readonly offs: (() => void)[] = [];
  private onStep: { move?(m: TableMove): void; tap?(card: Card | undefined, zone: Zone | undefined): void; press?(name: string): void } = {};

  constructor(private readonly game: Game, private readonly scene: SceneDoc, readonly tutorial: TutorialDoc, private readonly host: TutorialHost) {}

  /** The step showing, from 0; -1 before the first and after the last. */
  get step(): number { return this.at; }
  get done(): boolean { return this.over; }

  /** Deals its deal, then shows its first step. */
  async start(): Promise<void> {
    const spot = spotlightOf(this.host.board);
    // The deal is made under a curtain: the cards it moves into place are not seen to jump.
    spot.show({ title: this.tutorial.title, text: 'Dealing…', dim: 0.9, next: false, skip: false });
    this.game.coach(this.coach(undefined));
    const offMove = this.game.table.on('move', (m: TableMove) => this.onStep.move?.(m));
    const offTap = this.game.table.on('tap', ({ card, zone }) => this.onStep.tap?.(card ? (card.card as Card) : undefined, zone));
    this.offs.push(offMove, offTap);
    await this.game.newGame(this.tutorial.seed, { arrange: tutorialDeal(this.scene, this.tutorial) });
    if (this.over) return;
    if (!this.tutorial.steps.length) { this.finish('finished'); return; }
    void this.go(0);
  }

  /** Ends it where it is, the game left as it is - nobody told. */
  stop(): void {
    if (this.over) return;
    this.over = true;
    this.token++;
    this.at = -1;
    for (const off of this.offs) off();
    this.game.coach(null);
    this.release();
    spotlightOf(this.host.board).hide();
  }

  private finish(how: 'finished' | 'skipped'): void {
    if (this.over) return;
    this.stop();
    this.host.changed?.(-1);
    this.host.done(how);
  }

  /** Lets every computer waiting on the tutorial begin its turn. */
  private release(): void {
    const go = this.held;
    this.held = [];
    for (const f of go) f();
  }

  /** What the player may do in a step (none: nothing, while the deal is made). */
  private coach(step: StepDoc | undefined): Coach {
    const until = step?.until;
    const fromOk = (zone: Zone | undefined) => !step || this.isZone(zone, step.from, step.fromIndex);
    const cardOk = (cards: readonly Card[]) => {
      const spec = step?.card ? parseCard(step.card) : undefined;
      return !spec || typeof spec === 'string' || (!!cards[0] && isCard(cards[0], spec));
    };
    return {
      mayTake: (cards, from) => until === 'move' && fromOk(from) && cardOk(cards),
      mayDrop: (cards, from, to) => until === 'move' && fromOk(from) && cardOk(cards) && this.isZone(to, step!.to, step!.toIndex),
      // A move may be made by a tap, where the scene's taps move cards (a card tapped home); a tap step, on what it asks.
      mayTap: (_card, zone) => (until === 'tap' && this.isZone(zone, step!.to, step!.toIndex))
        || (until === 'move' && !!step!.from && fromOk(zone)),
      mayPress: (name) => until === 'press' && (!step!.to || step!.to === name),
      pressed: (name) => this.onStep.press?.(name),
      computers: () => (this.over || until === 'turn' ? Promise.resolve() : new Promise<void>((resolve) => this.held.push(resolve))),
    };
  }

  /** Whether a table zone is a zone of the scene's (any copy, or the one asked); '' is any zone at all. */
  private isZone(zone: Zone | undefined, id: string, index: number): boolean {
    if (!id) return !!zone;
    if (!zone) return false;
    const doc = this.scene.zones.find((z) => z.id === id);
    if (!doc) return false;
    if (index >= 0) return zone.id === copyId(id, index, doc.repeat);
    return doc.repeat > 1 ? zone.id.startsWith(`${id}-`) && /^\d+$/.test(zone.id.slice(id.length + 1)) : zone.id === id;
  }

  /** What a step lights, on the table now. */
  private targets(step: StepDoc): SpotTarget[] {
    const out: SpotTarget[] = [];
    for (const spot of step.spots) {
      if (spot.button) {
        const b = this.scene.buttons.find((x) => x.name === spot.button);
        if (b) out.push({ x: b.x - b.width / 2, y: b.y - b.height / 2, width: b.width, height: b.height });
        continue;
      }
      if (spot.card) {
        const spec = parseCard(spot.card);
        if (typeof spec === 'string') continue;
        const sprite = this.game.table.cards.find((c: CardSprite) => isCard(c.card, spec));
        if (sprite) out.push(sprite);
        continue;
      }
      const doc = this.scene.zones.find((z) => z.id === spot.zone);
      if (!doc) continue;
      const copies = spot.index >= 0 ? [spot.index] : Array.from({ length: doc.repeat }, (_, i) => i);
      for (const i of copies) {
        const zone = this.game.table.zone(copyId(doc.id, i, doc.repeat));
        if (zone) out.push(zone);
      }
    }
    return out;
  }

  /** Shows step `i`, runs its script, and goes on when it is done. */
  async go(i: number): Promise<void> {
    if (this.over) return;
    const steps = this.tutorial.steps;
    const step = steps[i];
    if (!step) { this.finish('finished'); return; }
    const token = ++this.token;
    this.at = i;
    this.onStep = {};
    this.game.coach(this.coach(step));
    if (step.until === 'turn') this.release();
    this.host.changed?.(i);
    const last = i === steps.length - 1;
    const prev = steps[i - 1];
    spotlightOf(this.host.board).show({
      title: step.title || undefined, text: step.text, hint: step.hint || undefined,
      targets: this.targets(step), shape: step.shape, counter: `${i + 1} of ${steps.length}`,
      next: step.until === 'next' ? (last ? 'Done' : 'Next') : false,
      // Back only over words: a step that moved cards is not taken back.
      back: !!prev && prev.until === 'next' && !prev.script.trim() && step.until === 'next' && !step.script.trim(),
      skip: last && step.until === 'next' ? false : 'Skip',
      dim: step.spots.length ? undefined : 0.72,
    }, {
      next: () => { if (token === this.token && step.until === 'next') void this.go(i + 1); },
      back: () => { if (token === this.token) void this.go(i - 1); },
      skip: () => this.finish('skipped'),
    });

    // What it waits for is listened for from the first: a move made while its script still runs does not count.
    const happened = new Promise<void>((resolve) => {
      if (step.until === 'move') {
        this.onStep.move = (m) => {
          if (this.scripting || m.by === 'deal' || m.by === 'sync' || this.game.thinking) return;
          if (!this.isZone(m.to, step.to, step.toIndex) || (step.from && !this.isZone(m.from, step.from, step.fromIndex))) return;
          const spec = step.card ? parseCard(step.card) : undefined;
          if (spec && typeof spec !== 'string' && !(m.cards[0] && isCard(m.cards[0].card, spec))) return;
          resolve();
        };
      } else if (step.until === 'press') {
        this.onStep.press = (name) => { if (!this.scripting && (!step.to || step.to === name)) resolve(); };
      } else if (step.until === 'tap') {
        this.onStep.tap = (_card, zone) => { if (!this.scripting && this.isZone(zone, step.to, step.toIndex)) resolve(); };
      }
    });

    this.scripting = true;
    try {
      await this.game.runStep(step.id);
    } finally {
      this.scripting = false;
    }
    if (token !== this.token) return;
    switch (step.until) {
      case 'next': return;
      case 'wait': await this.host.wait(step.ms); break;
      case 'move': case 'tap': case 'press': await happened; await this.game.idle(); break;
      case 'turn': await this.computersDone(token); break;
    }
    if (token !== this.token || this.over) return;
    void this.go(i + 1);
  }

  /** Resolves once the computers have played and a person's turn is begun - or the game is over. */
  private async computersDone(token: number): Promise<void> {
    // A beat first: a turn passed just now has not begun to be thought about yet.
    await this.host.wait(POLL);
    for (;;) {
      if (token !== this.token || this.over) return;
      const g = this.game;
      if (g.won || g.lost || (!g.thinking && g.turn && !g.turn.ai)) break;
      await this.host.wait(POLL);
    }
    await this.game.idle();
  }
}
