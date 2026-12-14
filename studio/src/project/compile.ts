import { layoutProblems } from './layouts.js';
import { OBJECT_HOOKS, type ObjectKind } from './hooks.js';
import { type PageDoc, type SceneDoc, objectKey, sceneNames, sceneObjects, templateParts } from './project.js';

// Turns a scene's scripts into functions.
//
// A scene has one script (helpers, state, hooks) and, on each zone, two rule
// snippets. They are compiled together into one function, so a zone's rule
// can call a helper the scene script declares:
//
//   function (__api, __things) {
//     "use strict";
//     const { say, move, ... } = __api;     // the script API
//     const { stock, column, ... } = __things; // every zone, named label, button and seat
//     <scene script>
//     const __objects = {
//       'zone:discard': (function (self) { <discard's script>; return { onTap, ... }; })(__selves['zone:discard']),
//       ...
//     };
//     return { hooks: { setup, onTap, ... }, rules: { column: { accepts() {...} } }, objects: __objects };
//   }
//
// An object's script is a function of its own inside the scene's: it sees
// the scene script's helpers and `state`, its own `self`, and its hooks do
// not collide with the scene's or another object's. Each part is first
// checked on its own, so a syntax error is reported against the part it is
// in, with its own line number.

/** The names the script API hands every script. Kept in step with runtime/api.ts. */
export const API_NAMES = [
  'game', 'table', 'board', 'zones', 'state', 'shuffle', 'rank', 'isRed', 'isBlack', 'colorOf', 'sameColor',
  'move', 'flip', 'say', 'log', 'wait', 'random', 'firstAccepting', 'canMove', 'follows', 'inSequence',
  'seats', 'whoseTurn', 'nextTurn', 'turns', 'win', 'SUITS', 'RANKS', 'spawn', 'destroy', 'decks', 'deckOf',
  'showPage', 'hidePage', 'goto', 'pages', 'float', 'banner', 'glow', 'burst', 'options', 'setOption', 'record', 'stats', 'allTime', 'lose',
  'chips', 'animate', 'fidget', 'allTimeLoaded', 'points', 'layout',
] as const;

export const HOOK_NAMES = ['setup', 'onTap', 'onMove', 'isWon', 'onWin', 'onTurn', 'onTurnEnd', 'onRound', 'onPhase', 'onPress', 'onOption', 'onEvent', 'onLose', 'onChips', 'onLayout'] as const;
export type HookName = (typeof HOOK_NAMES)[number];

/**
 * Where in the scene a problem is: the scene's script, one rule of one zone,
 * or one object's own script (`object` is its key, `name` what to call it).
 */
export interface ScriptPlace {
  part: 'script' | 'accepts' | 'canTake' | 'object' | 'step';
  zone?: string;
  object?: string;
  name?: string;
}

export interface ScriptProblem extends ScriptPlace {
  message: string;
  /** 1-based, within the part, when known. */
  line?: number;
}

export type RuleFn = (...args: unknown[]) => unknown;

export interface CompiledScene {
  /**
   * Runs the scripts against an API, the scene's named things and each
   * object's `self` (by key); returns the hooks and rules they define. An
   * object whose script throws as it starts is reported to `fail` and left
   * out; the rest go on.
   */
  run(api: Record<string, unknown>, things: Record<string, unknown>, selves?: Record<string, unknown>,
    fail?: (key: string, error: unknown) => void): {
    hooks: Partial<Record<HookName, RuleFn>>;
    rules: Record<string, { accepts?: RuleFn; canTake?: RuleFn }>;
    /** Each scripted object's hooks, by its key. */
    objects: Record<string, Partial<Record<string, RuleFn>>>;
    /** Each screen widget's templates, as functions: `widget:<id>:text`, `widget:<id>:value`. */
    binds: Record<string, () => string>;
    /** Each tutorial step's script, by the step's id: run as the step begins, awaited. */
    steps: Record<string, RuleFn>;
  };
}

export type CompileResult = { ok: true; scene: CompiledScene } | { ok: false; problems: ScriptProblem[] };

const RULE_PARAMS: Record<'accepts' | 'canTake', string> = {
  accepts: 'cards, zone, from, index, top',
  canTake: 'cards, zone, index, top',
};

/**
 * A rule as a function body. A rule may be one expression
 * (`cards.length === 1`) or statements with a `return`; an expression is
 * tried first.
 */
export function ruleBody(source: string): string {
  const trimmed = source.trim().replace(/;+\s*$/, '');
  if (!trimmed) return '';
  try {
    // eslint-disable-next-line no-new-func
    new Function(`return (${trimmed}\n);`);
    return `return (${trimmed}\n);`;
  } catch {
    return source;
  }
}

