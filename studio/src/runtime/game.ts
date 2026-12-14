import {
  type Board, type Card, type CardStyle, CardSprite, type DeckTheme, type FeltPaint, type History, type PassTo, RANKS, SUITS, type Table, type TableMove,
  Turns, type TurnsSave, type Zone, createHistory, createTable, flipCard, seeded, shuffle,
} from '@exterkamp/felt';
import { type CompiledScene, type HookName, type RuleFn, compileScene, describeProblem } from '../project/compile.js';
import { mayGo } from '../project/flow.js';
import { deckStyle } from './deck-style.js';
import { rankValueIn, suitColor } from '../project/deck.js';
import { type StyleKind, type UiStyle, type UiTheme, feltTheme, styleDeclarations } from '../project/ui-theme.js';
import { type HandZone, Pile, cardsRevealed, highlights, particlesOf, toastsOf } from '@exterkamp/felt';

/** How long a deal waits for its cards' art, at most. */
const ART_WAIT = 10_000;
import type { ParticleDoc } from '../project/particles.js';
import type { ChipsDoc } from '../project/chips.js';
import type { ClipDoc } from '../project/animations.js';
import { type HandMove, chipsApi } from './chips-api.js';
import { type GameEvent, type StatDoc, across, measure, showStat } from '../project/stats.js';
import { type GameRecord, MAX_EVENTS, type RecordStore } from './records.js';
import {
  type ButtonDoc, type CardData, type OptionDoc, type PageDoc, type WidgetDoc, type DeckDoc, type LabelDoc, type SceneDoc, type SeatDoc, type ZoneDoc, backColorOf, sceneCards, sceneDeck,
  sceneObjects, instanceAt, mirrorScene,
} from '../project/project.js';
import { type LayoutDoc, applyLayout, layoutFor } from '../project/layouts.js';
import { type CardLike, cardHelpers, dataOf } from './helpers.js';
import { type CardSpec, type Layout, arrange } from '../project/tutorial.js';
import { type Hud, type WidgetHandle, createHud } from './hud.js';
import { PaintSet, type ZoneHandle, buildZones, depthOf, flatZones, paintButton, paintMark, paintScene } from './zones.js';

// A scene, played. The scene's layout is built on a Table, its script is
// compiled and run against the script API below, and the Table's events are
// turned into the script's hooks. Undo and redo come with every game.
//
// With seats, the game has turns: one seat at a time may touch the cards,
// and only its own zones and everyone's; an AI seat's turn is the script's
// `aiTurn(seat)`. The order is the engine's Turns - passing, skipping,
// reversing, rounds, a turn's phases - and its changes are the hooks
// `onTurnEnd`, `onRound`, `onTurn` and `onPhase`. A hidden zone shows its faces only to its owner - the
// person whose turn it is, or the last person who had one.

export interface GameHost {
  board: Board;
  /** Lines for the studio's console (or the page's, when standalone). */
  log(level: 'info' | 'error', text: string): void;
  /** The game's status line. */
  say(text: string): void;
  /** Resolves after `ms`, unless whatever hosts the game has ended. */
  wait(ms: number): Promise<void>;
  /** The script said the game is won. */
  won?(message: string): void;
  /** The script said the game is lost (lose()). None: told as won is, by its message. */
  lost?(message: string): void;
  /** Undo/redo availability, or whose turn it is, changed. */
  changed?(): void;
  /** Where the screen's widgets go: the element the board is shown in. None, no HUD. */
  hud?: HTMLElement;
  /** Start a tutorial, by its id (a button's action): the host plays its scene and runs it. */
  tutorial?(id: string): void;
  /** Play another scene (`goto`, or a button's action): the host ends this game and starts that one. */
  goto?(scene: string): void;
  /** The player's options: what each is now (by option id), and keeping a new value. None, every option as it starts. */
  options?: OptionsHost;
  /** The project's particle effects: what burst() lets out. */
  particles?: readonly ParticleDoc[];
  /** The project's chips: what chips.stack() puts on the table. None, the casino set. */
  chips?: ChipsDoc;
  /** The project's animations: what animate() and fidget() play. */
  animations?: readonly ClipDoc[];
  /** Where every game's events are kept, and the statistics declared over them. None: nothing recorded. */
  records?: { store: RecordStore; stats: readonly StatDoc[]; project: string };
}

export interface OptionsHost {
  readonly docs: readonly OptionDoc[];
  /** Its value now: the player's, or what it starts as. */
  value(id: string): string;
  /** Keeps the player's choice. */
  set(id: string, value: string): void;
}

/** A page, as scripts see it. */
export interface PageHandle {
  readonly name: string;
  readonly open: boolean;
  show(): void;
  hide(): void;
  /** Its widgets, by name. */
  readonly items: Record<string, WidgetHandle>;
}

/** A seat, as scripts see it. */
export interface SeatHandle {
  readonly id: string;
  readonly title: string;
  readonly kind: 'human' | 'ai';
  readonly ai: boolean;
  readonly index: number;
  readonly color: string;
  /** Every zone it owns, repeated ones flattened. */
  readonly zones: Zone[];
}

/** A deck, as scripts see it. */
export interface DeckHandle {
  readonly id: string;
  /** The zone it starts in, if it has one. */
  readonly home: Zone | undefined;
  /** How many cards it is made of. */
  readonly size: number;
  /** Its cards as the editor made them, face down, in order - to deal again. */
  cards(): Card[];
  /** A whole new set of its cards, never seen before: another pack, a fresh shoe. Put them in a zone to play them. */
  fresh(): Card[];
  /** Its cards on the table now - spawned ones too. */
  readonly inPlay: CardSprite[];
}

/** How each deck's cards look: its theme, its back, its stock and inks, its suits' glyphs and its faces drawn its own way. */
export function deckStyles(decks: readonly DeckDoc[]): (card: Card) => CardStyle | undefined {
  const styles = new Map(decks.map((d) => [d.id, deckStyle(d)]));
  return (card) => styles.get((card as Card & { deck?: string }).deck ?? '');
}

/** A named label, as scripts see it: change its words, its paint, whether it shows. */
export interface LabelHandle { readonly name: string; text: string; color: string; visible: boolean }
/** A button, as scripts see it. */
export interface ButtonHandle { readonly name: string; text: string; enabled: boolean; visible: boolean }

export interface Game {
  readonly table: Table;
  readonly history: History<Record<string, unknown>>;
  readonly zones: Record<string, ZoneHandle>;
  readonly state: Record<string, unknown>;
  readonly seats: readonly SeatHandle[];
  readonly seed: number;
  readonly won: boolean;
  /** lose() was called: over, and not won. */
  readonly lost: boolean;
  /** Whose turn it is, with seats; undefined without. */
  readonly turn: SeatHandle | undefined;
  /** The turn order - direction, round, phase - with seats; undefined without. Read it; scripts change it. */
  readonly order: Turns<SeatHandle> | undefined;
  /** An AI seat is taking its turn. */
  readonly thinking: boolean;
  /** The pages open, bottom first, by id. */
  readonly openPages: readonly string[];
  /** This game's record - every event so far - once it is dealt. */
  readonly record: GameRecord | undefined;
  /** The game's chips, as scripts have them (chips.get('bank'), chips.stacks): for the studio and its tests. */
  readonly chips: ReturnType<typeof chipsApi>['api']['chips'];
  /** Ms since the deal; stopped at the win. */
  readonly elapsed: number | undefined;
  /** Opens a page - the game's first page, a menu - by id. */
  showPage(id: string): void;
  /** Deals a new game: the table is cleared and `setup()` runs - then, if asked, cards are put where they are wanted. */
  newGame(seed?: number, deal?: DealOptions): Promise<void>;
  /** A tutorial's say over what the player may do, and when the computers play; null, none. */
  coach(rules: Coach | null): void;
  /** Runs a tutorial step's script, awaited; the player touches nothing till it is done. False if there is none. */
  runStep(id: string): Promise<boolean>;
  /** Resolves once no action of the player's is under way. */
  idle(): Promise<void>;
  undo(): Promise<boolean>;
  redo(): Promise<boolean>;
  destroy(): void;
}

/** A tutorial's deal: cards put where they are wanted once setup() has dealt (project/tutorial.ts's arrange). */
export interface DealOptions {
  arrange?: readonly { zone: string; cards: readonly CardSpec[] }[];
}

/**
 * A tutorial's say over the game: what the player may pick up, drop, tap and
 * press now, and when a computer may begin its turn. Each left out is
 * allowed (and the computers play when they would).
 */
export interface Coach {
  mayTake?(cards: readonly Card[], from: Zone): boolean;
  mayDrop?(cards: readonly Card[], from: Zone | undefined, to: Zone): boolean;
  mayTap?(card: Card | undefined, zone: Zone | undefined): boolean;
  /** A button on the felt or the screen (not a page's). */
  mayPress?(name: string): boolean;
  /** A button was pressed, as allowed. */
  pressed?(name: string): void;
  /** Resolves when the computer whose turn it is may begin it. */
  computers?(): Promise<void>;
}

