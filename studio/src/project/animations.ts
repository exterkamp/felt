import type { Clip, ClipChannel } from '@exterkamp/felt';

// A project's animations: canned clips - keyframes on tracks - that its games
// play on things without changing the game. The players across the table
// spin a chip, flip one, riffle the top of their stack while the human
// thinks; a card is peeked at or tapped on the felt. Each clip says what it
// is for (its subject: chips, cards), how long it runs, how many things it
// moves (its parts: the top chip of a stack first, a hand's cards left to
// right) and a track of keys for each part and channel it moves. Edited in
// the Animation Editor; played by the engine (playClip, idle) as offsets on
// each part's resting pose, so a clip never leaves anything anywhere new.
//
// The shape is the engine's Clip, plus an id and a subject, so a ClipDoc is
// played as it is. Written without the engine's code, only its types, to
// keep the engine out of the editor's first download.

/** What a clip is made for: which kind of thing its parts are. */
export type ClipSubject = 'chips' | 'cards';
export const CLIP_SUBJECTS: readonly { id: ClipSubject; name: string; part: string; parts: string }[] = [
  { id: 'chips', name: 'Chips', part: 'chip', parts: 'chips of a stack, the top one first' },
  { id: 'cards', name: 'Cards', part: 'card', parts: 'cards of a row, left to right' },
];

/** Every channel a track can move, as the editor names them. Angles in degrees. */
export const CHANNELS: readonly { id: ClipChannel; name: string; unit: string; hint: string; min: number; max: number; step: number }[] = [
  { id: 'x', name: 'X', unit: 'units', hint: 'across, to the right', min: -400, max: 400, step: 0.5 },
  { id: 'y', name: 'Y', unit: 'units', hint: 'down the table', min: -400, max: 400, step: 0.5 },
  { id: 'z', name: 'Lift', unit: 'units', hint: 'up off the table', min: -50, max: 600, step: 0.5 },
  { id: 'angle', name: 'Spin', unit: '°', hint: 'round, flat on the table', min: -3600, max: 3600, step: 1 },
  { id: 'tilt', name: 'Tilt', unit: '°', hint: 'over, end on end (about x)', min: -1080, max: 1080, step: 1 },
  { id: 'turn', name: 'Turn', unit: '°', hint: 'over, side to side (about y)', min: -1080, max: 1080, step: 1 },
  { id: 'scale', name: 'Scale', unit: '×', hint: 'bigger or smaller', min: 0.1, max: 4, step: 0.01 },
  { id: 'bow', name: 'Bow', unit: '', hint: 'a card bent along its length', min: -1, max: 1, step: 0.01 },
  { id: 'shine', name: 'Shine', unit: '', hint: 'light catching its face', min: 0, max: 1, step: 0.01 },
];
const CHANNEL_IDS = new Set<string>(CHANNELS.map((c) => c.id));
/** A channel's value at rest - the engine's CLIP_REST, written out. */
export const restOf = (channel: ClipChannel): number => (channel === 'scale' ? 1 : 0);

/** The eases a key can be reached by. 'Step' jumps at the key. */
export const EASES: readonly string[] = [
  'Sine.easeInOut', 'Sine.easeIn', 'Sine.easeOut', 'Linear', 'Step',
  'Quad.easeIn', 'Quad.easeOut', 'Quad.easeInOut', 'Cubic.easeIn', 'Cubic.easeOut', 'Cubic.easeInOut',
  'Quart.easeOut', 'Expo.easeOut', 'Back.easeOut', 'Back.easeIn', 'Back.easeInOut',
];

export interface ClipKeyDoc { at: number; value: number; ease: string }
export interface ClipTrackDoc { part: number; channel: ClipChannel; keys: ClipKeyDoc[] }
export interface ClipDoc extends Clip {
  id: string;
  /** A name scripts play it by: animate(chips, 'flip'). */
  name: string;
  subject: ClipSubject;
  tracks: ClipTrackDoc[];
}

/** What a preset is sized from: the project's chips. */
export interface ClipSize { diameter: number; thickness: number }

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const MAX_CLIP_MS = 20000;
export const MAX_PARTS = 12;

type Keys = [number, number, string?][];
const RAD = Math.PI / 180;
const track = (part: number, channel: ClipChannel, keys: Keys): ClipTrackDoc =>
  ({ part, channel, keys: keys.map(([at, value, ease]) => ({ at, value, ease: ease ?? 'Sine.easeInOut' })) });

interface Preset { id: string; name: string; subject: ClipSubject; hint: string; make(size: ClipSize): Omit<ClipDoc, 'id'> }

