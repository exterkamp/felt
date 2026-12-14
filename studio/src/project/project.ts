// A studio project: a whole card game as data.
//
// Everything the studio makes is in here - the boards, the zones on them,
// the paint on the felt, and the rules as script source - and nothing else
// is needed to play it. It is plain JSON on purpose: it is what is kept in
// the browser, what a project file holds, and what a standalone game ships
// with. The runtime (studio/runtime) turns a scene of it into a Table.

import { type DeckCard, type ExtraDoc, type FaceDoc, type RankDoc, type SuitDoc, deckCards, readDeckContents } from './deck.js';
import { type TutorialDoc, readTutorial } from './tutorial.js';
import type { ObjectKind } from './hooks.js';
import { DEFAULT_STYLE, type UiTheme, feltTheme, readTheme } from './ui-theme.js';
import { type ChipsDoc, chipProblems, newChips, readChips } from './chips.js';
import { type ClipDoc, animationProblems, readAnimations } from './animations.js';
import { type ParticleDoc, particleProblems, readParticle } from './particles.js';
import { type StatDoc, readStat, statProblems } from './stats.js';
import { type LayoutDoc, type PointDoc, layoutProblems, readLayout, readPoint } from './layouts.js';

/** Bumped when a saved project needs migrating to be read. */
/**
 * The project file's format. 2: a zone's empty accepts rule takes nothing a
 * player drops (it took anything in 1, which a format-1 file still means:
 * read, its empty rules are written as `true`).
 */
export const PROJECT_FORMAT = 2;

export type FanDirection = 'none' | 'up' | 'down' | 'left' | 'right';
export type DragMode = 'top' | 'run' | 'any' | 'none';
/** Which side a card lands on in a zone: turned up, turned down, or left as it is. */
export type Facing = 'up' | 'down' | 'keep';

export interface ZoneDoc {
  /** The name scripts call it by. An identifier: `stock`, `column`. */
  id: string;
  kind: 'pile' | 'hand';
  /** Where the first card's centre sits, in board units. */
  x: number;
  y: number;
  /**
   * How many of it there are: 7 makes `column` a list of seven piles, laid
   * `gapX`, `gapY` apart, that share one set of rules.
   */
  repeat: number;
  gapX: number;
  gapY: number;
  facing: Facing;
  drag: DragMode;
  fan: FanDirection;
  /** Between fanned cards: units in a pile, degrees in a hand. */
  step: number;
  /** The most room the fan may take beyond the first card (units, or degrees in a hand); 0 for no limit. */
  maxSpread: number;
  /** Piles: fan only the last this many cards, the rest squared under them (a draw-three waste); 0 fans all. */
  fanLast: number;
  /** Piles: a gap only before every this-many cards - books of four, tricks - the rest squared; 0 or 1, every card. */
  fanEvery: number;
  /** How big its cards are drawn, of the deck's size: a player's own hand larger, nearer them. 1 as the deck. */
  scale: number;
  /** Whether it moves when the scene is mirrored (World Settings › Table › Mirrored): false keeps it where it is - Klondike's columns. */
  mirrors: boolean;
  /** Hands only: the radius of the arc, and which way it is turned, in degrees (0 = upright). */
  radius: number;
  rotation: number;
  /** The seat whose zone it is (a seat's name), or empty: everyone's. */
  owner: string;
  /** Only its owner sees the faces of its cards; everyone else sees backs. */
  hidden: boolean;
  /** Draw the empty slot's outline on the felt. */
  outline: boolean;
  /** Painted on the felt over the zone; empty for none. */
  label: string;
  /**
   * The rules, as script: the body of a function, or a single expression.
   * They are asked when a *player* drops or picks up cards; the script's own
   * `move()` is not checked (`canMove()` asks). An empty accepts takes
   * nothing a player lets go on it - `true` for anything; an empty canTake
   * lets anything (its `drag` allows) be picked up.
   *
   *   accepts(cards, zone, from, index, top) - may these cards land here?
   *   canTake(cards, zone, index)            - may these be picked up?
   */
  accepts: string;
  canTake: string;
  /** Its own script: `onTap`, `onEnter`, `onLeave` (see hooks.ts). */
  script: string;
}

export type MarkKind = 'text' | 'shape' | 'image';
export type MarkFont = 'display' | 'body' | 'hand' | 'index';
export type ShapeKind = 'rect' | 'ellipse' | 'line';

/**
 * A label: something painted on the felt - words, a shape, or a picture.
 * (Called a label for history: it was only ever words at first.) Labels
 * lie under the cards, in their list's order: the first is at the bottom.
 */
export interface LabelDoc {
  id: string;
  /** The name scripts change it by (`score.text = ...`), or empty: it never changes. */
  name: string;
  kind: MarkKind;
  /** Its centre, in board units, and its turn, in degrees. */
  x: number;
  y: number;
  angle: number;
  /** 0-1. */
  opacity: number;
  /** The paint: a felt ink's colour, or any CSS colour. An image keeps its own colours. */
  color: string;
  // --- text ---
  text: string;
  size: number;
  font: MarkFont;
  bold: boolean;
  /** Extra room between letters, in ems. */
  spacing: number;
  /** Bends the words round a circle of this radius: + over its top, - round its bottom; 0 straight. */
  arc: number;
  // --- shape and image ---
  shape: ShapeKind;
  width: number;
  height: number;
  /** A box's rounded corners. */
  radius: number;
  /** The outline's width; 0 fills the shape. */
  stroke: number;
  dashed: boolean;
  /** An image: a data: URL, kept in the project. */
  src: string;
  /** Its own script: `onTap`. */
  script: string;
}

/** The fonts a label can be lettered in. */
export const MARK_FONTS: Record<MarkFont, { title: string; css: string }> = {
  display: { title: 'Display (Cinzel)', css: '"Cinzel", Georgia, serif' },
  body: { title: 'Body (Jost)', css: '"Jost", "Helvetica Neue", Arial, sans-serif' },
  hand: { title: 'Hand (Schoolbell)', css: '"Schoolbell", "Comic Sans MS", cursive' },
  index: { title: 'Index (Archivo)', css: '"Archivo", Helvetica, Arial, sans-serif' },
};

/** Paints that read on felt: the engine's own inks. */
export const FELT_INK_SWATCHES: Record<string, string> = {
  white: '#f3efe2', cream: '#e9dcb4', yellow: '#f2c230', gold: '#d4a93c', red: '#d2302c', black: '#141414', blue: '#2a63b8',
  green: '#2f8f4e',
};

export function newLabel(kind: MarkKind, x: number, y: number): LabelDoc {
  return {
    id: newId('l'), name: '', kind, x, y, angle: 0, opacity: 1, color: kind === 'text' ? '#7fae86' : '#cfead0',
    text: kind === 'text' ? 'Label' : '', size: 14, font: 'display', bold: false, spacing: 0, arc: 0,
    shape: 'rect', width: kind === 'image' ? 120 : 140, height: kind === 'image' ? 120 : 90, radius: 10, stroke: 2, dashed: false,
    src: '', script: '',
  };
}

// --- the screen: a HUD over the game -------------------------------------------

/** Where on the screen a widget sits: a corner, an edge's middle, or the centre. Widgets in one flow in order. */
export type Dock = 'top-left' | 'top' | 'top-right' | 'left' | 'center' | 'right' | 'bottom-left' | 'bottom' | 'bottom-right';
export const DOCKS: Dock[] = ['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right'];
export type WidgetKind = 'text' | 'stat' | 'button' | 'choice' | 'statboard';

