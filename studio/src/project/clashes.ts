import { type ChipClash, chipClipClashes } from '@exterkamp/felt';
import type { ClipDoc } from './animations.js';
import type { ChipsDoc } from './chips.js';
import type { ProjectDoc } from './project.js';

// Chips are solid. A clip for chips that has one pass through another, or
// sink into the stack under them, is flagged in the Animation Editor - on
// its timeline, and in its list - and stops the game being exported until
// it is fixed. (The engine's chipClipClashes does the looking.)

/** Where a chips clip has one chip through another, for the project's chips. Clips for cards: none. */
export function clipClashes(clip: ClipDoc, chips: ChipsDoc): ChipClash[] {
  if (clip.subject !== 'chips') return [];
  return chipClipClashes(clip, { diameter: chips.diameter, thickness: chips.diameter * chips.thickness });
}

/** One clash, in words: "part 1 goes through part 2 at 560-620 ms". */
export function describeClash(c: ChipClash): string {
  const when = c.from === c.to ? `at ${c.from} ms` : `at ${c.from}-${c.to} ms`;
  return c.b === 'stack'
    ? `part ${c.a + 1} sinks into the stack under the parts ${when}`
    : `part ${c.a + 1} and part ${c.b + 1} go through each other ${when}`;
}

/** Every clip of the project that has chips through each other: what stops an export. */
export function clashProblems(project: ProjectDoc): string[] {
  const out: string[] = [];
  for (const clip of project.animations) {
    const clashes = clipClashes(clip, project.chips);
    if (!clashes.length) continue;
    const more = clashes.length > 2 ? ` (and ${clashes.length - 2} more)` : '';
    out.push(`The animation "${clip.name}": ${clashes.slice(0, 2).map(describeClash).join('; ')}${more} - chips are solid; fix it in the Animations tab.`);
  }
  return out;
}