/**
 * Clips to start from, sized to the project's chips. Each is just keys:
 * nothing here the editor cannot make by hand.
 */
export const CLIP_PRESETS: readonly Preset[] = [
  {
    id: 'flip', name: 'Flip', subject: 'chips', hint: 'The top chip flicked up, turned over once in the air, and caught',
    make: ({ diameter: d }) => ({
      name: 'flip', subject: 'chips', duration: 820, parts: 1, tracks: [
        track(0, 'z', [[0, 0], [300, d * 2.4, 'Quad.easeOut'], [600, 0, 'Quad.easeIn'], [690, d * 0.12, 'Quad.easeOut'], [780, 0, 'Quad.easeIn']]),
        track(0, 'tilt', [[0, 0], [600, 360, 'Linear']]),
        track(0, 'angle', [[0, 0], [300, 20, 'Sine.easeOut'], [600, 0]]),
      ],
    }),
  },
  {
    id: 'twirl', name: 'Twirl', subject: 'chips', hint: 'The top chip spun round flat on the stack, slowing to a stop',
    make: ({ thickness: t }) => ({
      name: 'twirl', subject: 'chips', duration: 1500, parts: 1, tracks: [
        track(0, 'angle', [[0, 0], [1500, 720, 'Cubic.easeOut']]),
        track(0, 'z', [[0, 0], [120, t * 0.5, 'Quad.easeOut'], [1300, t * 0.5], [1500, 0, 'Quad.easeIn']]),
      ],
    }),
  },
  {
    id: 'edgeSpin', name: 'Edge Spin', subject: 'chips', hint: 'Stood on its edge on the stack and spun like a coin, then let fall flat',
    make: ({ diameter: d, thickness: t }) => {
      // Tipped about its middle, a chip's edge swings down: lifted just as much as it tips, it never sinks into the stack.
      const clear = (deg: number) => (d / 2) * Math.sin(deg * RAD) + (t / 2) * Math.cos(deg * RAD) - t / 2 + 0.5;
      const up = clear(90);
      const rise = [0, 8, 22, 40, 58, 74, 85, 90];
      const fall = [88, 80, 66, 48, 28, 10, 0];
      const z: Keys = [...rise.map((deg, k): Keys[number] => [k * 45, clear(deg), 'Linear']), [1750, up]];
      const tilt: Keys = [...rise.map((deg, k): Keys[number] => [k * 45, deg, 'Linear']), [1450, 90], [1600, 76], [1750, 88]];
      fall.forEach((deg, k) => { z.push([1800 + k * 42, clear(deg), 'Linear']); tilt.push([1800 + k * 42, deg, 'Linear']); });
      z.push([2150, t * 0.8, 'Quad.easeOut'], [2250, 0, 'Quad.easeIn']);
      return {
        name: 'edgeSpin', subject: 'chips', duration: 2300, parts: 1, tracks: [
          track(0, 'z', z), track(0, 'tilt', tilt), track(0, 'angle', [[0, 0], [2050, 1800, 'Quad.easeOut']]),
        ],
      };
    },
  },
  {
    id: 'cascade', name: 'Cascade', subject: 'chips', hint: 'A ripple up the top four chips, the bottom one first - each lifting the chips on it, like a riffle',
    make: ({ diameter: d }) => {
      // A hop at each chip, the bottom first; a chip rides every hop under it too, so it is never below the chip under it.
      const hop = (k: number, ms: number) => {
        const s = (3 - k) * 80, u = (ms - s) / 140, v = (ms - s - 140) / 160;
        if (ms <= s || ms >= s + 300) return 0;
        return d * 0.16 * (u <= 1 ? 1 - (1 - u) ** 2 : 1 - v * v);
      };
      return {
        name: 'cascade', subject: 'chips', duration: 600, parts: 4, tracks: [0, 1, 2, 3].flatMap((i) => {
          const z: Keys = [];
          for (let ms = 0; ms <= 600; ms += 20) {
            let sum = 0;
            for (let k = i; k < 4; k++) sum += hop(k, ms);
            z.push([ms, sum, 'Linear']);
          }
          const s = (3 - i) * 80;
          return [track(i, 'z', z), track(i, 'angle', [[s, 0], [s + 140, i % 2 ? -10 : 10], [s + 300, 0]])];
        }),
      };
    },
  },
  {
    id: 'slide', name: 'Slide', subject: 'chips', hint: 'The top three chips slid out to either side and pushed back in',
    make: ({ diameter: d }) => ({
      name: 'slide', subject: 'chips', duration: 900, parts: 3, tracks: [0, 1, 2].flatMap((i) => {
        const s = i * 70;
        const side = i % 2 ? -1 : 1;
        return [
          track(i, 'x', [[s, 0], [s + 260, side * d * 0.75, 'Quad.easeOut'], [s + 420, side * d * 0.75], [s + 700, 0, 'Back.easeOut']]),
          track(i, 'angle', [[s, 0], [s + 260, side * 25], [s + 700, 0]]),
        ];
      }),
    }),
  },
  {
    id: 'tap', name: 'Tap', subject: 'chips', hint: 'The top chip lifted and tapped down twice, impatient',
    make: ({ diameter: d }) => ({
      name: 'tap', subject: 'chips', duration: 460, parts: 1, tracks: [
        track(0, 'z', [[0, 0], [110, d * 0.35, 'Quad.easeOut'], [190, 0, 'Quad.easeIn'], [290, d * 0.22, 'Quad.easeOut'], [370, 0, 'Quad.easeIn']]),
        track(0, 'tilt', [[0, 0], [110, -14], [190, 0], [290, -8], [370, 0]]),
      ],
    }),
  },
  {
    id: 'twist', name: 'Twist', subject: 'chips', hint: 'The top five chips twisted like a screw, and back',
    make: () => ({
      name: 'twist', subject: 'chips', duration: 1000, parts: 5, tracks: [0, 1, 2, 3, 4].map((i) =>
        track(i, 'angle', [[0, 0], [420, (5 - i) * 9, 'Quad.easeOut'], [1000, 0, 'Back.easeOut']])),
    }),
  },
  {
    id: 'riffle', name: 'Riffle', subject: 'chips', hint: 'The top six chips split into two stacks side by side and riffled back into one, alternately',
    make: ({ diameter: d, thickness: t }) => {
      // Lifted, split - the 1st, 3rd and 5th one way, the others the other - and set down as two stacks on
      // the rest. Each chip then rises to the height it will have, so the two halves are interleaved in
      // height before they meet: pushed together, no chip ever meets another at its own height.
      const a = d * 0.55;
      const half: Record<number, number> = { 0: -3, 1: -2, 2: -2, 3: -1, 4: -1, 5: 0 };
      return {
        name: 'riffle', subject: 'chips', duration: 1600, parts: 6, tracks: [0, 1, 2, 3, 4, 5].flatMap((i) => {
          const side = i % 2 ? 1 : -1;
          return [
            track(i, 'z', [[0, 0], [250, 2 * t, 'Quad.easeOut'], [550, 2 * t], [850, half[i] * t], [1000, half[i] * t], [1200, 0, 'Quad.easeOut'], [1600, 0]]),
            track(i, 'x', [[0, 0], [250, 0], [550, side * a], [1200, side * a], [1550, 0, 'Back.easeOut']]),
            track(i, 'angle', [[550, 0], [850, side * 8], [1200, side * 8], [1550, 0]]),
          ];
        }),
      };
    },
  },
  {
    id: 'peek', name: 'Peek', subject: 'cards', hint: 'The first card lifted at its near end to look underneath',
    make: () => ({
      name: 'peek', subject: 'cards', duration: 1300, parts: 1, tracks: [
        track(0, 'z', [[0, 0], [250, 22, 'Quad.easeOut'], [1000, 22], [1300, 0, 'Quad.easeIn']]),
        track(0, 'tilt', [[0, 0], [300, -55, 'Quad.easeOut'], [1000, -55], [1300, 0, 'Quad.easeIn']]),
        track(0, 'shine', [[0, 0], [300, 0.35], [1000, 0.2], [1300, 0]]),
      ],
    }),
  },
  {
    id: 'cardTap', name: 'Tap', subject: 'cards', hint: 'The first card tapped on the felt, twice',
    make: () => ({
      name: 'cardTap', subject: 'cards', duration: 520, parts: 1, tracks: [
        track(0, 'z', [[0, 0], [110, 18, 'Quad.easeOut'], [200, 0, 'Quad.easeIn'], [320, 12, 'Quad.easeOut'], [410, 0, 'Quad.easeIn']]),
        track(0, 'bow', [[0, 0], [110, 0.15], [200, -0.1], [260, 0]]),
      ],
    }),
  },
  {
    id: 'wave', name: 'Wave', subject: 'cards', hint: 'A row of five cards lifting one after another',
    make: () => ({
      name: 'wave', subject: 'cards', duration: 1000, parts: 5, tracks: [0, 1, 2, 3, 4].flatMap((i) => {
        const s = i * 110;
        return [
          track(i, 'z', [[s, 0], [s + 200, 22, 'Quad.easeOut'], [s + 420, 0, 'Quad.easeIn']]),
          track(i, 'angle', [[s, 0], [s + 200, -5], [s + 420, 0]]),
        ];
      }),
    }),
  },
];

