import { describe, expect, it } from 'vitest';
import { BLACKJACK_RULES, blackjack } from './example-blackjack';
import { compileScene, describeProblem } from './compile';
import { exportProblems } from './export';
import { readProject } from './project';
import { laidOut, layoutFor } from './layouts';

// The rules are the script's own: its rules region, run alone.
const rules = new Function(`${BLACKJACK_RULES}\nreturn { handTotal, isNatural, perfectPairs, twentyOnePlus3, luckyLadies, buster, basicStrategy, decide };`)() as {
  handTotal(cards: Card[]): { total: number; soft: boolean };
  isNatural(cards: Card[]): boolean;
  perfectPairs(a: Card, b: Card): Pay;
  twentyOnePlus3(a: Card, b: Card, up: Card): Pay;
  luckyLadies(a: Card, b: Card, dealerNatural: boolean): Pay;
  buster(dealer: Card[]): Pay;
  basicStrategy(cards: Card[], up: Card, can: Can): string;
  decide(style: string, cards: Card[], up: Card, can: Can): string;
};
interface Card { rank: number; suit: string }
type Pay = { name: string; pays: number } | null;
interface Can { double: boolean; split: boolean; surrender: boolean }

const SUIT: Record<string, string> = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };
const RANK: Record<string, number> = { A: 1, T: 10, J: 11, Q: 12, K: 13 };
/** 'Ah' is the ace of hearts, 'Tc' the ten of clubs. */
const c = (s: string): Card => ({ rank: RANK[s[0]] ?? Number(s[0]), suit: SUIT[s[1]] });
const cs = (s: string) => s.split(' ').map(c);
const all: Can = { double: true, split: true, surrender: true };
const pays = (p: Pay) => p?.pays ?? 0;

describe('blackjack rules', () => {
  it('totals hands: aces 11 until that busts, soft while one still is', () => {
    expect(rules.handTotal(cs('As 6d'))).toEqual({ total: 17, soft: true });
    expect(rules.handTotal(cs('As 6d 9c'))).toEqual({ total: 16, soft: false });
    expect(rules.handTotal(cs('As Ad 9c'))).toEqual({ total: 21, soft: true });
    expect(rules.handTotal(cs('Ks Qd 5c'))).toEqual({ total: 25, soft: false });
    expect(rules.isNatural(cs('As Kd'))).toBe(true);
    expect(rules.isNatural(cs('7s 7d 7c'))).toBe(false);
  });

  it('Perfect Pairs: perfect 25, coloured 12, mixed 6, no pair nothing', () => {
    expect(pays(rules.perfectPairs(c('8h'), c('8h')))).toBe(25);
    expect(pays(rules.perfectPairs(c('8h'), c('8d')))).toBe(12);
    expect(pays(rules.perfectPairs(c('8h'), c('8s')))).toBe(6);
    expect(rules.perfectPairs(c('Kh'), c('Qh'))).toBeNull();
  });

  it('21+3: suited trips, straight flush, trips, straight (ace low or high), flush', () => {
    expect(pays(rules.twentyOnePlus3(c('9h'), c('9h'), c('9h')))).toBe(100);
    expect(pays(rules.twentyOnePlus3(c('9h'), c('Th'), c('Jh')))).toBe(40);
    expect(pays(rules.twentyOnePlus3(c('9h'), c('9s'), c('9d')))).toBe(30);
    expect(pays(rules.twentyOnePlus3(c('Ah'), c('2s'), c('3d')))).toBe(10);
    expect(pays(rules.twentyOnePlus3(c('Qh'), c('Ks'), c('Ad')))).toBe(10);
    expect(pays(rules.twentyOnePlus3(c('Kh'), c('As'), c('2d')))).toBe(0);
    expect(pays(rules.twentyOnePlus3(c('2h'), c('9h'), c('Kh')))).toBe(5);
  });

  it('Lucky Ladies: any 20, suited, matched, the queens of hearts - and with a dealer blackjack', () => {
    expect(pays(rules.luckyLadies(c('Ks'), c('Qd'), false))).toBe(4);
    expect(pays(rules.luckyLadies(c('As'), c('9d'), false))).toBe(4);
    expect(pays(rules.luckyLadies(c('Ks'), c('Qs'), false))).toBe(9);
    expect(pays(rules.luckyLadies(c('Js'), c('Js'), false))).toBe(19);
    expect(pays(rules.luckyLadies(c('Qh'), c('Qh'), false))).toBe(125);
    expect(pays(rules.luckyLadies(c('Qh'), c('Qh'), true))).toBe(1000);
    expect(rules.luckyLadies(c('Ks'), c('9d'), false)).toBeNull();
  });

  it('Buster: only a dealer bust, paid by its cards', () => {
    expect(rules.buster(cs('Ts 6d'))).toBeNull();
    expect(pays(rules.buster(cs('Ts 6d 9c')))).toBe(1);
    expect(pays(rules.buster(cs('2s 3d 4c 5h 2d 6c 7s')))).toBe(50);
    expect(pays(rules.buster(cs('2s 2d 2c 2h 3d 3c 3s 9h')))).toBe(250);
  });

  it('basic strategy: the cells everyone learns', () => {
    const s = (hand: string, up: string, can = all) => rules.basicStrategy(cs(hand), c(up), can);
    expect(s('As Ad', '6h')).toBe('split');
    expect(s('8s 8d', 'Th')).toBe('split');
    expect(s('Ts Kd', '6h')).toBe('stand');
    expect(s('9s 9d', '7h')).toBe('stand');
    expect(s('5s 5d', '6h')).toBe('double');
    expect(s('6s 5d', 'Th')).toBe('double');
    expect(s('6s 5d', 'Ah')).toBe('hit');
    expect(s('9s 7d', 'Th')).toBe('surrender');
    expect(s('9s 7d', 'Th', { double: true, split: true, surrender: false })).toBe('hit');
    expect(s('Ts 2d', '3h')).toBe('hit');
    expect(s('Ts 2d', '4h')).toBe('stand');
    expect(s('As 7d', '9h')).toBe('hit');
    expect(s('As 7d', '2h')).toBe('stand');
    expect(s('As 7d', '5h')).toBe('double');
    expect(s('As 7d', '5h', { double: false, split: false, surrender: false })).toBe('stand');
    expect(s('As 2d 3c', '4h', { double: false, split: false, surrender: false })).toBe('hit');
    expect(s('As 6d 2c', '4h')).toBe('stand');
    expect(s('Ts 7d', 'Ah')).toBe('stand');
  });

  it('each kind of player plays its own way', () => {
    const up = c('6h');
    expect(rules.decide('wild', cs('Ts Kd'), up, all)).toBe('stand');
    expect(rules.decide('wild', cs('Qs Qd'), up, all)).toBe('split');
    expect(rules.decide('timid', cs('Ts 3d'), c('Th'), all)).toBe('stand');
    expect(rules.decide('gut', cs('Ts 4d'), c('Th'), all)).toBe('hit');
    expect(rules.decide('gut', cs('Ts 5d'), c('Th'), all)).toBe('stand');
    expect(rules.decide('book', cs('Ts 6d'), c('Th'), all)).toBe('surrender');
  });
});

