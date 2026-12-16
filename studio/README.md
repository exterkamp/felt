# felt studio

Make a card game in the browser, on felt: lay out the table, script its
rules, play it, and keep it as one project file. Klondike (solitaire),
Crazy Eights (you against two computers), Go Fish, Blackjack (a two-colour shoe,
spawned fresh), Prism (a shedding game on a deck all its own: four colours,
Skip, Turn, +2 and wilds) and Hot Streak (press your luck on a deck of numbers,
as many of each as it says) ship as examples made entirely in the studio.

![The Project Browser: Klondike, Crazy Eights, Go Fish, Blackjack, Prism, Hot Streak and Chip Tricks as templates, Klondike chosen](../docs/images/studio/browser.webp)

An Angular 22 app (Material 3, NgRx SignalStore, zoneless) in its own
workspace here, compiling the engine straight from `../src` (tsconfig `paths`)
so engine and editor change together.

```sh
cd studio && npm install
# from the felt repo root:
devrun up --name felt-studio --port-env PORT -- studio/scripts/serve.sh
node studio/scripts/smoke.mjs --host=$(devrun url felt-studio)   # Node 24; real Chrome + SwiftShader
cd studio && npm run build:player                                 # the player exports carry (serve.sh keeps it built)
cd studio && npx ng test --watch=false                            # unit specs
```

## Layout

![The editor on Klondike: the Outliner on the left, the table in the Viewport, Details on the right](../docs/images/studio/klondike.webp)

- `src/project/` - the project format (plain JSON: scenes, zones, labels, script
  source), its storage in IndexedDB and as `.felt.json` files, the script
  compiler, and the examples. No Angular.
- `src/runtime/` - a scene made real on a felt `Table`: zones, felt paint, the
  script API, hooks, undo. No Angular.
- `src/app/` - the studio, laid out after Unreal Editor - dense, dark grey,
  utilitarian:
  - `menu/` - the Project Browser: categories, a grid of project tiles with
    layout thumbnails, the chosen one's details, New Project along the bottom.
  - `editor/` - menu bar and toolbar (the scene, Play/Stop, Export); a left
    drawer (Outliner: Place, Seats, Decks, Scenes, Pages); the centre's
    documents over a collapsible Output Log - Viewport, Devices, UI Design,
    Particles, Statistics, Flow, Tutorials, Decks, Chips, Animations, and a
    tab for each open script; a right drawer (Details, World Settings,
    Build, Reference); a status bar with the drawer toggles. The Viewport's
    toolbar shows the board's size and which layout is shown (the scene's
    own, or one for a narrower screen), with Routes and the grid beside it.
    Drawers and the log resize and close, and the arrangement is kept in
    localStorage. On a phone the drawers slide over the viewport.
    `EditorStore` holds the project, the selection, the layout being
    edited, undo, saving and the log.
  - `play/` - a game on its own page.

Material is used for dialogs, menus, tooltips and snack bars. Property rows
are plain dense controls (`.ue-input`, `.ue-select`, `.ue-btn` in
`styles.scss`): a mat-form-field cannot get to a 22px row.

## How a game is made

A scene is a board with:

- **zones** - piles and hands; a zone can have copies (`column` ×7). Each has
  its layout, an owner seat (and whether only the owner sees its faces), and
  two rule snippets, `accepts` and `canTake`, with presets to start from.
  Rules judge the *player*; the script's `move()` is not checked (`canMove()`
  asks a rule).