/** Starts a scene's game on a board. Fails with the script's problems if it does not compile. */
export function startGame(scene: SceneDoc, host: GameHost, seed = Math.floor(Math.random() * 1e6), pages: readonly PageDoc[] = [],
  scenes: readonly Pick<SceneDoc, 'id' | 'name'>[] = [], precompiled?: CompiledScene, theme: UiTheme = feltTheme()):
  { ok: true; game: Game } | { ok: false; problems: string[] } {
  // Compiled here (the studio), or already - written into an exported game as code.
  const compiled = precompiled ? { ok: true as const, scene: precompiled } : compileScene(scene, pages);
  if (!compiled.ok) return { ok: false, problems: compiled.problems.map(describeProblem) };

  const { board } = host;
  // The game's own copy: a mirrored table is laid out by turning it round, never the project's.
  scene = structuredClone(scene);
  // #region Player options: what scripts read, and a table mirrored by one
  const optionDocs = host.options?.docs ?? [];
  const optionValue = (doc: OptionDoc) => host.options?.value(doc.id) ?? doc.initial;
  const optionsView: Record<string, string> = {};
  for (const doc of optionDocs) Object.defineProperty(optionsView, doc.name, { get: () => optionValue(doc), enumerable: true });
  Object.freeze(optionsView);
  /** Whether the scene's declared option says mirrored, now. */
  const wantMirror = () => {
    const doc = optionDocs.find((o) => o.id === scene.mirror.option);
    return !!doc && optionValue(doc) === scene.mirror.value;
  };
  let mirrored = wantMirror();
  // #endregion
  // #region Layouts: the table laid out for the screen it is on
  /** The scene as declared: every layout is made from it afresh. */
  const declared = structuredClone(scene);
  /** The layout for the screen as it is now - by how wide it is for its height - or none, the scene's own. */
  const wantLayout = (): LayoutDoc | undefined => {
    const box = board.parent?.getBoundingClientRect?.();
    return box && box.width > 0 && box.height > 0 ? layoutFor(declared, box.width / box.height) : undefined;
  };
  let layout = wantLayout();
  /** The scene as it is to be laid out now: its layout, then mirrored if it is. */
  const laidOutNow = (): SceneDoc => {
    const copy = structuredClone(declared);
    applyLayout(copy, layout);
    if (mirrored) mirrorScene(copy);
    return copy;
  };
  scene = laidOutNow();
  board.resize(scene.board.width, scene.board.height);
  // #endregion
  const allCards = sceneCards(scene) as Card[];
  const table = createTable(board, { cards: allCards, styleOf: deckStyles(scene.decks) });
  // The felt that never changes, kept apart from what the game paints and repaints - so a mirror can repaint it.
  const paints = new PaintSet();
  let felt = paintScene(board, scene, { live: true });
  paints.add({ destroy: () => felt.destroy() } as FeltPaint);
  const state: Record<string, unknown> = {};
  let random = seeded(seed);
  let dealing = false;
  /** While a deal, an undo or a redo is putting the table back: what changes then is not a play, so sets off no effects. */
  let quiet = 0;
  const hush = () => { quiet++; return () => setTimeout(() => { quiet--; }, 0); };
  // #region Events: everything that happens, recorded - and the statistics declared over them
  let current: GameRecord | undefined;
  let dealtAt = 0;
  let wonAfter: number | undefined;
  let saving: ReturnType<typeof setTimeout> | undefined;
  let telling = false;
  const save = () => {
    clearTimeout(saving);
    saving = undefined;
    if (current) host.records?.store.save(current);
  };
  /** Records an event of the game in play - kept, heard by the scene's onEvent, and the screen's statistics redrawn. */
  function emit(type: string, fields: Record<string, unknown> = {}): void {
    if (!current || ended) return;
    if (current.events.length >= MAX_EVENTS) { current.truncated = true; return; }
    const event: GameEvent = { ...fields, type, at: Math.round(performance.now() - dealtAt) };
    current.events.push(event);
    // Kept as it goes - a game cut off by a closed tab keeps what was played - but at most a few times a second.
    saving ??= setTimeout(save, 400);
    refresh();
    // An event a hook records is recorded; it is not told again inside that hook.
    if (telling || !hooks.onEvent) return;
    telling = true;
    try { call('onEvent', { ...event }); } finally { telling = false; }
  }
  /** The game in play ends: kept as it ended. */
  function finishRecord(): void {
    if (!current) return;
    current.ended ??= Date.now();
    save();
  }
  const statDocs = host.records?.stats ?? [];
  const statsView: Record<string, number | undefined> = {};
  const allTimeView: Record<string, number | undefined> = {};
  for (const st of statDocs) {
    Object.defineProperty(statsView, st.name, { get: () => measure(st, current?.events ?? []), enumerable: true });
    Object.defineProperty(allTimeView, st.name, {
      get: () => across(st, [...(host.records?.store.games() ?? []).filter((g) => g.id !== current?.id).map((g) => g.events), current?.events ?? []]),
      enumerable: true,
    });
  }
  Object.freeze(statsView);
  Object.freeze(allTimeView);
  // The games kept before are read as the game starts: allTime is shown again once they are.
  const offRecords = host.records?.store.onChange(() => refresh());
  /** state's numbers as last seen: a change is an event (not while the table is dealt or put back). */
  let lastNumbers: Record<string, number> = {};
  const numbersNow = () => Object.fromEntries(Object.entries(state).filter(([, v]) => typeof v === 'number' && Number.isFinite(v))) as Record<string, number>;
  const idsOf = (cards: readonly { card: { id: string } }[]) => cards.map((c) => c.card.id);
  // #endregion
  let won = false;
  /** Lost - lose() was called: the game is over, and stays so (undo does not take a loss back). */
  let lost = false;
  let ended = false;

  const report = (where: string, error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    host.log('error', `${where}: ${message}`);
  };

  // #region Seats and turns
  const seats: SeatHandle[] = scene.seats.map((doc: SeatDoc, index) => ({
    id: doc.id, title: doc.title, kind: doc.kind, ai: doc.kind === 'ai', index, color: doc.color, zones: [],
  }));
  /** The declared first turn: the seat it is, by its index; -1 for none. */
  const firstTurn = () => seats.findIndex((x) => x.id === scene.firstSeat);
  if (seats.length && firstTurn() < 0) {
    host.log('error', `This scene has seats but no first turn: nobody may play. Choose whose turn comes first (World Settings › Turns).`);
  }
  /** The turn order: none without seats, or without a first turn (nobody may play). */
  const order = seats.length && firstTurn() >= 0
    ? new Turns<SeatHandle>(seats, { first: firstTurn(), phases: scene.phases }) : undefined;
  const whoseTurn = (): SeatHandle | undefined => order?.current;
  let lastHuman = whoseTurn()?.ai ? undefined : whoseTurn();
  let thinking = false;
  let turnToken = 0;
  /** A tutorial's rules over the game, and whether its step's script is running. */
  let coach: Coach | null = null;
  let stepping = false;
  /** Inside onTurnEnd: the turn is passing, and may not be passed again. */
  let ending = false;
  /** What the ended turn's onTurnEnd is still doing: the next turn waits for it, a computer's turn's undo step too. */
  let turnEnds: Promise<unknown>[] = [];
  /** Whose eyes the screen is, as the scene declares: one seat's, or whoever's turn it is (through a computer's, the last person's). */
  const viewer = () => (scene.viewer !== 'turn' ? seats.find((x) => x.id === scene.viewer)
    : whoseTurn() && !whoseTurn()?.ai ? whoseTurn() : lastHuman);
  /** May the person at the screen touch this zone's cards now? */
  const mayTouch = (owner: string) => {
    // Nothing is picked up while an action is still under way, or a tutorial's script is showing something.
    if (acting || stepping) return false;
    if (!seats.length) return true;
    const seat = whoseTurn();
    if (thinking || !seat || seat.ai) return false;
    return !owner || owner === seat.id;
  };
  // #endregion

  // Rules are looked up late: the script defines them after the zones exist.
  let defined: Record<string, { accepts?: RuleFn; canTake?: RuleFn }> = {};
  const zones = buildZones(table, scene, (doc, index) => ({
    // No rule, no drop: a zone takes what a player lets go on it only when its rule says it may.
    accepts: doc.accepts.trim() ? (cards, zone, from) => {
      try {
        if (coach?.mayDrop && !coach.mayDrop(cards, from, zone)) return false;
        return !!defined[doc.id]?.accepts?.(cards, zone, from, index, zone.topCard);
      } catch (error) {
        report(`${doc.id} · accepts`, error);
        return false;
      }
    } : () => false,
    // With seats, or a tutorial that may narrow what is picked up: always asked.
    canTake: (cards, zone) => {
      if (stepping) return false;
      if (coach?.mayTake && !coach.mayTake(cards, zone)) return false;
      // No rule and no turns: anything may be picked up, as the table has it.
      if (!doc.canTake.trim() && !seats.length) return true;
      if (!mayTouch(doc.owner)) return false;
      if (!doc.canTake.trim()) return true;
      try {
        return !!defined[doc.id]?.canTake?.(cards, zone, index, zone.topCard);
      } catch (error) {
        report(`${doc.id} · canTake`, error);
        return false;
      }
    },
  }));

  // Every zone knows its owner (`zone.owner === you`), and every seat its zones.
  const hiddenZones: { zone: Zone; owner: string }[] = [];
  /** Which zone of the scene each of the table's zones is a copy of. */
  const docOf = new Map<Zone, ZoneDoc>();
  for (const doc of scene.zones) {
    const seat = seats.find((s) => s.id === doc.owner);
    const list = flatZones({ [doc.id]: zones[doc.id] });
    for (const zone of list) {
      docOf.set(zone, doc);
      Object.defineProperty(zone, 'owner', { value: seat, configurable: true });
      seat?.zones.push(zone);
      if (doc.hidden) hiddenZones.push({ zone, owner: doc.owner });
    }
  }
  const hiddenCards = new Set<CardSprite>();
  /** Shows the backs of hidden zones' cards to everyone but their owner. */
  const refreshVisibility = () => {
    if (!hiddenZones.length) return;
    const looking = viewer()?.id;
    const now = new Set<CardSprite>();
    for (const { zone, owner } of hiddenZones) {
      if (owner && owner === looking) continue;
      for (const sprite of zone.list) now.add(sprite);
    }
    for (const sprite of hiddenCards) if (!now.has(sprite)) sprite.setDisplayFace(undefined);
    for (const sprite of now) sprite.setDisplayFace(false);
    hiddenCards.clear();
    for (const sprite of now) hiddenCards.add(sprite);
  };

  // #region Named labels and buttons: the parts of the felt the script changes
  interface Live<T> { handle: T; reset(): void; save(): Record<string, unknown>; load(saved: Record<string, unknown>): void; redraw(): void }
  const lives: Live<unknown>[] = [];
  const liveLabel = (doc: LabelDoc, index: number): Live<LabelHandle> => {
    let look = { text: doc.text, color: doc.color, visible: true };
    let paint = new PaintSet();
    const draw = () => {
      paint.destroy();
      paint = new PaintSet();
      paintMark(board, doc, depthOf(index), look, paint);
    };
    draw();
    paints.add({ destroy: () => paint.destroy() } as FeltPaint);
    return {
      handle: {
        name: doc.name,
        get text() { return look.text; },
        set text(v) { if (String(v) !== look.text) { look = { ...look, text: String(v) }; draw(); } },
        get color() { return look.color; },
        set color(v) { if (v !== look.color) { look = { ...look, color: String(v) }; draw(); } },
        get visible() { return look.visible; },
        set visible(v) { if (!!v !== look.visible) { look = { ...look, visible: !!v }; draw(); } },
      },
      reset() { look = { text: doc.text, color: doc.color, visible: true }; draw(); },
      redraw: () => draw(),
      save: () => ({ ...look }),
      load(saved) { look = { ...look, ...saved }; draw(); },
    };
  };
  const liveButton = (doc: ButtonDoc): Live<ButtonHandle> & { hit(x: number, y: number): boolean; flash(): void } => {
    let look = { text: doc.text, enabled: true, visible: true };
    let drawn: FeltPaint[] = [];
    const draw = (alpha?: number) => {
      for (const p of drawn) p.destroy();
      drawn = look.visible ? paintButton(board, doc, look.text) : [];
      for (const p of drawn) p.setAlpha(alpha ?? (look.enabled ? 1 : 0.3));
    };
    draw();
    paints.add({ destroy: () => { for (const p of drawn) p.destroy(); } } as FeltPaint);
    return {
      handle: {
        name: doc.name,
        get text() { return look.text; },
        set text(v) { if (String(v) !== look.text) { look = { ...look, text: String(v) }; draw(); } },
        get enabled() { return look.enabled; },
        set enabled(v) { if (!!v !== look.enabled) { look = { ...look, enabled: !!v }; draw(); } },
        get visible() { return look.visible; },
        set visible(v) { if (!!v !== look.visible) { look = { ...look, visible: !!v }; draw(); } },
      },
      reset() { look = { text: doc.text, enabled: true, visible: true }; draw(); },
      redraw: () => draw(),
      save: () => ({ ...look }),
      load(saved) { look = { ...look, ...saved }; draw(); },
      hit: (x, y) => look.visible && look.enabled && Math.abs(x - doc.x) <= doc.width / 2 && Math.abs(y - doc.y) <= doc.height / 2,
      flash() {
        for (const p of drawn) p.setAlpha(0.5);
        void host.wait(120).then(() => { if (!ended) draw(); });
      },
    };
  };
  // `things` are the scene's names for scripts; `selves` each object's `self`, by key.
  const things: Record<string, unknown> = { ...zones };
  const selves: Record<string, unknown> = {};
  for (const doc of scene.zones) selves[`zone:${doc.id}`] = zones[doc.id];
  const labels: { doc: LabelDoc; live: Live<LabelHandle> }[] = [];
  for (const [index, doc] of scene.labels.entries()) {
    if (!doc.name && !doc.script.trim()) continue;
    const live = liveLabel(doc, index);
    lives.push(live);
    labels.push({ doc, live });
    if (doc.name) things[doc.name] = live.handle;
    selves[`label:${doc.id}`] = live.handle;
  }
  const buttons = scene.buttons.map((doc) => {
    const live = liveButton(doc);
    lives.push(live);
    things[doc.name] = live.handle;
    selves[`button:${doc.id}`] = live.handle;
    return { doc, ...live };
  });
  for (const seat of seats) {
    things[seat.id] = seat;
    selves[`seat:${seat.id}`] = seat;
  }
  // #region Decks: their cards, fresh ones, and the cards spawned mid-game
  /** Spawned cards' ids never repeat: undo takes a card away, redo brings the same one back. */
  let spawned = 0;
  const homeOf = (doc: DeckDoc) => {
    const z = zones[doc.startsIn];
    return Array.isArray(z) ? z[0] : z;
  };
  const deckValue = (id: string, rank: string) => { const d = scene.decks.find((x) => x.id === id); return d ? rankValueIn(d, rank) : 0; };
  const deckColor = (id: string, suit: string) => { const d = scene.decks.find((x) => x.id === id); return (d && suitColor(d, suit)) ?? 'none'; };
  const decks: DeckHandle[] = scene.decks.map((doc) => {
    const own = sceneDeck(doc) as (Card & CardData)[];
    return {
      id: doc.id,
      get home() { return homeOf(doc); },
      size: own.length,
      cards: () => own.map((c) => ({ ...c })),
      fresh: () => {
        const n = ++spawned;
        return own.map((c) => ({ ...c, id: `${c.id}#${n}` }));
      },
      get inPlay() { return table.cards.filter((c) => (c.card as Card & { deck?: string }).deck === doc.id); },
    };
  });
  for (const deck of decks) {
    things[deck.id] = deck;
    selves[`deck:${deck.id}`] = deck;
  }
  const deckById = (id: unknown) => decks.find((d) => d.id === id);
  // #endregion
  /** Whether a tap at a board point is on a label: roughly, by its words' size. */
  const labelAt = (x: number, y: number) => [...labels].reverse().find(({ doc, live }) => {
    if (!live.handle.visible || !doc.script.trim()) return false;
    const w = doc.kind === 'text' ? Math.max(20, live.handle.text.length * doc.size * 0.62) : doc.width;
    const h = doc.kind === 'text' ? doc.size * 1.6 : doc.height;
    return Math.abs(x - doc.x) <= w / 2 && Math.abs(y - doc.y) <= h / 2;
  });
  /** A choice widget's option: what it is now, and the player choosing - not while the table is busy acting. */
  /** A statistics table's values: as a player reads them (a time in m:ss), worked out as the table is drawn. */
  const hudStats = {
    docs: statDocs,
    value: (id: string, scope: 'game' | 'all') => {
      const st = statDocs.find((d) => d.id === id);
      if (!st) return '-';
      return showStat(st, scope === 'game' ? statsView[st.name] : allTimeView[st.name]);
    },
  };
  const hudOptions = {
    docs: optionDocs,
    value: (id: string) => { const doc = optionDocs.find((o) => o.id === id); return doc ? optionValue(doc) : ''; },
    choose: (id: string, value: string) => { const doc = optionDocs.find((o) => o.id === id); if (doc) chooseOption(doc, value); },
  };
  // The screen: its widgets, by name and as selves; their presses go to their scripts, then the scene's onPress.
  let hud: Hud | undefined;
  if (host.hud && scene.hud.length) {
    hud = createHud(host.hud, scene.hud, theme, { press: (id) => pressWidget(id), reserve: scene.hudLayout === 'around', options: hudOptions, stats: hudStats });
    const h = hud;
    for (const doc of scene.hud) {
      const handle = h.handles.get(doc.id)!;
      things[doc.name] = handle;
      selves[`widget:${doc.id}`] = handle;
    }
    lives.push({
      handle: undefined, reset: () => h.reset(), save: () => h.save() as unknown as Record<string, unknown>,
      load: (saved) => h.load(saved as never), redraw: () => undefined,
    });
  }

  // The pages: each a layer of its own over everything, hidden till shown. Open ones are a stack.
  const pageHuds = new Map<string, Hud>();
  const pageHandles = new Map<string, PageHandle>();
  const open: string[] = [];
  const widgetDocs = new Map<string, { doc: WidgetDoc; page?: PageDoc }>(scene.hud.map((doc) => [doc.id, { doc }]));
  for (const page of pages) {
    const layer = host.hud ? createHud(host.hud, page.widgets, theme, { press: (id) => pressWidget(id), page: { backdrop: page.backdrop, color: page.color }, options: hudOptions, stats: hudStats }) : undefined;
    if (layer) pageHuds.set(page.id, layer);
    const items: Record<string, WidgetHandle> = {};
    for (const doc of page.widgets) {
      widgetDocs.set(doc.id, { doc, page });
      const handle = layer?.handles.get(doc.id);
      if (handle) { items[doc.name] = handle; selves[`widget:${doc.id}`] = handle; }
    }
    const handle: PageHandle = {
      name: page.name,
      get open() { return open.includes(page.id); },
      show: () => showPage(page.id),
      hide: () => hidePage(page.id),
      items,
    };
    pageHandles.set(page.id, handle);
    things[page.name] = handle;
    selves[`page:${page.id}`] = handle;
  }
  const pageByName = (p: unknown) => (typeof p === 'string' ? pages.find((x) => x.name === p || x.id === p)
    : pages.find((x) => pageHandles.get(x.id) === p));
  function showPage(id: string): void {
    if (!pageHuds.has(id) && !pages.some((p) => p.id === id)) return;
    const at = open.indexOf(id);
    if (at >= 0) open.splice(at, 1);
    open.push(id);
    pageHuds.get(id)?.setOpen(true);
    refresh();
    if (at < 0) {
      emit('page', { page: pages.find((p) => p.id === id)?.name ?? id, open: true });
      callObject(`page:${id}`, 'onShow');
    }
  }
  function hidePage(id?: string): void {
    const which = id ?? open[open.length - 1];
    const at = which ? open.indexOf(which) : -1;
    if (at < 0) return;
    open.splice(at, 1);
    pageHuds.get(which!)?.setOpen(false);
    emit('page', { page: pages.find((p) => p.id === which)?.name ?? which, open: false });
    callObject(`page:${which}`, 'onHide');
  }
  const hideAll = () => { while (open.length) hidePage(); };
  /**
   * Whether a script may go there: only along a script link from the scene in
   * play or a page open over it - so the flow graph shows every way there is.
   */
  function mayGoTo(to: string, call: string): boolean {
    if (mayGo({ scenes: [scene], pages }, scene.id, open, to)) return true;
    const from = [scene.name, ...open.map((id) => pages.find((p) => p.id === id)?.name)].filter(Boolean).join('" or "');
    host.log('error', `${call}: no script link leads there from "${from}". Add one in the Flow tab: drag "${scene.name}"'s + script link onto it.`);
    return false;
  }
  /** What a widget's action does, after its scripts. */
  function act(action: string, page?: PageDoc): void {
    if (!action) return;
    if (action === 'close') { hidePage(page?.id); return; }
    if (action.startsWith('show:')) { showPage(action.slice(5)); return; }
    if (action.startsWith('scene:')) { hideAll(); host.goto?.(action.slice(6)); }
    if (action.startsWith('tutorial:')) { hideAll(); host.tutorial?.(action.slice(9)); }
  }
  // #endregion

  const spriteOf = (c: CardLike | undefined): CardSprite | undefined =>
    (c === undefined ? undefined : c instanceof CardSprite ? c : table.card(c.id));
  const spritesOf = (what: CardLike | readonly CardLike[] | Zone | undefined): CardSprite[] => {
    if (what === undefined || what === null) return [];
    if (Array.isArray(what)) return what.map((c) => spriteOf(c)).filter((s): s is CardSprite => !!s);
    if (what && typeof what === 'object' && 'list' in what) return [...(what as Zone).list];
    const one = spriteOf(what as CardLike);
    return one ? [one] : [];
  };
  const flatten = (list: readonly (Zone | Zone[])[]): Zone[] => list.flatMap((z) => (Array.isArray(z) ? z : [z]));
  const cardsOf = (c: CardLike | readonly CardLike[]) => (Array.isArray(c) ? c : [c as CardLike]).map(dataOf);

  let history!: History<Record<string, unknown>>;

  /**
   * The table laid out again, if it is to be: turned round (its option says
   * so now), or for another screen (a layout's). Every zone reshaped (its
   * cards follow), every mark, widget and point moved, what is stacked at a
   * point with it, the felt repainted - and the scene told, if the layout
   * changed.
   */
  function relayout(): void {
    const wantMirrored = wantMirror();
    const wantLaid = wantLayout();
    if (wantMirrored === mirrored && wantLaid === layout) return;
    const newLayout = wantLaid !== layout;
    mirrored = wantMirrored;
    layout = wantLaid;
    // In place: the live labels, the widgets and the zones' rules hold these very docs.
    const next = laidOutNow();
    scene.board = next.board;
    next.zones.forEach((z, i) => Object.assign(scene.zones[i], z));
    next.labels.forEach((l, i) => Object.assign(scene.labels[i], l));
    next.buttons.forEach((b, i) => Object.assign(scene.buttons[i], b));
    next.hud.forEach((w, i) => Object.assign(scene.hud[i], w));
    next.points.forEach((p, i) => Object.assign(scene.points[i], p));
    board.resize(scene.board.width, scene.board.height);
    for (const doc of scene.zones) {
      flatZones({ [doc.id]: zones[doc.id] }).forEach((zone, i) => {
        const { x, y } = instanceAt(doc, i);
        const shared = { x, y, scale: doc.scale, step: doc.step, maxSpread: doc.maxSpread > 0 ? doc.maxSpread : undefined };
        if (zone instanceof Pile) zone.reshape({ ...shared, fan: doc.fan });
        else (zone as HandZone).reshape({ ...shared, radius: doc.radius, facing: doc.rotation });
      });
    }
    felt.destroy();
    felt = paintScene(board, scene, { live: true });
    for (const live of lives) live.redraw();
    hud?.arrange(scene.hud);
    pieceKit.relayout(newLayout ? 0 : 300);
    if (newLayout) void call('onLayout', { name: layout?.name ?? '' });
  }
  // A screen turned or resized: laid out again, once it has settled, if it now wants another layout.
  let resizing = 0;
  const watchScreen = typeof ResizeObserver !== 'undefined' && declared.layouts.length && board.parent
    ? new ResizeObserver(() => {
      cancelAnimationFrame(resizing);
      resizing = requestAnimationFrame(() => { if (!ended && wantLayout() !== layout) relayout(); });
    }) : undefined;
  watchScreen?.observe(board.parent);

  /** The player chose: kept, the table laid out again if it says so, the scene told, the screen redrawn. */
  function chooseOption(doc: OptionDoc, value: string): void {
    if (!doc.choices.some((c) => c.value === value)) {
      host.log('error', `setOption: "${value}" is not one of ${doc.name}'s choices: ${doc.choices.map((c) => `'${c.value}'`).join(', ')}.`);
      return;
    }
    if (optionValue(doc) === value) return;
    host.options?.set(doc.id, value);
    emit('option', { name: doc.name, value });
    relayout();
    refresh();
    void call('onOption', { name: doc.name, value });
  }

  /** The theme's style a script names - by its id or its name - if it is one of the kind asked for; else said, in the log. */
  function effectStyle(kind: StyleKind, named: unknown, usage: string): UiStyle | undefined {
    const st = theme.styles.find((x) => x.id === named || x.name === named);
    if (!st) {
      const of = theme.styles.filter((x) => x.kind === kind).map((x) => `'${x.id}'`).join(', ');
      host.log('error', `${usage}: ${named === undefined ? 'the style must be named' : `there is no style ${JSON.stringify(named)}`} - the theme's ${kind} styles: ${of || 'none'}.`);
      return undefined;
    }
    if (st.kind !== kind) { host.log('error', `${usage}: "${st.name}" is a ${st.kind} style, not a ${kind} one.`); return undefined; }
    return st;
  }
  const zoneOf = (at: unknown): Zone | undefined => (table.zones as readonly Zone[]).find((z) => z === at);
  /** Where a zone (its top card, or its middle when empty), a card or a point is on the board. */
  function pointOf(at: unknown): { x: number; y: number } | undefined {
    if (at instanceof CardSprite) return { x: at.x, y: at.y };
    const zone = zoneOf(at);
    if (zone) {
      // Where the zone lays its top card - not where that card is now: in onEnter it may still be on its way.
      if (zone.size) { const at = zone.places(zone.size)[zone.size - 1]; return { x: at.x, y: at.y }; }
      const r = zone.bounds();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }
    const p = at as { x?: unknown; y?: unknown } | null;
    return p && typeof p.x === 'number' && typeof p.y === 'number' ? { x: p.x, y: p.y } : undefined;
  }

  // #region The script API: every name a script can use
  // Chips moved by hand are told to the scene's onChips - once its hooks exist.
  let toldChips: ((move: HandMove) => void) | undefined;
  const pointNamed = (name: string) => scene.points.find((p) => p.name === name);
  const pieceKit = chipsApi(board, { chips: host.chips, animations: host.animations }, (level, text) => host.log(level, text), () => random(),
    (move) => toldChips?.(move), pointNamed);
  /** The scene's points, as laid out now: points.bank2 is { x, y, scale }. */
  const pointsView: Record<string, { x: number; y: number; scale: number }> = {};
  for (const p of declared.points) {
    Object.defineProperty(pointsView, p.name, { get: () => { const at = pointNamed(p.name)!; return { x: at.x, y: at.y, scale: at.scale }; }, enumerable: true });
  }
  Object.freeze(pointsView);
  /** Which layout the table is in: its name, or '' for the scene's own. */
  const layoutView = Object.freeze({ get name() { return layout?.name ?? ''; } });
  const api: Record<string, unknown> = {
    ...pieceKit.api,
    game: undefined, // set below, once the game exists
    table, board, zones, state, seats,
    points: pointsView, layout: layoutView,
    SUITS, RANKS,
    decks,
    /** The deck a card is from. */
    deckOf: (c: CardLike) => deckById((dataOf(c) as Card & { deck?: string }).deck),
    /**
     * Makes a new card and sends it to a zone: a copy of a card (of its deck),
     * or { suit, rank } with opts.deck - the deck it is of, always named. It
     * flies from opts.from (a point), or appears just above the zone.
     * Resolves with the card once it has landed.
     */
    spawn: (face: Partial<Card> & { deck?: string } | CardSprite, to: Zone, options: Record<string, unknown> = {}) => {
      const src = face instanceof CardSprite ? face.card as Card & { deck?: string } : face;
      const named = options['deck'] as DeckHandle | string | undefined;
      const deck = named !== undefined ? (typeof named === 'string' ? deckById(named) : named) : deckById(src.deck);
      if (!to || !src.suit || !src.rank || !deck) {
        host.log('error', 'spawn(face, zone, { deck }): the face needs a suit and a rank, the zone must be one, and the deck must be named'
          + ' - in opts.deck, or by the card it copies.');
        return Promise.resolve(undefined);
      }
      const data = {
        suit: src.suit, rank: src.rank, faceUp: (options['faceUp'] as boolean | undefined) ?? !!src.faceUp,
        id: `${deck.id}/${src.suit}-${src.rank}#${++spawned}`, deck: deck.id,
        // What it counts as, as its deck says: a copy keeps its own; a face named afresh is looked up.
        value: (src as Partial<CardData>).value ?? deckValue(deck.id, src.rank),
        color: (src as Partial<CardData>).color ?? deckColor(deck.id, src.suit),
      } as Card;
      const from = (options['from'] as { x: number; y: number } | undefined) ?? (() => { const p = to.next(); return { x: p.x, y: p.y - 40 }; })();
      const sprite = table.make(data, from);
      const { deck: _d, from: _f, faceUp: _u, ...rest } = options;
      if (!dealing) emit('spawn', { card: data.id, to: to.id });
      return table.move([sprite], to, { spins: 0, arc: 10, duration: 260, ...rest, by: dealing ? 'deal' : 'api' }).then(() => sprite);
    },
    /**
     * Takes cards out of play - one, a list, or a zone's - fading them away.
     * Undo brings them back.
     */
    destroy: async (what: CardLike | readonly CardLike[] | Zone, options: { duration?: number } = {}) => {
      const cards = spritesOf(what);
      if (!cards.length) return;
      const duration = options.duration ?? 220;
      if (duration > 0) await board.tweens.to(cards, { alpha: 0, duration });
      for (const c of cards) {
        hiddenCards.delete(c);
        if (table.card(c.card.id) === c) table.remove(c);
      }
      if (!dealing) emit('destroy', { count: cards.length });
      // Only moves are recorded by themselves; this is a step of its own (or part of the group it is in).
      if (!dealing && !history.grouping) history.commit('destroy');
    },
    /** A shuffled copy, by the game's seeded random. */
    shuffle: <T>(items: readonly T[]) => shuffle(items, random),
    random: () => random(),
    ...cardHelpers,
    /**
     * Moves cards - one, a list, or everything in a zone - to a zone. They
     * fly and land; the promise resolves when they have. The zone's rules
     * are not asked: the script is the referee. `canMove` asks them.
     */
    move: (what: CardLike | readonly CardLike[] | Zone, to: Zone, options: Record<string, unknown> = {}) => {
      const cards = spritesOf(what);
      if (!cards.length || !to) return Promise.resolve();
      return table.move(cards, to, { spins: 0, arc: 10, duration: 240, ...options, by: dealing ? 'deal' : 'api' });
    },
    /** Turns a card over - or to the side asked for. */
    flip: async (c: CardLike, faceUp?: boolean) => {
      const sprite = spriteOf(c);
      if (!sprite) return;
      if (faceUp !== undefined && sprite.card.faceUp === faceUp) return;
      await flipCard(board, sprite, { lift: 10, ...(faceUp === undefined ? {} : { faceUp }) });
      refreshVisibility();
      if (!dealing) emit('flip', { card: sprite.card.id, faceUp: sprite.card.faceUp });
      // Inside an action or a computer's turn, part of that step; else a step of its own.
      if (!dealing && !history.grouping) history.commit('flip');
    },
    /** Whether a player could drop these cards on a zone: its `accepts` rule, asked. */
    canMove: (c: CardLike | readonly CardLike[], to: Zone, from?: Zone) => !!to && to.accepts(cardsOf(c), from),
    /** The first of these zones that would take these cards. */
    firstAccepting: (list: readonly (Zone | Zone[])[], c: CardLike | readonly CardLike[], from?: Zone) => {
      const cards = cardsOf(c);
      return flatten(list).find((z) => z !== from && z.accepts(cards, from));
    },
    /** The seat whose turn it is; undefined without seats. */
    whoseTurn,
    /** Passes the turn: to the next seat in order, or to the one given. The same as turns.pass. */
    nextTurn: (seat?: SeatHandle) => passTurn(seat),
    /** The turn order: who is next, the round, the phase, and every way to pass it. */
    turns: {
      get current() { return whoseTurn(); },
      /** Whose turn comes next, in the direction of play. */
      get next() { return order?.after(1); },
      /** 1, the seats' order; -1, reversed. */
      get direction() { return order?.direction ?? 1; },
      /** The round, from 1: one more each time the turn comes round to the first seat. */
      get round() { return order?.round ?? 0; },
      /** Turns taken, this one too. */
      get count() { return order?.count ?? 0; },
      /** The turn's phase; undefined without phases. */
      get phase() { return order?.phase; },
      get phases() { return order?.phases ?? []; },
      /** Whose turn comes `steps` turns on. */
      after: (steps = 1) => order?.after(steps),
      pass: (seat?: SeatHandle) => passTurn(seat),
      /** Passes the turn past the next `count` seats - an eight, a skip card. */
      skip: (count = 1) => passTurn({ skip: count }),
      /** The same seat's turn again: its onTurnEnd, then its onTurn. */
      again: () => passTurn(undefined, true),
      /** Turns the direction of play round. */
      reverse: () => { if (!order) return; order.reverse(); host.changed?.(); refresh(); },
      /** On to the turn's next phase - undefined at its last, which stays. */
      nextPhase: () => order?.nextPhase(),
      /** To a phase by name. */
      setPhase: (name: unknown) => {
        if (!order || typeof name !== 'string' || !order.setPhase(name)) {
          host.log('error', `turns.setPhase: ${JSON.stringify(name)} is not one of the turn's phases: ${order?.phases.join(', ') || 'none'} (World Settings › Turns).`);
          return false;
        }
        return true;
      },
    },
    say: (text: unknown) => host.say(String(text)),
    /** Records an event of the script's own - record('bonus', { points: 5 }) - for statistics over record:bonus. */
    record: (name: unknown, fields: unknown = {}) => {
      if (typeof name !== 'string' || !/^[A-Za-z_$][\w$]*$/.test(name)) { host.log('error', 'record(name, fields): the name must be a name: record(\'bonus\', { points: 5 }).'); return; }
      const own = fields && typeof fields === 'object' ? fields as Record<string, unknown> : {};
      const { type: _t, at: _a, name: _n, ...rest } = own;
      emit('record', { ...rest, name });
    },
    /** The game's statistics, this game's: stats.flips. */
    stats: statsView,
    /** The game's statistics over every game kept, this one too: allTime.wins. */
    allTime: allTimeView,
    /**
     * Resolves once every game kept before is read - allTime counts them from then on. The store is read as
     * the game starts; a setup that starts from a lifetime number (a bankroll) awaits this first.
     */
    allTimeLoaded: () => host.records?.store.ready ?? Promise.resolve(),
    /** The player's options, by name: options.draw. Read only - setOption changes one. */
    options: optionsView,
    /** Sets one of the player's options, as a choice on a page would: kept, and onOption told. */
    setOption: (name: unknown, value: unknown) => {
      const doc = optionDocs.find((o) => o.name === name);
      if (!doc) { host.log('error', `setOption: there is no option ${JSON.stringify(name)}. The game's: ${optionDocs.map((o) => o.name).join(', ') || 'none'}.`); return; }
      chooseOption(doc, String(value));
    },
    /**
     * An effect: a particle effect of the project's, named, let out at a zone, a card or a point. Not part of the game.
     * Resolves when its last particle has gone.
     */
    burst: (at: unknown, name: unknown) => {
      const doc = (host.particles ?? []).find((p) => p.name === name || p.id === name);
      const point = pointOf(at);
      if (!doc) {
        host.log('error', `burst(at, effect): there is no particle effect ${JSON.stringify(name)} - the game's: ${(host.particles ?? []).map((p) => `'${p.name}'`).join(', ') || 'none'} (the Particles tab).`);
        return Promise.resolve();
      }
      if (!point) { host.log('error', 'burst(at, effect): at must be a zone, a card or a point { x, y }.'); return Promise.resolve(); }
      return particlesOf(board).burst(doc, point.x, point.y);
    },
    /**
     * An effect: words rising off a zone, a card or a point { x, y } - a "+1" off the foundation - drawn in a
     * float style of the theme, named. Not part of the game: undo does not bring it back.
     */
    float: (text: unknown, at: unknown, styleName: unknown) => {
      const st = effectStyle('float', styleName, 'float(text, at, style)');
      const point = pointOf(at);
      if (!st) return;
      if (!point) { host.log('error', 'float(text, at, style): at must be a zone, a card or a point { x, y }.'); return; }
      toastsOf(board).float(String(text), point.x, point.y, {
        duration: st.effect.duration, rise: st.effect.rise, size: st.size, style: styleDeclarations(theme, st).box, announce: false,
      });
    },
    /** An effect: a banner over the table - "You win!" - in a banner style of the theme, named; it says where and for how long. */
    banner: (text: unknown, styleName: unknown) => {
      const st = effectStyle('banner', styleName, 'banner(text, style)');
      if (!st) return;
      toastsOf(board).show(String(text), {
        place: st.effect.place, duration: st.effect.duration, style: styleDeclarations(theme, st).box, announce: true,
      });
    },
    /** An effect: a zone or a card lit for a moment, in a glow style of the theme, named. Resolves when it has faded. */
    glow: (at: unknown, styleName: unknown) => {
      const st = effectStyle('glow', styleName, 'glow(at, style)');
      const target = at instanceof CardSprite ? at : zoneOf(at);
      if (!st) return Promise.resolve();
      if (!target) { host.log('error', 'glow(at, style): at must be a zone or a card.'); return Promise.resolve(); }
      return highlights(board).flash(target, { color: st.color, shape: st.effect.shape, spread: st.effect.spread }, st.effect.duration);
    },
    log: (...parts: unknown[]) => host.log('info', parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(' ')),
    wait: (ms: number) => host.wait(ms),
    /** Ends the game as lost now - the computer went out first - with what the player is told. Final: undo does not take it back. */
    lose: (message?: unknown) => declareLoss(message === undefined ? undefined : String(message)),
    /** Ends the game as won now, whatever `isWon` says. */
    win: (message?: string) => declareWin(message),
    /** Opens a page - by itself (mainMenu) or its name - over everything. */
    showPage: (page: unknown) => {
      const p = pageByName(page);
      if (!p) { host.log('error', `showPage: there is no page ${String((page as PageHandle)?.name ?? page)}.`); return; }
      if (mayGoTo(p.id, `showPage(${p.name})`)) showPage(p.id);
    },
    /** Closes a page; with none given, the one on top. */
    hidePage: (page?: unknown) => hidePage(page === undefined ? undefined : pageByName(page)?.id),
    /** Plays another scene, by its name. */
    goto: (name: string) => {
      const target = scenes.find((x) => x.name === name || x.id === name);
      if (!target) { host.log('error', `goto: there is no scene "${name}".`); return; }
      if (!mayGoTo(target.id, `goto('${target.name}')`)) return;
      hideAll();
      host.goto?.(target.id);
    },
    pages: [] as PageHandle[],
  };
  // #endregion

  /** Template values, worked out again soon - once, however many things changed. */
  let binds: Record<string, () => string> = {};
  let refreshing = false;
  const failedBinds = new Set<string>();
  const refresh = () => {
    if ((!hud && !pageHuds.size) || refreshing) return;
    refreshing = true;
    queueMicrotask(() => {
      refreshing = false;
      if (ended) return;
      // A number in state that changed in play - a score, the moves - is an event.
      const numbers = numbersNow();
      if (current && !quiet && !dealing) {
        for (const [key, to] of Object.entries(numbers)) {
          const from = lastNumbers[key];
          if (from !== undefined && from !== to) emit('state', { key, from, to, delta: Math.round((to - from) * 1e6) / 1e6 });
        }
      }
      lastNumbers = numbers;
      const values: Record<string, string> = {};
      for (const [key, fn] of Object.entries(binds)) {
        try {
          values[key.slice('widget:'.length)] = fn();
        } catch (error) {
          values[key.slice('widget:'.length)] = '?';
          // Said once, not every time it is shown.
          if (!failedBinds.has(key)) { failedBinds.add(key); report(`${objectNames.get(key.slice(0, key.lastIndexOf(':'))) ?? key} · template`, error); }
        }
      }
      // A stat's rise or fall floats its change - unless the table is being dealt or put back.
      const effects = !quiet && !dealing;
      hud?.render(values, effects);
      for (const layer of pageHuds.values()) layer.render(values, effects);
    });
  };

  // A template can read anything - state, a zone's size, a helper - and an async hook can change it long after
  // the event that started it. So, besides after every event, a quiet look four times a second; the screen is
  // only written to where its words have changed.
  const poll = hud || pageHuds.size ? setInterval(refresh, 250) : undefined;

  const objectNames = new Map<string, string>([
    ...sceneObjects(scene).map((o) => [`${o.kind}:${o.id}`, o.name] as const),
    ...pages.map((p) => [`page:${p.id}`, p.name] as const),
    ...pages.flatMap((p) => p.widgets.map((w) => [`widget:${w.id}`, `${p.name}.${w.name}`] as const)),
  ]);
  // The script's own async work - a move, a flip, a wait - is part of the action under way, even when a hook
  // starts it without returning it (onPress() { dealHand(); }): each step of such a chain awaits one of these,
  // so the action waits on the next as it is made, and the whole chain is one undo.
  for (const name of ['move', 'spawn', 'destroy', 'flip', 'wait'] as const) {
    const fn = api[name] as (...args: unknown[]) => unknown;
    api[name] = (...args: unknown[]) => track(fn(...args));
  }

  let hooks: Partial<Record<HookName, RuleFn>> = {};
  let stepScripts: Record<string, RuleFn> = {};
  let objectHooks: Record<string, Partial<Record<string, RuleFn>>> = {};
  try {
    const ran = compiled.scene.run(api, things, selves, (key, error) => report(`${objectNames.get(key) ?? key} · script`, error));
    hooks = ran.hooks;
    defined = ran.rules;
    objectHooks = ran.objects;
    binds = ran.binds;
    stepScripts = ran.steps ?? {};
  } catch (error) {
    report('Scene script', error);
  }

  // #region Actions: what a player does is one undo step
  /**
   * The player's action under way: the hooks' work it is waiting on. A tap,
   * a drop, a press is one undo step - everything its hooks do, awaits and
   * all, and every hook those set off, the turn passed included - closed
   * when the last of it settles. While one is under way the table takes no
   * more input, undo waits, and a computer's turn waits to begin.
   */
  let acting: Set<Promise<unknown>> | null = null;
  let afterActing: (() => void)[] = [];
  /** Resolves once no action is under way. */
  const whenIdle = () => (acting ? new Promise<void>((resolve) => afterActing.push(resolve)) : Promise.resolve());

  /** Work the script started: part of the action under way, if there is one. */
  function track<T>(work: T): T {
    if (acting && work instanceof Promise) acting.add(work.catch(() => undefined));
    return work;
  }

  function action(label: string, run: () => void): void {
    // Inside an action already (a hook a move set off): part of it.
    if (acting) { run(); return; }
    const waiting = new Set<Promise<unknown>>();
    acting = waiting;
    // Joining: the drop or tap that started it is the step's first move.
    history.begin(label, { join: true });
    undoButtons();
    try {
      run();
    } catch (error) {
      report(label, error);
    }
    void (async () => {
      try {
        // Over when the script's work has gone quiet: nothing it started is still running, and - a macrotask
        // later, once every microtask has run - nothing new has been started. A chain that awaits something of
        // its own first (await refill(), which returns at once) has reached its next move by then.
        for (;;) {
          while (waiting.size) {
            const now = [...waiting];
            waiting.clear();
            await Promise.allSettled(now);
          }
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
          if (!waiting.size) break;
        }
      } finally {
        if (acting === waiting) acting = null;
        if (!ended) history.end();
        const next = afterActing;
        afterActing = [];
        for (const go of next) go();
        undoButtons();
        host.changed?.();
        refresh();
      }
    })();
  }
  // #endregion

  /** Runs a hook, reporting what it throws (or rejects with) against `where`. */
  const invoke = (hook: RuleFn | undefined, where: string, args: unknown[]): unknown => {
    if (!hook) return undefined;
    try {
      const out = hook(...args);
      // The screen shows what a hook changed - now, and again when an async one is done.
      refresh();
      if (out instanceof Promise) {
        const settled = out.catch((error) => { report(where, error); }).finally(refresh);
        // Part of the player's action under way, if there is one: it is not over till this is.
        acting?.add(settled);
        return settled;
      }
      return out;
    } catch (error) {
      report(where, error);
      refresh();
      return undefined;
    }
  };

  function pressWidget(id: string): void {
    const found = widgetDocs.get(id);
    if (!found) return;
    // A page's widgets work whenever the page is open - a menu before the deal, Play Again after the win.
    // The HUD's are part of the game: not while it is dealing, won, a computer's turn, or a page is open.
    if (!found.page) {
      // Pressed while the last action is still settling (the cards just turned still flying): pressed once it has.
      if (acting) { void whenIdle().then(() => pressWidget(id)); return; }
      if (dealing || history.busy || (won || lost) || open.length || stepping) return;
      if (seats.length && (thinking || whoseTurn()?.ai)) return;
      if (coach?.mayPress && !coach.mayPress(found.doc.name)) return;
      coach?.pressed?.(found.doc.name);
    }
    const handle = (found.page ? pageHuds.get(found.page.id) : hud)?.handles.get(id) as WidgetHandle | undefined;
    if (!handle || !handle.enabled) return;
    const what = found.doc.action;
    emit('press', { button: found.doc.name });
    // Undo and redo are not actions of their own - they go back along the steps - so they come after the press's.
    if (what === 'undo' || what === 'redo') {
      action(`press ${found.doc.name}`, () => {
        if (callObject(`widget:${id}`, 'onPress') !== true) call('onPress', handle);
      });
      void whenIdle().then(() => (what === 'undo' ? game.undo() : game.redo()));
      return;
    }
    action(`press ${found.doc.name}`, () => {
      if (callObject(`widget:${id}`, 'onPress') !== true) {
        call('onPress', handle);
        act(what, found.page);
      }
    });
  }
  /** The scene script's hook. */
  const call = (name: HookName, ...args: unknown[]): unknown => invoke(hooks[name], name, args);
  toldChips = (move) => { void call('onChips', move); };
  /** An object's own hook. */
  const callObject = (key: string, name: string, ...args: unknown[]): unknown =>
    invoke(objectHooks[key]?.[name], `${objectNames.get(key) ?? key} · ${name}`, args);
  const hasObjectHook = (key: string, name: string) => !!objectHooks[key]?.[name];

  function declareWin(message?: string): void {
    if (won || ended) return;
    won = true;
    turnToken++;
    if (current) {
      wonAfter = Math.round(performance.now() - dealtAt);
      current.won = true;
      current.result = 'won';
      const moves = current.events.filter((e) => e.type === 'move' && e['by'] !== 'api').length;
      emit('won', { duration: wonAfter, moves });
      save();
    }
    const text = message ?? 'You win!';
    void host.wait(500).then(async () => {
      if (!won || ended) return;
      // Once onWin is done - awaits and all: a script that awaits its confetti has it seen before the page.
      await call('onWin');
      if (!won || ended) return;
      // The scene's won page, if it has one; else the host's banner.
      const page = pages.find((p) => p.id === scene.wonPage);
      if (page) showPage(page.id);
      else host.won?.(text);
    });
  }

  function declareLoss(message?: string): void {
    if (won || lost || ended) return;
    lost = true;
    turnToken++;
    if (current) {
      const after = Math.round(performance.now() - dealtAt);
      wonAfter = after;
      current.result = 'lost';
      emit('lost', { duration: after, moves: current.events.filter((e) => e.type === 'move' && e['by'] !== 'api').length });
      save();
    }
    void host.wait(500).then(async () => {
      if (ended) return;
      await call('onLose');
      if (!ended) (host.lost ?? host.won)?.(message ?? 'You lost.');
    });
  }

  // #region Turns
  /** A turn ends: the seat's onTurnEnd, then the scene's - now, as part of whatever ended it. */
  order?.on('end', ({ seat }) => {
    if (dealing) return;
    emit('turnEnd', { seat: seat.id, ai: !!seat.ai });
    ending = true;
    try {
      const key = `seat:${seat.id}`;
      const own = callObject(key, 'onTurnEnd');
      const done = own instanceof Promise
        ? own.then((stop) => (stop === true ? undefined : call('onTurnEnd', seat)))
        : own === true ? undefined : call('onTurnEnd', seat);
      if (done instanceof Promise) turnEnds.push(done);
    } finally {
      ending = false;
    }
  });
  order?.on('phase', ({ seat, phase }) => {
    emit('phase', { seat: seat.id, phase });
    const own = callObject(`seat:${seat.id}`, 'onPhase', phase);
    const after = () => { call('onPhase', phase, seat); host.changed?.(); refresh(); };
    if (own instanceof Promise) void own.then((stop) => { if (stop !== true) after(); });
    else if (own !== true) after();
  });

  /** Passes the turn (or gives the same seat another, `again`). False when it could not. */
  function passTurn(to?: PassTo<SeatHandle>, again = false): boolean {
    if (!order || (won || lost)) return false;
    if (ending) {
      host.log('error', 'The turn is already passing: onTurnEnd may not pass it again. Pass it once, where the turn is over.');
      return false;
    }
    const change = again ? order.again() : order.pass(to);
    if (!change) {
      host.log('error', `nextTurn: ${to && typeof to === 'object' && 'skip' in to ? 'skip must be a whole number, 0 or more' : 'that is not one of the seats'}.`);
      return false;
    }
    if (!change.to.ai) lastHuman = change.to;
    refreshVisibility();
    host.changed?.();
    refresh();
    // Passed during the deal: the turn begins when the deal is done.
    if (!dealing) void beginTurn(++turnToken, change.round);
    return true;
  }

  /**
   * A turn starts - once the last one's onTurnEnd is done: `onRound(round)` if
   * it begins one, `onTurn(seat)`, then - for an AI seat - `aiTurn(seat)`, as
   * one undo step.
   */
  async function beginTurn(token: number, round?: number): Promise<void> {
    // After whatever passed the turn has finished.
    await Promise.resolve();
    if (turnEnds.length) {
      const waiting = turnEnds;
      turnEnds = [];
      await Promise.all(waiting);
    }
    if (token !== turnToken || ended || !order) return;
    const seat = order.current;
    const key = `seat:${seat.id}`;
    if (round !== undefined) {
      emit('round', { round });
      await call('onRound', round);
      if (token !== turnToken || ended) return;
    }
    emit('turn', { seat: seat.id, ai: !!seat.ai, round: order.round, count: order.count });
    if ((await callObject(key, 'onTurn')) !== true) await call('onTurn', seat);
    if (!seat.ai) return;
    // A computer seat plays by its own aiTurn - and only by that.
    if (!hasObjectHook(key, 'aiTurn')) {
      host.log('error', `${seat.title} is played by the computer, but the seat "${seat.id}" has no aiTurn: it cannot play. Give it one (Details › Script).`);
      return;
    }
    // In a tutorial, not till its step says the computers may play.
    if (coach?.computers) {
      await coach.computers();
      if (token !== turnToken || ended) return;
    }
    await host.wait(450);
    // Not till the player's action has quite finished: the computer's turn is a step of its own.
    await whenIdle();
    if (token !== turnToken || ended || (won || lost)) return;
    thinking = true;
    host.changed?.();
    undoButtons();
    try {
      await history.group(async () => {
        await callObject(key, 'aiTurn');
        // Its turn's end - onTurnEnd, when aiTurn passed it - is part of the same undo step.
        const waiting = turnEnds;
        turnEnds = [];
        await Promise.all(waiting);
      }, `${seat.id}'s turn`);
    } finally {
      thinking = false;
      host.changed?.();
      undoButtons();
    }
  }
  // #endregion

  history = createHistory<Record<string, unknown>>(table, {
    game: {
      save: () => JSON.parse(JSON.stringify({ state, turns: order?.save() ?? null, lives: lives.map((l) => l.save()) })) as Record<string, unknown>,
      load: (saved) => {
        for (const key of Object.keys(state)) delete state[key];
        Object.assign(state, saved['state']);
        if (order && saved['turns']) order.load(saved['turns'] as TurnsSave);
        const looks = (saved['lives'] ?? []) as Record<string, unknown>[];
        lives.forEach((l, i) => { if (looks[i]) l.load(looks[i]); });
      },
    },
  });
  /** Undo and Redo buttons are disabled when there is nothing to undo or redo - or an action is under way. */
  const undoButtons = () => {
    for (const [id, { doc, page }] of widgetDocs) {
      if (doc.action !== 'undo' && doc.action !== 'redo') continue;
      const can = !acting && !thinking && (doc.action === 'undo' ? history.canUndo : history.canRedo);
      (page ? pageHuds.get(page.id) : hud)?.setAvailable(id, can);
    }
  };
  const offHistory = history.on('change', () => { host.changed?.(); undoButtons(); refresh(); });
  undoButtons();

  const offTap = table.on('tap', ({ card, zone, pointer }) => {
    if (dealing || history.busy || (won || lost) || stepping) return;
    if (seats.length && (thinking || whoseTurn()?.ai)) return;
    // A button, then a scripted label, are on top of the felt; a card or a zone's place is under them.
    const button = card ? undefined : buttons.find((b) => b.hit(pointer.x, pointer.y));
    if (button && coach?.mayPress && !coach.mayPress(button.doc.name)) return;
    if (!button && coach?.mayTap && !coach.mayTap(card ? dataOf(card) as Card : undefined, zone)) return;
    if (button) {
      coach?.pressed?.(button.doc.name);
      button.flash();
      emit('press', { button: button.doc.name });
      action(`press ${button.doc.name}`, () => {
        if (callObject(`button:${button.doc.id}`, 'onPress') !== true) call('onPress', button.handle);
      });
      return;
    }
    const label = card ? undefined : labelAt(pointer.x, pointer.y);
    if (label) {
      action('tap a label', () => { callObject(`label:${label.doc.id}`, 'onTap'); });
      return;
    }
    const data = card ? dataOf(card) : undefined;
    const doc = zone && docOf.get(zone);
    emit('tap', { card: card?.card.id ?? '', zone: zone?.id ?? '' });
    action('tap', () => {
      if (doc && callObject(`zone:${doc.id}`, 'onTap', data, zone) === true) return;
      call('onTap', data, zone);
    });
  });
  const offMove = table.on('move', (move: TableMove) => {
    refreshVisibility();
    refresh();
    if (move.by !== 'sync' && move.by !== 'deal' && !dealing) {
      emit('move', { count: move.cards.length, cards: idsOf(move.cards), from: move.from?.id ?? '', to: move.to?.id ?? '', by: move.by });
    }
    if (move.by !== 'sync' && move.by !== 'deal') {
      const hooksOf = () => {
        const info = { cards: move.cards.map(dataOf), from: move.from, to: move.to, by: move.by };
        const from = move.from && docOf.get(move.from);
        const to = move.to && docOf.get(move.to);
        if (from) callObject(`zone:${from.id}`, 'onLeave', info);
        if (to) callObject(`zone:${to.id}`, 'onEnter', info);
        call('onMove', info);
        // A deck whose home has just run out.
        if (move.from?.empty) for (const deck of decks) if (deck.home === move.from) callObject(`deck:${deck.id}`, 'onEmpty', move.from);
      };
      // A drop (or a flick, or a tap-move) is the player's own: an action, the move its first step. The
      // script's moves are part of whatever is under way - an action, a computer's turn.
      if (move.by === 'drag' || move.by === 'flick' || move.by === 'tap') action(`move by ${move.by}`, hooksOf);
      else hooksOf();
    }
    if (dealing || !hooks.isWon) return;
    const now = !!call('isWon');
    if (now && move.by !== 'sync') declareWin();
    else if (!now) won = false;
  });
  const offTake = table.on('take', ({ cards, from }) => {
    emit('pickup', { count: cards.length, cards: idsOf(cards), from: from?.id ?? '' });
  });
  const offRefuse = table.on('refuse', ({ cards, from, to }) => {
    emit('refuse', { count: cards.length, from: from?.id ?? '', to: to?.id ?? '' });
  });
  // A card flicked at the one place that takes it flies there; flicked at none, it comes back (no card lies loose).
  // While cards are held, every zone that would take them is lit: where they may go is seen before they go.
  table.draggable({ flick: { loose: false }, targets: 'target' });

  /** A tutorial's deal: the cards it names put in their places, at once - each swapped with the card there. */
  function arrangeTable(wanted: NonNullable<DealOptions['arrange']>): void {
    const layout: Layout = {};
    for (const zone of table.zones as readonly Zone[]) {
      layout[zone.id] = zone.list.map((c) => ({ id: c.card.id, suit: c.card.suit, rank: c.card.rank, faceUp: c.card.faceUp }));
    }
    const made = arrange(layout, wanted);
    for (const p of made.problems) host.log('error', `Tutorial deal: ${p}`);
    void table.sync(Object.fromEntries(Object.entries(made.layout).map(([id, cards]) => [id, cards.map((c) => c.id)])), { instant: true });
    for (const [id, cards] of Object.entries(made.layout)) {
      const forced = table.zone(id)?.faceUp;
      for (const c of cards) {
        const sprite = table.card(c.id);
        const up = forced ?? c.faceUp;
        if (sprite && sprite.card.faceUp !== up) sprite.setFaceUp(up);
      }
    }
    refreshVisibility();
  }

  /** After undo or redo: an AI's turn is never stopped in, so keep going till a person's. */
  async function travel(kind: 'undo' | 'redo', step: () => Promise<boolean>, more: () => boolean): Promise<boolean> {
    if (thinking || lost) return false;
    // An action under way finishes first: undo takes back the whole of it.
    await whenIdle();
    turnToken++;
    const loud = hush();
    let ok: boolean;
    let steps = 0;
    try {
      ok = await step();
      if (ok) steps++;
      while (ok && seats.length && whoseTurn()?.ai && more()) { ok = await step(); if (ok) steps++; }
    } finally {
      if (steps) emit(kind, { steps });
      refresh();
      queueMicrotask(loud);
    }
    if (seats.length && whoseTurn()?.ai) void beginTurn(++turnToken);
    if (whoseTurn() && !whoseTurn()?.ai) lastHuman = whoseTurn();
    refreshVisibility();
    host.changed?.();
    return ok;
  }

  const game: Game = {
    table, history, zones, state, seats,
    get seed() { return seed; },
    get won() { return won; },
    get lost() { return lost; },
    get turn() { return whoseTurn(); },
    order,
    get thinking() { return thinking; },
    get openPages() { return [...open]; },
    get record() { return current; },
    get chips() { return pieceKit.api.chips; },
    get elapsed() { return current ? wonAfter ?? Math.round(performance.now() - dealtAt) : undefined; },
    showPage,
    coach(rules) { coach = rules; },
    idle: () => whenIdle(),
    async runStep(id) {
      const fn = stepScripts[id];
      if (!fn) return false;
      await whenIdle();
      stepping = true;
      try {
        await history.group(async () => { await fn(); }, 'tutorial');
      } catch (error) {
        report('Tutorial step · script', error);
      } finally {
        stepping = false;
        host.changed?.();
        refresh();
      }
      return true;
    },
    async newGame(next = Math.floor(Math.random() * 1e6), deal: DealOptions = {}) {
      hideAll();
      finishRecord();
      current = undefined;
      lost = false;
      wonAfter = undefined;
      seed = next;
      random = seeded(seed);
      won = false;
      turnToken++;
      turnEnds = [];
      order?.reset();
      lastHuman = whoseTurn()?.ai ? undefined : whoseTurn();
      const loud = hush();
      await table.run(async () => {
        table.clear();
        pieceKit.reset();
        hiddenCards.clear();
        for (const key of Object.keys(state)) delete state[key];
        for (const live of lives) live.reset();
        history.begin('deal');
        dealing = true;
        try {
          // Each deck's home zone gets it, shuffled - decks that share one, shuffled together (a two-colour shoe).
          const homes = new Map<Zone, Card[]>();
          for (const deck of decks) if (deck.home) homes.set(deck.home, [...(homes.get(deck.home) ?? []), ...deck.cards()]);
          for (const [home, cards] of homes) home.put(shuffle(cards, random));
          refreshVisibility();
          // The deal is seen: not run while the cards' art is still being painted (a first load, a deck not drawn
          // before), which deals them invisibly and shows them already dealt.
          if (!(await cardsRevealed(board, table.cards, ART_WAIT))) {
            host.log('error', `The cards' art took over ${ART_WAIT / 1000} seconds to draw: dealt without waiting longer.`);
          }
          if (ended) return;
          // A new record: the game begins as its deal does.
          dealtAt = performance.now();
          if (host.records) {
            current = { id: `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, project: host.records.project, scene: scene.name,
              seed, started: Date.now(), ended: null, won: false, events: [] };
            emit('game', { scene: scene.name, seed });
          }
          await call('setup');
          if (deal.arrange?.length && !ended) arrangeTable(deal.arrange);
        } finally {
          dealing = false;
          refreshVisibility();
          history.reset();
          host.changed?.();
          lastNumbers = numbersNow();
          refresh();
          queueMicrotask(loud);
        }
      });
      // The declared first turn begins once the deal is done.
      if (whoseTurn() && !(won || lost)) void beginTurn(++turnToken);
    },
    undo: () => travel('undo', () => history.undo(), () => history.canUndo),
    redo: () => travel('redo', () => history.redo(), () => history.canRedo),
    destroy() {
      finishRecord();
      ended = true;
      watchScreen?.disconnect();
      cancelAnimationFrame(resizing);
      offTap();
      offMove();
      offTake();
      offRefuse();
      offRecords?.();
      offHistory();
      history.destroy();
      table.destroy();
      pieceKit.destroy();
      paints.destroy();
      clearInterval(poll);
      hud?.destroy();
      for (const layer of pageHuds.values()) layer.destroy();
    },
  };
  api['game'] = game;
  (api['pages'] as PageHandle[]).push(...pageHandles.values());
  return { ok: true, game };
}

/** The editor's still picture of a scene: its layout, with a few sample cards in each zone. */
export function previewScene(board: Board, scene: SceneDoc, loaded?: () => void): () => void {
  const sample = sceneCards(scene) as Card[];
  const table = createTable(board, { cards: sample, styleOf: deckStyles(scene.decks) });
  const paints = paintScene(board, scene, { loaded });
  const zones = buildZones(table, scene);
  let n = 0;
  for (const doc of scene.zones) {
    const list = flatZones({ [doc.id]: zones[doc.id] });
    for (const zone of list) {
      const fanned = doc.kind === 'hand' || doc.fan !== 'none';
      const count = doc.kind === 'hand' ? 5 : fanned ? 3 : 1;
      if (!sample.length) continue; // no decks: nothing to show
      const cards = Array.from({ length: count }, () => {
        // The deck that starts here shows its own cards; elsewhere, a mix.
        const own = scene.decks.find((d) => d.startsIn === doc.id);
        const pool = own ? sample.filter((c) => (c as Card & { deck?: string }).deck === own.id) : sample;
        const card = { ...pool[(n++ * 7) % pool.length] };
        card.id = `${card.id}-preview-${n}`;
        // Shown the way the zone turns them; "as it is" shows a face, so the look is visible.
        card.faceUp = doc.facing !== 'down';
        if (fanned && doc.facing === 'keep') card.faceUp = true;
        return card;
      });
      const sprites = zone.put(cards);
      // A hidden zone, as everyone but its owner sees it.
      if (doc.hidden) for (const sprite of sprites) sprite.setDisplayFace(false);
    }
  }
  return () => {
    table.destroy();
    paints.destroy();
  };
}
