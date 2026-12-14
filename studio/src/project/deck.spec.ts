import { describe, expect, it } from 'vitest';
import { deckCards, deckFaces, deckProblems, faceKey, faceLabel, jokerExtras, newFace, rankValueIn, readFace, suitColor } from './deck';
import { type DeckDoc, newDeck, readProject, sceneDeck } from './project';
import { hotStreak, klondike, prism } from './examples';
import { compileScene } from './compile';
import { cardHelpers as helpers } from '../runtime/helpers';

/** The helpers take the engine's cards; a deck's cards are those with any suit. */
const cardHelpers = helpers as unknown as Record<keyof typeof helpers, (...args: unknown[]) => unknown>;
import { deckStyle } from '../runtime/deck-style';
import { parseCard, cardText } from './tutorial';

// Decks: the grid, cards taken out and doubled, a deck's own suits and
// ranks, extras like jokers - and what each counts as to a rule.

const deck = (over: Partial<DeckDoc> = {}): DeckDoc => ({ ...newDeck(), id: 'd', ...over });

describe('deck contents', () => {
  it('is the 52 by default, in suit then rank order', () => {
    const cards = deckCards(deck());
    expect(cards).toHaveLength(52);
    expect(cards[0]).toMatchObject({ id: 'd/spades-A', value: 1, color: 'black' });
    expect(cards[51]).toMatchObject({ id: 'd/clubs-K', value: 13, color: 'black' });
  });

  it('takes a card out, and doubles one, by its count', () => {
    const d = deck({ counts: { [faceKey('diamonds', '2')]: 0, [faceKey('spades', 'Q')]: 2 } });
    const cards = deckCards(d);
    expect(cards).toHaveLength(52);
    expect(cards.some((c) => c.suit === 'diamonds' && c.rank === '2')).toBe(false);
    const queens = cards.filter((c) => c.suit === 'spades' && c.rank === 'Q');
    expect(queens.map((c) => c.id)).toEqual(['d/spades-Q', 'd/spades-Q*2']);
    // Every id its own, across packs too.
    const two = deckCards({ ...d, packs: 2 });
    expect(new Set(two.map((c) => c.id)).size).toBe(104);
    expect(two.some((c) => c.id === 'd/spades-Q~2*2')).toBe(true);
  });

  it('adds jokers - a red and a black a pack - that count as their colour and are worth 0', () => {
    const j = jokerExtras();
    const d = deck({ extras: j.extras, faces: j.faces, packs: 2 });
    const cards = deckCards(d);
    expect(cards).toHaveLength(108);
    const jokers = cards.filter((c) => c.rank === 'Joker');
    expect(jokers.map((c) => c.id)).toEqual(['d/red-Joker', 'd/black-Joker', 'd/red-Joker~2', 'd/black-Joker~2']);
    expect(jokers[0]).toMatchObject({ color: 'red', value: 0 });
    expect(cardHelpers.isRed(jokers[0])).toBe(true);
    expect(cardHelpers.isBlack(jokers[1])).toBe(true);
    expect(faceLabel(d, 'red', 'Joker')).toBe('Joker (red)');
  });

  it("has suits and ranks of its own, each counting as the deck says", () => {
    const d = deck({
      suits: ['spades', 'stars'], ranks: ['10', 'C', 'J'],
      customSuits: [{ id: 'stars', symbol: '★', image: '', color: 'none', ink: '#d8a838' }],
      customRanks: [{ id: 'C', value: 11.5 }],
    });
    const cards = deckCards(d);
    // The knight between the jack and the queen, by its value; the stars after the spades.
    expect(cards.map((c) => `${c.rank}${c.suit[0]}`)).toEqual(['10s', 'Js', 'Cs', '10s', 'Js', 'Cs']);
    const knight = cards.find((c) => c.rank === 'C' && c.suit === 'stars')!;
    expect(cardHelpers.rank(knight)).toBe(11.5);
    expect(cardHelpers.colorOf(knight)).toBe('none');
    expect(suitColor(d, 'stars')).toBe('none');
    expect(rankValueIn(d, 'J')).toBe(11);
    expect(faceLabel(d, 'stars', 'C')).toBe('C★');
    // A suit that is neither colour alternates with nothing.
    const tenSpades = cards[0];
    expect(cardHelpers.follows(knight, { ...tenSpades, faceUp: true }, { by: 'any', suit: 'alternate' })).toBe(false);
  });

  it('can be nothing but extras - a deck of its own cards', () => {
    const d = deck({
      ranks: [], suits: [],
      extras: [{ rank: 'Wild', suit: '', color: 'none', value: 50 }, { rank: 'Skip', suit: '', color: 'none', value: 20 }],
      counts: { [faceKey('', 'Wild')]: 4, [faceKey('', 'Skip')]: 8 },
    });
    expect(deckCards(d)).toHaveLength(12);
    expect(deckCards(d)[0].id).toBe('d/Wild');
    expect(deckCards(d)[4].id).toBe('d/Skip');
    expect(deckProblems(d)).toEqual([]);
  });

  it('says what is wrong, without refusing the deck', () => {
    const d = deck({
      customSuits: [{ id: 'Bad Name', symbol: '', image: '', color: 'none', ink: '' }],
      customRanks: [{ id: 'K', value: 13 }],
      extras: [{ rank: 'A', suit: 'spades', color: 'black', value: 1 }, { rank: 'X', suit: '', color: 'none', value: 0 }, { rank: 'X', suit: '', color: 'none', value: 0 }],
    });
    const problems = deckProblems(d).join('\n');
    expect(problems).toMatch(/Bad Name/);
    expect(problems).toMatch(/two ranks called K/);
    expect(problems).toMatch(/already/);
    expect(problems).toMatch(/there twice/);
    expect(deckProblems(deck({ ranks: [], suits: [] }))).toEqual([expect.stringMatching(/no cards/)]);
  });

  it('lists every kind of card with its count, the grid then the extras', () => {
    const j = jokerExtras();
    const faces = deckFaces(deck({ extras: j.extras, counts: { [faceKey('red', 'Joker')]: 3 } }));
    expect(faces).toHaveLength(54);
    expect(faces.at(-2)).toMatchObject({ key: 'red|Joker', count: 3, extra: true });
  });
});

