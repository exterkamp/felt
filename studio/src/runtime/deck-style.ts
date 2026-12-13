import { type CardStyle, type DeckTheme, type FaceArt, STANDARD_SUIT_ART, asDeckTheme, defaultInk, inkOf, themeInk } from '@exterkamp/felt';
import type { FaceDoc } from '../project/deck.js';
import { type DeckDoc, backColorOf } from '../project/project.js';

// A deck as the engine draws it: the deck's look (theme, back, stock, inks,
// face layout) and its own suits' glyphs and faces turned into a CardStyle.

const hex = (css: string) => (/^#[0-9a-fA-F]{6}$/.test(css) ? Number.parseInt(css.slice(1), 16) : undefined);

/** One face of the deck's own, as the engine takes it; undefined for one drawn as a standard card. */
export function faceArtOf(face: FaceDoc): FaceArt | undefined {
  const index = face.index === '-' ? '' : face.index || undefined;
  const ink = hex(face.ink);
  switch (face.kind) {
    case 'standard': return undefined;
    case 'joker': return { kind: 'joker', image: face.image || undefined, fit: face.fit, index, ink };
    case 'words': return { title: face.title || undefined, image: face.image || undefined, fit: face.fit, index, ink };
    case 'picture': return { image: face.image || undefined, fit: face.fit, title: face.title || undefined, index, ink };
    default: return undefined;
  }
}

export function deckStyle(d: DeckDoc): CardStyle {
  const theme: DeckTheme = asDeckTheme(d.theme);
  const inks = themeInk(theme);
  const themed = (suit: string) => inkOf(inks, suit);
  const red = hex(d.redInk);
  const black = hex(d.blackInk);
  const own = new Map(d.customSuits.map((s) => [s.id, s]));
  const extraColor = new Map(d.extras.map((x) => [x.suit, x.color]));
  const ink = (suit: string): number => {
    const mine = own.get(suit);
    if (mine && hex(mine.ink) !== undefined) return hex(mine.ink)!;
    const color = mine?.color ?? (['hearts', 'diamonds'].includes(suit) ? 'red' : ['spades', 'clubs'].includes(suit) ? 'black' : extraColor.get(suit));
    if (color === 'red') return red ?? (mine || extraColor.has(suit) ? themed('hearts') : themed(suit));
    if (color === 'black') return black ?? (mine || extraColor.has(suit) ? themed('spades') : themed(suit));
    return defaultInk(suit);
  };
  const suitArt: Record<string, string> = { ...STANDARD_SUIT_ART };
  for (const s of d.customSuits) {
    if (s.image) suitArt[s.id] = s.image;
    else if (s.symbol) suitArt[s.id] = `text:${s.symbol}`;
  }
  const faceArt: Record<string, FaceArt> = {};
  for (const [key, face] of Object.entries(d.faces)) {
    const art = faceArtOf(face);
    if (art) faceArt[key] = art;
  }
  const style: CardStyle = { theme, backColor: backColorOf(d), face: d.faceStyle, ink, suitArt, faceArt };
  if (hex(d.paper) !== undefined) style.paper = hex(d.paper);
  if (d.backImage) style.backArt = d.backImage;
  return style;
}
