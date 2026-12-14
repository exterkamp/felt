import { Component } from '@angular/core';
import { OBJECT_HOOKS, type ObjectKind, SCENE_HOOKS, SELF_DOC } from '../../project/hooks';

// The scripting reference, in the editor's Reference tab. Kept in step
// with runtime/game.ts (the API) and project/compile.ts (the hooks).

const API: [string, string][] = [
  ['stock, column …', 'Every zone, by its name. A zone with copies is a list: column[0] … column[6].'],
  ['zone.cards / .size / .empty', 'Its cards (bottom first), how many, whether there are none.'],
  ['zone.top / .topCard', 'The card in front: to move or flip / its data (suit, rank, faceUp).'],
  ['zone.owner', 'The seat that owns it, or undefined: everyone\'s.'],
  ['zone.put(cards)', 'Puts cards there at once, no flight - for setting up.'],
  ['move(cards, zone, opts?)', 'Moves a card, a list, or a whole zone\'s cards to a zone. Awaitable. opts: delay, duration, arc, spins. Rules are not asked: the script is the referee.'],
  ['canMove(cards, zone, from?)', 'Whether the zone\'s accepts rule would take these cards from a player.'],
  ['firstAccepting(zones, card, from?)', 'The first zone that would take the card, by its rules.'],
  ['flip(card, faceUp?)', 'Turns a card over, or to the side asked for. Awaitable.'],
  ['pack, shoe … (decks)', 'Every deck, by its name: .cards() its cards to deal again, .fresh() a whole new set never seen before, .home, .inPlay, .size. decks lists them.'],
  ['spawn(face, zone, opts)', 'Makes a new card and flies it to a zone: a copy of a card (of its deck), or { suit, rank } with opts.deck naming the deck. opts: deck, from (a point), faceUp, and move\'s. Resolves with the card. Undo takes it away; redo brings it back.'],
  ['destroy(cards, opts?)', 'Takes cards out of play - one, a list, or a zone\'s - fading them. Undo brings them back.'],
  ['deckOf(card) / card.deck', 'The deck a card is from / its name.'],
  ['shuffle(list)', 'A shuffled copy, by the game\'s seeded random.'],
  ['rank(card)', '1 for an ace … 13 for a king - a deck\'s own ranks and extra cards, what the deck says they are worth. card.value is the same.'],
  ['isRed(card) / isBlack(card)', 'The colour it counts as. colorOf(card) is \'red\', \'black\' or \'none\' (a suit of the deck\'s own, a wild); sameColor(a, b) compares two - never for \'none\'.'],
  ['follows(card, top, rule?)', 'Whether card may go on top. rule: { by: \'down\'|\'up\'|\'same\'|\'any\', suit: \'alternate\'|\'same\'|\'color\'|\'any\', wrap }. Default: one rank down, any suit.'],
  ['inSequence(cards, rule?)', 'Whether cards are all face up, each following the one before by rule.'],
  ['card.suit / .rank / .faceUp', '\'spades\' \'hearts\' \'diamonds\' \'clubs\' or the deck\'s own (\'stars\'; \'red\' for the red joker; \'\' for none) / \'A\' \'2\' … \'K\' or its own (\'C\', \'Joker\', \'Wild\') / true or false.'],
  ['seats / you, computer …', 'Every seat in turn order, and each by its name: .title, .ai, .index, .zones.'],
  ['whoseTurn()', 'The seat whose turn it is (undefined without seats).'],
  ['nextTurn(seat?)', 'Passes the turn to the next seat, or the one given.'],
  ['score.text / .color / .visible', 'A label with a name is the script\'s to change.'],
  ['moves.text / .value / .visible / .enabled', 'A screen widget, by its name. Its words are templates - Moves {state.moves} - kept up to date by themselves; setting .text or .value fixes them (null: back to the template).'],
  ['button.text / .enabled / .visible', 'Every button, by its name.'],
  ['showPage(page) / hidePage(page?)', 'Only along a script link (the Flow tab: drag a node\'s + script link onto the page) from the scene in play or a page open over it - so the flow graph shows every way there is. Opens a page (mainMenu, gameOver) over everything; closes one - with none given, the one on top. page.open says whether it is; page.items.title is one of its widgets.'],
  ['goto(scene)', 'Plays a scene, by its name, dealt afresh - the scene in play too: a new game. Along a script link, as showPage.'],
  ['self', 'In an object\'s script: that object.'],
  ['state', 'Your game\'s own values (score, moves), shared by every script. Kept with every undo step, as are turns, labels and buttons. (A variable an object\'s script declares itself is not undone.)'],
  ['say(text)', 'Sets the status line.'],
  ['float(text, at, style)', 'An effect: words rising off a zone, a card or a point { x, y } - float(\'+1\', to, \'gain\') - in a float style of the theme (UI Design), named. Effects are not undone or replayed.'],
  ['banner(text, style)', 'An effect: a banner over the table - banner(\'You win!\', \'callout\') - in a banner style, which says where and for how long.'],
  ['burst(at, effect)', 'Particles: a particle effect of the game\'s (the Particles tab), named - burst(to, \'confetti\') - let out at a zone, a card or a point. Resolves when the last has gone: await it to let it be seen.'],
  ['chips.stack(name, { x, y, value })', 'Chips: a stack of the project\'s chips (the Chips tab), named, on the felt - an amount made up in its chips, or chips: [25, 25, 5]. chips.move(from, to, count?), chips.pay(from, to, amount), chips.knock(stack, towards), chips.squareUp(), chips.colorUp(stack), chips.add(stack, { value }), chips.drag(stacks). Every chip can be dragged, flicked and thrown. Not undone; a new game clears them.'],
  ['animate(target, name, { mirror, speed }?)', 'An animation of the project\'s (the Animations tab), named, played on a stack (its top chips are the parts), a chip, a zone (its cards, left to right) or a card. Resolves when it is done; leaves everything where it was.'],
  ['fidget(target, names?, { gap })', 'Animations played at random on a target, with pauses between (gap: [1200, 4200] ms) - a player waiting at the table. Every one of the project\'s by default. Answers a handle: .stop(). A new game stops it.'],
  ['options.name / setOption(name, value)', 'The player\'s options (World Settings › Player Options): options.draw is \'1\' or \'3\'. Kept on their device. A Choice widget on a page sets one; so does setOption. onOption({ name, value }) hears it.'],
  ['lose(message?)', 'Ends the game as lost - the computer went out first - with what the player is told; onLose hears it. Final: undo does not take it back.'],
  ['stats.name / allTime.name', 'A statistic (the Statistics tab): this game\'s, and over every game kept in this browser - in a script or a template: {allTime.wins} won.'],
  ['await allTimeLoaded()', 'Resolves once every game kept in this browser has been read: allTime counts them from then. A setup that starts from a lifetime number - a bankroll - awaits it first.'],
  ['record(name, fields)', 'Records an event of your own - record(\'bonus\', { points: 5 }) - for statistics over record:bonus. Every other event (moves, flips, undos, a score changing) is recorded by itself; onEvent(event) hears each.'],
  ['glow(at, style)', 'An effect: a zone or a card lit for a moment, in a glow style. Resolves once it has faded.'],
  ['log(…)', 'Writes to the Output Log.'],
  ['wait(ms)', 'Resolves after a while: await wait(300).'],
  ['random()', 'The game\'s seeded random number, 0 to 1.'],
  ['win(message?)', 'Ends the game as won, whatever isWon says.'],
];

