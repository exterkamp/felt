import { CARD_WIDTH } from '@exterkamp/felt';
import { gameModule, indexHtml } from '../../project/export';
import type { ProjectDoc } from '../../project/project';

// The game as an export plays it, on a screen of a given size - for the
// editor's Devices tab. A preview is the exported page itself (the same
// player.js, page and CSS), loaded into an iframe of the device's size: the
// page sees a real 390 x 844 screen, not the editor's. Only how it loads
// differs: its art and fonts come from the studio, its game from memory.

export interface Device {
  /** For the list, and the settings kept in this browser. */
  id: string;
  name: string;
  /** In CSS pixels, as the device's browser has them. */
  width: number;
  height: number;
}

/** Screens to try a game on - common sizes, not particular devices. */
export const DEVICES: readonly Device[] = [
  { id: 'phone-small', name: 'Small phone', width: 360, height: 640 },
  { id: 'phone', name: 'Phone', width: 390, height: 844 },
  { id: 'phone-large', name: 'Large phone', width: 430, height: 932 },
  { id: 'phone-land', name: 'Phone landscape', width: 844, height: 390 },
  { id: 'tablet', name: 'Tablet', width: 820, height: 1180 },
  { id: 'tablet-land', name: 'Tablet landscape', width: 1180, height: 820 },
  { id: 'laptop', name: 'Laptop', width: 1366, height: 768 },
  { id: 'desktop', name: 'Desktop', width: 1920, height: 1080 },
];

export const DEFAULT_DEVICES = ['phone', 'phone-land', 'tablet', 'laptop'];

/** A page for the previews to load, and how to let it go. */
export interface Preview { url: string; revoke(): void }

/** Makes the preview page of a project: the export's page, its game and start script as blob: URLs. */
export function makePreview(project: ProjectDoc, origin = location.origin): Preview {
  const urls: string[] = [];
  const blob = (text: string, type: string) => {
    const url = URL.createObjectURL(new Blob([text], { type }));
    urls.push(url);
    return url;
  };
  const game = blob(gameModule(project), 'text/javascript');
  const start = blob(`import { play } from '${origin}/player/player.js';
import * as game from '${game}';

play(game, document.getElementById('game'));
`, 'text/javascript');
  const url = blob(indexHtml(project, { base: `${origin}/`, start }), 'text/html');
  return { url, revoke: () => { for (const u of urls) URL.revokeObjectURL(u); } };
}

/** The smallest a card may be drawn - to be read, and touched - and a button. */
export const MIN_CARD_PX = 40;
export const MIN_TOUCH_PX = 44;

/**
 * What is wrong with how the game is laid out on one device, now: anything
 * off the screen, the screen covering the board, buttons too small to
 * touch, cards too small to read. Looked at in the preview's own page.
 */
export function checkDevice(win: Window, hudLayout: 'around' | 'over'): string[] {
  const doc = win.document;
  const felt = (win as unknown as { __felt?: { board: { width: number } } }).__felt;
  const canvas = doc.querySelector<HTMLCanvasElement>('#stage canvas');
  if (!felt || !canvas) {
    const problem = doc.querySelector('.felt-problem')?.textContent;
    return [problem ?? 'The game did not start.'];
  }
  const out: string[] = [];
  const w = win.innerWidth;
  const h = win.innerHeight;
  const off = (r: DOMRect) => r.left < -0.5 || r.top < -0.5 || r.right > w + 0.5 || r.bottom > h + 0.5;
  const board = canvas.getBoundingClientRect();
  if (off(board)) out.push('The board runs off the screen.');
  const card = board.width / felt.board.width * CARD_WIDTH;
  if (card < MIN_CARD_PX) out.push(`Cards are ${Math.round(card)}px wide: under ${MIN_CARD_PX}px, too small to read or touch.`);
  // The screen's widgets - the HUD's, and those of any page open - as they are shown.
  const shown = [...doc.querySelectorAll<HTMLElement>('.felt-hud__w')].filter((el) => el.offsetParent !== null && !el.closest('[hidden]'));
  for (const el of shown) {
    const r = el.getBoundingClientRect();
    const name = el.textContent?.trim().replace(/\s+/g, ' ').slice(0, 24) || 'a widget';
    if (off(r)) out.push(`"${name}" runs off the screen.`);
    const onPage = !!el.closest('.felt-page');
    if (!onPage && hudLayout === 'around' && r.right > board.left && r.left < board.right && r.bottom > board.top && r.top < board.bottom) {
      out.push(`"${name}" covers the board.`);
    }
    if (el.tagName === 'BUTTON' && (r.width < MIN_TOUCH_PX - 0.5 || r.height < MIN_TOUCH_PX - 0.5)) {
      out.push(`The button "${name}" is ${Math.round(r.width)}×${Math.round(r.height)}: under ${MIN_TOUCH_PX}px, hard to touch.`);
    }
  }
  return out;
}
