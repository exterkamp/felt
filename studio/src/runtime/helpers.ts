import { type Card, CardSprite, colorOf, rankValue } from '@exterkamp/felt';

// The card helpers every script has: pure, so rules can be tested in node.

export type CardLike = Card | CardSprite;

/** A card as scripts are handed it: the card itself - suit, rank, faceUp, id. */
export const dataOf = (c: CardLike): Card => (c instanceof CardSprite ? (c.card as Card) : c);

/** How one card may go on another: by rank, and by suit. */
export interface FollowRule {
  /** 'down': one rank lower (the default); 'up': one higher; 'same': the same rank; 'any'. */
  by?: 'down' | 'up' | 'same' | 'any';
  /** 'alternate': the other colour; 'same': the same suit; 'color': the same colour; 'any' (the default). */
  suit?: 'alternate' | 'same' | 'color' | 'any';
  /** Whether a king and an ace follow each other round the corner. */
  wrap?: boolean;
}

/** A card's own value and colour, as its deck made it (deck.ts) - else the standard deck's. */
type Counted = Card & { value?: number; color?: string };
const rank = (c: CardLike) => (dataOf(c) as Counted).value ?? rankValue(dataOf(c).rank);
/** 'red', 'black', or 'none' for a card that is neither (a suit of a deck's own, a joker). */
const colorOfCard = (c: CardLike): string => {
  const own = (dataOf(c) as Counted).color;
  return own ?? colorOf(dataOf(c).suit) ?? 'none';
};
const red = (c: CardLike) => colorOfCard(c) === 'red';

/** Whether `card` may go on `top` by `rule`. */
function follows(card: CardLike, top: CardLike, rule: FollowRule = {}): boolean {
  const a = rank(card);
  const b = rank(top);
  const step = rule.by ?? 'down';
  const byRank = step === 'any' ? true
    : step === 'same' ? a === b
      : step === 'down' ? a === b - 1 || (!!rule.wrap && b === 1 && a === 13)
        : a === b + 1 || (!!rule.wrap && b === 13 && a === 1);
  if (!byRank) return false;
  switch (rule.suit ?? 'any') {
    // A card that is neither red nor black alternates with nothing, and matches nothing's colour.
    case 'alternate': { const a = colorOfCard(card); const b = colorOfCard(top); return a !== 'none' && b !== 'none' && a !== b; }
    case 'same': return dataOf(card).suit === dataOf(top).suit;
    case 'color': { const a = colorOfCard(card); return a !== 'none' && a === colorOfCard(top); }
    default: return true;
  }
}

/** Whether cards, first to last, are all face up and each follows the one before by `rule`. */
function inSequence(cards: readonly CardLike[], rule: FollowRule = {}): boolean {
  return cards.every((c, k) => dataOf(c).faceUp && (k === 0 || follows(c, cards[k - 1], rule)));
}

export const cardHelpers = {
  /** 1 for an ace up to 13 for a king; a deck's own ranks and extras, what the deck says. */
  rank,
  isRed: red,
  isBlack: (c: CardLike) => colorOfCard(c) === 'black',
  /** 'red', 'black' - or 'none', for a card that counts as neither. */
  colorOf: colorOfCard,
  sameColor: (a: CardLike, b: CardLike) => { const x = colorOfCard(a); return x !== 'none' && x === colorOfCard(b); },
  follows,
  inSequence,
};
