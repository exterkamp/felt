import { describe, expect, it } from 'vitest';
import { CLIP_PRESETS, animationProblems, clipFromPreset, freeClipName, popsAtEnd, readAnimations } from './animations';
import { newProject, readProject } from './project';

const size = { diameter: 40, thickness: 3.4 };
let n = 0;
const id = () => `an${++n}`;

describe('animations', () => {
  it('every preset is a clip with no problems, ending at rest', () => {
    const clips = CLIP_PRESETS.map((p) => clipFromPreset(p, id(), size));
    expect(animationProblems(clips)).toEqual([]);
    for (const c of clips) for (const t of c.tracks) expect(popsAtEnd(t), `${c.name} ${t.part} ${t.channel}`).toBe(false);
  });

  it('a whole turn counts as rest; anything else pops', () => {
    expect(popsAtEnd({ part: 0, channel: 'tilt', keys: [{ at: 0, value: 0, ease: 'Linear' }, { at: 10, value: 720, ease: 'Linear' }] })).toBe(false);
    expect(popsAtEnd({ part: 0, channel: 'z', keys: [{ at: 10, value: 2, ease: 'Linear' }] })).toBe(true);
    expect(popsAtEnd({ part: 0, channel: 'scale', keys: [{ at: 10, value: 1, ease: 'Linear' }] })).toBe(false);
  });

  it('reads what was saved: keys in order and inside the clip, unknown channels dropped', () => {
    const [c] = readAnimations([{ id: 'a', name: 'hop', subject: 'cards', duration: 300, parts: 2, tracks: [
      { part: 1, channel: 'z', keys: [{ at: 900, value: 1 }, { at: 100, value: 4, ease: 'Linear' }] },
      { part: 0, channel: 'wobble', keys: [] },
    ] }], id);
    expect(c.subject).toBe('cards');
    expect(c.tracks).toHaveLength(1);
    expect(c.tracks[0].keys.map((k) => k.at)).toEqual([100, 300]);
    expect(c.tracks[0].keys[1].ease).toBe('Sine.easeInOut');
  });

  it('names must be usable by scripts, and unique', () => {
    const a = clipFromPreset(CLIP_PRESETS[0], id(), size);
    const b = { ...clipFromPreset(CLIP_PRESETS[1], id(), size), name: a.name };
    const c = { ...clipFromPreset(CLIP_PRESETS[2], id(), size), name: 'two words' };
    const problems = animationProblems([a, b, c]);
    expect(problems.some((p) => p.includes('Two animations'))).toBe(true);
    expect(problems.some((p) => p.includes('"two words"'))).toBe(true);
    expect(freeClipName([a, b], 'flip')).toBe('flip2');
  });

  it('a track on a part the clip does not have is a problem', () => {
    const c = { ...clipFromPreset(CLIP_PRESETS.find((p) => p.id === 'cascade')!, id(), size), parts: 2 };
    expect(animationProblems([c]).join()).toContain('part 3');
  });

  it('a project keeps its animations through save and load', () => {
    const p = newProject('t');
    expect(p.animations).toEqual([]);
    p.animations.push(clipFromPreset(CLIP_PRESETS[0], 'an-x', size));
    const back = readProject(JSON.parse(JSON.stringify(p)));
    expect(back.animations).toEqual(p.animations);
  });
});

describe('the Chip Tricks example', () => {
  it('is a project with no problems, every clip ending at rest, every trick its script names there', async () => {
    const { chipTricks } = await import('./example-chip-tricks');
    const { projectProblems } = await import('./project');
    const p = chipTricks();
    expect(projectProblems(p)).toEqual([]);
    for (const c of p.animations) for (const t of c.tracks) expect(popsAtEnd(t), `${c.name} ${t.part} ${t.channel}`).toBe(false);
    const names = new Set(p.animations.map((c) => c.name));
    const scene = p.scenes[0];
    const named = [
      ...scene.buttons.flatMap((b) => [...b.script.matchAll(/[tT]rick\('([a-zA-Z]+)'\)/g)].map((m) => m[1])),
      ...[...scene.script.matchAll(/tricks: \[([^\]]*)\]/g)].flatMap((m) => [...m[1].matchAll(/'([a-zA-Z]+)'/g)].map((x) => x[1])),
    ];
    expect(named.length).toBeGreaterThan(20);
    for (const n of named) expect(names.has(n), n).toBe(true);
  });
});

describe('chips are solid', () => {
  it('no preset or example clip has chips through each other', async () => {
    const { clipClashes } = await import('./clashes');
    const { chipTricks } = await import('./example-chip-tricks');
    const { newChips } = await import('./chips');
    const chips = newChips();
    const size = { diameter: chips.diameter, thickness: chips.diameter * chips.thickness };
    for (const c of [...CLIP_PRESETS.map((p) => clipFromPreset(p, id(), size)), ...chipTricks().animations]) {
      expect(clipClashes(c, chips), c.name).toEqual([]);
    }
  });

  it('a clip with a chip through another is flagged, and stops the export', async () => {
    const { clashProblems } = await import('./clashes');
    const { exportProblems } = await import('./export');
    const p = newProject('t');
    p.animations.push({ id: 'a', name: 'through', subject: 'chips', duration: 600, parts: 2, tracks: [
      { part: 1, channel: 'z', keys: [{ at: 0, value: 0, ease: 'Linear' }, { at: 300, value: 20, ease: 'Linear' }, { at: 600, value: 0, ease: 'Linear' }] },
    ] });
    expect(clashProblems(p)).toHaveLength(1);
    expect(clashProblems(p)[0]).toContain('part 1 and part 2 go through each other');
    expect(exportProblems(p).some((x) => x.includes('"through"'))).toBe(true);
    // The same moves made for cards are not checked: cards are not stacked solids.
    p.animations[0].subject = 'cards';
    expect(clashProblems(p)).toEqual([]);
  });
});