/** The line a SyntaxError points at, when the browser says (Firefox does; Chrome does not). */
function lineOf(error: unknown, offset: number): number | undefined {
  const e = error as { lineNumber?: number };
  return typeof e.lineNumber === 'number' ? Math.max(1, e.lineNumber - offset) : undefined;
}

/**
 * Finds the line of a syntax error the slow way, for browsers that will not
 * say (Chrome, node): the shortest prefix of lines that fails with the same
 * message as the whole, whatever is put after it. A prefix cut short fails
 * too, but differently - with an unexpected end, or at the closing brace
 * the function wrapper adds - and what follows it changes that; a real
 * error inside the prefix is not moved by anything after it.
 */
function findSyntaxLine(source: string, message: string, compile: (src: string) => void): number | undefined {
  const fails = (src: string) => {
    try {
      compile(src);
      return undefined;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  };
  const lines = source.split('\n');
  for (let n = 1; n <= lines.length; n++) {
    const prefix = lines.slice(0, n).join('\n');
    if (['', '\n)', '\n]'].every((after) => fails(prefix + after) === message)) return n;
  }
  // No line is wrong whatever follows it: the end is - a bracket never closed, an expression unfinished.
  return lines.length;
}

// eslint-disable-next-line @typescript-eslint/no-empty-function
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor as FunctionConstructor;

function check(source: string, params: string, place: ScriptPlace, async = false): ScriptProblem | undefined {
  const make = async ? AsyncFunction : Function;
  const compile = (src: string) => { new make(params, `"use strict";\n${src}\n`); };
  try {
    compile(source);
    return undefined;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ...place, message, line: lineOf(error, 2) ?? findSyntaxLine(source, message, compile) };
  }
}

/**
 * Compiles a scene - and the project's pages, which are shown over any
 * scene: their scripts and templates see the scene's names, as its own do.
 */
export function compileScene(scene: SceneDoc, pages: readonly PageDoc[] = []): CompileResult {
  const made = compileSceneSource(scene, pages);
  if (!made.ok) return made;
  return { ok: true, scene: fromCompiled(new Function('__api', '__things', '__selves', '__fail', made.source) as SceneFunction) };
}

/** A scene's compiled function: what compileSceneSource's source is the body of. */
export type SceneFunction = (api: unknown, things: unknown, selves: unknown, fail: unknown) => ReturnType<CompiledScene['run']>;

/** A compiled scene from its function - made here, or written into an exported game as real code. */
export function fromCompiled(fn: SceneFunction): CompiledScene {
  return { run: (api, things, selves = {}, fail = (_key, error) => { throw error; }) => fn(api, things, selves, fail) };
}

/**
 * A scene and the project's pages, compiled to the source of one function
 * `(__api, __things, __selves, __fail)` - checked, so a source returned is
 * one that compiles. The studio makes a function of it; an export writes it
 * into the game as code, so a game never needs eval to run.
 */