- **labels** - what is painted on the felt: words (any of four fonts, bold,
  letter-spaced, or curved round a circle - `arc`), shapes (a box, ellipse
  or line, outlined, dashed or filled) and pictures (an SVG or PNG kept in
  the project as a data URL). Each is turned (`angle`) and faded
  (`opacity`), and they lie under the cards in their list's order (Arrange
  sends one back or brings it forward). A named one is the script's to
  change (`score.text = ...`). Dragging anything near the table's centre
  lines catches it there (alt: don't).
- **the screen** (`hud`) - widgets over the game, not on the felt: text,
  stats (a caption and a big number) and buttons, in nine docks (the
  corners, the edges' middles, the centre) where they flow in order. Their
  words are templates - `Moves {state.moves}`, `{home()} / 52` - kept up to
  date by themselves (after every event, and a quiet look four times a
  second for what async code changes). Plain DOM (`runtime/hud.ts`): crisp,
  real buttons, laid out by the browser. Laid out *around* the table (the
  default), the board is fitted between its top and bottom rows; *over* it,
  it covers the table's edges.
- **buttons** - painted on the felt; pressing one calls `onPress(button)`.
- **pages** (project-wide) - the game's menus and screens: a main menu, the
  rules, a pause menu, a game-over page. Widgets in docks, like the screen,
  over a backdrop (dim, solid or clear); while one is open the table cannot
  be touched. A button's **action** names where it goes: a page to show,
  its own page to close, or a scene to play, dealt afresh (the scene in play
  too: that is a new game) - no script needed; scripts have
  `showPage(page)`, `hidePage()`, `goto('scene')`, and pages have
  `onShow`/`onHide`. The project opens on a page only if one is chosen
  (nothing is dealt till it says), and a scene shows one when won only if it
  names one; otherwise the banner. Pages compile with every scene, so their templates and scripts see
  the scene in play; their names are kept free in every scene.
- **the flow** (the Flow tab, `project/flow.ts`) - the start, every page and
  every scene as a graph, linked by everything that moves a player between
  them: the start, buttons' actions (show a page, play a scene), scenes'
  won pages, and
  **script links**. A script's `showPage(…)` / `goto(…)` works only along a
  script link (`scene.links`, `page.links`) from the scene in play or a page
  open over it; otherwise it does nothing and the log says which link to
  add. So the graph is exact - nothing is read out of script text - and
  every way a player can move is an edge. Drag from a port to a node to
  link (every node has a "+ script link" port); drop on empty space for a
  new page, linked; Delete unlinks the selected link. Laid out in columns by
  steps from the start (links back curve round); nodes dragged elsewhere
  keep their place (`project.flow`).
- **seats** - who plays, in turn order, each a person or the computer. The
  scene declares whose turn comes first (none: nobody may play, and it
  says so) and whose eyes the screen is for hidden zones (a seat's, or
  whoever's turn it is). With seats, only the seat whose turn it is may
  touch cards, and only its own zones and everyone's; `nextTurn()` passes;
  a computer seat plays by its own `aiTurn()` - one undo step, undo never
  stops in one - and one without is an error at its turn, not a fallback.
- **decks** - named (`pack`, `red`, `shoe`), each with its packs, ranks and
  suits, cards of its own (see Decks of any kind, below), its own look
  (theme, back colour or picture, face layout, paper and inks - the engine's
  `TableOptions.styleOf`), the zone it starts in (decks sharing a zone are
  shuffled together), and a script (`onEmpty`). Card ids carry their deck:
  `red/spades-A`, `red/spades-A~2`; `card.deck` is its name. Scripts deal a
  deck again (`red.cards()`), make a whole new set (`red.fresh()`), spawn one
  card (`spawn({ suit, rank }, zone, { deck })` - the deck always named, or
  a copy of a card, of its deck) and take cards out of play
  (`destroy(cards)`). Spawned cards get ids never used before (`#n`); the
  engine's Table remembers every card it has made, so undo and redo can take
  them away and make them again.

<table><tr>
<td><img src="../docs/images/studio/flow.webp" alt="The Flow tab: the start, Klondike's pages and its table as a graph, linked by buttons and script links"></td>
<td><img src="../docs/images/studio/page.webp" alt="The paused page edited over the table: its buttons in the centre dock, the selected button's action in Details"></td>
</tr></table>

**Scripts.** The scene has a script - the deal, the win, and helpers
everything shares: `setup`, `onTap`, `onPress`, `onMove`, `onTurn`,
`onTurnEnd`, `onRound`, `onPhase`, `isWon`, `onWin`. So can every zone
(`onTap`, `onEnter`, `onLeave`), label (`onTap`), button (`onPress`) and seat
(`onTurn`, `onTurnEnd`, `onPhase`, `aiTurn` - each computer seat its own
brain). An object has only the hooks its own script defines: the scene's
function of the same name, in scope there too, is never taken for the
object's. An object's script is compiled as a function inside the
scene's (`project/compile.ts`): it sees the API, every named thing, the scene
script's helpers and `state`, and `self`; its hook names do not collide with
anyone else's. The object's hook runs first, then the scene's, unless the
object's returned `true`. The hook catalogue is `project/hooks.ts` - the
compiler, runtime, Details and Reference all read it. Object scripts open as
document tabs beside the Viewport. Zones, named labels, buttons and seats
share one namespace. The editor's Reference tab lists everything.

## Exporting a game

![An exported Klondike in its own page: its main menu over the table](../docs/images/studio/exported.webp)

The Build tab (File › Build the Game…) holds a project's build settings -
title, description, version, the surround (the table's felt to the screen's
edges, following the scene in play, or a colour), the player's status line, undo
keys and full-screen button, the desktop window and app id - and exports:

- **Web build** (`<game>-web.zip`): `index.html`, `start.js`, `game.js` (the
  project, and every scene's scripts compiled to code), `player.js`, and the
  art and fonts it uses with their licences. Relative paths, so it works on
  any static host at any path; a strict content security policy - no eval,
  no inline script. Open it from a host, not from disk (browsers will not
  load modules from file://).
- **Desktop app** (`<game>-desktop.zip`): the web build in `game/`, an
  Electron main process serving it on `app://`, and a package.json with
  Electron and electron-builder pinned: `npm install`, `npm start`,
  `npm run dist` for an installer (built on, and for, the system it runs on).

The export is made in the browser (`app/shared/export-build.ts`, the pure
parts in `project/export.ts` and `project/zip.ts`). `player.js` is the
framework-free player (`src/player/main.ts`, on `runtime/session.ts`),
built by `scripts/build-player.mjs` - with the studio (`npm run build`),
and kept rebuilt while `scripts/serve.sh` runs - into `public/player/`
(ignored), with `files.json`, the list of art and fonts an export may take.
A project with any problem - a script that does not compile, a reference to
nothing - cannot be exported. The smoke test exports Klondike, unzips it
with Python, serves it under a path and plays it; `scripts/check-desktop.mjs`
runs an exported desktop app in real Electron under Xvfb.

## The UI theme

![The UI Design tab: the theme's button, stat, text and banner styles, every style previewed, a page drawn in them](../docs/images/studio/ui-design.webp)

A game's screen and pages are drawn in one theme (`project/ui-theme.ts`, the
project's `theme`): tokens (a heading and a body font, muted words, the page
backdrop, corners, shadow) and named styles, each for one kind of widget -
buttons, stats, texts - setting its font, size, weight, capitals, letter
spacing, words, fill, border, corners, padding and shadow. A widget names
its style (`style`, an id) and may have a colour of its own over it
(`accent`: a button's fill, a stat's number) - nothing else about its look
is its own, so change a style and every widget in it, in every scene and
page, changes with it. `styleDeclarations()` turns a style into CSS, and
the game, the viewport, the Devices previews and the UI Design tab all draw
with it; the HUD's stylesheet (`HUD_CSS`) is structure only.

**UI Design** (a document tab) lists the styles with how many widgets use
each, shows the selected one on the scene's felt in every state (normal,
hover, pressed, disabled, focused), every style together and a sample page,
and edits it or the theme. A preset (Felt, Clean, Casino) replaces the whole
theme in one undo step, keeping the project's own extra styles. A style in
use cannot be deleted - the log names its widgets - and a widget naming a
style that is missing, or of another kind, is a project problem.

## Effects

Effects are what a play sets off that is not part of the game: words
rising off a card or a stat, a banner over the table, a zone lit for a
moment. They are styles in the theme too - floats, banners and glows -
each with how it plays (how long, how far a float rises, where a banner
goes, a glow's shape and spread), edited and played in the UI Design tab.

- **From a script:** `float('+1', to, 'gain')` (off a zone, a card or a
  point), `banner('You win!', 'callout')`, `glow(zones.stock, 'flash')`.
  The style is always named; one that is missing, or of another kind, is
  said in the Output Log.
- **With no script:** a stat names a float style for its rise and one for
  its fall (On Rise / On Fall in its Details), and floats "+1" or "-3"
  off itself when its number changes.
- **Not undone:** effects are never in the undo history, and dealing, undo
  and redo set none off - putting the table back is not a play.

Floats and banners on the table are the engine's toasts (`toastsOf(board)`,
whose `style` option takes the theme style's CSS); glows are its highlights
(`highlights(board).flash`); a stat's float is drawn over the screen
(`floatOff` in `runtime/hud.ts`). A style a script quotes counts as used,
so it cannot be deleted while the script names it.

## Particles

![The Particles tab: a confetti effect being tuned, bursting on a felt preview](../docs/images/studio/particles.webp)

A project's particle effects (`particles`, `project/particles.ts`) are the
engine's `ParticleEffect`s, named: a shape (dot, spark, star, square, ring,
confetti, heart, diamond), how many and over how long, their life, speed,
direction and spread, gravity, drag, spin, flutter, size and opacity from
start to end, colours, and how much they glow (additive). The **Particles**
tab edits them on a felt board of its own, playing the one picked over and
over (and wherever the felt is clicked); new ones start from presets
(confetti, sparkle, sparks, fireworks, dust, coins, hearts, rings). Scripts
let one out by its name - `burst(to, 'confetti')`, at a zone, a card or a
point - and can `await` it: Klondike's `onWin` awaits its confetti, and the
won page opens once `onWin` is done. An effect a script names cannot be
deleted. The engine's side is `src/scene/particles.ts`: each particle is
rolled once and its place is a closed form of time (drag, gravity,
flutter), drawn as tinted sprites of one shared picture per shape; with
`prefers-reduced-motion` a few appear and fade, still.

## Player options

`options` are what the player may set - Klondike's Draw (one or three) and
Hand (stock on the left or the right). Each has a name scripts read
(`options.draw`), a title, its choices (a value and what the player reads),
and what it starts as; the player's choice is kept in their browser by the
game's id (`playerOptions` in `runtime/session.ts`). A **Choice** widget on
a page shows an option's choices and sets it; `setOption(name, value)` does
too; the scene's `onOption({ name, value })` hears it. A scene can be
**mirrored** by an option (World Settings › Table › Mirrored): laid out
left for right while it has a value - zones, labels and felt buttons, repeats
the other way, fans turned round; a zone declared not to (Details ›
Mirrors - Klondike's columns) stays where it is - and turned round live when it changes:
the game plays on a copy of the scene, `mirrorScene` turns it (twice is as
it was), every zone is reshaped and its cards follow. An option a choice
sets, a scene is mirrored by, or a script reads cannot be deleted.

A pile can fan only its last few cards (`fanLast`, Details › Fan Only Last):
a draw-three waste shows its last three, the rest squared under them.

## Turns, a computer, and losing

![Crazy Eights playing in the editor: your turn against West and East, round 4](../docs/images/studio/turns.webp)

**Go Fish** (Card Games templates) is the turn-based example: two seats, you
and the computer, in turn order (World Settings › Turns), the computer's
hand hidden from you. On your turn you tap a card in your hand to ask for
its rank - the scene's `onTap` calls `ask(you, rank)`; given cards you go
again, else you go fish, and only fishing your wish keeps the turn
(`nextTurn()` passes it). The computer's seat has its own script: `aiTurn`
asks - first for ranks you have been heard asking for (it remembers them in
`state`), else the rank it holds most of - as long as it may, then
`nextTurn()`. A computer's turn is one undo step: undo goes back past it.
Books of four are laid on a pile fanned in groups (`fanEvery: 4`, Details ›
Fan In Groups Of: four squared, a gap between books). When every book is
made, `win(message)` or `lose(message)` ends it: `lose` is a game lost - a
`lost` event, the record's `result`, the scene's `onLose`, the banner - and
final (undo does not take it back). Crazy Eights loses with it when a
computer goes out first.

**Crazy Eights** is the example of the turn order. There are three seats,
you, West and East, played clockwise, and the two computers share one
brain script. A queen skips the next player (`turns.skip()`) and an ace
turns the order round (`turns.reverse()`). Both are worked out in the
discard pile's `passAfter`, and the computers play them first. A turn has
two phases, `play` and `drew`: drawing a card you could play moves on to
`drew` (`turns.nextPhase()`), and `onPhase` turns Draw into Pass. The
scene's `onTurnEnd` floats "Last card!" over a hand that is down to one.
The screen shows the direction of play and whose turn it is
(`{turns.direction === 1 ? '↻' : '↺'}`) and the round (`{turns.round}`).
Statistics count skips, reverses and the most rounds in a game.

**The turn order** is the engine's `Turns` (`src/table/turns.ts`), which
any felt game can use without the studio: seats in order, a direction of
play, rounds and a turn's declared phases, all plain data that is saved
with each undo step. Scripts get it as `turns`:

- `turns.current`, `turns.next`, `turns.after(n)`, `turns.direction`,
  `turns.round` (from 1), `turns.count` (turns begun), `turns.phase`,
  `turns.phases`.
- `turns.pass(seat?)` (the same as `nextTurn`), `turns.skip(n)` (an eight,
  a skip card), `turns.again()` (the same seat once more: its turn ends and
  begins), `turns.reverse()`.
- `turns.nextPhase()` (never past the last) and `turns.setPhase(name)`.
  The phases are declared in World Settings › Turns (draw, play, discard),
  and every turn starts at the first.

Passing tells the hooks in this order. First the seat's `onTurnEnd`, then
the scene's `onTurnEnd(seat)`, while `whoseTurn()` is still that seat. They
run as part of what passed the turn, so a computer's end of turn is in the
same undo step as the rest of its turn, and the next turn waits for an
async one to finish. Then `onRound(round)`, if the turn came round to the
first seat (by landing on it or being passed over it). Then the seat's
`onTurn` and the scene's `onTurn(seat)`, and for a computer its `aiTurn`.
`onPhase(phase, seat)` hears every phase after the first. Passing the turn
again from inside `onTurnEnd` is an error. The events `turn` (with `round`
and `count`), `turnEnd`, `round` and `phase` are recorded for statistics.

## Events and statistics

![The Statistics tab: the game's statistics on the left, its event log on the right](../docs/images/studio/statistics.webp)

Every game records everything that happens in it, in order
(`project/stats.ts` lists every kind and its fields): `game` (dealt),
`pickup`, `move` (with `by`: drag, flick, tap - a player's - or api, a
script's), `refuse`, `flip`, `tap`, `spawn`, `destroy`, `undo` and `redo`
(with how many steps), `turn`, `press`, `page`, `option`, `state` (a number
in `state` changing: `key`, `from`, `to`, `delta` - points scored), `won`
(`duration`, `moves`), and a script's own: `record('bonus', { points: 5 })`.
Events are history: undo does not unrecord a move; an undo is an event.
Dealing, undo and redo putting the table back are not plays and change no
`state` numbers' events. The scene's `onEvent(event)` hears each as it is
recorded.

Each game - its scene, deal, start, end, whether it was won, and every event
- is kept in the browser's IndexedDB by the project's id
(`runtime/records.ts`), saved as it goes: the editor's Play, the play page
and exported games record; a Devices preview does not (its page says it is
one). **Statistics** are declared over the events (the project's `stats`):
a name, the event, a measure - how many, the total of a number, the least,
the most, the last - and optionally one field that must have a value
("`move` where `by` is `drag`"). Scripts and templates read `stats.name`
(this game) and `allTime.name` (every game kept, worked out from their
events - a statistic declared today counts last week's games). The
**Statistics** tab declares them and shows the game in play's events live,
every game kept with every statistic, and every kind of event. A statistic
a script or template reads cannot be deleted. A **Statistics** widget (Place ›
Statistics) shows them to the player: a table of the statistics it names,
in its order, with this game's value, every game's, or both - Klondike's
Statistics page, from its main menu and its pause menu. (A page's middle
scrolls when what is in it is taller than the screen.) Klondike's menus show its
record: `{allTime.played} played · {allTime.wins} won · fastest
{clock(allTime.fastest)}`.

## The deal is seen

A board waits for card art before it draws a card (`waitForArt`), so a deal
run while faces are still being painted - a first load, a deck not drawn
before - plays unseen and the cards appear already dealt. `newGame` waits
for the engine's `cardsRevealed(board, cards)` (every card drawn, at most
ten seconds, said in the log if longer) before `setup()` deals.

## Undo

One player action is one undo step: a tap, a drop, a press of a felt or
screen button - with everything its hooks do, awaits and all, every hook
those set off, and the turn passed. The engine's `History.group(…, { join })`
makes the drop or tap that started it the step's first move; the runtime
(`runtime/game.ts`, `action()`) keeps the group open until the script's
work goes quiet - the hooks' promises, and the script's own `move`, `flip`,
`spawn`, `destroy` and `wait` even when a hook starts them without returning
them, settled, and a macrotask later nothing new started. While an action
is under way the table takes no more input, undo waits, and a computer's
turn waits to begin; a computer's turn is a step of its own, and undo never
stops inside one. A screen button can be an Undo or Redo (its action),
disabled when there is nothing to undo or redo.

## Seeing where cards can go

![Crazy Eights with Routes on: an arrow from your hand to the discard pile, where its cards could go now](../docs/images/studio/routes.webp)

**While making the game** - no game played - **Routes** (over the viewport)
draws an arrow from each zone to every zone its cards could ever reach by
the rules, and Details, for the selected zone, lists every zone with
*possible* (which cards, and when: "any card · when state.choosing is not
set"), *never* (and why: "stock has no drop rule") or *can't say* (and the
line of code that makes it so). It is worked out a moment after every
change (`runtime/reach.ts`):

- **Reading the code** (acorn): every script, for each value a `state` key
  is ever given (`state.suit = card.suit`: one of the suits), and the two
  rules of each pair - the source's canTake, the target's accepts - with
  every helper of the script they call, for what they read: which state
  keys and how (only as true or false, or compared with a rank or a suit,
  needs no more), the phase, `index`, and anything no list covers
  (`random()`, `Math.random`, `Date`).
- **Asking the rules**: the scene's real compiled rules, called on zones
  made up for every combination - each card of the decks, each top card or
  none, each person's turn, each phase, each listed state. The made-up
  zones and API note anything else a rule touches (a card under the top,
  how many cards a zone holds, a statistic), and that makes *never* into
  *can't say*. A column's runs are asked as its own canTake builds them, up
  to three cards.

Possible means some combination the rules let through, each value of which
the scripts can give - not proven to happen together. Never is exact unless
a reason says otherwise.

**While playing** in the editor, **Routes** (in the game's bar) draws an arrow
from each zone to every zone the rules let its cards go to right now, with
the cards that can make each move on the arrow (`Q♠ 3♠`, or a count). It
asks the same rules a drag does - the zone's drag mode, its `canTake` and
whose turn it is, then each other zone's `accepts` - so a computer's hand
that takes your cards, or a foundation that takes nothing, shows at a
glance. Nothing happens by itself here, and on a computer's turn there are
no arrows: none of it is yours to move. It is the engine's
`routeMap(board).show(table)` (and `routes(table)` for the data).

## Decks of any kind

![The Deck Editor: every card of the deck drawn as it plays, one card large, how its picture and words are drawn edited beside it](../docs/images/studio/deck-editor.webp)

A deck is a grid - its ranks by its suits - again for every pack, and then
whatever the game needs on top, all declared on the deck (Details, with the
deck chosen):

- **Suits of its own** - `stars`, with a glyph (★, any character) or a
  picture, inked like the four, and the colour it counts as: red, black or
  neither. A deck can be nothing but its own suits.
- **Ranks of its own** - `C` worth 11.5 sits between the jack and the queen;
  `rank(card)` answers its worth, and the grid is laid out by it.
- **Extra cards** - jokers (a red and a black, `rank: 'Joker'`, `suit: 'red'`),
  a `Wild`, a bonus: any rank, any suit or none, a colour and a worth. With no
  ranks or suits at all a deck is only its extras - an Uno-like deck.
- **Cards** - every kind of card in the deck, and how many a pack holds: 0
  takes the 2♦ out, 2 doubles the Q♠ (its second copy's id is
  `pack/spades-Q*2`). Choose one to draw it its own way: the engine's joker,
  a picture (filling the card, all of it on the paper, or the middle under
  the corners), words across it (WILD, +4), its own corner and ink.

**The Deck Editor** (the Decks tab, or Open Deck Editor in a deck's Details)
shows every kind of card in the deck - and its back - drawn by the engine on
a felt board exactly as it plays, grouped by suit with the extras last, each
with its count (a badge for 2 or more, hatched for none) and a dot when it is
drawn its own way. Choose a card, or many: Ctrl/Cmd adds one, Shift a run, a
suit's heading the whole suit, Select All the deck; arrow keys move along the
gallery. Whatever is chosen is shown big beside its back, and its settings
change every card chosen at once - how many a pack holds, how each is drawn.
`{rank}` (and `{suit}`) in a face's words or corner is each card's own, so
"every number as words" is one setting: `{rank}`. Choosing the back shows the
deck's look - theme, back, faces, paper, inks - the same panel as in Details.
The board draws; the buttons over it do the choosing, so the gallery is a
list to a keyboard and a screen reader too.

Every card carries what it counts as: `card.value` (what `rank` answers) and
`card.color` (`'red'`, `'black'`, `'none'`); `follows` alternates and matches
colours by it, and a card of neither colour alternates with nothing. Pictures
are kept in the project, drawn down to card size as they are chosen. In the
engine it is `CardStyle.faceArt` (by `suit|rank`: `{ kind: 'joker' }`,
`{ image, fit, title, index, ink }`), `CardStyle.backArt`, and `suitArt`
taking a URL or `'text:★'` beside the package's file names. A tutorial names
any card as `rank|suit`: `Joker|red`, `C|stars`, `Wild|`.

**Prism** (Card Games templates) is the example: its deck is nothing but its
own - suits `coral ●`, `amber ▲`, `teal ■`, `violet ◆` (a shape each, not
only a colour), ranks `0` and `1` beside the 2-9, `Skip`, `Turn` and `+2`,
one 0 and two of the rest in each colour, and four each of `Wild` and `+4`
as extras: 108. Every face is drawn as words (the number, big, in its
colour), the wilds over a picture, and the back is a picture too - SVG data:
URLs in the project. The rules are Crazy Eights' shape - match colour or
number, draw and play or Pass - with a +2 or +4 drawing the next player's
cards before passing over them, and a Last card! button: down to two on
your turn, press it before you play, or draw two when you get down to one.

<table><tr>
<td><img src="../docs/images/studio/prism.webp" alt="Prism playing: a deck of four colours with Skip, Turn and +2 cards"></td>
<td><img src="../docs/images/studio/hot-streak.webp" alt="Hot Streak playing: number cards and a ×2 dealt, Flip and Stay"></td>
</tr></table>

**Hot Streak** is the other: a deck with no suits at all, every card an extra
- `0` to `12`, as many of each as its number (counts), `+2` to `+10` and `x2`,
and three each of `Lock`, `Rush` and `Shield` over pictures: 94. Each number
is drawn as `{rank}` in a heavy sans in its own ink. On your turn Flip a card
onto your line or Stay and bank it; a number your line has already busts you,
seven different ones end the round with 15 more. Lock and Rush are aimed at
anyone still in (three buttons when it is yours to aim), a Shield saves one
bust. The computers count the deck: they stay when the chance of a repeat is
high for what they would lose. First to 200.
Its tutorial stacks the deck in its first step's script (twelve cards taken
off the stock and put back on top, in turn order), then has you play a round
for real: Flip, a ×2, a Shield, West's bust, the Shield saving yours, a Lock
you aim at East, and Stay.

## Chips

![The Chip Editor: the set's denominations, their colours, look, motion and physics, and a live table to try them on](../docs/images/studio/chip-editor.webp)

A project has one chip set, declared in `project.chips` and edited in the
**Chips** tab (Window › Chip Editor):

- **The set**: every denomination's worth, what is printed on it, its body,
  edge-spot, middle and word colours, and how many spots run round its edge.
  Start from Casino, Clay or Neon, or build one. Two chips worth the same, or
  one worth nothing, is a problem the log names.
- **Look**: a chip's size and thickness, and the angle chips are seen from.
  The table is drawn from straight above; chips alone are solids seen at this
  angle, so stacks stand up the screen.
- **Motion**: how long a chip flies, how high it arcs, the stagger between
  chips, and the drop and rock it lands with.
- **Physics**: gravity, bounce and friction on the felt and chip on chip, and
  how hard a knock is. A stack comes apart past friction's angle.

In the middle is a live table drawn with exactly these chips: a stack of
each, a bank, a bet circle and a pot. Drop, Drop Ten, Toss, Bet to Pot, Pay
Out, Nudge, Knock Over and Square Up try each move, and every chip can be
dragged (the ones on it come too), flicked, or flicked hard to be tossed.
Throw a stack hard and its chips fly apart, each on its own; **Thrown
stacks** says what happens when they stop - Normal: each chip lies where it
fell, no longer a stack; Sticky: they gather into a stack again where they
came down.
Changing the set rebuilds the table; everything else is felt on the next move.

## Animations

![The Animation Editor: a chip flip clip, its tracks and keys on a timeline, a chip stack previewing it](../docs/images/studio/animation-editor.webp)

The **Animations** tab (Window › Animation Editor) is the project's canned
animations: clips of keys, played on things without changing the game - the
players across the table flipping a chip, spinning one on its edge, riffling
the top of their stack while the human thinks; a card peeked at or tapped.
`project.animations` holds them (`src/project/animations.ts`), each an engine
`Clip` plus an id and a subject - what it is made for, `chips` (parts are the
chips of a stack, top first) or `cards` (a row, left to right).

- **Left**: the clips, by subject. *New from a preset* makes one sized to the
  project's chips: Flip, Twirl, Edge Spin, Cascade, Slide, Tap, Twist for
  chips; Peek, Tap, Wave for cards. Every preset is only keys.
- **Middle**: the subject drawn by the engine (a stack of the project's own
  chips at its view angle, or a row of cards) posed at the playhead; the
  transport (play, loop, speed, mirror); and the timeline - a row for every
  part's every moving channel, its keys as diamonds over the curve they
  make. Drag the ruler to scrub, drag a key to retime it (between its
  neighbours; shift for no snap), double-click a row to key it at the value
  it has there. Space plays, Home rewinds, Delete removes the picked key.
- **Right**: the clip (name, subject, length, parts), Add Track, the picked
  track (*Key at* the playhead), and the picked key (time, value, the ease it
  is reached by). A track that does not end at rest is flagged: it would pop.
- **Chips are solid.** A clip for chips is checked as it is edited: every part
  posed as it plays on a stack, every 10 ms, as the cylinder it is drawn as,
  against the other parts and the stack under them (`chipClipClashes`). Where
  one goes through another the timeline is red, the clip is marked in the
  list, the stage says *Clipping: parts 1 and 2* at the playhead - and the
  game cannot be exported until it is fixed (`project/clashes.ts`).
- **Play in Game** plays it the way a game does (`playClip`, through the
  animator); **Idle** plays every clip of the subject at random, with pauses
  (`idle`), as a waiting player would.

Games play them by script. `chips.stack('bank', { x, y, value: 500 })` puts a
stack of the project's chips on the felt (draggable, flickable, throwable;
`chips.move`, `chips.pay`, `chips.knock`, `chips.squareUp`);
`animate(target, 'helix', { mirror })` plays a clip on a stack (its top chips
are the parts), a chip, a zone (its cards) or a card; and
`fidget(target, ['twirl', 'flip'], { gap })` plays clips at random with pauses
until its handle is `stop()`ped - the computer players waiting their turn.
Chips are not undone, and a new game clears them (`src/runtime/chips-api.ts`).
`chips.drag(['bank2', 'main2'], { throw: false })` says which stacks a player
may move chips between by hand (none: `false`) - chips let go anywhere else
go back where they came from - and the scene's `onChips({ from, to, value })`
hears every such move. `chips.add('rack', { value })` puts new chips on a
stack - the house filling its rack, a player buying in. A stack's
`{ scale: 1.4 }` draws its chips larger, and `{ sorted: true }` keeps a column
a colour, as a player does, so the top of each is one chip to drag; a zone's
Card Size (Details) draws its cards larger - a player's own seat, nearest them.
![Blackjack at a full table in the editor: you and four computer players, chips on every spot, Hit, Stand, Double, Split and Surrender](../docs/images/studio/blackjack.webp)

The **Blackjack** example is a whole table on it: you and four computer
players - one by the book, one wild, one timid, one by gut - every bet in
chips: a main bet and Perfect Pairs, 21+3, Lucky Ladies and Buster side bets,
insurance and even money, doubling, splitting to four hands (aces once),
late surrender; blackjack 3 to 2, the dealer standing on all 17s. Your seat
is drawn larger than the rest. Bets open for the whole table at once: you
drag chips from your sorted bank onto your spots (and back off them) while
the computers bet theirs; Rebet puts last hand's bets down again and Deal
closes betting. The computers fidget with their chips while you decide. Its rules
- totals, the side bets' paytables, basic strategy - are a region of plain
functions at the top of its script, tested on their own
(`project/blackjack.spec.ts`).
Your stake carries over: each hand is recorded (`record('hand', { net })`),
and a game starts you with 1000 plus every hand won and lost before -
`allTime.net`, read once `await allTimeLoaded()` says the games kept are in.
The Records page is a statboard of it: hands, wins, blackjacks, side bets.
It opens on a main menu (Play, How to Play, Paytables, Options, Your
Record, and your stake), and a Menu button at the table pauses on the same
pages, plus New Game and Start Fresh (the stake back to 1000, the record
kept: `record('adjust')`). Options, kept on the device: the table's limits
(low 5-500 or high rollers 25-2500, the chip buttons with them), who sits
with you (four, two or none), the pace, basic-strategy hints in the status
line, table talk, chip tricks.
The computer players play their own tricks with a few chips beside their
banks (Riffle among them) and say things now and then, in the theme's
`talk` float style; the dealer re-racks the house's chips between hands
(`chips.colorUp`).

The **Chip Tricks** example shows it all off: three players fidgeting, and a
button for every trick on your own stack and on a row of cards.

## Tutorials

![Klondike's tutorial at step 3 of 10: the table darkened but for the ace and the foundations, a caption saying what to do](../docs/images/studio/tutorial.webp)

A scene's **Tutorials** tab holds walkthroughs that teach the rules one step
at a time, on a deal you choose. Each step darkens the table except what it
is about (zones, a copy of one, a card wherever it is, a button on the felt)
and puts its words beside it.

A step moves on when:

- **Next is pressed:** it only talks.
- **The player makes a move:** only that move can be made, from here to
  there and optionally with a named card. Every other card stays put and
  every other zone refuses it. It moves on by itself once the move lands.
- **The player taps a zone**, or **presses a button** (an eight's suit).
- **The computers have played:** computer turns wait through every other
  step, so they happen when a step talks about them.
- **A time has passed.**

A step's **script** runs, awaited, as the step begins, with the scene's
names and helpers in scope. Use it for scripted moves:
`await move(westHand.top, discard); nextTurn();`. With a fixed deal and
seed, the computers' own `aiTurn` plays the same way every time, so their
turns in a tutorial are known in advance.

**The deal** is the scene's own `setup()`, run from the tutorial's seed.
Afterwards, each zone listed gets its cards (bottom first, as
`3♣- K♠ 7♥+`; `+` is face up, `-` face down, nothing keeps the facing of
the place it goes to). Each card is swapped in from wherever it was. A
list that names every card on the table is laid out exactly. **Use the
table in play** captures a game being played. The deal happens behind a
curtain, so the swaps aren't seen. State that `setup()` worked out from
the cards it dealt (Crazy Eights' suit to follow) is worked out again in
the first step's script.

It is played from the tab's Play button, or from a page button whose
action is *Start a tutorial* (Klondike's main menu: Show Me How). Undo is
off throughout. When it ends, done or skipped, a fresh game of the scene
is dealt. Klondike and Crazy Eights each come with one
(`project/tutorial.ts`, `runtime/tutorial-run.ts`; the dark is felt's
`spotlightOf`).

## Trying it on every screen

![The Devices tab: Klondike on a phone held upright and on its side, at one scale, Check Layouts saying everything fits](../docs/images/studio/devices.webp)

The Devices tab plays the game on several screens at once - phones,
tablets, laptops, either way up, or a custom size - all at one scale, so
their sizes compare truly. Each is the exported player itself (the same
`player.js`, page and CSS an export ships), in an iframe of that size, so
the page sees a real 390 x 844 screen; only its loading differs (a `<base>`
for the art and fonts, the game from a blob: URL, so the preview's policy
allows blob: scripts). Each is playable. Check Layouts looks at every
device's page as it is and says what does not fit: the board or a widget
off the screen, the screen covering the board (laid out around it), buttons
under 44px, cards drawn under 40px. Previews reload as you edit. Which
devices are shown is an editor preference, kept in this browser, not in
the project (`app/shared/device-preview.ts`, `app/editor/devices-panel.ts`).

## Layouts for every screen

![Blackjack played in the editor with the play area as narrow as a phone: the Tall layout, the dealer at the top, your seat across the bottom](../docs/images/studio/layout-tall.webp)

A scene has one set of things - zones, felt marks, screen widgets, points -
and its own layout of them. A **layout** (World Settings › Layouts) is that
same set laid out again for a narrower screen: `{ name, maxAspect, board,
zones, labels, widgets, points }` in `project/layouts.ts`, keeping only what
it changes - a zone's place, gaps, step, fan and card size; a mark's place,
size, turn, curve, or that it is not shown; a widget's dock and style; a
point's place and size. Nothing is added or taken away, so scripts find the
same names in every layout.

A game uses the narrowest layout its screen fits (`layoutFor`: at most
`maxAspect` as wide as tall), or the scene's own on a wider screen, and lays
the table out again whenever the screen crosses over - a phone turned, a
window resized - mid-hand: the board resized, zones reshaped (their cards
follow), the felt repainted, widgets re-docked, stacks at points moved and
resized, and the scene's `onLayout({ name })` told. Scripts read
`layout.name`.

**Points** (World Settings › Points; targets in the viewport) are named
places that are not zones: `points.bank2` is `{ x, y, scale }`, and
`chips.stack('bank2', { at: 'bank2' })` stacks chips there, drawn at the
point's scale, moved with it by a layout.

In the editor, choosing a layout (World Settings, or the viewport's toolbar)
shows the scene as it lays it out; whatever is moved or resized then - the
table's size too - is kept in the layout, and Details says what it keeps of
the selection, with a button to put it back as the scene's own. Blackjack
has a Tall layout for a phone held up: the dealer at the top, the computer
players down either side drawn smaller, your seat across the bottom drawn
larger still, the numbers in one small row. Its spec checks that no hand of
three cards is dealt over another seat's betting circles, in either layout.

## Nothing implicit

Everything that shapes a game is declared, and visible where it is
declared: where the game opens, where every button goes, where a script
may go, whose turn is first, whose eyes the screen is, which deck a card is
of, where a deck starts. Nothing is inferred (no reading script text for
links, no "the first one" by default, no fallback hooks). Every reference
names something that exists (`projectProblems`): deleting a page or scene
takes away what led to it and says so in the log; a file with a reference
to nothing is refused, never mended.

## Notes

- `public/cards` and `public/fonts` are symlinks into `../assets`; angular.json
  sets `followSymlinks`, since asset inputs must be inside the workspace.
- `noPropertyAccessFromIndexSignature` is off: it would apply to the engine's
  own source, which is compiled here too.
- The theme is dark-only with `theme-type: dark`, so Material emits plain
  colours rather than `light-dark()` - the local headless Chrome (100)
  cannot read `light-dark()`, and with it every Material colour vanished.
- Hands fan in **degrees** (`step`, `maxSpread`), piles in board units.
- A `<select>` whose options come from `@for` must mark the chosen option
  with `[selected]`: a `[value]` on the select is applied before the options
  exist and is lost.
- A new script API name can break a saved script that declares the same
  name (it did: `show`, which Crazy Eights and Blackjack both define, became
  `showPage`). Prefer specific names for new API.
- Nothing a game says may move its board: the status line has a fixed height
  (two lines, longer cut short), the room kept for the screen's rows never
  shrinks while the screen keeps its size, and a live template shows nothing
  until its first value - never its `{braces}`, which would wrap a row.
- Hidden zones use the engine's `CardSprite.setDisplayFace(false)`: the
  card's own `faceUp` is untouched, so the owner and the script still see it.
