import {
  type Board, CARD_HEIGHT, CARD_WIDTH, DISPLAY_FONT, type FeltPaint, type Table, type Zone, type ZoneRules, paintFelt,
} from '@exterkamp/felt';
import { type ButtonDoc, type LabelDoc, MARK_FONTS, type SceneDoc, type ZoneDoc, instanceAt, instanceIds } from '../project/project.js';

// A scene's layout, made real on a board: its zones as a Table's piles and
// hands, and the paint on its felt. The editor and the game both lay a scene
// out with this, so what is edited is exactly what is played.

export const OUTLINE_PAINT = 'rgba(207, 234, 208, 0.25)';

/** What scripts see a zone as: one zone, or a list of them for a repeated one. */
export type ZoneHandle = Zone | Zone[];

export function zoneRules(zone: ZoneDoc): ZoneRules {
  return {
    faceUp: zone.facing === 'keep' ? undefined : zone.facing === 'up',
    drag: zone.drag === 'none' ? false : zone.drag,
  };
}

/**
 * Makes every zone of the scene on the table. `rules` adds each instance's
 * scripted rules (the game); without it, zones accept anything (the editor).
 */
export function buildZones(table: Table, scene: SceneDoc,
  rules?: (zone: ZoneDoc, index: number) => Pick<ZoneRules, 'accepts' | 'canTake'>): Record<string, ZoneHandle> {
  const out: Record<string, ZoneHandle> = {};
  for (const doc of scene.zones) {
    const made = instanceIds(doc).map((id, i) => {
      const { x, y } = instanceAt(doc, i);
      const shared = { id, x, y, scale: doc.scale, step: doc.step, maxSpread: doc.maxSpread > 0 ? doc.maxSpread : undefined,
        ...zoneRules(doc), ...rules?.(doc, i) };
      return doc.kind === 'hand'
        ? table.hand({ ...shared, radius: doc.radius, facing: doc.rotation })
        : table.pile({ ...shared, fan: doc.fan, fanLast: doc.fanLast, fanEvery: doc.fanEvery });
    });
    out[doc.id] = doc.repeat > 1 ? made : made[0];
  }
  return out;
}

/** A colour with an alpha, from #rrggbb. */
function withAlpha(hex: string, alpha: number): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  return m ? `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${alpha})` : OUTLINE_PAINT;
}

/**
 * Paint on a board that can be taken off all at once - even a picture that
 * was still loading when it was asked for, which is painted when it arrives
 * unless the set has gone by then.
 */
export class PaintSet {
  private readonly paints: FeltPaint[] = [];
  private gone = false;
  add(paint: FeltPaint | undefined): void {
    if (!paint) return;
    if (this.gone) paint.destroy();
    else this.paints.push(paint);
  }
  get destroyed(): boolean { return this.gone; }
  destroy(): void {
    this.gone = true;
    for (const p of this.paints.splice(0)) p.destroy();
  }
}

/** The felt paint that never changes: empty-slot outlines (in their seat's colour), zone labels, labels the game does not change. */
export function paintScene(board: Board, scene: SceneDoc, options: { live?: boolean; loaded?: () => void } = {}): PaintSet {
  const paints = new PaintSet();
  for (const zone of scene.zones) {
    const seat = scene.seats.find((s) => s.id === zone.owner);
    for (let i = 0; i < zone.repeat; i++) {
      const { x, y } = instanceAt(zone, i);
      if (zone.outline && zone.kind === 'pile') {
        paints.add(paintFelt(board, { shape: 'rect', width: CARD_WIDTH, height: CARD_HEIGHT, radius: 5, stroke: 1.5 },
          { x, y, depth: 0.5, color: seat ? withAlpha(seat.color, 0.55) : OUTLINE_PAINT }));
      }
      if (zone.label) {
        paints.add(paintFelt(board, { text: zone.label, font: DISPLAY_FONT, size: 11 },
          { x, y: y - CARD_HEIGHT / 2 - 12, depth: 0.5, color: seat ? seat.color : '#7fae86' }));
      }
    }
  }
  // Named or scripted labels, and buttons, are the game's to paint, when live: it changes them.
  scene.labels.forEach((label, i) => {
    if (options.live && (label.name || label.script.trim())) return;
    // Left off the table by its layout.
    if (label.opacity <= 0) return;
    paintMark(board, label, depthOf(i), {}, paints, options.loaded);
  });
  if (!options.live) for (const button of scene.buttons) for (const p of paintButton(board, button, button.text)) paints.add(p);
  return paints;
}

