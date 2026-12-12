import { MARK_FONTS, type MarkFont, type ProjectDoc, type WidgetDoc } from './project.js';

// The look of a game's screen - its HUD and its pages: a theme of shared
// tokens (fonts, colours, corners, shadow), and named element styles built
// on them. A widget names the style it is drawn in; change the style and
// every widget in it, in every scene and page, changes with it. The same
// function draws a style in the game, in the editor's viewport, and in the
// UI Design tab's specimens, so what is designed is what is played.

export type StyleKind = 'button' | 'stat' | 'text' | 'float' | 'banner' | 'glow';
/** The kinds a widget can be: the rest are effects, which scripts (and stats) set off. */
export const WIDGET_KINDS = ['button', 'stat', 'text'] as const;
export const EFFECT_KINDS = ['float', 'banner', 'glow'] as const;

/** How an effect plays: only effect styles' (float, banner, glow) are read. */
export interface EffectMotion {
  /** Milliseconds, from appearing to gone. */
  duration: number;
  /** A float: how far it rises, in board units. */
  rise: number;
  /** A banner: where on the table. */
  place: 'top' | 'center' | 'bottom';
  /** A glow: a soft glow round the zone or card, a crisp outline, or both - in the style's words colour. */
  shape: 'glow' | 'outline' | 'both';
  /** A glow: how far past the edge, in board units. */
  spread: number;
}

/** One named look for one kind of widget. Colours are CSS colours; 'transparent' for none. */
export interface UiStyle {
  /** What widgets name it by: never changes, whatever it is called. */
  id: string;
  name: string;
  kind: StyleKind;
  /** The theme's heading or body font. */
  font: 'heading' | 'body';
  /** Its words' size, in CSS pixels; a stat's number is drawn at this size, its caption smaller. */
  size: number;
  weight: 400 | 500 | 600 | 700;
  uppercase: boolean;
  /** Extra room between letters, in ems. */
  spacing: number;
  /** Its words' colour (a stat's: its number's). */
  color: string;
  /** Behind it. */
  fill: string;
  border: string;
  borderWidth: number;
  /** Its corners, in pixels; -1 for the theme's. */
  radius: number;
  padX: number;
  padY: number;
  shadow: boolean;
  effect: EffectMotion;
}

export interface UiTheme {
  fonts: { heading: MarkFont; body: MarkFont };
  /** Words that are not a style's own colour: a stat's caption, hints. */
  muted: string;
  /** What a page's dim backdrop is. */
  backdrop: string;
  /** Corners, in pixels, for styles that take the theme's. */
  radius: number;
  /** The shadow a style with one casts. */
  shadow: 'soft' | 'strong';
  styles: UiStyle[];
}

const MOTION: EffectMotion = { duration: 900, rise: 48, place: 'center', shape: 'both', spread: 11 };

const style = (s: Partial<Omit<UiStyle, 'effect'>> & Pick<UiStyle, 'id' | 'name' | 'kind'> & { effect?: Partial<EffectMotion> }): UiStyle => ({
  font: 'body', size: 14, weight: 500, uppercase: false, spacing: 0, color: '#f3efe2', fill: 'transparent', border: 'transparent',
  borderWidth: 0, radius: -1, padX: 10, padY: 4, shadow: false, ...s, effect: { ...MOTION, ...s.effect },
});

/** The effects every preset starts with: a gain and a loss to float, a banner and a call-out, a glow. */
const effects = (gain: string, loss: string, banner: Partial<UiStyle>, glow: string): UiStyle[] => [
  style({ id: 'gain', name: 'Gain', kind: 'float', font: 'heading', weight: 700, size: 24, color: gain, padX: 0, padY: 0, shadow: true, effect: { duration: 900, rise: 48 } }),
  style({ id: 'loss', name: 'Loss', kind: 'float', font: 'heading', weight: 700, size: 22, color: loss, padX: 0, padY: 0, shadow: true, effect: { duration: 900, rise: 36 } }),
  style({ id: 'callout', name: 'Call-out', kind: 'banner', font: 'heading', weight: 700, size: 30, padX: 28, padY: 14, shadow: true, ...banner,
    effect: { duration: 1800, place: 'center' } }),
  style({ id: 'notice', name: 'Notice', kind: 'banner', font: 'body', weight: 500, size: 15, padX: 18, padY: 9, shadow: true, ...banner,
    effect: { duration: 1600, place: 'top' } }),
  style({ id: 'flash', name: 'Flash', kind: 'glow', color: glow, effect: { duration: 600, shape: 'both', spread: 11 } }),
];

