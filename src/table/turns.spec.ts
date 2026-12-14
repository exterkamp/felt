import { describe, expect, it } from 'vitest';
import { Turns } from './turns.js';

const told = (t: Turns<string>) => {
  const log: string[] = [];
  t.on('end', (e) => log.push(`end ${e.seat}`));
  t.on('round', (e) => log.push(`round ${e.round}`));
  t.on('start', (e) => log.push(`start ${e.seat}`));
  t.on('phase', (e) => log.push(`phase ${e.phase}`));
  t.on('reverse', (e) => log.push(`reverse ${e.direction}`));
  return log;
};

describe('Turns', () => {
  it('passes round the seats in order, a round each time the lead comes round', () => {
    const t = new Turns(['a', 'b', 'c']);
    const log = told(t);
    t.begin();
    t.pass(); t.pass(); t.pass();
    expect(log).toEqual(['start a', 'end a', 'start b', 'end b', 'start c', 'end c', 'round 2', 'start a']);
    expect([t.current, t.round, t.count]).toEqual(['a', 2, 4]);
  });

  it('passes to a seat named, counting a round when it goes past the lead', () => {
    const t = new Turns(['a', 'b', 'c'], { first: 1, lead: 0 });
    expect(t.pass('a')).toEqual({ from: 'b', to: 'a', round: 2, skipped: ['c'] });
    expect(t.pass('b')).toEqual({ from: 'a', to: 'b', round: undefined, skipped: [] });
    expect(t.pass('nobody')).toBeUndefined();
    expect(t.current).toBe('b');
  });

  it('skips, and a skip over the lead still begins a round', () => {
    const t = new Turns(['a', 'b', 'c', 'd'], { first: 2, lead: 0 });
    expect(t.pass({ skip: 1 })).toEqual({ from: 'c', to: 'a', round: 2, skipped: ['d'] });
    expect(t.pass({ skip: 1 })).toEqual({ from: 'a', to: 'c', round: undefined, skipped: ['b'] });
    expect(t.pass({ skip: 2 })).toEqual({ from: 'c', to: 'b', round: 3, skipped: ['d', 'a'] });
  });

  it('reverses: the turn goes the other way round', () => {
    const t = new Turns(['a', 'b', 'c']);
    const log = told(t);
    t.pass();
    t.reverse();
    expect(t.after()).toBe('a');
    t.pass();
    expect(t.current).toBe('a');
    expect(t.round).toBe(2);
    t.pass();
    expect(t.current).toBe('c');
    expect(log).toContain('reverse -1');
  });

  it('gives a seat another turn without a round', () => {
    const t = new Turns(['a', 'b']);
    const log = told(t);
    expect(t.again()).toEqual({ from: 'a', to: 'a', round: undefined, skipped: [] });
    expect(log).toEqual(['end a', 'start a']);
    expect([t.round, t.count]).toEqual([1, 2]);
  });

  it('steps a turn through its phases, never past the last, from the first again each turn', () => {
    const t = new Turns(['a', 'b'], { phases: ['draw', 'play', 'discard'] });
    const log = told(t);
    expect(t.phase).toBe('draw');
    expect(t.nextPhase()).toBe('play');
    expect(t.nextPhase()).toBe('discard');
    expect(t.nextPhase()).toBeUndefined();
    expect(t.phase).toBe('discard');
    expect(t.setPhase('play')).toBe(true);
    expect(t.setPhase('nap')).toBe(false);
    t.pass();
    expect(t.phase).toBe('draw');
    expect(log).toEqual(['phase play', 'phase discard', 'phase play', 'end a', 'start b']);
  });

  it('has no phase without phases', () => {
    const t = new Turns(['a']);
    expect([t.phase, t.phaseIndex, t.nextPhase()]).toEqual([undefined, -1, undefined]);
  });

  it('saves and loads as plain data, telling nobody', () => {
    const t = new Turns(['a', 'b', 'c'], { phases: ['x', 'y'] });
    t.pass(); t.reverse(); t.nextPhase();
    const saved = JSON.parse(JSON.stringify(t.save()));
    t.pass(); t.pass(); t.pass();
    const log = told(t);
    t.load(saved);
    expect(log).toEqual([]);
    expect([t.current, t.direction, t.round, t.count, t.phase]).toEqual(['b', -1, 1, 2, 'y']);
    t.reset();
    expect([t.current, t.direction, t.round, t.count, t.phase]).toEqual(['a', 1, 1, 1, 'x']);
  });

  it('refuses what is not a turn order', () => {
    expect(() => new Turns([])).toThrow();
    expect(() => new Turns(['a', 'a'])).toThrow();
    expect(() => new Turns(['a'], { first: 1 })).toThrow();
    expect(() => new Turns(['a'], { phases: ['p', 'p'] })).toThrow();
  });

  it('works with seats that are objects', () => {
    const a = { id: 'a' }, b = { id: 'b' };
    const t = new Turns([a, b]);
    expect(t.pass(b)?.to).toBe(b);
    expect(t.pass({ skip: 0 })?.to).toBe(a);
  });
});
