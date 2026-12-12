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

const rank = (c: CardLike) => rankValue(dataOf(c).rank);
const red = (c: CardLike) => colorOf(dataOf(c).suit) === 'red';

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
    case 'alternate': return red(card) !== red(top);
    case 'same': return dataOf(card).suit === dataOf(top).suit;
    case 'color': return red(card) === red(top);
    default: return true;
  }
}

/** Whether cards, first to last, are all face up and each follows the one before by `rule`. */
function inSequence(cards: readonly CardLike[], rule: FollowRule = {}): boolean {
  return cards.every((c, k) => dataOf(c).faceUp && (k === 0 || follows(c, cards[k - 1], rule)));
}

export const cardHelpers = {
  /** 1 for an ace up to 13 for a king. */
  rank,
  isRed: red,
  isBlack: (c: CardLike) => colorOf(dataOf(c).suit) === 'black',
  colorOf: (c: CardLike) => colorOf(dataOf(c).suit),
  sameColor: (a: CardLike, b: CardLike) => colorOf(dataOf(a).suit) === colorOf(dataOf(b).suit),
  follows,
  inSequence,
};