const HOOKS: [string, string][] = SCENE_HOOKS.map((h) => [`${h.name}(${h.params})`, h.doc]);
const KIND_TITLES: Record<ObjectKind, string> = { zone: 'A zone', label: 'A label', button: 'A button', seat: 'A seat', deck: 'A deck', widget: 'A screen widget', page: 'A page' };
const OBJECTS = (Object.keys(OBJECT_HOOKS) as ObjectKind[]).map((kind) => ({
  title: KIND_TITLES[kind], self: SELF_DOC[kind],
  hooks: OBJECT_HOOKS[kind].map((h) => [`${h.name}(${h.params})`, h.doc] as [string, string]),
}));

const RULES: [string, string][] = [
  ['accepts', 'cards, zone, from, index, top - may a player drop these cards here? top is the zone\'s top card, or undefined.'],
  ['canTake', 'cards, zone, index, top - may a player pick these up? cards is what would be carried.'],
];

const KEYS: [string, string][] = [
  ['ctrl+enter', 'Play / stop'], ['ctrl+z, ctrl+shift+z', 'Undo, redo (the game\'s, while playing)'],
  ['ctrl+d', 'Duplicate the selection'], ['arrows', 'Nudge (shift: ×10)'], ['Delete', 'Remove the selection'],
  ['ctrl+s', 'Save now (it saves as you go anyway)'],
];