/** The theme style kind a widget kind is drawn in: a choice's segments are buttons. */
export const styleKindOf = (kind: WidgetKind): 'text' | 'stat' | 'button' => (kind === 'choice' ? 'button' : kind === 'statboard' ? 'text' : kind);

/**
 * A setting the player chooses - draw one or three, stock on the left or the
 * right - kept between games on their device. Scripts read it as
 * `options.draw`; a choice widget on a page sets it.
 */
export interface OptionDoc {
  id: string;
  /** What scripts call it: options.draw. An identifier, unique. */
  name: string;
  /** What the player reads: "Draw". */
  title: string;
  /** What it may be: values scripts compare, and what the player reads for each. Two at least. */
  choices: { value: string; title: string }[];
  /** What it is until the player chooses. One of the values. */
  initial: string;
}

export function newOption(name: string): OptionDoc {
  return { id: newId('o'), name, title: name[0].toUpperCase() + name.slice(1), choices: [{ value: 'a', title: 'A' }, { value: 'b', title: 'B' }], initial: 'a' };
}

/**
 * Something on the screen over the game - not on the felt: a title, a
 * score, a menu button. Its words are templates: `Moves {state.moves}`
 * shows the moves, kept up to date as the game goes.
 */
export interface WidgetDoc {
  id: string;
  /** The name scripts call it by. */
  name: string;
  kind: WidgetKind;
  dock: Dock;
  /** Its words: a text's, a button's, a stat's caption. A template: {expressions} in braces. */
  text: string;
  /** A stat's number, big under its caption. A template too. */
  value: string;
  /** The theme style it is drawn in, by id: one of its kind's. */
  style: string;
  /** Its own colour over the style's - a button's fill, a stat's number, a text's words; '' for the style's. */
  accent: string;
  /** A choice: the option it shows and sets, by id. */
  option: string;
  /** A statistics table: the statistics it shows, by id, in order - and which: this game's, every game's, or both. */
  stats: string[];
  columns: 'game' | 'all' | 'both';
  /** A stat: the float style its change floats off it in when its number goes up ("+1"), and down; '' for none. */
  onRise: string;
  onFall: string;
  /**
   * What pressing it does, with no script: '' nothing; 'close' its page;
   * 'undo' or 'redo' the last action (unavailable, the button is disabled);
   * `show:<page id>`; `scene:<scene id>` - play that scene, dealt afresh
   * (the scene in play included: that is a new game); `tutorial:<tutorial id>`
   * - run one of a scene's tutorials, in that scene. After its onPress,
   * unless that returned true.
   */
  action: string;
  /** Its own script: `onPress`. */
  script: string;
  /**
   * Not shown when the game starts - a button for later, an answer to a question not yet asked. A script
   * shows it (`hit.visible = true`). The editor shows it all the same, faded.
   */
  hidden?: boolean;
}

/**
 * A way a script may go: from the scene or page that has it, to a page
 * (`showPage(rules)`) or a scene (`goto('Bonus')`). Scripts can go only
 * where these lead, so the flow graph shows every way a player can move.
 */
export interface ScriptLink {
  id: string;
  /** A page's id or a scene's. */
  to: string;
}

/**
 * A page of the game's screens: a main menu, the rules, a pause menu, a
 * game-over screen. Project-wide - any scene can show one - laid out with
 * widgets in docks like the HUD, and shown over everything: while one is
 * open, the table cannot be touched.
 */
export interface PageDoc {
  id: string;
  /** The name scripts call it by: `showPage(mainMenu)`. */
  name: string;
  /** Dim: the table shows through, darkened. Solid: a colour over it all. Clear: just the widgets. */
  backdrop: 'dim' | 'solid' | 'clear';
  color: string;
  widgets: WidgetDoc[];
  /** Where its scripts may go: showPage / goto. */
  links: ScriptLink[];
  /** Its own script: `onShow`, `onHide`. */
  script: string;
}

export function newPage(project: ProjectDoc, name = 'page'): PageDoc {
  let n = 1;
  const taken = (x: string) => project.pages.some((p) => p.name === x) || project.scenes.some((s) => sceneNames(s).some((t) => t.name === x));
  let fresh = name;
  while (taken(fresh) || RESERVED_NAMES.has(fresh)) fresh = `${name}${++n}`;
  return { id: newId('g'), name: fresh, backdrop: 'dim', color: '#0d1f17', widgets: [], links: [], script: '' };
}

/** A page's widget, as a page wants one: in the middle, a menu's column. */
export function newPageWidget(page: PageDoc, kind: WidgetKind): WidgetDoc {
  const base = { text: 'Title', stat: 'Score', button: 'Play', choice: 'Choose', statboard: 'Statistics' }[kind];
  let name = { text: 'title', stat: 'score', button: 'button', choice: 'choice', statboard: 'statistics' }[kind];
  for (let n = 2; page.widgets.some((w) => w.name === name); n++) name = `${name.replace(/\d+$/, '')}${n}`;
  return {
    id: newId('w'), name, kind, dock: 'center', text: base, value: kind === 'stat' ? '{state.score ?? 0}' : '',
    style: DEFAULT_STYLE[styleKindOf(kind)], accent: '', option: '', stats: [], columns: 'both', onRise: '', onFall: '', action: '', script: '',
  };
}

/** A template's parts: words, and {expressions} to show the value of. */
export function templateParts(template: string): { text?: string; expr?: string }[] {
  const out: { text?: string; expr?: string }[] = [];
  let at = 0;
  for (const m of template.matchAll(/\{([^{}]+)\}/g)) {
    if (m.index! > at) out.push({ text: template.slice(at, m.index) });
    out.push({ expr: m[1].trim() });
    at = m.index! + m[0].length;
  }
  if (at < template.length) out.push({ text: template.slice(at) });
  return out;
}

/** Something to press on the felt: the script's `onPress(button)` hears it. */
export interface ButtonDoc {
  id: string;
  /** The name scripts call it by. */
  name: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  /** Its own script: `onPress`. */
  script: string;
}

/** A place at the table: a person, or one the script plays (`aiTurn`). */
export interface SeatDoc {
  /** The name scripts call it by: `south`, `dealer`. */
  id: string;
  /** Shown to players: "You", "Computer". */
  title: string;
  kind: 'human' | 'ai';
  color: string;
  /** Its own script: `onTurn`, and for the computer, `aiTurn`. */
  script: string;
}

/**
 * A deck: cards the game is played with, by name (`pack`, `blue`, `events`).
 * A scene may have several, each with its own look; scripts spawn more of
 * a deck's cards, and take cards out of play, mid-game.
 */
