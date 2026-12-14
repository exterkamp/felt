import type { ClipChannel } from '@exterkamp/felt';
import { CLIP_PRESETS, type ClipDoc, type ClipKeyDoc, type ClipSubject, type ClipTrackDoc, clipFromPreset } from './animations.js';
import { newChips } from './chips.js';
import {
  type ButtonDoc, EMPTY_SCENE, type LabelDoc, PROJECT_FORMAT, type ProjectDoc, type SceneDoc, type ZoneDoc, newBuild, newButton, newDeck, newId, newLabel, newZone,
} from './project.js';
import { feltTheme } from './ui-theme.js';

// Chip Tricks: an example made to show off the Animation Editor. Three
// players sit at the table fidgeting with their chips while they wait -
// spinning one, flipping one, riffling the top of the stack - each with
// tricks of their own, picked at random with pauses (fidget). The buttons
// play a trick on your stack, or on the row of cards (animate). Some tricks
// are the editor's presets; the rest - Helix, Juggle, Accordion, Heartbeat,
// Fan, Flip Over - are keyed here, and are only keys like any other.

const D = 40;  // the project's chip, across
type Keys = [number, number, string?][];
const keys = (list: Keys): ClipKeyDoc[] => list.map(([at, value, ease]) => ({ at: Math.round(at), value: Math.round(value * 100) / 100, ease: ease ?? 'Sine.easeInOut' }));
const track = (part: number, channel: ClipChannel, list: Keys): ClipTrackDoc => ({ part, channel, keys: keys(list) });
const clip = (name: string, subject: ClipSubject, duration: number, parts: number, tracks: ClipTrackDoc[]): ClipDoc =>
  ({ id: newId('an'), name, subject, duration, parts, tracks });

/** The top eight chips rise one after another into a spiral, circle the stack once, and settle back, the bottom one first. */
function helix(): ClipDoc {
  const tracks: ClipTrackDoc[] = [];
  const r = D * 1.25;
  const orbit = [800, 2000];
  for (let i = 0; i < 8; i++) {
    const rise = i * 60;
    const up = rise + 350;
    const h = 18 + (8 - i) * 11;
    const land = 2250 + (7 - i) * 60;
    const from = (i * Math.PI) / 4;
    const x: Keys = [[rise, 0], [up, r * Math.cos(from), 'Quad.easeOut']];
    const y: Keys = [[rise, 0], [up, r * Math.sin(from), 'Quad.easeOut']];
    const steps = 16;
    for (let s = 0; s <= steps; s++) {
      const at = orbit[0] + ((orbit[1] - orbit[0]) * s) / steps;
      const a = from + (s / steps) * Math.PI * 2;
      x.push([at, r * Math.cos(a), 'Linear']);
      y.push([at, r * Math.sin(a), 'Linear']);
    }
    x.push([land - 40, 0, 'Quad.easeInOut']);
    y.push([land - 40, 0, 'Quad.easeInOut']);
    tracks.push(track(i, 'x', x), track(i, 'y', y),
      track(i, 'z', [[rise, 0], [up, h, 'Quad.easeOut'], [orbit[1], h], [land, 0, 'Quad.easeIn']]),
      track(i, 'angle', [[up, 0], [orbit[1], 360, 'Linear']]));
  }
  return clip('helix', 'chips', 2800, 8, tracks);
}

/**
 * Three chips juggled, each in a lane of its own so none meets another in the air: tossed left, right and home
 * again, turning over and over. Thrown top first and caught bottom first, so each comes home onto the one
 * under it - never down through one already home.
 */
function juggle(): ClipDoc {
  const L = D * 1.6;
  const tracks = [0, 1, 2].flatMap((i) => {
    const s = i * 250, e = 1950 - i * 200;
    const b = (e - s) / 3;
    const H = 88 * (b / 650) ** 2 + 14;
    const lane = (1 - i) * D * 1.2;
    const ease = Math.min(150, b / 2);
    return [
      track(i, 'x', [[s, 0], [s + b, -L, 'Linear'], [s + b * 2, L, 'Linear'], [e, 0, 'Linear']]),
      track(i, 'y', [[s, 0], [s + ease, lane, 'Quad.easeOut'], [e - ease, lane], [e, 0, 'Quad.easeIn']]),
      track(i, 'z', [[s, 0], [s + b / 2, H, 'Quad.easeOut'], [s + b, 12, 'Quad.easeIn'], [s + b * 1.5, H, 'Quad.easeOut'],
        [s + b * 2, 12, 'Quad.easeIn'], [s + b * 2.5, H * 0.8, 'Quad.easeOut'], [e, 0, 'Quad.easeIn']]),
      track(i, 'tilt', [[s, 0], [e, 1080, 'Linear']]),
    ];
  });
  return clip('juggle', 'chips', 2000, 3, tracks);
}