export function compileSceneSource(scene: SceneDoc, pages: readonly PageDoc[] = []): { ok: true; source: string } | { ok: false; problems: ScriptProblem[] } {
  const names = [...new Set(sceneNames(scene, pages).map((n) => n.name))];
  const problems: ScriptProblem[] = [];
  const preamble = `const { ${API_NAMES.join(', ')} } = __api;\n`
    + (names.length ? `const { ${names.join(', ')} } = __things;\n` : '');
  const scriptProblem = check(scene.script, '__api, __things', { part: 'script' });
  if (scriptProblem) problems.push(scriptProblem);
  for (const message of layoutProblems(scene)) problems.push({ part: 'script', message });

  const rules: string[] = [];
  for (const zone of scene.zones) {
    const parts: string[] = [];
    for (const part of ['accepts', 'canTake'] as const) {
      const body = ruleBody(zone[part]);
      if (!body) continue;
      const problem = check(body, RULE_PARAMS[part], { part, zone: zone.id });
      if (problem) {
        // An expression wrapped as `return (...)` is one line longer than the source by nothing; a body is as written.
        problems.push(problem);
        continue;
      }
      parts.push(`${part}: function (${RULE_PARAMS[part]}) {\n${body}\n}`);
    }
    if (parts.length) rules.push(`${JSON.stringify(zone.id)}: { ${parts.join(', ')} }`);
  }

  // Each object's own script, in a function of its own.
  const objects: string[] = [];
  const scripted = [
    ...sceneObjects(scene),
    ...pages.map((p) => ({ kind: 'page' as const, id: p.id, name: p.name, script: p.script })),
    ...pages.flatMap((p) => p.widgets.map((w) => ({ kind: 'widget' as const, id: w.id, name: `${p.name}.${w.name}`, script: w.script }))),
  ];
  for (const o of scripted) {
    if (!o.script.trim()) continue;
    const key = objectKey(o);
    const problem = check(o.script, 'self', { part: 'object', object: key, name: o.name });
    if (problem) { problems.push(problem); continue; }
    const hookNames = OBJECT_HOOKS[o.kind as ObjectKind].map((h) => h.name);
    // Its own hooks only: a hook the scene's script defines is in scope here too, and is the scene's, not the object's.
    const returns = hookNames.map((h) => `${h}: typeof ${h} === 'function' && ${h} !== __outer.${h} ? ${h} : undefined`).join(', ');
    const k = JSON.stringify(key);
    objects.push(`try { __objects[${k}] = (function (self) {\n"use strict";\n${o.script}\n;return { ${returns} };\n})(__selves[${k}]); }`
      + ` catch (__error) { __fail(${k}, __error); }`);
  }
  // Screen widgets' templates: `Moves {state.moves}` becomes a function giving the words.
  const binds: string[] = [];
  const widgets = [
    ...scene.hud.map((w) => ({ w, name: w.name })),
    ...pages.flatMap((p) => p.widgets.map((w) => ({ w, name: `${p.name}.${w.name}` }))),
  ];
  for (const { w, name } of widgets) {
    for (const field of ['text', 'value'] as const) {
      if (field === 'value' && w.kind !== 'stat') continue;
      const parts = templateParts(w[field]);
      if (!parts.some((p) => p.expr)) continue;
      const key = `widget:${w.id}`;
      let bad = false;
      for (const p of parts) {
        if (!p.expr) continue;
        try {
          new Function(`"use strict"; return (${p.expr}\n);`);
        } catch (error) {
          bad = true;
          problems.push({
            part: 'object', object: key, name,
            message: `its ${field === 'value' ? 'value' : w.kind === 'stat' ? 'caption' : 'words'}, {${p.expr}}: ${error instanceof Error ? error.message : String(error)}`,
          });
        }
      }
      if (bad) continue;
      const body = parts.map((p) => (p.expr ? `__show(${p.expr}\n)` : JSON.stringify(p.text))).join(' + ');
      binds.push(`__binds[${JSON.stringify(`${key}:${field}`)}] = () => ${body};`);
    }
  }
  // Each tutorial step's script: an async function in the scene's scope, awaited as its step begins.
  const steps: string[] = [];
  for (const t of scene.tutorials ?? []) {
    t.steps.forEach((step, i) => {
      if (!step.script.trim()) return;
      const name = `${t.name} · step ${i + 1}`;
      const problem = check(step.script, '', { part: 'step', object: step.id, name }, true);
      if (problem) { problems.push(problem); return; }
      steps.push(`__steps[${JSON.stringify(step.id)}] = async function () {\n${step.script}\n};`);
    });
  }
  if (problems.length) return { ok: false, problems };

  const hooks = HOOK_NAMES.map((h) => `${h}: typeof ${h} === 'function' ? ${h} : undefined`).join(', ');
  const show = 'const __show = (v) => (v === undefined || v === null ? \'\' : typeof v === \'number\' ? String(Math.round(v * 100) / 100) : String(v));';
  // Every object hook name as the scene's script has it (a function it defines, or nothing): see `returns` above.
  const outer = [...new Set(Object.values(OBJECT_HOOKS).flatMap((list) => list.map((h) => h.name)))]
    .map((h) => `${h}: typeof ${h} === 'function' ? ${h} : undefined`).join(', ');
  const source = `"use strict";\n${preamble}${scene.script}\n;const __outer = { ${outer} };\nconst __objects = {};\n${objects.join('\n')}\n`
    + `const __binds = {};\n${show}\n${binds.join('\n')}\n`
    + `const __steps = {};\n${steps.join('\n')}\n`
    + `return { hooks: { ${hooks} }, rules: { ${rules.join(',\n')} }, objects: __objects, binds: __binds, steps: __steps };`;
  try {
    // Checked whole: each part compiled alone, so what fails now is a clash between them.
    new Function('__api', '__things', '__selves', '__fail', source);
  } catch (error) {
    // Each part compiled alone, so this is a clash between them: a script
    // declaring a name the API or a zone already has.
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, problems: [{ part: 'script', message: clashHint(message) }] };
  }
  return { ok: true, source };
}

function clashHint(message: string): string {
  const name = /Identifier '([^']+)' has already been declared/.exec(message)?.[1]
    ?? /redeclaration of (?:const|let|var) (\S+)/.exec(message)?.[1];
  if (!name) return message;
  return `"${name}" is already a ${(API_NAMES as readonly string[]).includes(name) ? 'script API name' : 'name in the scene'}; the script cannot declare it again.`;
}

/** "column · accepts, line 3: ...", "discard · script, line 2: ..." */
export function describeProblem(p: ScriptProblem): string {
  const where = p.part === 'script' ? 'Scene script' : p.part === 'object' ? `${p.name} · script` : p.part === 'step' ? `${p.name} · script` : `${p.zone} · ${p.part}`;
  return `${where}${p.line ? `, line ${p.line}` : ''}: ${p.message}`;
}