export interface DeckDoc {
  /** The name scripts call it by. Its cards' ids start with it: `blue/spades-A`. */
  id: string;
  /** How many standard packs shuffled together. */
  packs: number;
  /** Which ranks and suits are in it: all 13 and 4 for a full pack. */
  ranks: string[];
  suits: string[];
  /** A zone that starts every game holding the whole deck, shuffled; empty for none. */
  startsIn: string;
  /** The look of its cards: one of the engine's deck themes, and the colour behind the back's pattern. */
  theme: string;
  back: string;
  /** A picture for the back (data: URL), over the colour, in place of the theme's pattern; '' the theme's. */
  backImage: string;
  /** How faces are laid out: 'mobile' one big pip, 'standard' a printed card's pips, 'jumbo' big corners. */
  faceStyle: 'mobile' | 'standard' | 'jumbo';
  /** The card stock, `#rrggbb`; '' the theme's. */
  paper: string;
  /** Its suits' ink, `#rrggbb`: the red suits' and the black's; '' the theme's. */
  redInk: string;
  blackInk: string;
  /** Suits, ranks and cards of its own, how many of each card a pack holds, and faces drawn its own way - see deck.ts. */
  customSuits: SuitDoc[];
  customRanks: RankDoc[];
  extras: ExtraDoc[];
  /** Copies of a card a pack holds, by `suit|rank`: 0 taken out, 2 doubled. A card not named, 1. */
  counts: Record<string, number>;
  /** How a card is drawn, by `suit|rank`, when not as a standard card. */
  faces: Record<string, FaceDoc>;
  /** Its own script: `onEmpty`. */
  script: string;
}

export const ALL_RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const ALL_SUITS = ['spades', 'hearts', 'diamonds', 'clubs'];

/** Common decks, for the Deck settings. */
export const DECK_PRESETS: { key: string; title: string; ranks: string[] }[] = [
  { key: 'full', title: 'Full (A-K)', ranks: ALL_RANKS },
  { key: 'piquet', title: 'Piquet (7-A, 32)', ranks: ['A', '7', '8', '9', '10', 'J', 'Q', 'K'] },
  { key: 'euchre', title: 'Euchre (9-A, 24)', ranks: ['A', '9', '10', 'J', 'Q', 'K'] },
];

/** The look a new deck gets: the engine's own default. */
export const DEFAULT_THEME = 'casino';
export const DEFAULT_BACKS = ['#7a1f2b', '#1f3f7a', '#2f6b3a', '#5b2f7a', '#7a5a1f', '#1f6b6b'];

export function newDeck(scene?: SceneDoc): DeckDoc {
  const n = scene?.decks.length ?? 0;
  return {
    id: scene ? freshZoneName(scene, n ? `deck${n + 1}` : 'pack') : 'pack',
    packs: 1, ranks: [...ALL_RANKS], suits: [...ALL_SUITS], startsIn: '',
    theme: DEFAULT_THEME, back: DEFAULT_BACKS[n % DEFAULT_BACKS.length], ...DECK_LOOK_DEFAULTS,
    customSuits: [], customRanks: [], extras: [], counts: {}, faces: {}, script: '',
  };
}

/** A deck's look, past its theme and back colour, as it starts: the theme's in everything. */
export const DECK_LOOK_DEFAULTS: Pick<DeckDoc, 'backImage' | 'faceStyle' | 'paper' | 'redInk' | 'blackInk'> = {
  backImage: '', faceStyle: 'mobile', paper: '', redInk: '', blackInk: '',
};

/** How many cards a deck holds. */
export function deckSize(deck: DeckDoc): number {
  return deckCards(deck).length;
}

/** A card's data, as the runtime makes it: which deck it is from, and what it counts as. */
export type CardData = DeckCard;

/** The deck's cards, in order, face down (deck.ts): `blue/spades-A`, a second pack's `blue/spades-A~2`. */
export function sceneDeck(deck: DeckDoc): CardData[] {
  return deckCards(deck);
}

/** Every deck's cards. */
export function sceneCards(scene: Pick<SceneDoc, 'decks'>): CardData[] {
  return scene.decks.flatMap(sceneDeck);
}

/** A deck's back colour as the engine takes it. */
export function backColorOf(deck: DeckDoc): number {
  return parseInt(deck.back.replace('#', ''), 16) || 0x7a1f2b;
}

export interface BoardDoc {
  width: number;
  height: number;
  background: string;
}

export interface SceneDoc {
  id: string;
  name: string;
  board: BoardDoc;
  zones: ZoneDoc[];
  labels: LabelDoc[];
  buttons: ButtonDoc[];
  /** The screen over the game: widgets in docks. */
  hud: WidgetDoc[];
  /**
   * Around: the table is fitted between the screen's top and bottom rows,
   * so nothing there covers it. Over: the screen lies over the table.
   */
  hudLayout: 'around' | 'over';
  /** The page shown when this scene is won (after onWin); empty for the plain banner. */
  wonPage: string;
  /** With seats: whose turn comes first, once the deal is done (a seat's name). */
  firstSeat: string;
  /**
   * With seats: the steps of every turn, in order - draw, play, discard.
   * Each turn starts at the first; turns.nextPhase() goes on. None: a turn
   * is one step.
   */
  phases: string[];
  /**
   * With seats and a hidden zone, whose eyes the screen is: one seat's, always
   * (a seat's name) - or 'turn', whoever's turn it is (through a computer's
   * turn, the last person's).
   */
  viewer: string;
  /** Where its scripts may go: showPage / goto. */
  links: ScriptLink[];
  /**
   * The table laid out mirrored, left for right, while a player option has a
   * value - stock on the right for a right hand. Option '' never.
   */
  mirror: { option: string; value: string };
  /** Who plays, in turn order. None: one player, no turns (solitaire). */
  seats: SeatDoc[];
  /** The decks, by name. */
  decks: DeckDoc[];
  /** Its tutorials: the rules shown a step at a time, on a deal chosen to show them (project/tutorial.ts). */
  tutorials: TutorialDoc[];
  /**
   * The scene's script: helpers, state and the hooks the runtime calls -
   * `setup()`, `onTap(card, zone)`, `onMove(move)`, `isWon()`, `onWin()`,
   * `onTurn(seat)`, `onTurnEnd(seat)`, `onRound(round)`, `onPhase(phase, seat)`,
   * `onPress(button)`.
   */
  script: string;
  /** Named places on the table that are not zones - where chips are stacked, words floated: `points.bank2`. */
  points: PointDoc[];
  /** The table laid out again for narrower screens - a phone held upright: see layouts.ts. */
  layouts: LayoutDoc[];
}

export interface ProjectDoc {
  format: number;
  id: string;
  name: string;
  /** Epoch milliseconds. */
  created: number;
  updated: number;
  /** The scene a player starts in. */
  start: string;
  scenes: SceneDoc[];
  /** The game's pages: menus and screens, shown over any scene. */
  pages: PageDoc[];
  /** The page the game opens on - a main menu - before anything is dealt; empty to deal at once. */
  startPage: string;
  /** Where the flow graph's nodes have been put, by node id ('start', a page's, a scene's); laid out for any not. */
  flow: Record<string, { x: number; y: number }>;
  /** How the game is built to stand on its own: on the web, and as a desktop app. */
  build: BuildSettings;
  /** The look of its screen and pages: tokens, and the named styles its widgets are drawn in. */
  theme: UiTheme;
  /** What the player may set: draw one or three, which hand. Kept on their device between games. */
  options: OptionDoc[];
  /** Its particle effects, by name: what burst(at, 'confetti') lets out. */
  particles: ParticleDoc[];
  /** Its statistics: numbers declared over the events every game records - stats.flips, allTime.wins. */
  stats: StatDoc[];
  /** Its chips: the set, how they look, fly, land and fall (the Chip Editor). */
  chips: ChipsDoc;
  /** Its canned animations: clips of keys played on chips and cards (the Animation Editor). */
  animations: ClipDoc[];
}

/**
 * What an exported game is, beyond its scenes: its name and version, what
 * the player around it shows, and - as a desktop app - its window. All of
 * it declared here; an export adds nothing it does not say.
 */