@Component({
  selector: 'app-reference-panel',
  template: `
    <h4>How a game is made</h4>
    <p>
      A scene is a table: zones (piles and hands), labels and buttons laid out on the felt. Each zone says how its
      cards land and what may be picked up from it; its rules say what a player may drop on it. The scene's script
      deals and reacts to taps, presses and moves. Dragging, the drop outline, sending back a card that may not go,
      carrying a run of cards, and undo are the engine's.
    </p>
    <p>
      With seats (World Settings), the game has turns: a person may only touch everyone's zones and their own, and
      only on their turn. A hidden zone shows its faces only to its owner. A computer seat plays by your
      <code>aiTurn</code>.
    </p>
    <h4>Scripts</h4>
    <p>
      The scene has a script, and so can every zone, label, button and seat (Details › Script, or double-click it
      in the Outliner). The scene's script holds the deal, the win and the helpers everything shares. An object's
      script holds what that object does, with <code>self</code> for the object; it can call the scene script's
      helpers and use <code>state</code>. When something happens the object's hook runs first and then the
      scene's - unless the object's returns <code>true</code> (from a plain, not async, function): handled.
    </p>
    <h4>UI theme</h4>
    <p>
      Every screen and page widget is drawn in a named style from the project's theme (the UI Design tab). Pick it in
      the widget's Details; give a widget its own colour only to make it stand out. Edit the style and every widget in
      it changes.
    </p>
    <h4>Undo</h4>
    <p>
      Each thing a player does - a tap, a drop, a press - is one undo step, with all its hooks do: their awaits, the
      moves and flips they start, the turn they pass. Await your moves (or return the promise) and the whole chain is
      that one step. A computer's turn is a step of its own. A button whose action is Undo or Redo is disabled when
      there is nothing to undo or redo.
    </p>
    <h4>Scene hooks</h4>
    <dl>@for (r of hooks; track r[0]) { <dt>{{ r[0] }}</dt><dd>{{ r[1] }}</dd> }</dl>
    @for (o of objects; track o.title) {
      <h4>{{ o.title }}'s hooks <span class="self">self: {{ o.self }}</span></h4>
      <dl>@for (r of o.hooks; track r[0]) { <dt>{{ r[0] }}</dt><dd>{{ r[1] }}</dd> }</dl>
    }
    <h4>Zone rules - in Details › Rules</h4>
    <dl>@for (r of rules; track r[0]) { <dt>{{ r[0] }}</dt><dd>{{ r[1] }}</dd> }</dl>
    <p>A rule is one expression, like <code>rank(cards[0]) === 13</code>, or statements with a <code>return</code>.
      It can call any function your script declares. Rules judge the player only: the script's own
      <code>move()</code> is not checked.</p>
    <h4>What scripts can use</h4>
    <dl>@for (r of api; track r[0]) { <dt>{{ r[0] }}</dt><dd>{{ r[1] }}</dd> }</dl>
    <h4>Keys</h4>
    <dl>@for (r of keys; track r[0]) { <dt>{{ r[0] }}</dt><dd>{{ r[1] }}</dd> }</dl>
  `,
  styles: `
    :host { display: block; padding: 6px 8px 12px; font-size: 11.5px; }
    h4 { margin: 10px 0 3px; font-size: 11.5px; font-weight: 600; color: #e0e0e0; padding: 2px 6px; background: var(--ue-panel-2); }
    h4:first-child { margin-top: 0; }
    h4 .self { font-weight: 400; color: var(--ue-text-3); margin-inline-start: 6px; }
    p { margin: 3px 0; color: var(--ue-text-2); line-height: 1.45; }
    dl { display: grid; grid-template-columns: auto 1fr; gap: 2px 8px; margin: 2px 0; }
    dt { font: 11px/1.5 var(--ue-mono); color: #9cdcfe; }
    dd { margin: 0; color: var(--ue-text-2); line-height: 1.5; }
    code { font: 11px var(--ue-mono); color: #e0e0e0; }
    @container (max-width: 22rem) { dl { grid-template-columns: 1fr; } dd { margin-block-end: 4px; } }
  `,
  host: { style: 'container-type: inline-size' },
})
export class ReferencePanel {
  protected readonly api = API;
  protected readonly hooks = HOOKS;
  protected readonly objects = OBJECTS;
  protected readonly rules = RULES;
  protected readonly keys = KEYS;
}
