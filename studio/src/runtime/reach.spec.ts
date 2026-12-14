import { describe, expect, it } from 'vitest';
import { crazyEights, goFish, klondike, prism } from '../project/examples';
import type { SceneDoc } from '../project/project';
import { type ReachRoute, analyzeReach } from './reach';

// Where cards can go, worked out from the rules before anything is played:
// the example games, whose answers are known, and rules made to be hard.

function reach(scene: SceneDoc) {
  const out = analyzeReach(scene);
  if (!out.ok) throw new Error(out.problems.join('\n'));
  const get = (from: string, to: string): ReachRoute => {
    const r = out.result.routes.find((x) => x.from === from && x.to === to);
    if (!r) throw new Error(`no route ${from} > ${to}`);
    return r;
  };
  return { ...out.result, get };
}

/** Klondike's scene with its rules changed. */
function klondikeWith(rules: Record<string, Partial<{ accepts: string; canTake: string }>>, script?: string): SceneDoc {
  const scene = structuredClone(klondike().scenes[0]);
  for (const z of scene.zones) Object.assign(z, rules[z.id] ?? {});
  if (script !== undefined) scene.script += `\n${script}`;
  return scene;
}

describe('reach: Klondike', () => {
  const k = reach(klondike().scenes[0]);

  it('the stock gives nothing up by hand, and takes nothing back', () => {
    expect(k.sealed['stock']).toMatch(/drag is None/);
    for (const from of ['waste', 'column', 'foundation']) {
      const r = k.get(from, 'stock');
      expect([r.verdict, r.exact]).toEqual(['never', true]);
      expect(r.reasons[0].text).toMatch(/no drop rule/);
    }
  });

  it('the waste takes nothing a player lets go - its rule says false - and that is exact', () => {
    const r = k.get('column', 'waste');
    expect([r.verdict, r.exact]).toEqual(['never', true]);
    expect(r.reasons[0].text).toMatch(/turns down every card/);
  });

  it('every card can go from the waste to a foundation and to a column', () => {
    expect(k.get('waste', 'foundation')).toMatchObject({ verdict: 'possible', summary: expect.stringMatching(/^any card/) });
    expect(k.get('waste', 'column')).toMatchObject({ verdict: 'possible', summary: expect.stringMatching(/^any card/) });
  });

  it('a column to another column: possible; runs are asked as the column builds them, and the rule reads only the first card, so exact', () => {
    const r = k.get('column', 'column');
    expect(r.verdict).toBe('possible');
    expect(r.reasons.some((x) => /runs/.test(x.text) && x.note)).toBe(true);
    expect(r.exact).toBe(true);
  });

  it('a drop rule that reads the whole run: the runs tried are a doubt, said', () => {
    const r = reach(klondikeWith({ column: { accepts: 'cards.length > 5' } })).get('column', 'column');
    expect(r.verdict).toBe('unknown');
    expect(r.reasons.some((x) => /reads more of the run/.test(x.text) && !x.note)).toBe(true);
  });

  it('a foundation to another foundation: an ace to an empty one, or the next of its suit', () => {
    expect(k.get('foundation', 'foundation').verdict).toBe('possible');
  });
});

describe('reach: Crazy Eights', () => {
  const c = reach(crazyEights().scenes[0]);

  it("your hand reaches the discard only - never West's or East's hand, never the stock", () => {
    const d = c.get('mine', 'discard');
    expect(d.verdict).toBe('possible');
    expect(d.exact).toBe(true);
    expect(d.summary).toMatch(/^any card/);
    // playable() says no while a suit is being chosen.
    expect(d.summary).toMatch(/when state\.choosing is not set/);
    for (const to of ['westHand', 'eastHand', 'stock']) expect([c.get('mine', to).verdict, c.get('mine', to).exact]).toEqual(['never', true]);
  });

  it("the computers' hands and the piles are sealed: nothing is picked up from them by hand", () => {
    for (const z of ['westHand', 'eastHand', 'stock', 'discard']) expect(c.sealed[z]).toBeTruthy();
  });
});