export interface BuildSettings {
  /** The game's name, as a player sees it: the page's title, the window's. */
  title: string;
  description: string;
  /** Its version, as a desktop app reports it: 1.0.0. */
  version: string;
  /**
   * What is around the table, on a screen wider (or taller) than it: its own
   * felt, running on to the screen's edges - the scene in play's felt, so it
   * follows a scene change - or a colour of its own (`background`).
   */
  surround: 'felt' | 'color';
  /** The colour around the table, when the surround is a colour. */
  background: string;
  /** The status line (what scripts say()) under the table. */
  statusLine: boolean;
  /** Ctrl+Z and Ctrl+Shift+Z undo and redo. */
  undoKeys: boolean;
  /** A button in the corner that puts the game full screen. */
  fullscreenButton: boolean;
  /** As a desktop app: its window's size, and whether it can be resized. */
  window: { width: number; height: number; resizable: boolean };
  /** As a desktop app: its id, reversed-domain - com.example.klondike. */
  appId: string;
}

/** A project's build settings, made from its name. */
export function newBuild(name: string): BuildSettings {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'game';
  return {
    title: name, description: '', version: '1.0.0', surround: 'felt', background: '#0b1a14', statusLine: true, undoKeys: true,
    fullscreenButton: true, window: { width: 540, height: 860, resizable: true }, appId: `games.felt.${slug}`,
  };
}

/** A short random id, for projects, scenes and labels. */
export function newId(prefix = ''): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return prefix + [...bytes].map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 10);
}

const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/**
 * Names a zone may not take, because scripts already mean something by them:
 * the API's own names, the hook names, and JavaScript's reserved words.
 */
export const RESERVED_NAMES = new Set([
  // script API (see runtime/api.ts)
  'game', 'table', 'board', 'zones', 'state', 'shuffle', 'rank', 'isRed', 'isBlack', 'colorOf', 'sameColor',
  'move', 'flip', 'say', 'log', 'wait', 'random', 'firstAccepting', 'canMove', 'follows', 'inSequence', 'seats',
  'whoseTurn', 'nextTurn', 'turns', 'win', 'SUITS', 'RANKS', 'cards', 'zone', 'from', 'index', 'top', 'spawn', 'destroy',
  'decks', 'deckOf', 'self', 'showPage', 'hidePage', 'goto', 'pages', 'onShow', 'onHide', 'float', 'banner', 'glow',
  'burst', 'options', 'setOption', 'onOption', 'record', 'stats', 'allTime', 'onEvent', 'lose', 'onLose', 'chips', 'animate', 'fidget', 'allTimeLoaded', 'points', 'layout', 'onLayout',
  'setup', 'onTap', 'onMove', 'isWon', 'onWin', 'onTurn', 'onTurnEnd', 'onRound', 'onPhase', 'aiTurn', 'onPress', 'onEnter', 'onLeave', 'onEmpty',
  // JavaScript
  'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do', 'else', 'export',
  'extends', 'false', 'finally', 'for', 'function', 'if', 'import', 'in', 'instanceof', 'new', 'null', 'return',
  'super', 'switch', 'this', 'throw', 'true', 'try', 'typeof', 'var', 'void', 'while', 'with', 'yield', 'let',
  'static', 'enum', 'await', 'implements', 'package', 'protected', 'interface', 'private', 'public', 'arguments',
  'eval', 'undefined', 'NaN', 'Infinity',
]);

/**
 * Every name the scene's things are known by in scripts - zones, named
 * labels, buttons, seats - with what each is. They share one namespace.
 */
export function sceneNames(scene: SceneDoc, pages: readonly PageDoc[] = []): { name: string; what: string; thing: object }[] {
  return [
    ...pages.map((p) => ({ name: p.name, what: 'page', thing: p as object })),
    ...scene.zones.map((z) => ({ name: z.id, what: 'zone', thing: z as object })),
    ...scene.labels.filter((l) => l.name).map((l) => ({ name: l.name, what: 'label', thing: l as object })),
    ...scene.buttons.map((b) => ({ name: b.name, what: 'button', thing: b as object })),
    ...scene.seats.map((s) => ({ name: s.id, what: 'seat', thing: s as object })),
    ...scene.decks.map((d) => ({ name: d.id, what: 'deck', thing: d as object })),
    ...scene.hud.map((w) => ({ name: w.name, what: 'screen widget', thing: w as object })),
  ];
}

/** One of a scene's things, by kind and id: `zone:discard`, `button:b8f2…`. */
export interface ObjectRef { kind: ObjectKind; id: string }

export const objectKey = (ref: ObjectRef) => `${ref.kind}:${ref.id}`;

/** Every thing in a scene that can have a script, with what scripts and people call it. */
export function sceneObjects(scene: SceneDoc): (ObjectRef & { name: string; script: string })[] {
  return [
    ...scene.zones.map((z) => ({ kind: 'zone' as const, id: z.id, name: z.id, script: z.script })),
    ...scene.labels.map((l) => ({ kind: 'label' as const, id: l.id, name: l.name || (l.kind === 'text' ? `"${l.text}"` : `(${l.kind})`), script: l.script })),
    ...scene.buttons.map((b) => ({ kind: 'button' as const, id: b.id, name: b.name, script: b.script })),
    ...scene.seats.map((x) => ({ kind: 'seat' as const, id: x.id, name: x.id, script: x.script })),
    ...scene.decks.map((d) => ({ kind: 'deck' as const, id: d.id, name: d.id, script: d.script })),
    ...scene.hud.map((w) => ({ kind: 'widget' as const, id: w.id, name: w.name, script: w.script })),
  ];
}

/** The object a ref names, if it is still in the scene. */
export function findObject(scene: SceneDoc, ref: ObjectRef): ZoneDoc | LabelDoc | ButtonDoc | SeatDoc | DeckDoc | WidgetDoc | undefined {
  switch (ref.kind) {
    case 'zone': return scene.zones.find((z) => z.id === ref.id);
    case 'label': return scene.labels.find((l) => l.id === ref.id);
    case 'button': return scene.buttons.find((b) => b.id === ref.id);
    case 'seat': return scene.seats.find((x) => x.id === ref.id);
    case 'deck': return scene.decks.find((d) => d.id === ref.id);
    case 'widget': return scene.hud.find((w) => w.id === ref.id);
    default: return undefined;
  }
}

/** Why a name will not do for `self`, or undefined if it will. */
export function nameProblem(name: string, scene: SceneDoc, self?: object, what = 'It', pages: readonly PageDoc[] = []): string | undefined {
  if (!name) return `${what} needs a name.`;
  if (!IDENT.test(name)) return 'Letters, digits and _ only, not starting with a digit.';
  if (RESERVED_NAMES.has(name)) return `"${name}" already means something to scripts.`;
  const taken = sceneNames(scene, pages).find((n) => n.thing !== self && n.name === name);
  if (taken) return `There is already a ${taken.what} called "${name}".`;
  return undefined;
}

/** Why a page's name will not do: pages are known in every scene, so it must be free in all of them. */
export function pageNameProblem(name: string, project: ProjectDoc, self?: PageDoc): string | undefined {
  for (const scene of project.scenes) {
    const problem = nameProblem(name, scene, self, 'A page', project.pages);
    if (problem) return problem.replace(/\.$/, '') + (problem.startsWith('There is') ? ` in the scene "${scene.name}".` : '');
  }
  return undefined;
}

