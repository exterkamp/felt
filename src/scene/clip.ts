import { animatorOf, type Offset, type Policy } from './animator.js';
import { easeOf } from './ease.js';
import type { Tweens } from './tweens.js';

// Clips: canned animations written as data - keyframes on tracks - rather
// than as code. A player across the table spins a chip, flips one over,
// riffles the top of their stack while they wait; a card is tapped on the
// felt, wiggled, turned up at the corner. None of that changes the game, and
// all of it is worth tuning by eye, so it is declared: a clip names how long
// it runs, how many things it moves (its parts: the top chip of a stack and
// the one under it, the cards of a hand left to right), and for each part
// and channel a track of keys.
//
// A clip moves nothing for good. What it adds - a lift, a tip, a spin - is an
// offset on each part's resting pose (see animator.ts), taken off exactly
// when it ends or is cut short, so a clip can be played on anything, any
// number of times, over anything, and never leaves it anywhere new. A track
// that does not end at rest pops back at the end: the editor says so.
//
// Angles in a clip are degrees, all three of them - `angle` about the
// table's normal, `tilt` about the part's x axis (over, end on end),
// `turn` about its y axis (over, side to side) - because degrees are what
// a person keys. Played, tilt and turn become the radians a pose holds.

/** What a track can move. Each adds to the pose (scale multiplies). */
export const CLIP_CHANNELS = ['x', 'y', 'z', 'angle', 'tilt', 'turn', 'scale', 'bow', 'shine'] as const;
export type ClipChannel = (typeof CLIP_CHANNELS)[number];

/** A channel's value at rest: what it adds when nothing is moving it. */
export const CLIP_REST: Readonly<Record<ClipChannel, number>> = {
  x: 0, y: 0, z: 0, angle: 0, tilt: 0, turn: 0, scale: 1, bow: 0, shine: 0,
};

/** How a key is reached from the key before it: an ease's name, or 'Step' to jump at the key. */
export const DEFAULT_KEY_EASE = 'Sine.easeInOut';

export interface ClipKey {
  /** Milliseconds from the clip's start. */
  at: number;
  value: number;
  /** How the value gets here from the key before: an ease's name (easeOf), or 'Step'. Default Sine.easeInOut. */
  ease?: string;
}

export interface ClipTrack {
  /** Which of the clip's parts it moves: 0 is the first. */
  part: number;
  channel: ClipChannel;
  /** In time order. Before the first, the first holds; after the last, the last. */
  keys: ClipKey[];
}

export interface Clip {
  name: string;
  /** Milliseconds. */
  duration: number;
  /** How many things it moves. A target list shorter than this leaves the rest out. */
  parts: number;
  tracks: ClipTrack[];
}

/** A track's value at `ms`. A track with no keys is at rest. */
export function sampleTrack(track: ClipTrack, ms: number): number {
  const keys = track.keys;
  if (!keys.length) return CLIP_REST[track.channel];
  if (ms <= keys[0].at) return keys[0].value;
  for (let i = 1; i < keys.length; i++) {
    const b = keys[i];
    if (ms > b.at) continue;
    const a = keys[i - 1];
    if (b.ease === 'Step') return ms >= b.at ? b.value : a.value;
    const span = b.at - a.at;
    const t = span <= 0 ? 1 : (ms - a.at) / span;
    return a.value + (b.value - a.value) * easeOf(b.ease ?? DEFAULT_KEY_EASE)(t);
  }
  return keys[keys.length - 1].value;
}

/** Every channel of one part at `ms`, in the clip's units (degrees), rest where no track moves it. */
export function sampleClip(clip: Clip, part: number, ms: number): Record<ClipChannel, number> {
  const out = { ...CLIP_REST };
  for (const track of clip.tracks) if (track.part === part) out[track.channel] = sampleTrack(track, ms);
  return out;
}

const RAD = Math.PI / 180;

/**
 * Writes one part's pose at `ms` into an offset, as it is drawn: tilt and turn
 * in radians. Mirrored, it runs the other way across - x, angle and turn
 * negated - so a fidget can be done with either hand.
 */
export function clipOffset(clip: Clip, part: number, ms: number, offset: Offset, mirror = false): Offset {
  const v = sampleClip(clip, part, ms);
  const m = mirror ? -1 : 1;
  offset.x = v.x * m;
  offset.y = v.y;
  offset.z = v.z;
  offset.angle = v.angle * m;
  offset.tilt = v.tilt * RAD;
  offset.turn = v.turn * RAD * m;
  offset.scale = v.scale;
  offset.bow = v.bow;
  offset.shine = v.shine;
  return offset;
}