describe('a deck saved and read back', () => {
  it('keeps its own suits, ranks, extras, counts, faces and look', () => {
    const project = klondike();
    const d = project.scenes[0].decks[0];
    Object.assign(d, {
      suits: [...d.suits, 'stars'], ranks: [...d.ranks, 'C'],
      customSuits: [{ id: 'stars', symbol: '★', image: '', color: 'red', ink: '' }],
      customRanks: [{ id: 'C', value: 11.5 }],
      ...jokerExtras(),
      counts: { 'hearts|2': 0 },
      backImage: 'data:image/png;base64,AAAA', faceStyle: 'standard', paper: '#f2e6cd', redInk: '#aa0000', blackInk: '',
    });
    d.faces['spades|K'] = { ...newFace('picture'), image: 'data:image/png;base64,BBBB', fit: 'art' };
    const back = readProject(JSON.parse(JSON.stringify(project)));
    const again = back.scenes[0].decks[0];
    expect(again).toEqual(d);
    expect(sceneDeck(again)).toHaveLength(5 * 14 - 1 + 2);
  });

  it('reads an old deck - no extras, no counts - as it always was', () => {
    const project = klondike();
    const raw = JSON.parse(JSON.stringify(project));
    for (const k of ['customSuits', 'customRanks', 'extras', 'counts', 'faces', 'backImage', 'faceStyle', 'paper', 'redInk', 'blackInk']) delete raw.scenes[0].decks[0][k];
    const back = readProject(raw);
    expect(sceneDeck(back.scenes[0].decks[0])).toHaveLength(52);
  });
});

describe('a deck as the engine draws it', () => {
  it("gives its own suits a glyph and an ink, and its faces' art", () => {
    const j = jokerExtras();
    const d = deck({
      customSuits: [{ id: 'stars', symbol: '★', image: '', color: 'none', ink: '#123456' }, { id: 'moons', symbol: '', image: 'data:image/png;base64,CCCC', color: 'red', ink: '' }],
      extras: j.extras, faces: { ...j.faces, 'spades|A': newFace('standard') },
      backImage: 'data:image/png;base64,DDDD', paper: '#eeeeee', faceStyle: 'jumbo', redInk: '#990000',
    });
    const style = deckStyle(d);
    expect(style.suitArt?.['stars']).toBe('text:★');
    expect(style.suitArt?.['moons']).toBe('data:image/png;base64,CCCC');
    expect(style.suitArt?.['spades']).toBe('spade');
    const ink = style.ink as (suit: string) => number;
    expect(ink('stars')).toBe(0x123456);
    expect(ink('moons')).toBe(0x990000);
    expect(ink('hearts')).toBe(0x990000);
    expect(ink('red')).toBe(0x990000);
    expect(style.faceArt?.['red|Joker']).toMatchObject({ kind: 'joker' });
    // A face drawn the standard way needs no art.
    expect(style.faceArt?.['spades|A']).toBeUndefined();
    expect(style).toMatchObject({ backArt: 'data:image/png;base64,DDDD', paper: 0xeeeeee, face: 'jumbo' });
  });
});