/** A page's widget's name: only its page's other widgets matter (scripts reach it as page.items.name). */
export function pageWidgetNameProblem(name: string, page: PageDoc, self?: WidgetDoc): string | undefined {
  if (!name) return 'A widget needs a name.';
  if (!IDENT.test(name)) return 'Letters, digits and _ only, not starting with a digit.';
  if (page.widgets.some((w) => w !== self && w.name === name)) return `There is already a widget called "${name}" on this page.`;
  return undefined;
}

/** Every scriptable thing in a scene and in the project's pages (and their widgets). */
export function projectObjects(project: ProjectDoc, scene: SceneDoc): (ObjectRef & { name: string; script: string })[] {
  return [
    ...sceneObjects(scene),
    ...project.pages.map((p) => ({ kind: 'page' as const, id: p.id, name: p.name, script: p.script })),
    ...project.pages.flatMap((p) => p.widgets.map((w) => ({ kind: 'widget' as const, id: w.id, name: `${p.name}.${w.name}`, script: w.script }))),
  ];
}

/** The page a widget is on, if it is on one. */
export function pageOf(project: ProjectDoc, widgetId: string): PageDoc | undefined {
  return project.pages.find((p) => p.widgets.some((w) => w.id === widgetId));
}

/** An object by ref, in a scene or the project's pages. */
export function findObjectIn(project: ProjectDoc, scene: SceneDoc, ref: ObjectRef): ReturnType<typeof findObject> | PageDoc | undefined {
  if (ref.kind === 'page') return project.pages.find((p) => p.id === ref.id);
  if (ref.kind === 'widget') return findObject(scene, ref) ?? pageOf(project, ref.id)?.widgets.find((w) => w.id === ref.id);
  return findObject(scene, ref);
}

/** Why a zone name will not do, or undefined if it will. */
export function zoneNameProblem(name: string, scene: SceneDoc, self?: ZoneDoc): string | undefined {
  return nameProblem(name, scene, self, 'A zone');
}

/** A name not yet used in the scene: `pile`, `pile2`, `pile3`... */
export function freshZoneName(scene: SceneDoc, base: string): string {
  if (!nameProblem(base, scene)) return base;
  for (let n = 2; ; n++) if (!nameProblem(`${base}${n}`, scene)) return `${base}${n}`;
}

export function newZone(scene: SceneDoc, kind: 'pile' | 'hand', x: number, y: number): ZoneDoc {
  return {
    id: freshZoneName(scene, kind), kind, x, y, repeat: 1, gapX: 70, gapY: 0,
    // A hand fans by angle: its step and spread are degrees round a grip `radius` below it.
    facing: kind === 'hand' ? 'up' : 'keep', drag: 'top', fan: 'none', step: kind === 'hand' ? 7 : 24,
    maxSpread: kind === 'hand' ? 40 : 0, fanLast: 0, fanEvery: 0, scale: 1, mirrors: true, radius: 300, rotation: 0, owner: '', hidden: false,
    outline: kind === 'pile', label: '', accepts: '', canTake: '', script: '',
  };
}

export const BOARD_PRESETS: Record<string, BoardDoc & { title: string }> = {
  portrait: { title: 'Portrait (phone) 480 × 720', width: 480, height: 720, background: '#13463a' },
  landscape: { title: 'Landscape 960 × 600', width: 960, height: 600, background: '#13463a' },
  square: { title: 'Square 640 × 640', width: 640, height: 640, background: '#13463a' },
};

export const STARTER_SCRIPT = `// The scene's script. Hooks the game calls:
//   setup()           - deal. Runs at the start of every game.
//   onTap(card, zone) - a card or an empty zone was tapped.
//   onMove(move)      - cards moved: move.cards, move.from, move.to, move.by.
//   isWon()           - checked after every move; true ends the game.
// Every zone is a variable by its name. See the Reference tab for the rest.
// The stock starts each game holding the deck, shuffled (World Settings).

function setup() {
  say('Your first scene. Tap the deck.');
}

function onTap(card, zone) {
  if (zone === stock && stock.top) flip(stock.top);
}
`;

/** A scene with nothing in it, for making things outside one. */
export const EMPTY_SCENE: SceneDoc = {
  id: '', name: '', board: { width: 480, height: 720, background: '#13463a' }, zones: [], labels: [], buttons: [], hud: [], hudLayout: 'around', wonPage: '', firstSeat: '', phases: [], viewer: 'turn', links: [], mirror: { option: '', value: '' }, seats: [],
  decks: [], tutorials: [], script: '', points: [], layouts: [],
};

export function newSeat(scene: SceneDoc): SeatDoc {
  const first = !scene.seats.length;
  const colors = ['#4f9dde', '#e0874a', '#6dbb5b', '#c467c9', '#d4c34a', '#4fc4b8'];
  return {
    id: freshZoneName(scene, first ? 'you' : 'player'), title: first ? 'You' : `Player ${scene.seats.length + 1}`,
    kind: first ? 'human' : 'ai', color: colors[scene.seats.length % colors.length], script: '',
  };
}

export function newWidget(scene: SceneDoc, kind: WidgetKind): WidgetDoc {
  const base = { text: 'Title', stat: 'Score', button: 'Menu', choice: 'Choose', statboard: 'Statistics' }[kind];
  return {
    id: newId('w'), name: freshZoneName(scene, { text: 'title', stat: 'score', button: 'menu', choice: 'choice', statboard: 'statistics' }[kind]), kind,
    dock: kind === 'button' ? 'top-right' : kind === 'stat' ? 'top-left' : 'top', text: base,
    value: kind === 'stat' ? '{state.score ?? 0}' : '', style: DEFAULT_STYLE[styleKindOf(kind)], accent: '', option: '', stats: [], columns: 'both', onRise: '', onFall: '', action: '', script: '',
  };
}

export function newButton(scene: SceneDoc, x: number, y: number): ButtonDoc {
  return { id: newId('b'), name: freshZoneName(scene, 'button'), text: 'Press', x, y, width: 96, height: 32, color: '#cfead0', script: '' };
}

export function newScene(name: string, board: BoardDoc): SceneDoc {
  return {
    id: newId('s'), name, board: { ...board },
    zones: [{ ...newZone(EMPTY_SCENE, 'pile', board.width / 2, board.height / 2), id: 'stock', facing: 'down' }],
    labels: [], buttons: [], hud: [], hudLayout: 'around', wonPage: '', firstSeat: '', phases: [], viewer: 'turn', links: [], mirror: { option: '', value: '' }, seats: [],
    decks: [{ ...newDeck(), startsIn: 'stock' }], tutorials: [],
    script: STARTER_SCRIPT, points: [], layouts: [],
  };
}

export function newProject(name: string, board: BoardDoc = BOARD_PRESETS['portrait']): ProjectDoc {
  const scene = newScene('Table', board);
  const now = Date.now();
  return { format: PROJECT_FORMAT, id: newId('p'), name, created: now, updated: now, start: scene.id, scenes: [scene], pages: [], startPage: '', flow: {}, build: newBuild(name), theme: feltTheme(), options: [], particles: [], stats: [], chips: newChips(), animations: [] };
}

/** The ids each zone's piles go by at runtime: `column-0` ... for a repeated zone. */
export function instanceIds(zone: ZoneDoc): string[] {
  return zone.repeat > 1 ? Array.from({ length: zone.repeat }, (_, i) => `${zone.id}-${i}`) : [zone.id];
}

/** Where a zone's `i`th instance sits. */
export function instanceAt(zone: ZoneDoc, i: number): { x: number; y: number } {
  return { x: zone.x + zone.gapX * i, y: zone.y + zone.gapY * i };
}

