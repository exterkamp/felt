# felt

**A WebGL2 engine for card games, and nothing else.**

Every card on the table is one instance of one draw call. Cards lift, tip,
bend and fly in real perspective, and a table nothing is moving on draws
nothing at all. It is 21 kB gzipped, with no dependencies.

**[Play with the demos →](https://exterkamp.github.io/felt/)**

<table>
  <tr>
    <td><img src="docs/images/blackjack.png" width="200" alt="A blackjack table painted on the felt, with cards dealt"></td>
    <td><img src="docs/images/craps.png" width="200" alt="A craps layout painted on the felt"></td>
    <td><img src="docs/images/parlour.png" width="200" alt="A burgundy table with a guilloché rosette, a Greek key border and seigaiha waves"></td>
    <td><img src="docs/images/holdem.png" width="200" alt="Hold'em dealt to four seats"></td>
  </tr>
  <tr>
    <td><img src="docs/images/tap-to-move.png" width="200" alt="Solitaire columns with a hint lit on a card and its destination"></td>
    <td><img src="docs/images/pieces.png" width="200" alt="Chip stacks, a dealer button, dice and a cribbage peg board"></td>
    <td><img src="docs/images/readouts.png" width="200" alt="A timer, a score and a toast over a table"></td>
    <td><img src="docs/images/riffle.png" width="200" alt="Two packets of cards bending as they riffle together"></td>
  </tr>
</table>

## What you get

- **Cards that feel physical.** You can throw, flick, flip, riffle and fan
  them. A dragged card lifts and leans into the pull.
- **Any deck.** Twelve deck themes, three face layouts, and cards of a
  game's own: `CardStyle.faceArt` draws any `suit|rank` as the built-in
  joker, a picture or words; `backArt` puts a picture on the back; and
  `suitArt` takes a URL or a character (`'text:★'`) for a suit the package
  has never heard of. Unknown ranks and suits still paint, as their index
  and one big glyph.
- **A table to build games on.** Zones own their cards and rules decide what
  can move where. Drag, flick and tap-to-move all ask those rules, and
  `sync` shows a game state that lives anywhere. `routes(table)` lists
  every move the rules allow right now, and `routeMap(board)` draws them
  as arrows, for debugging.
- **Game plumbing.** Undo and redo, saves that resume on reload,
  selection and hints, turns (`Turns`: passing, skipping, reversing, rounds
  and a turn's phases), and readouts, toasts and screen-reader
  announcements. For tutorials, `spotlightOf(board)` darkens the table
  except for holes cut round zones, cards or rectangles. The holes follow
  their targets and take the pointer, and a caption with Back and Next sits
  where it covers none of them.
- **More than cards.** Chips that make change, drawn as solids at their own
  angle and landing under physics; a dealer button, seeded dice and a
  cribbage peg board.
- **Paint for the felt.** Lettering, outlines, SVG art and nine classic
  borders, enough for blackjack, baccarat and craps layouts.
- **A real engine.** One loop, scenes, the page lifecycle, lost-context
  recovery, and a deterministic simulation for lockstep multiplayer.

## felt studio

[`studio/`](studio/README.md) is an editor for making whole games on felt
in the browser, with no code outside it. You lay out the table, script its
rules, design its menus, play it, and export it as a web page or a desktop
app.

<table>
  <tr>
    <td><img src="docs/images/studio-editor.png" width="420" alt="The studio editing the Blackjack table: the outliner on the left, the table in the viewport, the selected widget's details on the right"></td>
    <td><img src="docs/images/studio-blackjack-phone.png" width="150" alt="Blackjack on a phone held upright: the dealer at the top, four computer players down the sides, your larger seat across the bottom"></td>
  </tr>
</table>

<table>
  <tr>
    <td><img src="docs/images/studio/flow.webp" width="200" alt="The Flow tab: pages and the table as a graph"></td>
    <td><img src="docs/images/studio/deck-editor.webp" width="200" alt="The Deck Editor: every card drawn as it plays"></td>
    <td><img src="docs/images/studio/chip-editor.webp" width="200" alt="The Chip Editor: denominations, look, motion and physics"></td>
    <td><img src="docs/images/studio/animation-editor.webp" width="200" alt="The Animation Editor: a chip flip on a timeline"></td>
  </tr>
  <tr>
    <td><img src="docs/images/studio/devices.webp" width="200" alt="The Devices tab: one game on several screens at once"></td>
    <td><img src="docs/images/studio/ui-design.webp" width="200" alt="The UI Design tab: the theme's styles"></td>
    <td><img src="docs/images/studio/routes.webp" width="200" alt="Routes: arrows where cards could go now"></td>
    <td><img src="docs/images/studio/tutorial.webp" width="200" alt="A tutorial step: the table darkened but for what to touch"></td>
  </tr>
</table>

- **A scene is a table of declared things.** It has zones with their
  rules, felt markings, screen widgets, seats and decks. Each one can have
  its own script hooks (`onTap`, `onPress`, `aiTurn`, ...).
- **Pages and flow.** Menus, rules and game-over pages are linked in a
  graph, so every way a player can move between screens is visible.
- **Editors for everything a game needs**: decks of any kind (cards of
  your own, numbers, colours), a chip set with its physics, canned
  animations, particles, tutorials, statistics and the UI theme.
- **Every screen.** The Devices tab plays the game on several phones,
  tablets and laptops at once. A scene can have **layouts** for narrower
  screens, such as a phone held upright, which move and resize its things
  without adding or removing any. A game lays itself out again when the
  phone turns, even mid-hand.
- **Examples made in it**: Klondike, Crazy Eights, Go Fish, Prism, Hot
  Streak, and Blackjack at a full table. In Blackjack you bet by dragging
  chips onto the felt while the computer players bet theirs, with side bets
  and splits.

```bash
cd studio && npm install
scripts/serve.sh               # the studio at localhost:4392 (PORT=... for another)
```

## Fast

Measured by the bench (`demo/bench.html`) against
[phaser-card-engine](https://github.com/exterkamp/phaser-card-engine), on the
same table with every card moving every frame:

| 2080 cards | felt | phaser-card-engine |
| --- | ---: | ---: |
| JavaScript a frame | **1.5 ms** | 60 ms |
| Making the cards | **62 ms** | 2330 ms |
| Memory | **11 MB** | 54 MB |

## How it fits together

```mermaid
flowchart TB
  game["Your game"]
  subgraph build["What games build on"]
    table["Table<br/>zones · rules · moves · sync"]
    play["Selection & highlights<br/>History & saves"]
    ui["Readouts · toasts<br/>announcements"]
    pieces["Pieces<br/>chips · dice · pegs"]
    paint["Felt paint<br/>words · SVG · borders"]
  end
  subgraph scene["The board"]
    board["Board<br/>nodes · input · pick-up"]
    anim["Animator & tweens<br/>throws · flips · flicks"]
    sheets["Card sheets<br/>faces & backs painted once per look"]
  end
  subgraph gpu["The GPU"]
    atlas["Atlas<br/>one texture array"]
    renderer["Renderer<br/>one instanced draw"]
  end
  engine["Engine<br/>loop · clock · scenes · lifecycle · Simulation"]
  core["core<br/>cards · stacks · hands · faces · shuffles (runs in node)"]

  game --> build --> scene --> gpu
  engine -. drives .-> scene
  core -. geometry & rules .-> build
```

Each frame, the input and the game's update move cards and the Animator adds
its offsets. Any card face not painted yet is painted into the atlas. Every
card then becomes 32 floats in one instance buffer, and one draw call puts
the table on screen.

```mermaid
flowchart LR
  input["Input & update"] --> animator["Animator offsets"] --> prepass["Paint missing faces"] --> write["Write instances"] --> draw["1 draw call"]
```

## Install

```bash
npm install @exterkamp/felt
```

The card art and fonts ship in the package under `assets/`. Serve
`node_modules/@exterkamp/felt/assets/cards` at `/cards` (or call
`setCardAssetBase('/static/cards')`), the same way you would copy any static
asset. The court and image workers start from blob URLs, so a page with a
Content Security Policy needs `worker-src blob:`.

## Quick start

```ts
import { createBoard, createTable, shuffledDeck } from '@exterkamp/felt';

const board = createBoard({ parent: 'board', width: 480, height: 640, backgroundColor: '#13463a' });
const table = createTable(board);
const deck = table.pile({ id: 'deck', x: 240, y: 120, faceUp: false });
const hand = table.hand({ id: 'hand', x: 240, y: 560, faceUp: true });

deck.put(shuffledDeck());
await table.deal(deck, [hand], { rounds: 5 });
table.draggable();
```

```bash
npm install && npm run demo    # the demos at localhost:4390
npm test                       # typecheck and 564 specs
```

**[The guide](docs/guide.md)** covers each part in depth.
[`docs/runtime.md`](docs/runtime.md) explains how the engine was designed.

## Licence

CC0. The court art is Dmitry Fomin's CC0 English pattern, and the fonts are
OFL and Apache-2.0; see [`ATTRIBUTION.md`](ATTRIBUTION.md).