/** A clip from a preset, sized for these chips. */
export function clipFromPreset(preset: Preset, id: string, size: ClipSize): ClipDoc {
  const made = preset.make(size);
  for (const t of made.tracks) for (const k of t.keys) k.value = Math.round(k.value * 100) / 100;
  return { id, ...made };
}

/** An empty clip: one part, a second long, nothing moving. */
export function newClip(id: string, name: string, subject: ClipSubject): ClipDoc {
  return { id, name, subject, duration: 1000, parts: 1, tracks: [] };
}

/** A name not yet taken, from a base: flip, flip2, flip3... */
export function freeClipName(clips: readonly ClipDoc[], base: string): string {
  const stem = base.replace(/\d+$/, '') || 'clip';
  let n = 1;
  const name = () => (n === 1 ? stem : `${stem}${n}`);
  while (clips.some((c) => c.name === name())) n++;
  return name();
}

/** Keys in time order: what a track keeps them as after every edit. */
export function sortKeys(track: ClipTrackDoc): void {
  track.keys.sort((a, b) => a.at - b.at);
}

/** Where a track does not end at rest, so the clip pops at its end. A whole turn counts as rest. */
export function popsAtEnd(track: ClipTrackDoc): boolean {
  const last = track.keys[track.keys.length - 1];
  if (!last) return false;
  const angular = track.channel === 'angle' || track.channel === 'tilt' || track.channel === 'turn';
  const off = last.value - restOf(track.channel);
  return angular ? Math.abs(off - 360 * Math.round(off / 360)) > 0.01 : Math.abs(off) > 1e-6;
}

