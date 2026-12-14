import { CASINO_CHIPS } from '@exterkamp/felt';
import { describe, expect, it } from 'vitest';
import { CHIP_PRESETS, casinoDenominations, chipProblems, denomination, newChips, nextDenomination, readChips } from './chips';
import { newProject, readProject } from './project';

describe('a project\'s chips', () => {
  it('the casino set is the engine\'s, colour for colour', () => {
    expect(casinoDenominations().map((d) => [d.value, d.color, d.spot])).toEqual(CASINO_CHIPS.map((d) => [d.value, d.color, d.spot]));
  });

  it('a new project has the casino set and the defaults, and they read back as they were', () => {
    const p = newProject('Chips');
    expect(p.chips.denominations).toHaveLength(7);
    expect(p.chips).toMatchObject({ diameter: 40, thickness: 0.085, view: 50 });
    const again = readProject(JSON.parse(JSON.stringify(p)));
    expect(again.chips).toEqual(p.chips);
  });

  it('a project saved before chips gets the defaults; numbers are kept in bounds', () => {
    expect(readChips(undefined)).toEqual(newChips());
    const c = readChips({ view: 400, diameter: -3, motion: { drop: 999 }, physics: { knock: 7 }, denominations: [{ value: 5, stripes: 40 }] });
    expect(c.view).toBe(90);
    expect(c.diameter).toBe(16);
    expect(c.motion.drop).toBe(60);
    expect(c.physics.knock).toBe(2);
    expect(c.denominations[0]).toMatchObject({ value: 5, stripes: 16 });
  });

  it('says what is wrong: no chips, a chip worth nothing, two worth the same', () => {
    const c = newChips();
    expect(chipProblems(c)).toEqual([]);
    expect(chipProblems({ ...c, denominations: [] })).toEqual(['The chip set has no denominations.']);
    const twice = { ...c, denominations: [...c.denominations, { ...c.denominations[1] }] };
    expect(chipProblems(twice)[0]).toMatch(/Two chips are worth 5/);
  });

  it('a new denomination is worth more than any there; presets are whole sets', () => {
    expect(nextDenomination(casinoDenominations()).value).toBe(25000);
    for (const p of CHIP_PRESETS) expect(chipProblems({ ...newChips(), denominations: p.make() })).toEqual([]);
    expect(denomination({ value: 5, label: '', color: '#a', spot: '#b', inlay: '#c', ink: '#d', stripes: 8 })).toEqual(
      { value: 5, color: '#a', spot: '#b', inlay: '#c', ink: '#d', stripes: 8 });
  });
});