describe('the Blackjack example', () => {
  it('compiles, has no problems and can be exported', () => {
    const p = blackjack();
    const compiled = compileScene(p.scenes[0], p.pages);
    if (!compiled.ok) throw new Error(compiled.problems.map(describeProblem).join('; '));
    expect(exportProblems(p)).toEqual([]);
  });

  it('seats five, each with a hand of up to four, and a screen of every button the game asks with', () => {
    const scene = blackjack().scenes[0];
    expect(scene.zones.filter((z) => z.id.startsWith('hand')).map((z) => z.repeat)).toEqual([4, 4, 4, 4, 4]);
    expect(scene.hud.filter((w) => w.kind === 'button' && w.dock === 'bottom').map((w) => w.name)).toEqual(
      ['rebet', 'deal', 'hit', 'stand', 'double', 'split', 'surrender', 'insure', 'noInsure']);
    // Bets are dragged: no chip buttons.
    expect(scene.hud.some((w) => w.dock === 'left')).toBe(false);
  });

  it('seats round a half circle facing the dealer, the outer seats nearer the top', () => {
    const hands = blackjack().scenes[0].zones.filter((z) => z.id.startsWith('hand'));
    const ys = hands.map((z) => z.y);
    expect(ys[0]).toBe(ys[4]);
    expect(ys[1]).toBe(ys[3]);
    expect(ys[0]).toBeLessThan(ys[1]!);
    expect(ys[1]).toBeLessThan(ys[2]!);
    // Every hand the same distance from the dealer.
    const far = hands.map((z) => Math.hypot(z.x + 28 * z.scale - 640, z.y - 10));
    for (const d of [far[1]!, far[3]!, far[4]!]) expect(Math.abs(d - far[0]!)).toBeLessThan(2);
    // Yours, nearest you: drawn larger, and a little further out.
    expect(hands.map((z) => z.scale)).toEqual([1, 1, 1.4, 1, 1]);
    expect(far[2]).toBeGreaterThan(far[0]!);
  });

  it('its buttons are hidden at the start, and stay so through a save and a load', () => {
    const p = blackjack();
    const bottom = p.scenes[0].hud.filter((w) => w.dock === 'bottom' || w.dock === 'left');
    expect(bottom.every((w) => w.hidden)).toBe(true);
    const back = readProject(JSON.parse(JSON.stringify(p)));
    expect(back.scenes[0].hud.filter((w) => w.hidden).length).toBe(bottom.length);
    expect(back.scenes[0].hud.find((w) => w.name === 'menuButton')!.hidden).toBeUndefined();
  });

  it('opens on its main menu, and the menus reach every page: rules, paytables, options, records, starting fresh', () => {
    const p = blackjack();
    const byId = new Map(p.pages.map((x) => [x.id, x.name]));
    expect(byId.get(p.startPage)).toBe('mainMenu');
    const reached = (name: string) => p.pages.find((x) => x.name === name)!.widgets.map((w) => w.action).filter((a) => a.startsWith('show:')).map((a) => byId.get(a.slice(5)));
    expect(reached('mainMenu')).toEqual(['rules', 'paytables', 'settings', 'records']);
    expect(reached('paused')).toEqual(['settings', 'rules', 'paytables', 'records', 'fresh', 'mainMenu']);
    expect(p.options.map((o) => o.name)).toEqual(['limits', 'players', 'speed', 'hints', 'talk', 'tricks']);
    const settings = p.pages.find((x) => x.name === 'settings')!;
    expect(settings.widgets.filter((w) => w.kind === 'choice').map((w) => w.option)).toEqual(p.options.map((o) => o.id));
  });
  it('has a Tall layout for a phone held up: the same table, fitted to a narrower board', () => {
    const scene = blackjack().scenes[0];
    expect(layoutFor(scene, 390 / 844)?.name).toBe('Tall');
    expect(layoutFor(scene, 1280 / 800)).toBeUndefined();
    const tall = laidOut(scene, layoutFor(scene, 0.5));
    expect(tall.board.width).toBeLessThan(tall.board.height);
    // Every zone, point and shown mark is on the board; the pays, left off, are not shown.
    const inside = (x: number, y: number) => x >= 0 && x <= tall.board.width && y >= 0 && y <= tall.board.height;
    for (const z of tall.zones) expect(inside(z.x, z.y), z.id).toBe(true);
    for (const pt of tall.points) expect(inside(pt.x, pt.y), pt.name).toBe(true);
    for (const l of tall.labels.filter((x) => x.opacity > 0 && x.kind === 'text' && !x.arc)) expect(inside(l.x, l.y), l.text).toBe(true);
    expect(tall.labels.filter((l) => l.text === 'PERFECT PAIRS').map((l) => l.opacity)).toEqual([0]);
    // Yours larger still, theirs smaller; the numbers in one row across the top.
    expect(tall.zones.filter((z) => z.id.startsWith('hand')).map((z) => z.scale)).toEqual([0.9, 0.9, 1.55, 0.9, 0.9]);
    expect(tall.points.find((x) => x.name === 'bank2')!.scale).toBe(1.55);
    expect(tall.hud.filter((w) => w.kind === 'stat').map((w) => [w.dock, w.style])).toEqual(Array(4).fill(['top', 'statSmall']));
    // The scene's own is untouched.
    expect(scene.board).toMatchObject({ width: 1280, height: 860 });
  });

  it('deals no hand over another seat\'s bets, in either layout', () => {
    const scene = blackjack().scenes[0];
    const W = 60, H = 84;
    const over: string[] = [];
    for (const layout of [undefined, ...scene.layouts]) {
      const s = laidOut(scene, layout);
      const at = (name: string) => s.points.find((x) => x.name === name)!;
      for (const hand of s.zones.filter((z) => z.id.startsWith('hand'))) {
        const i = Number(hand.id.slice(4));
        const k = hand.scale;
        // Three cards fanned: the hand a seat most often holds.
        const box = { l: hand.x - (W / 2) * k, r: hand.x + 2 * hand.step + (W / 2) * k, t: hand.y - (H / 2) * k, b: hand.y + (H / 2) * k };
        for (let j = 0; j < 5; j++) {
          if (j === i) continue;
          for (const spot of ['main', 'pairs', 'plus3', 'ladies', 'buster']) {
            const p = at(spot + j);
            const r = (spot === 'main' ? 36 : 25) * p.scale;
            const dx = Math.max(box.l - p.x, 0, p.x - box.r);
            const dy = Math.max(box.t - p.y, 0, p.y - box.b);
            if (Math.hypot(dx, dy) < r + 2) over.push(`${layout?.name ?? 'Wide'}: hand ${i} over ${spot}${j} by ${Math.round(r - Math.hypot(dx, dy))}`);
          }
        }
      }
    }
    expect(over).toEqual([]);
  });

  it('stacks its chips at points, so a layout moves them', () => {
    const scene = blackjack().scenes[0];
    const names = new Set(scene.points.map((x) => x.name));
    for (const n of ['rack', 'bank2', 'main2', 'ins2', 'pairs2', 'split2_3', 'talk0', 'toys0']) expect(names.has(n), n).toBe(true);
    expect(names.has('toys2')).toBe(false);
    expect(scene.script).not.toContain('__PLAN__');
    expect(scene.script).toContain("chips.stack(bankOf(i), { at: bankOf(i)");
  });
});