describe('reach: Prism', () => {
  const p = reach(prism().scenes[0]);

  it("your hand reaches the discard only - a deck of its own, worked out the same", () => {
    const d = p.get('mine', 'discard');
    expect(d.verdict).toBe('possible');
    for (const to of ['westHand', 'eastHand', 'stock']) expect(p.get('mine', to).verdict).toBe('never');
  });
});

describe('reach: Go Fish', () => {
  const g = reach(goFish().scenes[0]);

  it("your hand reaches the computer's only while you owe it a rank, and only that rank - worked out exactly", () => {
    const r = g.get('mine', 'theirs');
    expect(r.verdict).toBe('possible');
    expect(r.exact).toBe(true);
    expect(r.summary).toMatch(/^any card/);
    expect(r.summary).toMatch(/when state\.owed is a rank \(13 of 13\)/);
  });

  it('the pond and the books take nothing', () => {
    for (const to of ['pond', 'myBooks', 'theirBooks']) expect([g.get('mine', to).verdict, g.get('mine', to).exact]).toEqual(['never', true]);
  });
});

describe('reach: rules no list covers say so, never a wrong never', () => {
  it('random(): can not say, and why', () => {
    const r = reach(klondikeWith({ waste: { accepts: 'random() < 0.5' } })).get('column', 'waste');
    expect(r.verdict).toBe('unknown');
    expect(r.reasons.map((x) => x.text).join(' ')).toMatch(/uses random/);
  });

  it('a statistic: can not say', () => {
    const r = reach(klondikeWith({ waste: { accepts: 'stats.moves > 3' } })).get('column', 'waste');
    expect(r.verdict).toBe('unknown');
  });

  it('Math.random, read by the code: possible, but not exact', () => {
    const r = reach(klondikeWith({ waste: { accepts: 'Math.random() < 2' } })).get('column', 'waste');
    expect(r.verdict).toBe('possible');
    expect(r.exact).toBe(false);
    expect(r.reasons.map((x) => x.text).join(' ')).toMatch(/Math\.random/);
  });

  it('a card under the top of the zone: can not say', () => {
    const r = reach(klondikeWith({ waste: { accepts: 'zone.cards.length > 5' } })).get('column', 'waste');
    expect(r.verdict).toBe('unknown');
    expect(r.reasons.map((x) => x.text).join(' ')).toMatch(/how many cards|under its top/);
  });

  it('a state value that can not be listed, used as a value: can not say', () => {
    const r = reach(klondikeWith({ waste: { accepts: 'state.wanted.includes(cards[0].rank)' } },
      'function pick(x) { state.wanted = x; }')).get('column', 'waste');
    expect(r.verdict).toBe('unknown');
    expect(r.reasons.map((x) => x.text).join(' ')).toMatch(/state\.wanted/);
  });

  it('a state value given by the script and only compared with a suit: exact, with the suits that pass', () => {
    const r = reach(klondikeWith({ waste: { accepts: "cards[0].suit === state.trump && state.trump !== 'spades'" } },
      'function choose(card) { state.trump = card.suit; }')).get('column', 'waste');
    expect(r.verdict).toBe('possible');
    expect(r.exact).toBe(true);
    expect(r.summary).toMatch(/any ♥, any ♦, any ♣/);
    expect(r.summary).not.toMatch(/♠/);
  });

  it('a helper of the script is followed, and what it reads is read', () => {
    const r = reach(klondikeWith({ waste: { accepts: 'allowed(cards[0])' } },
      "function allowed(c) { return state.open && c.rank === 'K'; }\nfunction toggle() { state.open = !state.open; }")).get('waste', 'foundation');
    expect(r.verdict).toBe('possible');
    const w = reach(klondikeWith({ waste: { accepts: 'allowed(cards[0])' } },
      "function allowed(c) { return state.open && c.rank === 'K'; }\nfunction toggle() { state.open = !state.open; }")).get('column', 'waste');
    expect(w.verdict).toBe('possible');
    expect(w.summary).toMatch(/any K/);
    expect(w.summary).toMatch(/when state\.open is set/);
  });
});
