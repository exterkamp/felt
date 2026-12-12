// Ready-made rules for the Rules section: the ones card games keep writing.
// Picking one writes its code into the rule, where it can be read and changed
// - a preset is a starting point, not a setting.

export interface RulePreset { title: string; code: string }

export const ACCEPTS_PRESETS: RulePreset[] = [
  { title: 'Anything', code: '' },
  { title: 'Nothing (the script fills it)', code: 'false' },
  { title: 'Only when empty', code: '!top' },
  { title: 'One card at a time', code: 'cards.length === 1' },
  {
    title: 'Down, alternating colours; a king on empty',
    code: '// One rank down in the other colour; only a king on an empty zone.\n'
      + "top\n  ? top.faceUp && follows(cards[0], top, { by: 'down', suit: 'alternate' })\n  : rank(cards[0]) === 13",
  },
  {
    title: 'Down, alternating colours; anything on empty',
    code: "!top || (top.faceUp && follows(cards[0], top, { by: 'down', suit: 'alternate' }))",
  },
  {
    title: 'Down in suit; anything on empty',
    code: "!top || (top.faceUp && follows(cards[0], top, { by: 'down', suit: 'same' }))",
  },
  {
    title: 'Down, any suit; anything on empty',
    code: "!top || (top.faceUp && follows(cards[0], top, { by: 'down' }))",
  },
  {
    title: 'Foundation: ace first, then up in suit',
    code: '// One card: an ace on an empty foundation, else the next rank of its suit.\n'
      + "cards.length === 1 && (top\n  ? follows(cards[0], top, { by: 'up', suit: 'same' })\n  : rank(cards[0]) === 1)",
  },
  {
    title: 'Same suit or same rank (discard pile)',
    code: 'cards.length === 1 && (!top || cards[0].suit === top.suit || cards[0].rank === top.rank)',
  },
  { title: 'Only from my own zones', code: 'from?.owner === zone.owner' },
];

export const CANTAKE_PRESETS: RulePreset[] = [
  { title: 'Anything', code: '' },
  { title: 'Nothing', code: 'false' },
  { title: 'Face-up cards only', code: 'cards.every((c) => c.faceUp)' },
  { title: 'One card at a time', code: 'cards.length === 1' },
  { title: 'A run down, alternating colours', code: "inSequence(cards, { by: 'down', suit: 'alternate' })" },
  { title: 'A run down in suit', code: "inSequence(cards, { by: 'down', suit: 'same' })" },
  { title: 'A run down, any suit', code: "inSequence(cards, { by: 'down' })" },
];