const num = (v: unknown, d: number, min: number, max: number) =>
  Math.min(max, Math.max(min, typeof v === 'number' && Number.isFinite(v) ? v : d));
const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
const list = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : [];

/** A project's clips from anything saved: numbers in bounds, keys in order, tracks on channels that exist. */
export function readAnimations(raw: unknown, id: () => string): ClipDoc[] {
  return list(raw).map((o) => {
    const parts = Math.round(num(o['parts'], 1, 1, MAX_PARTS));
    const duration = num(o['duration'], 1000, 50, MAX_CLIP_MS);
    const tracks = list(o['tracks'])
      .filter((t) => CHANNEL_IDS.has(str(t['channel'], '')))
      .map((t) => {
        const made: ClipTrackDoc = {
          part: Math.round(num(t['part'], 0, 0, MAX_PARTS - 1)), channel: t['channel'] as ClipChannel,
          keys: list(t['keys']).map((k) => ({ at: num(k['at'], 0, 0, duration), value: num(k['value'], 0, -1e5, 1e5), ease: str(k['ease'], 'Sine.easeInOut') })),
        };
        sortKeys(made);
        return made;
      });
    return { id: str(o['id'], '') || id(), name: str(o['name'], 'clip'), subject: o['subject'] === 'cards' ? 'cards' : 'chips', duration, parts, tracks };
  });
}

/** What is wrong with a project's clips: refused on load, shown in the editor. */
export function animationProblems(clips: readonly ClipDoc[]): string[] {
  const out: string[] = [];
  const names = new Set<string>();
  for (const c of clips) {
    const label = `The animation "${c.name}"`;
    if (!IDENT.test(c.name)) out.push(`${label}: its name must be a name scripts can use (letters, digits and _).`);
    if (names.has(c.name)) out.push(`Two animations are named "${c.name}".`);
    names.add(c.name);
    const seen = new Set<string>();
    for (const t of c.tracks) {
      if (t.part >= c.parts) out.push(`${label}: a track moves part ${t.part + 1}, and it has ${c.parts}.`);
      const key = `${t.part}:${t.channel}`;
      if (seen.has(key)) out.push(`${label}: two tracks move ${t.channel} of part ${t.part + 1}.`);
      seen.add(key);
      if (t.keys.some((k) => k.at > c.duration)) out.push(`${label}: a key of part ${t.part + 1}'s ${t.channel} is after its end.`);
      if (!t.keys.every((k) => EASES.includes(k.ease))) out.push(`${label}: a key of part ${t.part + 1}'s ${t.channel} has an ease there is not.`);
    }
  }
  return out;
}