/** The look the examples were made in: dark panels on the felt, gold buttons, Cinzel for headings. */
export function feltTheme(): UiTheme {
  return {
    fonts: { heading: 'display', body: 'body' }, muted: '#b9c2bb', backdrop: 'rgba(4, 10, 7, 0.66)', radius: 8, shadow: 'soft',
    styles: [
      style({ id: 'primary', name: 'Primary', kind: 'button', weight: 600, size: 15, color: '#17120a', fill: '#f2c230', padX: 18, padY: 10, shadow: true }),
      style({ id: 'secondary', name: 'Secondary', kind: 'button', weight: 600, size: 15, color: '#17120a', fill: '#e9dcb4', padX: 18, padY: 10, shadow: true }),
      style({ id: 'compact', name: 'Compact', kind: 'button', weight: 600, size: 13, color: '#17120a', fill: '#e9dcb4', padX: 12, padY: 8, shadow: true }),
      style({ id: 'stat', name: 'Stat', kind: 'stat', font: 'heading', weight: 600, size: 24, color: '#f2c230', fill: 'rgba(8, 14, 11, 0.62)',
        border: 'rgba(255, 255, 255, 0.10)', borderWidth: 1, padX: 12, padY: 4 }),
      style({ id: 'title', name: 'Title', kind: 'text', font: 'heading', weight: 600, size: 30, spacing: 0.04, color: '#f3efe2', padX: 0, padY: 0 }),
      style({ id: 'body', name: 'Body', kind: 'text', font: 'body', size: 15, color: '#f3efe2', fill: 'rgba(8, 14, 11, 0.62)',
        border: 'rgba(255, 255, 255, 0.10)', borderWidth: 1 }),
      style({ id: 'note', name: 'Note', kind: 'text', font: 'heading', size: 12, spacing: 0.06, color: '#d9d2bd', fill: 'rgba(8, 14, 11, 0.62)',
        border: 'rgba(255, 255, 255, 0.10)', borderWidth: 1 }),
      ...effects('#ffd166', '#ff8a80', { color: '#ffe9a8', fill: 'rgba(16, 64, 40, 0.94)', border: '#ffd166', borderWidth: 2 }, '#ffd166'),
    ],
  };
}

/** Light and plain: white cards, a blue accent, all in the body font. */
export function cleanTheme(): UiTheme {
  const t = feltTheme();
  return {
    fonts: { heading: 'body', body: 'body' }, muted: '#5b6470', backdrop: 'rgba(240, 243, 247, 0.82)', radius: 12, shadow: 'soft',
    styles: t.styles.map((s) => ({
      ...s,
      ...(s.kind === 'button' ? { color: s.id === 'primary' ? '#ffffff' : '#1d3b66', fill: s.id === 'primary' ? '#2f6fd6' : '#ffffff', border: '#c9d4e3', borderWidth: s.id === 'primary' ? 0 : 1, weight: 600 as const } : {}),
      ...(s.kind === 'stat' ? { font: 'body' as const, color: '#1d3b66', fill: '#ffffff', border: '#d7dee8', weight: 700 as const } : {}),
      ...(s.kind === 'text' ? { font: 'body' as const, color: s.id === 'title' ? '#ffffff' : '#1d2733', fill: s.id === 'title' ? 'transparent' : '#ffffff', border: s.id === 'title' ? 'transparent' : '#d7dee8', spacing: 0, weight: s.id === 'title' ? 700 as const : 500 as const } : {}),
      ...(s.kind === 'float' ? { font: 'body' as const, color: s.id === 'gain' ? '#2f6fd6' : '#d64545' } : {}),
      ...(s.kind === 'banner' ? { font: 'body' as const, color: '#1d2733', fill: '#ffffff', border: '#c9d4e3', borderWidth: 1 } : {}),
      ...(s.kind === 'glow' ? { color: '#2f6fd6' } : {}),
    })),
  };
}