/** Where a track does not end at rest - it would pop back when the clip ends. */
export function clipPops(clip: Clip): ClipTrack[] {
  return clip.tracks.filter((t) => t.keys.length && Math.abs(t.keys[t.keys.length - 1].value - CLIP_REST[t.channel]) > 1e-6);
}

/** The channel clips play on, unless told otherwise. */
export const CLIP_CHANNEL = 'clip';

export interface PlayClipOptions {
  /** The animator channel. Default 'clip'. */
  channel?: string;
  /** What it does to a clip already playing on a part. Default 'interrupt'. */
  policy?: Policy;
  /** 2 plays it in half the time. Default 1. */
  speed?: number;
  /** The other way across (clipOffset). Default false. */
  mirror?: boolean;
  /** Milliseconds before it starts. */
  delay?: number;
}

type Host = { readonly tweens: Tweens; readonly engine?: { readonly clock: { now(): number } } };

/**
 * Plays a clip: `targets[i]` is its part i, and wears what the clip adds to
 * it as an offset. Resolves when every part has finished, or been cut off.
 */
export function playClip(host: Host, targets: readonly object[], clip: Clip, options: PlayClipOptions = {}): Promise<void> {
  const animator = animatorOf(host);
  const speed = options.speed && options.speed > 0 ? options.speed : 1;
  const duration = clip.duration / speed;
  const plays: Promise<void>[] = [];
  for (let part = 0; part < Math.min(clip.parts, targets.length); part++) {
    plays.push(animator.play(targets[part], {
      channel: options.channel ?? CLIP_CHANNEL,
      policy: options.policy ?? 'interrupt',
      duration,
      delay: options.delay,
      update: (t, offset) => { clipOffset(clip, part, t * clip.duration, offset, options.mirror); },
    }));
  }
  return Promise.all(plays).then(() => undefined);
}

export interface IdleOptions {
  /** What it picks from. */
  clips: readonly Clip[];
  /** What a clip is played on, asked each time: the top chips of a stack as it is now. Nothing: skip this turn. */
  targets(clip: Clip): readonly object[] | undefined;
  /** Milliseconds between one clip and the next, at least and at most. Default 1500 to 5000. */
  gap?: readonly [number, number];
  /** Where its choices come from - seeded, for the same fidgets on every screen. Default Math.random. */
  random?: () => number;
  /** Half of them the other way across. Default true. */
  mirror?: boolean;
  /** Speeds picked between, at random: a little variety. Default [0.9, 1.15]. */
  speed?: readonly [number, number];
  channel?: string;
}

export interface Idler {
  /** Stops it, and cuts off the clip playing. */
  stop(): void;
  readonly stopped: boolean;
}

/**
 * Something to do while waiting: clips picked at random and played one after
 * another, with pauses between, until stopped - a player at the table
 * spinning a chip while the human thinks. On the board's clock, so it pauses
 * with the board and keeps time with everything else.
 */
export function idle(host: Host, options: IdleOptions): Idler {
  const random = options.random ?? Math.random;
  const [low, high] = options.gap ?? [1500, 5000];
  const [slow, fast] = options.speed ?? [0.9, 1.15];
  const channel = options.channel ?? CLIP_CHANNEL;
  let stopped = false;
  let timer: { stop(): void } | undefined;
  let playing: readonly object[] = [];
  const pick = <T>(xs: readonly T[]): T => xs[Math.min(xs.length - 1, Math.floor(random() * xs.length))];
  const wait = () => {
    if (stopped || !options.clips.length) return;
    timer = host.tweens.delayedCall(low + (high - low) * random(), next);
  };
  const next = () => {
    timer = undefined;
    if (stopped) return;
    const clip = pick(options.clips);
    const targets = options.targets(clip);
    if (!targets?.length) { wait(); return; }
    playing = targets;
    const mirror = (options.mirror ?? true) && random() < 0.5;
    const speed = slow + (fast - slow) * random();
    void playClip(host, targets, clip, { channel, mirror, speed }).then(() => { playing = []; wait(); });
  };
  wait();
  return {
    get stopped() { return stopped; },
    stop() {
      if (stopped) return;
      stopped = true;
      timer?.stop();
      const animator = animatorOf(host);
      for (const t of playing) animator.stop(t, channel);
    },
  };
}