const FLIPPED_FAN: Record<FanDirection, FanDirection> = { none: 'none', up: 'up', down: 'down', left: 'right', right: 'left' };

/**
 * Lays a scene out mirrored, left for right, in place: every zone that
 * mirrors (not one declared to stay put), every label and felt button across the table's middle, repeats running the other way, fans
 * turned round, angles reversed. Words stay readable. Done twice, it is as it
 * was - so a game turns its table back by doing it again.
 */
export function mirrorScene(scene: SceneDoc): void {
  const across = (x: number) => scene.board.width - x;
  for (const z of scene.zones) {
    if (!z.mirrors) continue;
    z.x = across(z.x);
    z.gapX = -z.gapX;
    z.fan = FLIPPED_FAN[z.fan];
    z.rotation = -z.rotation;
  }
  for (const l of scene.labels) {
    l.x = across(l.x);
    l.angle = -l.angle;
  }
  for (const b of scene.buttons) b.x = across(b.x);
}

// --- reading what was saved --------------------------------------------------

const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
const oneOf = <T extends string>(v: unknown, all: readonly T[], d: T): T => (all.includes(v as T) ? (v as T) : d);

function readZone(raw: Record<string, unknown>): ZoneDoc {
  const base = newZone(EMPTY_SCENE, raw['kind'] === 'hand' ? 'hand' : 'pile', 0, 0);
  return {
    id: str(raw['id'], base.id), kind: base.kind,
    x: num(raw['x'], 0), y: num(raw['y'], 0),
    repeat: Math.max(1, Math.min(52, Math.round(num(raw['repeat'], 1)))),
    gapX: num(raw['gapX'], base.gapX), gapY: num(raw['gapY'], base.gapY),
    facing: oneOf(raw['facing'], ['up', 'down', 'keep'] as const, base.facing),
    drag: oneOf(raw['drag'], ['top', 'run', 'any', 'none'] as const, base.drag),
    fan: oneOf(raw['fan'], ['none', 'up', 'down', 'left', 'right'] as const, base.fan),
    step: num(raw['step'], base.step), maxSpread: num(raw['maxSpread'], base.maxSpread),
    fanLast: Math.max(0, Math.min(52, Math.round(num(raw['fanLast'], 0)))),
    fanEvery: Math.max(0, Math.min(52, Math.round(num(raw['fanEvery'], 0)))),
    scale: Math.max(0.5, Math.min(2.5, num(raw['scale'], 1))),
    mirrors: raw['mirrors'] !== false,
    radius: num(raw['radius'], base.radius), rotation: num(raw['rotation'], 0),
    owner: str(raw['owner'], ''), hidden: raw['hidden'] === true,
    outline: typeof raw['outline'] === 'boolean' ? raw['outline'] : base.outline,
    label: str(raw['label'], ''), accepts: str(raw['accepts'], ''), canTake: str(raw['canTake'], ''),
    script: str(raw['script'], ''),
  };
}

const list = (v: unknown) => (Array.isArray(v) ? v : []).map((x) => (x && typeof x === 'object' ? x : {}) as Record<string, unknown>);
const strings = (v: unknown, allowed: readonly string[], d: string[]) => {
  const out = Array.isArray(v) ? allowed.filter((a) => v.includes(a)) : d;
  return out.length ? out : [...d];
};

function readLinks(v: unknown): ScriptLink[] {
  return list(v).filter((o) => typeof o['to'] === 'string').map((o) => ({ id: str(o['id'], newId('k')), to: o['to'] as string }));
}

function readWidget(o: Record<string, unknown>): WidgetDoc {
  return {
    id: str(o['id'], newId('w')), name: str(o['name'], 'widget'),
    kind: oneOf(o['kind'], ['text', 'stat', 'button', 'choice', 'statboard'] as const, 'text'),
    dock: oneOf(o['dock'], DOCKS, 'top'), text: str(o['text'], ''), value: str(o['value'], ''),
    style: str(o['style'], DEFAULT_STYLE[styleKindOf(oneOf(o['kind'], ['text', 'stat', 'button', 'choice', 'statboard'] as const, 'text'))]), accent: str(o['accent'], ''),
    option: str(o['option'], ''),
    stats: Array.isArray(o['stats']) ? (o['stats'] as unknown[]).filter((x): x is string => typeof x === 'string') : [],
    columns: o['columns'] === 'game' || o['columns'] === 'all' ? o['columns'] : 'both', onRise: str(o['onRise'], ''), onFall: str(o['onFall'], ''),
    // An action is one of the kinds, or none: nothing else means anything.
    action: /^(close|undo|redo|show:.+|scene:.+|tutorial:.+)$/.test(str(o['action'], '')) ? str(o['action'], '') : '', script: str(o['script'], ''),
    ...(o['hidden'] === true ? { hidden: true } : {}),
  };
}

function readLabel(o: Record<string, unknown>): LabelDoc {
  const kind = oneOf(o['kind'], ['text', 'shape', 'image'] as const, 'text');
  const base = newLabel(kind, 0, 0);
  return {
    ...base, id: str(o['id'], base.id), name: str(o['name'], ''),
    x: num(o['x'], 0), y: num(o['y'], 0), angle: num(o['angle'], 0), opacity: Math.max(0, Math.min(1, num(o['opacity'], 1))),
    color: str(o['color'], '#7fae86'), text: str(o['text'], ''), size: num(o['size'], 14),
    font: oneOf(o['font'], ['display', 'body', 'hand', 'index'] as const, 'display'), bold: o['bold'] === true,
    spacing: num(o['spacing'], 0), arc: num(o['arc'], 0), shape: oneOf(o['shape'], ['rect', 'ellipse', 'line'] as const, 'rect'),
    width: Math.max(1, num(o['width'], base.width)), height: Math.max(1, num(o['height'], base.height)),
    radius: Math.max(0, num(o['radius'], base.radius)), stroke: Math.max(0, num(o['stroke'], base.stroke)), dashed: o['dashed'] === true,
    src: str(o['src'], ''), script: str(o['script'], ''),
  };
}

const DECK_NAME = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/** The scene's decks. */
function readDecks(raw: Record<string, unknown>): DeckDoc[] {
  // A scene has the decks it lists, and no others.
  const listed = list(raw['decks']);
  return listed.map((o, i) => {
    const own = readDeckContents(o);
    // Its own ranks and suits may be in the grid too; and a deck of nothing but extras holds no grid at all.
    const grid = (v: unknown, standard: readonly string[], custom: readonly string[]) => {
      if (!Array.isArray(v)) return [...standard];
      const out = [...standard, ...custom].filter((a) => v.includes(a));
      return out.length || own.extras.length ? out : [...standard];
    };
    const hex = (v: unknown) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : '');
    return {
      id: typeof o['id'] === 'string' && DECK_NAME.test(o['id']) ? o['id'] : `deck${i + 1}`,
      packs: Math.max(1, Math.min(8, Math.round(num(o['packs'], 1)))),
      ranks: grid(o['ranks'], ALL_RANKS, own.customRanks.map((r) => r.id)),
      suits: grid(o['suits'], ALL_SUITS, own.customSuits.map((x) => x.id)),
      startsIn: str(o['startsIn'], ''),
      theme: str(o['theme'], DEFAULT_THEME), back: str(o['back'], DEFAULT_BACKS[i % DEFAULT_BACKS.length]),
      backImage: typeof o['backImage'] === 'string' && o['backImage'].startsWith('data:image/') ? o['backImage'] : '',
      faceStyle: oneOf(o['faceStyle'], ['mobile', 'standard', 'jumbo'] as const, 'mobile'),
      paper: hex(o['paper']), redInk: hex(o['redInk']), blackInk: hex(o['blackInk']),
      ...own,
      script: str(o['script'], ''),
    };
  });
}

