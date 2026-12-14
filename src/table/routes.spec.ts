import { describe, expect, it } from 'vitest';
import type { Card } from '../core/cards.js';
import { routes } from './routes.js';
import type { Table, Zone } from './table.js';

// routes() asks only the zones' rules, so a zone here is its cards and its two rules.
const card = (id: string, rank = '5', suit = 'hearts'): Card => ({ id, rank, suit, faceUp: true }) as Card;
type Fake = { id: string; list: { card: Card }[]; takes: (s: { card: Card }) => { card: Card }[] | undefined; accepts: (c: readonly Card[], from?: Zone) => boolean };
const zone = (id: string, cards: Card[], rules: { take?: 'top' | 'any' | 'run' | false; accepts?: (c: readonly Card[], from?: Zone) => boolean } = {}): Fake => {
  const z: Fake = {
    id, list: cards.map((c) => ({ card: c })),
    takes: (s) => {
      const at = z.list.indexOf(s);
      const mode = rules.take ?? 'top';
      if (!mode) return undefined;
      if (mode === 'run') return z.list.slice(at);
      return mode === 'any' || at === z.list.length - 1 ? [s] : undefined;
    },
    accepts: rules.accepts ?? (() => false),
  };
  return z;
};
const table = (...zones: Fake[]) => ({ zones } as unknown as Table);
const ids = (t: Table) => routes(t).map((r) => `${r.from.id}>${r.to.id}:${r.cards.map((c) => c.id).join(',')}`);

describe('routes: where cards can go now, by the rules', () => {
  it('a hand that lets any card go, to a discard that takes hearts', () => {
    const hand = zone('hand', [card('a'), card('b', '7', 'spades'), card('c')], { take: 'any' });
    const discard = zone('discard', [], { accepts: (c) => c[0].suit === 'hearts' });
    expect(ids(table(hand, discard))).toEqual(['hand>discard:a,c']);
  });

  it('a zone with no drop rule here joins nothing; one that takes anything joins everything', () => {
    const you = zone('you', [card('a')], { take: 'any' });
    const them = zone('them', [card('b')], { take: false, accepts: () => true });
    const pile = zone('pile', [card('c')]);
    expect(ids(table(you, them, pile))).toEqual(['you>them:a', 'pile>them:c']);
  });

  it('a run is asked whole, named by the card it starts at', () => {
    const column = zone('col', [card('k', 'K'), card('q', 'Q'), card('j', 'J')], { take: 'run' });
    const other = zone('other', [], { accepts: (c) => c.length === 2 });
    expect(ids(table(column, other))).toEqual(['col>other:q']);
  });

  it('a zone is never a route to itself, and is told where the cards come from', () => {
    const seen: string[] = [];
    const a = zone('a', [card('x')], { accepts: (_c, from) => { seen.push(from?.id ?? '-'); return true; } });
    const b = zone('b', [card('y')], { accepts: () => true });
    expect(ids(table(a, b))).toEqual(['a>b:x', 'b>a:y']);
    expect(seen).toEqual(['b']);
  });
});