describe('tutorial cards of any deck', () => {
  it('reads and writes rank|suit', () => {
    expect(parseCard('Joker|red+')).toMatchObject({ rank: 'Joker', suit: 'red', faceUp: true });
    expect(parseCard('Wild|')).toMatchObject({ rank: 'Wild', suit: '' });
    expect(parseCard('+2|violet-')).toMatchObject({ rank: '+2', suit: 'violet', faceUp: false });
    expect(cardText({ rank: 'C', suit: 'stars' })).toBe('C|stars');
    expect(cardText({ rank: 'Q', suit: 'spades' })).toBe('Q♠');
  });
});

describe('Prism: a deck all its own', () => {
  const project = prism();
  const scene = project.scenes[0];
  const d = scene.decks[0];

  it('is 108 cards: four colours of one 0 and two each of 1-9, Skip, Turn and +2, and four Wild and four +4', () => {
    const cards = deckCards(d);
    expect(cards).toHaveLength(108);
    expect(deckProblems(d)).toEqual([]);
    expect(cards.filter((c) => c.suit === 'coral')).toHaveLength(25);
    expect(cards.filter((c) => c.suit === 'coral' && c.rank === '0')).toHaveLength(1);
    expect(cards.filter((c) => c.rank === 'Wild')).toHaveLength(4);
    expect(cards.filter((c) => c.rank === '+4')).toHaveLength(4);
    expect(cards.filter((c) => c.rank === 'Skip')).toHaveLength(8);
    // Numbers by their face, actions above them.
    expect(cards.find((c) => c.rank === '0')!.value).toBe(0);
    expect(cards.find((c) => c.rank === 'Turn')!.value).toBe(20);
    expect(new Set(cards.map((c) => c.id)).size).toBe(108);
  });

  it('draws every card its own way, and survives a save', () => {
    const style = deckStyle(d);
    expect(Object.keys(style.faceArt ?? {})).toHaveLength(4 * 13 + 2);
    expect(style.backArt?.startsWith('data:image/svg+xml,')).toBe(true);
    expect(style.suitArt?.['violet']).toBe('text:◆');
    // One setting, '{rank}', draws each number as itself.
    expect(d.faces['coral|7'].title).toBe('{rank}');
    expect(style.faceArt?.['coral|7']?.title).toBe('7');
    expect(style.faceArt?.['teal|0']?.title).toBe('0');
    // In a heavy sans, the numbers big.
    expect(style.faceArt?.['teal|0']).toMatchObject({ font: 'sans', weight: 'heavy', size: 0.78 });
    expect(style.faceArt?.['teal|Skip']).toMatchObject({ font: 'sans', weight: 'heavy', size: 0.5 });
    expect(readProject(JSON.parse(JSON.stringify(project))).scenes[0].decks[0]).toEqual(d);
  });

  it('compiles', () => {
    expect(compileScene(scene, project.pages).ok).toBe(true);
  });
});

describe('a face read from an older project', () => {
  it('keeps the lettering it always had: the display face, bold, at 0.3', () => {
    expect(readFace({ kind: 'words', title: 'WILD' })).toMatchObject({ font: 'display', weight: 'bold', size: 0.3 });
    expect(readFace({ kind: 'words', title: 'X', font: 'nope', weight: 'heavy', size: 9 })).toMatchObject({ font: 'display', weight: 'heavy', size: 1.2 });
  });
});

describe('Hot Streak: a deck of numbers, as many of each as it says', () => {
  const project = hotStreak();
  const d = project.scenes[0].decks[0];
  const cards = deckCards(d);

  it('is 94 cards: one 0, then one 1 up to twelve 12s; five bonuses and a x2; three each of Lock, Rush, Shield', () => {
    expect(cards).toHaveLength(94);
    expect(deckProblems(d)).toEqual([]);
    for (let n = 0; n <= 12; n++) expect(cards.filter((c) => c.rank === String(n))).toHaveLength(Math.max(1, n));
    expect(cards.filter((c) => /^\+/.test(c.rank)).map((c) => c.value)).toEqual([2, 4, 6, 8, 10]);
    for (const a of ['Lock', 'Rush', 'Shield']) expect(cards.filter((c) => c.rank === a)).toHaveLength(3);
    // No suits: every card an extra, with its worth.
    expect(cards.every((c) => c.suit === '')).toBe(true);
    expect(cards.find((c) => c.rank === '12')!.value).toBe(12);
    expect(new Set(cards.map((c) => c.id)).size).toBe(94);
  });

  it('draws every card its own way: numbers in their ink, the actions over pictures', () => {
    const style = deckStyle(d);
    expect(style.faceArt?.['|12']).toMatchObject({ title: '12', font: 'sans', weight: 'heavy' });
    expect(style.faceArt?.['|0']?.ink).not.toBe(style.faceArt?.['|12']?.ink);
    expect(style.faceArt?.['|Rush']?.image?.startsWith('data:image/svg+xml,')).toBe(true);
  });

  it('compiles', () => {
    expect(compileScene(project.scenes[0], project.pages).ok).toBe(true);
  });
});