function readScene(raw: Record<string, unknown>): SceneDoc {
  const board = (raw['board'] ?? {}) as Record<string, unknown>;
  const zones = Array.isArray(raw['zones']) ? raw['zones'] : [];
  const labels = Array.isArray(raw['labels']) ? raw['labels'] : [];
  return {
    id: str(raw['id'], newId('s')), name: str(raw['name'], 'Scene'),
    board: {
      width: Math.max(100, num(board['width'], 480)), height: Math.max(100, num(board['height'], 720)),
      background: str(board['background'], '#13463a'),
    },
    zones: zones.map((z) => readZone(z as Record<string, unknown>)),
    labels: labels.map((l) => readLabel(l as Record<string, unknown>)),
    hudLayout: raw['hudLayout'] === 'over' ? 'over' : 'around',
    hud: list(raw['hud']).map(readWidget),
    wonPage: str(raw['wonPage'], ''),
    firstSeat: str(raw['firstSeat'], ''),
    phases: Array.isArray(raw['phases']) ? (raw['phases'] as unknown[]).filter((x): x is string => typeof x === 'string') : [],
    viewer: str(raw['viewer'], 'turn'),
    links: readLinks(raw['links']),
    mirror: (() => {
      const m = (raw['mirror'] && typeof raw['mirror'] === 'object' ? raw['mirror'] : {}) as Record<string, unknown>;
      return { option: str(m['option'], ''), value: str(m['value'], '') };
    })(),
    buttons: list(raw['buttons']).map((o) => ({
      id: str(o['id'], newId('b')), name: str(o['name'], 'button'), text: str(o['text'], ''),
      x: num(o['x'], 0), y: num(o['y'], 0), width: Math.max(20, num(o['width'], 96)), height: Math.max(16, num(o['height'], 32)),
      color: str(o['color'], '#cfead0'), script: str(o['script'], ''),
    })),
    seats: list(raw['seats']).map((o, i) => ({
      id: str(o['id'], `seat${i + 1}`), title: str(o['title'], `Player ${i + 1}`),
      kind: o['kind'] === 'ai' ? 'ai' as const : 'human' as const, color: str(o['color'], '#4f9dde'),
      script: str(o['script'], ''),
    })),
    decks: readDecks(raw),
    tutorials: list(raw['tutorials']).map((t) => readTutorial(t, newId('tu'))),
    script: str(raw['script'], ''),
    points: list(raw['points']).map(readPoint).filter((x): x is PointDoc => !!x),
    layouts: list(raw['layouts']).map((l) => readLayout(l, { width: num(board['width'], 480), height: num(board['height'], 720), background: '' }, newId('ly'))),
  };
}

/**
 * A project from anything - a file someone picked, a row from storage - with
 * every missing or wrong field put right, or an error saying why not.
 */
export function readProject(raw: unknown): ProjectDoc {
  if (!raw || typeof raw !== 'object') throw new Error('Not a felt studio project.');
  const o = raw as Record<string, unknown>;
  if (typeof o['format'] !== 'number' || !Array.isArray(o['scenes'])) throw new Error('Not a felt studio project.');
  if (o['format'] > PROJECT_FORMAT) throw new Error('This project was made by a newer felt studio.');
  const scenes = (o['scenes'] as unknown[]).map((s) => readScene(s as Record<string, unknown>));
  if (!scenes.length) throw new Error('The project has no scenes.');
  // Format 1's empty accepts took anything a player dropped; written out, it means the same here.
  if (o['format'] < 2) for (const sc of scenes) for (const z of sc.zones) if (!z.accepts.trim()) z.accepts = 'true';
  const start = str(o['start'], '');
  const pages: PageDoc[] = list(o['pages']).map((p) => ({
    id: str(p['id'], newId('g')), name: str(p['name'], 'page'), backdrop: oneOf(p['backdrop'], ['dim', 'solid', 'clear'] as const, 'dim'),
    color: str(p['color'], '#0d1f17'), widgets: list(p['widgets']).map(readWidget), links: readLinks(p['links']), script: str(p['script'], ''),
  }));
  const startPage = str(o['startPage'], '');
  const project: ProjectDoc = {
    format: PROJECT_FORMAT, id: str(o['id'], newId('p')), name: str(o['name'], 'Untitled'),
    created: num(o['created'], Date.now()), updated: num(o['updated'], Date.now()),
    start, scenes, pages, startPage, build: newBuild('game'), theme: readTheme(o['theme']),
    options: list(o['options']).map((x) => {
      const choices = list(x['choices']).map((c) => ({ value: str(c['value'], ''), title: str(c['title'], '') }));
      return { id: str(x['id'], newId('o')), name: str(x['name'], 'option'), title: str(x['title'], ''), choices, initial: str(x['initial'], choices[0]?.value ?? '') };
    }),
    particles: list(o['particles']).map((x) => readParticle(x, newId('fx'))),
    chips: readChips(o['chips']),
    animations: readAnimations(o['animations'], () => newId('an')),
    stats: list(o['stats']).map((x) => readStat(x, newId('st'))),
    flow: Object.fromEntries(Object.entries((o['flow'] && typeof o['flow'] === 'object' ? o['flow'] : {}) as Record<string, Record<string, unknown>>)
      .filter(([, at]) => at && typeof at === 'object').map(([id, at]) => [id, { x: num(at['x'], 0), y: num(at['y'], 0) }])),
  };
  const b = (o['build'] && typeof o['build'] === 'object' ? o['build'] : {}) as Record<string, unknown>;
  const w = (b['window'] && typeof b['window'] === 'object' ? b['window'] : {}) as Record<string, unknown>;
  const base = newBuild(project.name);
  project.build = {
    title: str(b['title'], base.title), description: str(b['description'], ''), version: str(b['version'], base.version),
    surround: b['surround'] === 'color' ? 'color' : base.surround,
    background: str(b['background'], base.background), statusLine: b['statusLine'] !== false, undoKeys: b['undoKeys'] !== false,
    fullscreenButton: b['fullscreenButton'] !== false,
    window: { width: Math.max(320, num(w['width'], base.window.width)), height: Math.max(320, num(w['height'], base.window.height)), resizable: w['resizable'] !== false },
    appId: str(b['appId'], base.appId),
  };
  // Refused, not mended: a reference to nothing is a broken project.
  const problems = projectProblems(project);
  if (problems.length) throw new Error(`This project is broken:\n${problems.join('\n')}`);
  return project;
}

/**
 * Every reference in a project that names something not there - an action
 * to a page that was deleted, a deck starting in a zone that is gone. A
 * project has none: the editor keeps it so (deleting a thing deletes what
 * leads to it, and says so), and a file with any is refused, never mended.
 */