/** A casino's: black and gold, square-cornered, in capitals. */
export function casinoTheme(): UiTheme {
  const t = feltTheme();
  return {
    fonts: { heading: 'display', body: 'index' }, muted: '#c9a75a', backdrop: 'rgba(0, 0, 0, 0.78)', radius: 2, shadow: 'strong',
    styles: t.styles.map((s) => ({
      ...s, uppercase: s.kind !== 'text' || s.id === 'title', spacing: 0.1,
      ...(s.kind === 'button' ? { color: s.id === 'primary' ? '#120d02' : '#e8c36a', fill: s.id === 'primary' ? '#d4a93c' : '#0b0b0b', border: '#d4a93c', borderWidth: 2 } : {}),
      ...(s.kind === 'stat' ? { color: '#f2d27a', fill: '#0b0b0b', border: '#d4a93c', borderWidth: 1 } : {}),
      ...(s.kind === 'text' && s.id !== 'title' ? { color: '#f2d27a', fill: '#0b0b0b', border: '#7a5f22' } : {}),
      ...(s.kind === 'float' ? { color: s.id === 'gain' ? '#f2d27a' : '#ff6b5b', uppercase: false } : {}),
      ...(s.kind === 'banner' ? { color: '#f2d27a', fill: '#0b0b0b', border: '#d4a93c', borderWidth: 2 } : {}),
      ...(s.kind === 'glow' ? { color: '#d4a93c' } : {}),
    })),
  };
}

export const THEME_PRESETS: { key: string; title: string; make: () => UiTheme }[] = [
  { key: 'felt', title: 'Felt - dark panels, gold buttons', make: feltTheme },
  { key: 'clean', title: 'Clean - white cards, blue', make: cleanTheme },
  { key: 'casino', title: 'Casino - black and gold, capitals', make: casinoTheme },
];

/** The style a new widget of a kind is drawn in. */
export const DEFAULT_STYLE: Record<StyleKind, string> = { button: 'primary', stat: 'stat', text: 'title', float: 'gain', banner: 'callout', glow: 'flash' };

/**
 * A style's look, as CSS declarations for the widget's element - and, for
 * a stat, its caption's. `accent`: the widget's own colour, over the
 * style's (a button's fill, a stat's number, a text's words); '' for none.
 */
export function styleDeclarations(theme: UiTheme, s: UiStyle, accent = ''): { box: Record<string, string>; caption: Record<string, string> } {
  const font = MARK_FONTS[theme.fonts[s.font]]?.css ?? MARK_FONTS.body.css;
  const radius = s.radius >= 0 ? s.radius : theme.radius;
  const shadow = !s.shadow ? 'none' : theme.shadow === 'strong' ? '0 4px 0 rgb(0 0 0 / 0.55), 0 8px 22px rgb(0 0 0 / 0.45)'
    : '0 2px 0 rgb(0 0 0 / 0.40), 0 6px 16px rgb(0 0 0 / 0.30)';
  if (s.kind === 'float') {
    return {
      box: {
        'font-family': font, 'font-size': `${s.size}px`, 'font-weight': String(s.weight), 'letter-spacing': `${s.spacing}em`,
        'text-transform': s.uppercase ? 'uppercase' : 'none', color: accent || s.color, background: s.fill,
        'text-shadow': s.shadow ? '0 1px 0 #000, 0 0 6px rgba(0, 0, 0, 0.6)' : 'none',
      },
      caption: {},
    };
  }
  const fill = s.kind === 'button' && accent ? accent : s.fill;
  const color = s.kind !== 'button' && accent ? accent : s.color;
  return {
    box: {
      'font-family': font, 'font-size': `${s.size}px`, 'font-weight': String(s.weight), 'letter-spacing': `${s.spacing}em`,
      'text-transform': s.uppercase ? 'uppercase' : 'none', color, background: fill,
      border: s.borderWidth > 0 ? `${s.borderWidth}px solid ${s.border}` : '0', 'border-radius': `${radius}px`,
      padding: `${s.padY}px ${s.padX}px`, 'box-shadow': shadow,
    },
    caption: {
      'font-family': MARK_FONTS[theme.fonts.body]?.css ?? MARK_FONTS.body.css, 'font-size': `${Math.max(9, Math.round(s.size * 0.42))}px`,
      'font-weight': '500', 'letter-spacing': '0.12em', 'text-transform': 'uppercase', color: theme.muted,
    },
  };
}

/** A copy of a style under a new id and name, for a variant. */
export function copyStyle(theme: UiTheme, from: UiStyle): UiStyle {
  let n = 2;
  while (theme.styles.some((s) => s.id === `${from.id}-${n}`)) n++;
  return { ...from, id: `${from.id}-${n}`, name: `${from.name} ${n}` };
}

