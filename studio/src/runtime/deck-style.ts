import { type CardStyle, type DeckTheme, type FaceArt, STANDARD_SUIT_ART, asDeckTheme, defaultInk, inkOf, themeInk } from '@exterkamp/felt';
import type { FaceDoc } from '../project/deck.js';
import { type DeckDoc, backColorOf } from '../project/project.js';

// A deck as the engine draws it: the deck's look (theme, back, stock, inks,
// face layout) and its own suits' glyphs and faces turned into a CardStyle.

const hex = (css: string) => (/^#[0-9a-fA-F]{6}$/.test(css) ? Number.parseInt(css.slice(1), 16) : undefined);

/** `{rank}` and `{suit}` in a face's words or corner, filled in: one face's settings can serve a whole suit. */
export function fillFace(text: string, suit: string, rank: string): string {
  return text.replace(/\{rank\}/g, rank).replace(/\{suit\}/g, suit);
}

/** One face of the deck's own, as the engine takes it; undefined for one drawn as a standard card. */
export function faceArtOf(face: FaceDoc, suit = '', rank = ''): FaceArt | undefined {
  const fill = (t: string) => fillFace(t, suit, rank);
  const index = face.index === '-' ? '' : fill(face.index) || undefined;
  const ink = hex(face.ink);
  const words = { font: face.font, weight: face.weight, size: face.size };
  switch (face.kind) {
    case 'standard': return undefined;
    case 'joker': return { kind: 'joker', image: face.image || undefined, fit: face.fit, index, ink };
    case 'words': return { title: fill(face.title) || undefined, ...words, image: face.image || undefined, fit: face.fit, index, ink };
    case 'picture': return { image: face.image || undefined, fit: face.fit, title: fill(face.title) || undefined, ...words, index, ink };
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
    const bar = key.indexOf('|');
    const art = faceArtOf(face, key.slice(0, bar), key.slice(bar + 1));
    if (art) faceArt[key] = art;
  }
  const style: CardStyle = { theme, backColor: backColorOf(d), face: d.faceStyle, ink, suitArt, faceArt };
  if (hex(d.paper) !== undefined) style.paper = hex(d.paper);
  if (d.backImage) style.backArt = d.backImage;
  return style;
}