/** The top six chips spring apart into a tall column, twisted, and fold back down. */
function accordion(): ClipDoc {
  const tracks = [0, 1, 2, 3, 4, 5].flatMap((i) => {
    const h = (6 - i) * D * 0.38;
    return [
      track(i, 'z', [[0, 0], [450, h, 'Back.easeOut'], [850, h], [1250, 0, 'Quad.easeIn'], [1330, D * 0.04, 'Quad.easeOut'], [1400, 0, 'Quad.easeIn']]),
      track(i, 'angle', [[0, 0], [850, (6 - i) * 15, 'Sine.easeInOut'], [1250, 0, 'Back.easeOut']]),
      track(i, 'tilt', [[0, 0], [450, i % 2 ? 7 : -7], [850, i % 2 ? -5 : 5], [1250, 0]]),
    ];
  });
  return clip('accordion', 'chips', 1400, 6, tracks);
}

/** The top four chips beat twice, catching the light. */
function heartbeat(): ClipDoc {
  const tracks = [0, 1, 2, 3].flatMap((i) => [
    track(i, 'scale', [[0, 1], [120, 1.16 - i * 0.02, 'Quad.easeOut'], [260, 1], [380, 1.1 - i * 0.015, 'Quad.easeOut'], [640, 1]]),
    track(i, 'shine', [[0, 0], [120, 0.6], [640, 0]]),
  ]);
  return clip('heartbeat', 'chips', 700, 4, tracks);
}

/** A row of five cards fanned up into an arc, held, and laid down again. */
function fan(): ClipDoc {
  const tracks = [0, 1, 2, 3, 4].flatMap((i) => {
    const o = i - 2;
    const hold = (v: number): Keys => [[0, 0], [350, v, 'Back.easeOut'], [1100, v], [1450, 0, 'Quad.easeInOut']];
    return [track(i, 'angle', hold(o * 10)), track(i, 'x', hold(o * 14)), track(i, 'y', hold(-(4 - o * o) * 6)), track(i, 'z', hold(10 + (2 - Math.abs(o)) * 4))];
  });
  return clip('fan', 'cards', 1500, 5, tracks);
}

/** Every card of the row turned right over and back down, one after another: backs and all. */
function flipOver(): ClipDoc {
  const tracks = [0, 1, 2, 3, 4].flatMap((i) => {
    const s = i * 90;
    return [
      track(i, 'z', [[s, 0], [s + 220, 26, 'Quad.easeOut'], [s + 440, 0, 'Quad.easeIn']]),
      track(i, 'turn', [[s, 0], [s + 440, 360, 'Sine.easeInOut']]),
    ];
  });
  return clip('flipOver', 'cards', 840, 5, tracks);
}

const SCRIPT = `// Chip Tricks: canned animations - the Animations tab - played by script.
//
// Three players fidget with their chips while they wait: fidget(stack, tricks)
// plays their tricks at random, with pauses, until stopped. The buttons play
// a trick on your stack - animate(stack, 'helix') - or on the cards in the
// row. Every chip can be dragged, flicked, or thrown hard (the bank is
// sticky: thrown, its chips gather again where they land).

const players = [
  { name: 'ada', x: 175, y: 215, tricks: ['twirl', 'tap', 'flip', 'heartbeat'] },
  { name: 'bo', x: 480, y: 185, tricks: ['edgeSpin', 'cascade', 'twist', 'accordion'] },
  { name: 'cy', x: 785, y: 215, tricks: ['slide', 'juggle', 'helix', 'flip'] },
];
let fidgets = [];

async function setup() {
  for (const p of players) {
    chips.stack(p.name, { x: p.x, y: p.y, chips: [100, 100, 100, 25, 25, 25, 25, 25, 25, 5, 5, 5, 5, 5, 1, 1] });
    chips.stack(p.name + 'Side', { x: p.x + 64, y: p.y + 22, value: 160 });
  }
  chips.stack('you', { x: 450, y: 520, chips: [500, 100, 100, 100, 25, 25, 25, 25, 25, 25, 25, 5, 5, 5, 5, 5, 1, 1] });
  chips.stack('bank', { x: 540, y: 530, value: 236, sticky: true });
  await move(deck.cards.slice(-5), row);
  startFidgets();
  say('Press a trick - or drag, flick and throw the chips.');
}

function startFidgets() {
  fidgets = players.map((p) => fidget(chips.get(p.name), p.tricks, { gap: [900, 3400] }));
  fidgetButton.text = 'Stop Fidgets';
}

function stopFidgets() {
  for (const f of fidgets) f.stop();
  fidgets = [];
  fidgetButton.text = 'Fidget';
}

function toggleFidgets() {
  if (fidgets.length) stopFidgets();
  else startFidgets();
}

/** One of the tricks on your stack - either hand, at random. */
function trick(name) {
  say(\`\${name}: animate(chips.get('you'), '\${name}')\`);
  return animate(chips.get('you'), name, { mirror: random() < 0.5 });
}

function cardTrick(name) {
  say(\`\${name}: animate(row, '\${name}')\`);
  return animate(row, name);
}
`;