/** A theme from anything saved, every field put right. */
export function readTheme(raw: unknown): UiTheme {
  const base = feltTheme();
  if (!raw || typeof raw !== 'object') return base;
  const o = raw as Record<string, unknown>;
  const fonts = (o['fonts'] && typeof o['fonts'] === 'object' ? o['fonts'] : {}) as Record<string, unknown>;
  // Read here, not at load: project.ts imports this module before its MARK_FONTS is defined.
  const font = (v: unknown, d: MarkFont) => (typeof v === 'string' && v in MARK_FONTS ? v as MarkFont : d);
  const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const styles = Array.isArray(o['styles']) ? (o['styles'] as Record<string, unknown>[]).filter((x) => x && typeof x === 'object').map((x) => {
    const kind: StyleKind = (['stat', 'text', 'float', 'banner', 'glow'] as const).includes(x['kind'] as 'stat') ? x['kind'] as StyleKind : 'button';
    const e = (x['effect'] && typeof x['effect'] === 'object' ? x['effect'] : {}) as Record<string, unknown>;
    const d = style({ id: 'x', name: 'x', kind });
    return {
      id: str(x['id'], `style-${Math.random().toString(36).slice(2, 7)}`), name: str(x['name'], 'Style'), kind,
      font: x['font'] === 'heading' ? 'heading' as const : 'body' as const, size: Math.max(6, num(x['size'], d.size)),
      weight: ([400, 500, 600, 700] as const).includes(x['weight'] as 400) ? x['weight'] as UiStyle['weight'] : d.weight,
      uppercase: x['uppercase'] === true, spacing: num(x['spacing'], 0), color: str(x['color'], d.color), fill: str(x['fill'], d.fill),
      border: str(x['border'], d.border), borderWidth: Math.max(0, num(x['borderWidth'], 0)), radius: num(x['radius'], -1),
      padX: Math.max(0, num(x['padX'], d.padX)), padY: Math.max(0, num(x['padY'], d.padY)), shadow: x['shadow'] === true,
      effect: {
        duration: Math.max(100, num(e['duration'], MOTION.duration)), rise: num(e['rise'], MOTION.rise),
        place: (e['place'] === 'top' || e['place'] === 'bottom' ? e['place'] : 'center') as EffectMotion['place'],
        shape: (e['shape'] === 'glow' || e['shape'] === 'outline' ? e['shape'] : 'both') as EffectMotion['shape'], spread: Math.max(0, num(e['spread'], MOTION.spread)),
      },
    };
  }) : base.styles;
  return {
    fonts: { heading: font(fonts['heading'], base.fonts.heading), body: font(fonts['body'], base.fonts.body) },
    muted: str(o['muted'], base.muted), backdrop: str(o['backdrop'], base.backdrop), radius: Math.max(0, num(o['radius'], base.radius)),
    shadow: o['shadow'] === 'strong' ? 'strong' : 'soft', styles,
  };
}

/**
 * What uses a style, by name: widgets drawn in it, stats floating their changes in it, and scripts that name it
 * in quotes - float(…, 'gain') - for a script's use of one is what it says, written down.
 */
export function styleUsers(p: ProjectDoc, id: string): string[] {
  const quoted = new RegExp(`['"\`]${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\`]`);
  const widgets = (owner: string, list: readonly WidgetDoc[]) => list.flatMap((w) => [
    ...(w.style === id ? [`${owner}.${w.name}`] : []),
    ...(w.onRise === id || w.onFall === id ? [`${owner}.${w.name} (its change)`] : []),
    ...(quoted.test(w.script) ? [`${owner}.${w.name} (script)`] : []),
  ]);
  return [
    ...p.scenes.flatMap((sc) => [...widgets(sc.name, sc.hud), ...(quoted.test(sc.script) ? [`${sc.name} (script)`] : []),
      ...(['zones', 'labels', 'buttons', 'seats'] as const).flatMap((k) => (sc[k] as readonly { id?: string; name?: string; script?: string }[]).filter((o) => quoted.test(o.script ?? '')).map((o) => `${sc.name}.${o.name ?? o.id ?? k} (script)`))]),
    ...p.pages.flatMap((pg) => [...widgets(pg.name, pg.widgets), ...(quoted.test(pg.script) ? [`${pg.name} (script)`] : [])]),
  ];
}