export function projectProblems(project: ProjectDoc): string[] {
  const out: string[] = [];
  const pages = new Set(project.pages.map((p) => p.id));
  const scenes = new Set(project.scenes.map((s) => s.id));
  const target = (to: string) => pages.has(to) || scenes.has(to);
  const tutorials = new Set(project.scenes.flatMap((sc) => sc.tutorials.map((t) => t.id)));
  if (!scenes.has(project.start)) out.push('The start scene is not one of the scenes.');
  if (project.startPage && !pages.has(project.startPage)) out.push('The page the game opens on is not one of the pages.');
  const styleOf = new Map(project.theme.styles.map((x) => [x.id, x]));
  const optionIds = new Set(project.options.map((x) => x.id));
  const statIds = new Set(project.stats.map((x) => x.id));
  const optionNames = new Set<string>();
  for (const opt of project.options) {
    const label = `The option "${opt.name}"`;
    if (!IDENT.test(opt.name) || RESERVED_NAMES.has(opt.name)) out.push(`${label}: its name must be a name scripts can use (options.${opt.name}).`);
    if (optionNames.has(opt.name)) out.push(`Two options are named "${opt.name}".`);
    optionNames.add(opt.name);
    const values = opt.choices.map((c) => c.value);
    if (opt.choices.length < 2) out.push(`${label}: it needs two choices at least.`);
    if (values.some((v) => !v)) out.push(`${label}: a choice has no value.`);
    if (new Set(values).size !== values.length) out.push(`${label}: two of its choices have one value.`);
    if (!values.includes(opt.initial)) out.push(`${label}: what it starts as is not one of its choices.`);
  }
  out.push(...particleProblems(project.particles));
  out.push(...chipProblems(project.chips));
  out.push(...animationProblems(project.animations));
  out.push(...statProblems(project.stats));
  for (const st of project.stats) if (RESERVED_NAMES.has(st.name)) out.push(`The statistic "${st.name}": its name is one the script API uses.`);
  const actionProblem = (where: string, w: WidgetDoc) => {
    const style = styleOf.get(w.style);
    if (!style) out.push(`${where}: the widget "${w.name}" is drawn in a style that is not in the theme.`);
    else if (style.kind !== styleKindOf(w.kind)) out.push(`${where}: the widget "${w.name}" is a ${w.kind}, drawn in the ${style.kind} style "${style.name}".`);
    // A choice with no option yet chooses nothing (as a button with no action does nothing); one naming an option names one there.
    if (w.kind === 'choice' && w.option && !optionIds.has(w.option)) out.push(`${where}: the choice "${w.name}" sets an option that is not there.`);
    if (w.kind === 'statboard' && w.stats.some((id) => !statIds.has(id))) out.push(`${where}: the statistics table "${w.name}" shows a statistic that is not there.`);
    for (const [what, id] of [['rise', w.onRise], ['fall', w.onFall]] as const) {
      if (!id) continue;
      const f = styleOf.get(id);
      if (!f) out.push(`${where}: the stat "${w.name}" floats its ${what} in a style that is not in the theme.`);
      else if (f.kind !== 'float') out.push(`${where}: the stat "${w.name}" floats its ${what} in "${f.name}", a ${f.kind} style, not a float.`);
      else if (w.kind !== 'stat') out.push(`${where}: "${w.name}" is a ${w.kind}: only a stat floats its changes.`);
    }
    if (w.action.startsWith('show:') && !pages.has(w.action.slice(5))) out.push(`${where}: the button "${w.name}" shows a page that is not there.`);
    if (w.action.startsWith('scene:') && !scenes.has(w.action.slice(6))) out.push(`${where}: the button "${w.name}" plays a scene that is not there.`);
    if (w.action.startsWith('tutorial:') && !tutorials.has(w.action.slice(9))) out.push(`${where}: the button "${w.name}" starts a tutorial that is not there.`);
  };
  for (const page of project.pages) {
    for (const w of page.widgets) actionProblem(`The page "${page.name}"`, w);
    for (const l of page.links) if (!target(l.to)) out.push(`The page "${page.name}" has a script link to nothing.`);
  }
  for (const scene of project.scenes) {
    const where = `The scene "${scene.name}"`;
    for (const w of scene.hud) actionProblem(where, w);
    for (const l of scene.links) if (!target(l.to)) out.push(`${where} has a script link to nothing.`);
    if (scene.wonPage && !pages.has(scene.wonPage)) out.push(`${where}: its won page is not one of the pages.`);
    if (scene.mirror.option) {
      const opt = project.options.find((x) => x.id === scene.mirror.option);
      if (!opt) out.push(`${where}: it is mirrored by an option that is not there.`);
      else if (!opt.choices.some((c) => c.value === scene.mirror.value)) out.push(`${where}: it is mirrored when "${opt.name}" is "${scene.mirror.value}", which is not one of its choices.`);
    }
    const seats = new Set(scene.seats.map((x) => x.id));
    if (scene.firstSeat && !seats.has(scene.firstSeat)) out.push(`${where}: its first turn is not one of its seats.`);
    if (scene.viewer !== 'turn' && !seats.has(scene.viewer)) out.push(`${where}: the screen shows a seat that is not there.`);
    if (scene.phases.length && !scene.seats.length) out.push(`${where}: it has turn phases but no seats to take turns.`);
    if (scene.phases.some((x) => !x.trim())) out.push(`${where}: a turn phase has no name.`);
    if (new Set(scene.phases).size !== scene.phases.length) out.push(`${where}: two turn phases have one name.`);
    for (const z of scene.zones) {
      if (z.owner && !seats.has(z.owner)) out.push(`${where}: the zone "${z.id}" is owned by a seat that is not there.`);
      if (z.hidden && !z.owner) out.push(`${where}: the zone "${z.id}" is hidden from all but its owner, and has none.`);
    }
    for (const d of scene.decks) {
      const home = scene.zones.find((z) => z.id === d.startsIn);
      if (d.startsIn && !home) out.push(`${where}: the deck "${d.id}" starts in a zone that is not there.`);
      if (home && home.repeat > 1) out.push(`${where}: the deck "${d.id}" starts in "${home.id}", which has copies - a deck starts in one zone.`);
    }
  }
  return out;
}

/**
 * Takes away every reference to a page or scene about to go - buttons that
 * showed or played it, script links to it, the opening page, a won page, its
 * place in the flow graph - and says what each was, to be told.
 */
export function removeReferences(project: ProjectDoc, id: string): string[] {
  const out: string[] = [];
  const holders = [...project.pages.map((p) => ({ name: `the page "${p.name}"`, widgets: p.widgets, links: p.links })),
    ...project.scenes.map((s) => ({ name: `the scene "${s.name}"`, widgets: s.hud, links: s.links }))];
  // A scene going takes its tutorials with it: a button that started one of them as well.
  const gone = new Set(project.scenes.find((s) => s.id === id)?.tutorials.map((t) => `tutorial:${t.id}`) ?? []);
  for (const h of holders) {
    for (const w of h.widgets) {
      if (w.action === `show:${id}` || w.action === `scene:${id}` || gone.has(w.action)) {
        w.action = '';
        out.push(`${h.name}'s button "${w.text || w.name}" now does nothing`);
      }
    }
    const kept = h.links.filter((l) => l.to !== id);
    if (kept.length !== h.links.length) out.push(`${h.name}'s script link to it is gone`);
    h.links.splice(0, h.links.length, ...kept);
  }
  if (project.startPage === id) { project.startPage = ''; out.push('the game no longer opens on it: it deals the start scene'); }
  for (const s of project.scenes) {
    if (s.wonPage === id) { s.wonPage = ''; out.push(`the scene "${s.name}" shows the banner when won`); }
  }
  delete project.flow[id];
  return out;
}

export function cloneProject(project: ProjectDoc): ProjectDoc {
  return JSON.parse(JSON.stringify(project)) as ProjectDoc;
}