/** Labels lie under everything else, in their order: the first at the bottom. */
export const depthOf = (index: number) => index / 1000;

/** What of a label the game may change. */
export interface MarkLook { text?: string; color?: string; visible?: boolean }

const pictures = new Map<string, { image?: HTMLImageElement; waiting: Promise<HTMLImageElement | undefined> }>();

/** A label's picture, from its data URL - loaded once, kept for every board. */
function picture(src: string): { image?: HTMLImageElement; waiting: Promise<HTMLImageElement | undefined> } {
  let entry = pictures.get(src);
  if (!entry) {
    const image = new Image();
    const made: { image?: HTMLImageElement; waiting: Promise<HTMLImageElement | undefined> } = {
      waiting: new Promise((resolve) => {
        image.onload = () => { made.image = image; resolve(image); };
        image.onerror = () => resolve(undefined);
      }),
    };
    image.src = src;
    entry = made;
    pictures.set(src, entry);
  }
  return entry;
}

/** A short key for a picture: the same picture shares one place in the atlas. */
function keyOf(src: string): string {
  let h = 0;
  for (let i = 0; i < src.length; i += Math.max(1, Math.floor(src.length / 4096))) h = (h * 31 + src.charCodeAt(i)) | 0;
  return `label-img-${src.length}-${h}`;
}

/**
 * Paints a label - words, a shape or a picture - into a set. A picture not
 * yet loaded is painted when it is (and `loaded` is told).
 */
export function paintMark(board: Board, label: LabelDoc, depth: number, look: MarkLook, into: PaintSet, loaded?: () => void): void {
  if (look.visible === false) return;
  const at = { x: label.x, y: label.y, depth, angle: label.angle, alpha: label.opacity, color: look.color ?? label.color };
  if (label.kind === 'text') {
    const text = look.text ?? label.text;
    if (!text.trim()) return;
    into.add(paintFelt(board, {
      text, font: MARK_FONTS[label.font]?.css ?? DISPLAY_FONT, size: label.size, weight: label.bold ? 700 : 400,
      spacing: label.spacing || undefined, arc: label.arc || undefined,
    }, at));
    return;
  }
  if (label.kind === 'shape') {
    into.add(paintFelt(board, {
      shape: label.shape, width: label.width, height: label.shape === 'line' ? undefined : label.height,
      radius: label.shape === 'rect' ? label.radius : undefined, stroke: label.shape === 'line' ? Math.max(1, label.stroke) : label.stroke,
      dash: label.dashed ? [label.stroke * 3 + 4, label.stroke * 2 + 3] : undefined,
    }, at));
    return;
  }
  if (!label.src) return;
  const pic = picture(label.src);
  // A picture keeps its own colours.
  const paint = (image: HTMLImageElement) => paintFelt(board, { image, width: label.width, height: label.height, key: keyOf(label.src) }, { ...at, color: undefined });
  if (pic.image) { into.add(paint(pic.image)); return; }
  void pic.waiting.then((image) => {
    if (!image || into.destroyed) return;
    into.add(paint(image));
    loaded?.();
  });
}

/** A button, printed on the felt: a rounded frame with its words in it. */
export function paintButton(board: Board, button: ButtonDoc, text: string): FeltPaint[] {
  const at = { x: button.x, y: button.y, depth: 0.6, color: button.color };
  const out = [paintFelt(board, { shape: 'rect', width: button.width, height: button.height, radius: 6, stroke: 1.5 }, at)];
  if (text.trim()) {
    // As big as fits: the height, and the width by a rough measure of the words.
    const size = Math.min(15, button.height * 0.45, (button.width - 10) / (text.length * 0.62));
    out.push(paintFelt(board, { text, font: DISPLAY_FONT, size }, at));
  }
  return out;
}

export function flatZones(zones: Record<string, ZoneHandle>): Zone[] {
  return Object.values(zones).flatMap((z) => (Array.isArray(z) ? z : [z]));
}