export function chipTricks(): ProjectDoc {
  const now = Date.now();
  const gold = '#e3c26b';
  const pale = 'rgba(207, 234, 208, 0.65)';
  const mark = (o: Partial<LabelDoc> & Pick<LabelDoc, 'x' | 'y'>): LabelDoc => ({ ...newLabel(o.kind ?? 'text', o.x, o.y), ...o });
  const zone = (o: Partial<ZoneDoc> & Pick<ZoneDoc, 'id' | 'kind' | 'x' | 'y'>): ZoneDoc => ({ ...newZone(EMPTY_SCENE, o.kind, o.x, o.y), ...o });
  const button = (name: string, text: string, x: number, y: number, call: string, width = 118): ButtonDoc =>
    ({ ...newButton(EMPTY_SCENE, x, y), name, text, width, height: 32, script: `function onPress() {\n  ${call};\n}\n` });
  const seat = (name: string, x: number, y: number): LabelDoc[] => [
    mark({ kind: 'shape', shape: 'ellipse', x: x + 30, y: y + 10, width: 190, height: 120, stroke: 1.5, color: pale, opacity: 0.35 }),
    mark({ x: x + 30, y: y + 74, text: name, size: 13, bold: true, color: pale }),
  ];
  const left = ['Flip:flip', 'Edge Spin:edgeSpin', 'Juggle:juggle', 'Helix:helix', 'Accordion:accordion'];
  const right = ['Cascade:cascade', 'Twirl:twirl', 'Heartbeat:heartbeat', 'Slide:slide', 'Twist:twist'];
  const trickButtons = (list: string[], x: number) => list.map((pair, i) => {
    const [text, name] = pair.split(':');
    return button(`${name}Button`, text, x, 345 + i * 46, `trick('${name}')`);
  });
  const scene: SceneDoc = {
    points: [], layouts: [],
    id: newId('s'),
    name: 'Table',
    board: { width: 960, height: 600, background: '#13463a' },
    zones: [
      zone({ id: 'deck', kind: 'pile', x: 700, y: 400, facing: 'down', drag: 'none', outline: false }),
      zone({ id: 'row', kind: 'pile', x: 330, y: 345, facing: 'up', drag: 'none', fan: 'right', step: 75, outline: false }),
    ],
    labels: [
      mark({ x: 480, y: 34, text: 'CHIP TRICKS', size: 24, bold: true, color: gold, spacing: 0.25 }),
      mark({ x: 480, y: 62, text: 'Every trick is keys from the Animations tab', size: 12, color: pale }),
      ...seat('ADA', 175, 215), ...seat('BO', 480, 185), ...seat('CY', 785, 215),
      mark({ kind: 'shape', shape: 'ellipse', x: 495, y: 532, width: 220, height: 110, stroke: 2, color: gold, opacity: 0.5 }),
      mark({ x: 495, y: 585, text: 'YOU', size: 12, bold: true, color: gold }),
      mark({ x: 90, y: 318, text: 'YOUR STACK', size: 10, color: pale, spacing: 0.2 }),
      mark({ x: 870, y: 318, text: 'YOUR STACK', size: 10, color: pale, spacing: 0.2 }),
    ],
    buttons: [
      ...trickButtons(left, 90), ...trickButtons(right, 870),
      button('waveButton', 'Wave', 380, 440, "cardTrick('wave')", 96),
      button('fanButton', 'Fan', 480, 440, "cardTrick('fan')", 96),
      button('flipOverButton', 'Flip Over', 580, 440, "cardTrick('flipOver')", 96),
      button('fidgetButton', 'Stop Fidgets', 870, 34, 'toggleFidgets()', 130),
    ],
    hud: [],
    hudLayout: 'around',
    wonPage: '',
    firstSeat: '', phases: [],
    viewer: 'turn',
    links: [],
    mirror: { option: '', value: '' },
    seats: [],
    decks: [{ ...newDeck(), id: 'pack', startsIn: 'deck', back: '#7a1f2b', theme: 'casino' }],
    tutorials: [],
    script: SCRIPT,
  };
  const size = { diameter: D, thickness: D * 0.085 };
  const preset = (id: string) => clipFromPreset(CLIP_PRESETS.find((p) => p.id === id)!, newId('an'), size);
  const animations: ClipDoc[] = [
    ...['flip', 'twirl', 'edgeSpin', 'cascade', 'slide', 'tap', 'twist'].map(preset),
    helix(), juggle(), accordion(), heartbeat(),
    preset('wave'), fan(), flipOver(),
  ];
  return {
    format: PROJECT_FORMAT, id: newId('p'), name: 'Chip Tricks', created: now, updated: now, start: scene.id, scenes: [scene], pages: [], startPage: '',
    flow: {}, build: newBuild('Chip Tricks'), theme: feltTheme(), options: [], particles: [], stats: [], chips: newChips(), animations,
  };
}
