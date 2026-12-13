import { Component, DestroyRef, type ElementRef, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import {
  type Board, CARD_WIDTH, ChipSet, type Clip, type ClipChannel, type Idler, type Offset, buildDeck, chipViewOf, clipOffset, createPieces,
  createTable, idle, paintFelt, playClip, sampleTrack, seeded, zeroOffset,
} from '@exterkamp/felt';
import {
  CHANNELS, CLIP_PRESETS, CLIP_SUBJECTS, type ClipDoc, type ClipSubject, type ClipTrackDoc, EASES, MAX_CLIP_MS, MAX_PARTS,
  animationProblems, clipFromPreset, freeClipName, newClip, popsAtEnd, sortKeys,
} from '../../project/animations';
import { chipProblems, denomination } from '../../project/chips';
import { clipClashes, describeClash } from '../../project/clashes';
import { newId } from '../../project/project';
import { boardIn } from '../shared/felt-board';
import { EditorStore } from './editor.store';

// The Animation Editor: canned clips, keyed on a timeline and played on the
// real thing.
//
// On the left the project's clips. In the middle the subject a clip is made
// for, drawn by the engine with the project's own chips (or a row of cards),
// posed at the playhead; under it the transport, and the timeline - a row
// for every part's every moving channel, its keys as diamonds over the curve
// they make. On the right the clip, the track and the key picked. Drag the
// ruler to scrub, drag a key to retime it, double-click a row to key it
// where the playhead is. "Play in Game" runs the clip the way a game does
// (playClip, through the animator); "Idle" plays every clip of the subject
// at random, with pauses, as a player waiting at the table would.

interface Row { header: true; part: number; key: string }
interface TrackRow { header: false; index: number; track: ClipTrackDoc; key: string; curve: string; pops: boolean; name: string }

/** Timeline snap, ms; shift drags free. */
const SNAP = 10;

@Component({
  selector: 'app-animation-editor',
  host: { tabindex: '-1', '(keydown)': 'onKey($event)' },
  template: `
    <div class="frame">
      <div class="toolbar">
        <span class="material-symbols-outlined" aria-hidden="true">animation</span>
        <strong>Animations</strong>
        <span class="count">{{ clips().length }} clips</span>
        <span class="spacer"></span>
        <label class="visually-hidden" for="ae-preset">New from a preset</label>
        <select id="ae-preset" class="ue-select preset" (change)="addPreset($any($event.target).value); $any($event.target).value = ''">
          <option value="">New from a preset…</option>
          @for (s of subjects; track s.id) {
            <optgroup [label]="s.name">
              @for (p of presetsFor(s.id); track p.id) { <option [value]="p.id" [title]="p.hint">{{ p.name }}</option> }
            </optgroup>
          }
        </select>
        <button class="ue-btn" type="button" (click)="addEmpty()"><span class="material-symbols-outlined" aria-hidden="true">add</span>Empty Clip</button>
        <button class="ue-btn" type="button" [disabled]="!clip()" (click)="duplicate()"><span class="material-symbols-outlined" aria-hidden="true">content_copy</span>Duplicate</button>
        <button class="ue-btn" type="button" [disabled]="!clip()" (click)="remove()"><span class="material-symbols-outlined" aria-hidden="true">delete</span>Delete</button>
      </div>

      <aside class="library" aria-label="Clips">
        @for (s of subjects; track s.id) {
          @let mine = clipsFor(s.id);
          <div class="group">{{ s.name }}</div>
          @if (!mine.length) { <p class="hint empty">None yet.</p> }
          <div class="rows" role="listbox" [attr.aria-label]="s.name + ' clips'">
            @for (c of mine; track c.id) {
              <button type="button" role="option" class="row" [class.on]="clip()?.id === c.id" [attr.aria-selected]="clip()?.id === c.id" (click)="choose(c.id)">
                <span class="material-symbols-outlined" aria-hidden="true">{{ s.id === 'chips' ? 'toll' : 'style' }}</span>
                <span class="name">{{ c.name }}</span>
                @if (clashCount().get(c.id); as n) {
                  <span class="material-symbols-outlined bad" [title]="n + ' clash' + (n === 1 ? '' : 'es') + ': chips through each other'">report</span>
                }
                <span class="hint">{{ (c.duration / 1000).toFixed(2) }}s · {{ c.parts }}</span>
              </button>
            }
          </div>
        }
      </aside>

      <section class="middle" aria-label="The clip">
        <div class="stage-wrap">
          <div class="stage" #stage></div>
          @if (clashNow(); as now) {
            <div class="clash-now" role="status"><span class="material-symbols-outlined" aria-hidden="true">report</span>{{ now }}</div>
          }
        </div>
        <div class="transport" role="toolbar" aria-label="Transport">
          <button class="ue-icon" type="button" aria-label="To the start" title="To the start (Home)" (click)="seek(0)">
            <span class="material-symbols-outlined" aria-hidden="true">skip_previous</span></button>
          <button class="ue-icon play" type="button" [attr.aria-label]="playing() ? 'Pause' : 'Play'" title="Play / pause (Space)" [disabled]="!clip()" (click)="toggle()">
            <span class="material-symbols-outlined" aria-hidden="true">{{ playing() ? 'pause' : 'play_arrow' }}</span></button>
          <label class="check" title="Play it round and round"><input type="checkbox" [checked]="loop()" (change)="loop.set($any($event.target).checked)" />Loop</label>
          <span class="time">{{ time().toFixed(0) }} / {{ clip()?.duration ?? 0 }} ms</span>
          <label class="check">Speed
            <select class="ue-select" (change)="speed.set(+$any($event.target).value)">
              @for (s of speeds; track s) { <option [value]="s" [selected]="s === speed()">{{ s }}×</option> }
            </select>
          </label>
          <label class="check" title="The other way across: x, spin and turn the other way, as the other hand would"><input type="checkbox" [checked]="mirror()" (change)="mirror.set($any($event.target).checked)" />Mirror</label>
          <span class="spacer"></span>
          <button class="ue-btn" type="button" [disabled]="!clip()" (click)="playInGame()" title="Played as a game plays it: playClip, through the animator">
            <span class="material-symbols-outlined" aria-hidden="true">sports_esports</span>Play in Game</button>
          <button class="ue-btn" type="button" [class.on]="idling()" (click)="toggleIdle()" [title]="'Every ' + subjectName() + ' clip at random, with pauses: a player waiting at the table'">
            <span class="material-symbols-outlined" aria-hidden="true">hourglass_top</span>{{ idling() ? 'Stop Idle' : 'Idle' }}</button>
        </div>

        <div class="timeline" aria-label="Timeline">
          @if (clip(); as c) {
            <div class="line head">
              <div class="names">Track</div>
              <div class="lane ruler" #ruler (pointerdown)="scrubStart($event)" title="Drag to scrub">
                @for (t of ticks(); track t.at) {
                  <span class="tick" [class.major]="t.label" [style.left.%]="(t.at / c.duration) * 100">@if (t.label) { <i>{{ t.label }}</i> }</span>
                }
                @for (x of clashes(); track $index) {
                  <span class="clash" [style.left.%]="(x.from / c.duration) * 100" [style.width.%]="((x.to - x.from) / c.duration) * 100" [title]="describe(x)"></span>
                }
                <span class="playhead" [style.left.%]="(time() / c.duration) * 100"></span>
              </div>
            </div>
            <div class="body">
              @for (r of rows(); track r.key) {
                @if (r.header) {
                  <div class="line part" [class.clashing]="clashParts().has(r.part)">
                    <div class="names">Part {{ r.part + 1 }} <span class="hint">{{ partName(r.part) }}</span></div>
                    <div class="lane">
                      @for (x of clashes(); track $index) {
                        @if (x.a === r.part || x.b === r.part) {
                          <span class="clash" [style.left.%]="(x.from / c.duration) * 100" [style.width.%]="((x.to - x.from) / c.duration) * 100" [title]="describe(x)"></span>
                        }
                      }
                      <span class="playhead" [style.left.%]="(time() / c.duration) * 100"></span>
                    </div>
                  </div>
                } @else {
                  <div class="line track" [class.on]="selTrack() === r.index">
                    <button type="button" class="names" (click)="pickTrack(r.index)">
                      {{ r.name }}
                      @if (r.pops) { <span class="material-symbols-outlined warn" title="It does not end at rest: it pops back when the clip ends">warning</span> }
                    </button>
                    <div class="lane" (pointerdown)="pickTrack(r.index)" (dblclick)="keyAtPointer($event, r.index)" title="Double-click to key it here">
                      <svg class="curve" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true"><polyline [attr.points]="r.curve" /></svg>
                      @for (k of r.track.keys; track $index) {
                        <button type="button" class="key" [class.on]="selTrack() === r.index && selKey() === $index" [class.step]="k.ease === 'Step'"
                          [style.left.%]="(k.at / c.duration) * 100" [attr.aria-label]="r.name + ' key at ' + k.at + ' ms: ' + k.value"
                          (pointerdown)="keyDown($event, r.index, $index)"></button>
                      }
                      <span class="playhead" [style.left.%]="(time() / c.duration) * 100"></span>
                    </div>
                  </div>
                }
              } @empty {
                <p class="hint empty">Nothing moves yet. Add a track on the right, then key it.</p>
              }
            </div>
          } @else {
            <p class="hint empty">Pick a clip on the left, or make one from a preset.</p>
          }
        </div>
      </section>

      <aside class="inspector" aria-label="Details">
        @if (clip(); as c) {
          <details class="cat" open>
            <summary>Clip</summary>
            <div class="props">
              <label for="ae-name">Name</label>
              <input id="ae-name" class="ue-input" type="text" spellcheck="false" [value]="c.name" (change)="setClip('name', $any($event.target).value.trim())" />
              <label for="ae-subject">For</label>
              <select id="ae-subject" class="ue-select" (change)="setClip('subject', $any($event.target).value)">
                @for (s of subjects; track s.id) { <option [value]="s.id" [selected]="s.id === c.subject">{{ s.name }}</option> }
              </select>
              <label for="ae-duration">Length</label>
              <div class="val">
                <input id="ae-duration" class="ue-input" type="number" min="50" [max]="maxMs" step="10" [value]="c.duration" (change)="setDuration(+$any($event.target).value)" />
                <span class="readout">ms</span>
              </div>
              <label for="ae-parts">Parts</label>
              <div class="val">
                <input id="ae-parts" class="ue-input" type="number" min="1" [max]="maxParts" step="1" [value]="c.parts" (change)="setParts(+$any($event.target).value)" />
                <span class="readout">{{ subjectPart() }}s</span>
              </div>
            </div>
            <p class="hint tip">Part 1 is {{ partName(0) }}; the parts are the {{ subjectParts() }}.</p>
          </details>

          <details class="cat" open>
            <summary>Add Track</summary>
            <div class="props">
              <label for="ae-tpart">Part</label>
              <select id="ae-tpart" class="ue-select" (change)="newPart.set(+$any($event.target).value)">
                @for (p of partList(); track p) { <option [value]="p" [selected]="p === newPart()">Part {{ p + 1 }}</option> }
              </select>
              <label for="ae-tchan">Channel</label>
              <select id="ae-tchan" class="ue-select" (change)="newChannel.set($any($event.target).value)">
                @for (ch of channels; track ch.id) { <option [value]="ch.id" [selected]="ch.id === newChannel()" [disabled]="hasTrack(newPart(), ch.id)">{{ ch.name }} - {{ ch.hint }}</option> }
              </select>
            </div>
            <div class="actions">
              <button class="ue-btn" type="button" [disabled]="hasTrack(newPart(), newChannel())" (click)="addTrack()">
                <span class="material-symbols-outlined" aria-hidden="true">add</span>Track</button>
            </div>
          </details>

          @if (track(); as t) {
            <details class="cat" open>
              <summary>Track: Part {{ t.part + 1 }} {{ channelOf(t.channel).name }}</summary>
              <p class="hint tip">{{ channelOf(t.channel).hint }}{{ channelOf(t.channel).unit ? ', ' + channelOf(t.channel).unit : '' }}. {{ t.keys.length }} keys.</p>
              <div class="actions">
                <button class="ue-btn" type="button" (click)="keyHere()" title="A key at the playhead, at the value there">
                  <span class="material-symbols-outlined" aria-hidden="true">add_diamond</span>Key at {{ time().toFixed(0) }} ms</button>
                <button class="ue-btn" type="button" (click)="removeTrack()"><span class="material-symbols-outlined" aria-hidden="true">delete</span>Track</button>
              </div>
            </details>
          }

          @if (key(); as k) {
            @let ch = channelOf(track()!.channel);
            <details class="cat" open>
              <summary>Key</summary>
              <div class="props">
                <label for="ae-kat">At</label>
                <div class="val">
                  <input id="ae-kat" class="ue-input" type="number" min="0" [max]="c.duration" step="10" [value]="k.at" (change)="setKeyAt(+$any($event.target).value)" />
                  <span class="readout">ms</span>
                </div>
                <label for="ae-kval">{{ ch.name }}</label>
                <div class="val">
                  <input id="ae-kval" type="range" [min]="ch.min" [max]="ch.max" [step]="ch.step" [value]="k.value"
                    (input)="setKey('value', +$any($event.target).value, false)" (change)="setKey('value', +$any($event.target).value)" />
                  <input class="ue-input num" type="number" [step]="ch.step" [value]="k.value" [attr.aria-label]="ch.name + ' value'"
                    (change)="setKey('value', +$any($event.target).value)" />
                </div>
                <label for="ae-kease">Ease In</label>
                <select id="ae-kease" class="ue-select" (change)="setKey('ease', $any($event.target).value)">
                  @for (e of eases; track e) { <option [value]="e" [selected]="e === k.ease">{{ e }}</option> }
                </select>
              </div>
              <p class="hint tip">How the value gets here from the key before it.</p>
              <div class="actions">
                <button class="ue-btn" type="button" (click)="removeKey()"><span class="material-symbols-outlined" aria-hidden="true">delete</span>Key</button>
              </div>
            </details>
          }

          @if (warnings().length) {
            <ul class="problems">@for (p of warnings(); track p) { <li>{{ p }}</li> }</ul>
          }
        }
      </aside>
    </div>
  `,
  styleUrl: './panels.scss',
  styles: `
    :host { display: block; height: 100%; min-height: 0; background: var(--ue-bg, #1a1a1a); outline: none; }
    .frame { display: grid; grid-template-columns: 170px minmax(0, 1fr) 250px; grid-template-rows: auto minmax(0, 1fr); height: 100%; min-height: 0; }
    .toolbar { grid-column: 1 / -1; display: flex; align-items: center; gap: 6px; padding: 4px 8px; border-block-end: 1px solid var(--ue-line); background: var(--ue-header); }
    .toolbar .material-symbols-outlined { font-size: 18px; color: var(--ue-text-2); }
    .count { color: var(--ue-text-3); font-size: 11px; }
    .spacer { flex: 1; }
    .preset { width: auto; }
    .library, .inspector { overflow-y: auto; min-height: 0; background: var(--ue-panel); }
    .library { border-inline-end: 1px solid var(--ue-line); padding-block-end: 8px; }
    .inspector { border-inline-start: 1px solid var(--ue-line); }
    .group { padding: 8px 8px 2px; font: 600 10px var(--ue-mono); letter-spacing: 0.08em; text-transform: uppercase; color: var(--ue-text-3); }
    .rows { display: flex; flex-direction: column; padding: 2px 4px; gap: 1px; }
    .row {
      display: flex; align-items: center; gap: 6px; padding: 3px 6px; border: 0; border-radius: 3px; background: transparent; color: inherit;
      font: inherit; text-align: start; cursor: pointer;
      .material-symbols-outlined { font-size: 15px; color: var(--ue-text-3); }
      .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; font: 12px var(--ue-mono); }
      .hint { white-space: nowrap; }
      &:hover { background: rgb(255 255 255 / 0.06); }
      &.on { background: var(--ue-select, #1f4e8c); }
      &:focus-visible { outline: 1px solid var(--ue-accent); }
    }
    .empty { margin: 4px 10px; }
    .middle { display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(120px, 1fr) auto minmax(150px, 42%); min-height: 0; min-width: 0; }
    .stage-wrap { position: relative; min-height: 0; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); }
    .stage { min-height: 0; display: grid; place-items: center; padding: 6px; overflow: hidden; }
    .clash-now { position: absolute; inset-block-start: 10px; inset-inline-start: 50%; translate: -50% 0; display: flex; align-items: center; gap: 4px;
      padding: 3px 10px; border-radius: 3px; background: #7a1d16; color: #ffd9d3; font-size: 11px; pointer-events: none;
      .material-symbols-outlined { font-size: 15px; } }
    .clash { position: absolute; top: 0; bottom: 0; min-width: 3px; background: rgb(255 82 64 / 0.38); border-inline: 1px solid rgb(255 110 90 / 0.8); pointer-events: auto; }
    .part.clashing .names { color: #ff9a8a; }
    .bad { font-size: 15px; color: #ff7a66 !important; }
    .transport { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 3px 8px; border-block: 1px solid var(--ue-line); background: var(--ue-header); font-size: 11px; }
    .ue-icon { display: grid; place-items: center; width: 26px; height: 24px; padding: 0; border: 1px solid transparent; border-radius: 3px; background: none; color: var(--ue-text-2); cursor: pointer;
      &:hover { background: rgb(255 255 255 / 0.08); } &:disabled { opacity: 0.4; cursor: default; }
      .material-symbols-outlined { font-size: 20px; } }
    .play { color: var(--ue-accent); }
    .check { display: flex; align-items: center; gap: 4px; color: var(--ue-text-2); }
    .check select { width: auto; }
    .time { font: 11px var(--ue-mono); color: var(--ue-text); min-width: 110px; }
    .ue-btn.on { background: var(--ue-select, #1f4e8c); }
    .timeline { overflow: auto; min-height: 0; background: var(--ue-panel); font-size: 11px; }
    .line { display: grid; grid-template-columns: 120px minmax(0, 1fr); min-height: 26px; border-block-end: 1px solid rgb(255 255 255 / 0.04); }
    .names { display: flex; align-items: center; gap: 4px; padding: 0 8px; border: 0; border-inline-end: 1px solid var(--ue-line); background: none; color: inherit; font: inherit; text-align: start; }
    button.names { cursor: pointer; padding-inline-start: 20px; &:hover { background: rgb(255 255 255 / 0.05); } }
    .head { position: sticky; top: 0; z-index: 2; background: var(--ue-header); min-height: 24px; }
    .part { background: rgb(255 255 255 / 0.035); font-weight: 600; .hint { font-weight: 400; } }
    .track.on { background: color-mix(in oklab, var(--ue-select, #1f4e8c) 35%, transparent); }
    .warn { font-size: 14px; color: #f2b84b; }
    .lane { position: relative; margin-inline: 8px; }
    .ruler { cursor: ew-resize; touch-action: none; }
    .tick { position: absolute; bottom: 0; width: 1px; height: 5px; background: var(--ue-text-3);
      &.major { height: 10px; } i { position: absolute; bottom: 10px; left: 3px; font: normal 10px var(--ue-mono); color: var(--ue-text-2); white-space: nowrap; } }
    .playhead { position: absolute; top: 0; bottom: 0; width: 1px; background: #ff6a3d; pointer-events: none; z-index: 1; }
    .curve { position: absolute; inset: 3px 0; width: 100%; height: calc(100% - 6px); pointer-events: none;
      polyline { fill: none; stroke: rgb(110 170 255 / 0.7); stroke-width: 1.5; vector-effect: non-scaling-stroke; } }
    .key { position: absolute; top: 50%; width: 10px; height: 10px; padding: 0; margin: -5px 0 0 -5px; transform: rotate(45deg);
      border: 1px solid #111; background: #d9d9d9; cursor: ew-resize; touch-action: none; z-index: 2;
      &.step { border-radius: 0; background: #9fb4c8; }
      &.on { background: #ffb340; outline: 1px solid #fff; }
      &:focus-visible { outline: 2px solid var(--ue-accent); } }
    .val { display: flex; align-items: center; gap: 6px; }
    .val input[type=range] { flex: 1; min-width: 0; }
    .num { width: 64px; flex: none; }
    .readout { font: 11px var(--ue-mono); color: var(--ue-text-2); min-width: 30px; }
    .actions { display: flex; flex-wrap: wrap; gap: 4px; padding: 4px 8px 8px; }
    .tip { margin: 2px 8px 6px; }
    .problems { margin: 6px; padding: 4px 8px 6px 22px; background: #3a1d1b; color: #ffb4a9; }
    @media (prefers-reduced-motion: reduce) { .row { transition: none; } }
  `,
})
export class AnimationEditor {
  readonly store = inject(EditorStore);
  private readonly destroyRef = inject(DestroyRef);
  private readonly stage = viewChild<ElementRef<HTMLElement>>('stage');
  private readonly ruler = viewChild<ElementRef<HTMLElement>>('ruler');

  readonly subjects = CLIP_SUBJECTS;
  readonly channels = CHANNELS;
  readonly eases = EASES;
  readonly speeds = [0.25, 0.5, 1, 2];
  readonly maxMs = MAX_CLIP_MS;
  readonly maxParts = MAX_PARTS;

  readonly clips = computed(() => this.store.project()?.animations ?? []);
  readonly chosenId = signal<string | null>(null);
  readonly clip = computed(() => {
    const all = this.clips();
    return all.find((c) => c.id === this.chosenId()) ?? all[0] ?? null;
  });
  /** The playhead, ms. */
  readonly time = signal(0);
  readonly playing = signal(false);
  readonly loop = signal(true);
  readonly speed = signal(1);
  readonly mirror = signal(false);
  readonly idling = signal(false);
  readonly selTrack = signal<number | null>(null);
  readonly selKey = signal<number | null>(null);
  readonly newPart = signal(0);
  readonly newChannel = signal<ClipChannel>('z');

  readonly track = computed(() => { const c = this.clip(), i = this.selTrack(); return c && i !== null ? c.tracks[i] ?? null : null; });
  readonly key = computed(() => { const t = this.track(), i = this.selKey(); return t && i !== null ? t.keys[i] ?? null : null; });
  readonly subject = computed<ClipSubject>(() => this.clip()?.subject ?? 'chips');
  readonly subjectName = computed(() => CLIP_SUBJECTS.find((s) => s.id === this.subject())!.name.toLowerCase());
  readonly subjectPart = computed(() => CLIP_SUBJECTS.find((s) => s.id === this.subject())!.part);
  readonly subjectParts = computed(() => CLIP_SUBJECTS.find((s) => s.id === this.subject())!.parts);
  readonly partList = computed(() => Array.from({ length: this.clip()?.parts ?? 1 }, (_, i) => i));

  /** Part headers, each followed by its tracks, in channel order. */
  readonly rows = computed<(Row | TrackRow)[]>(() => {
    const c = this.clip();
    if (!c) return [];
    const out: (Row | TrackRow)[] = [];
    const order = CHANNELS.map((ch) => ch.id as string);
    for (let part = 0; part < c.parts; part++) {
      const mine = c.tracks.map((track, index) => ({ track, index })).filter((x) => x.track.part === part)
        .sort((a, b) => order.indexOf(a.track.channel) - order.indexOf(b.track.channel));
      if (!mine.length) continue;
      out.push({ header: true, part, key: `p${part}` });
      for (const { track, index } of mine) {
        out.push({ header: false, index, track, key: `t${part}:${track.channel}`, curve: curveOf(track, c.duration), pops: popsAtEnd(track), name: this.channelOf(track.channel).name });
      }
    }
    return out;
  });

  readonly ticks = computed(() => {
    const d = this.clip()?.duration ?? 1000;
    const minor = d > 6000 ? 500 : d > 2500 ? 250 : 100;
    const major = minor * (d > 6000 ? 2 : 5) > d ? minor * 2 : minor * (d > 6000 ? 2 : 5);
    const out: { at: number; label: string }[] = [];
    for (let at = 0; at <= d + 1e-6; at += minor) out.push({ at, label: at % major === 0 ? `${+(at / 1000).toFixed(2)}s` : '' });
    return out;
  });

  /** Where this clip has chips through each other - chips are solid; such a clip stops an export. */
  readonly clashes = computed(() => {
    const c = this.clip(), chips = this.store.project()?.chips;
    return c && chips ? clipClashes(c, chips) : [];
  });
  readonly clashParts = computed(() => new Set(this.clashes().flatMap((x) => (x.b === 'stack' ? [x.a] : [x.a, x.b]))));
  /** How many clashes each clip has, for the list. */
  readonly clashCount = computed(() => {
    const chips = this.store.project()?.chips;
    return new Map(chips ? this.clips().map((c) => [c.id, clipClashes(c, chips).length] as const).filter(([, n]) => n > 0) : []);
  });
  /** The clash at the playhead, in words, for the stage. */
  readonly clashNow = computed(() => {
    const t = this.time();
    const hit = this.clashes().filter((x) => t >= x.from - 10 && t <= x.to + 10);
    return hit.length ? `Clipping: ${hit.map((x) => (x.b === 'stack' ? `part ${x.a + 1} into the stack` : `parts ${x.a + 1} and ${x.b + 1}`)).join(', ')}` : '';
  });

  readonly warnings = computed(() => {
    const c = this.clip();
    if (!c) return [];
    const out = animationProblems(this.clips()).filter((p) => p.includes(`"${c.name}"`));
    const pairs = new Map<string, { a: number; b: number | 'stack'; n: number; from: number; to: number }>();
    for (const x of this.clashes()) {
      const key = `${x.a}:${x.b}`;
      const at = pairs.get(key);
      if (at) { at.n++; at.to = x.to; } else pairs.set(key, { ...x, n: 1 });
    }
    for (const x of pairs.values()) {
      const who = x.b === 'stack' ? `Part ${x.a + 1} sinks into the stack under the parts` : `Parts ${x.a + 1} and ${x.b + 1} go through each other`;
      out.push(`${who} ${x.n === 1 ? 'once' : `${x.n} times`}, ${x.from}-${x.to} ms.`);
    }
    if (pairs.size) out.push('Chips are solid: this clip cannot be exported until no chip goes through another. The red on the timeline is where.');
    for (const t of c.tracks) if (popsAtEnd(t)) out.push(`Part ${t.part + 1}'s ${this.channelOf(t.channel).name} does not end at rest: it pops back when the clip ends.`);
    return out;
  });

  private board?: Board;
  /** What the clip's parts are on the stage: part 0 first. */
  private targets: { addOffset(o: Offset): void; offsetChanged(): void }[] = [];
  /** The pose the editor puts on each target, at the playhead. */
  private readonly offsets = new Map<object, Offset>();
  /** A clip being played the way a game plays it: the editor keeps its hands off. */
  private live = false;
  private idler?: Idler;
  /** The clip the selection and playhead belong to. */
  private shownId: string | null = null;
  private readonly random = seeded(5);

  /** What rebuilds the stage: what the clip is for, how many parts it needs, and the chips themselves. */
  private readonly design = computed(() => {
    const ch = this.store.project()?.chips;
    return JSON.stringify([this.subject(), this.subject() === 'cards' ? Math.max(5, this.clip()?.parts ?? 1) : 0,
      ch ? [ch.denominations, ch.diameter, ch.thickness] : null]);
  });

  constructor() {
    afterNextRender(() => this.rebuild());
    effect(() => {
      this.design();
      untracked(() => { if (this.board) this.rebuild(); });
    });
    effect(() => {
      const view = this.store.project()?.chips.view;
      if (view !== undefined && this.board) { chipViewOf(this.board).elevation = view; this.board.touch(); }
    });
    // The pose at the playhead, whenever the clip or the playhead moves.
    effect(() => {
      const c = this.clip(), t = this.time(), m = this.mirror();
      untracked(() => this.pose(c, t, m));
    });
    // A different clip: nothing picked in it yet, and back to its start.
    // (Picking one resets at once, in choose(); this catches a clip gone by undo or delete.)
    effect(() => {
      const id = this.clip()?.id ?? null;
      untracked(() => { if (id !== this.shownId) this.reset(id); });
    });
    this.destroyRef.onDestroy(() => this.idler?.stop());
  }

  // --- the stage -----------------------------------------------------------------------

  private rebuild(): void {
    const host = this.stage()?.nativeElement;
    const project = untracked(() => this.store.project());
    if (!host || !project) return;
    this.stopIdle();
    this.playing.set(false);
    this.board?.destroy();
    host.replaceChildren();
    this.offsets.clear();
    const subject = untracked(() => this.subject());
    const box = host.getBoundingClientRect();
    const chips = project.chips;
    const W = subject === 'chips' ? Math.max(260, chips.diameter * 8) : 460;
    const H = Math.round(Math.min(W * 1.2, Math.max(W * 0.45, W * ((box.height - 12) / Math.max(1, box.width - 12)))));
    const board = boardIn(host, { width: W, height: H, backgroundColor: '#13463a' }, this.destroyRef);
    this.board = board;
    if (subject === 'chips') {
      if (chipProblems(chips).length) return;
      chipViewOf(board).elevation = chips.view;
      const set = new ChipSet(chips.denominations.map(denomination));
      const pieces = createPieces(board, { set, diameter: chips.diameter, thickness: chips.thickness });
      const values = [...chips.denominations].map((d) => d.value).sort((a, b) => a - b);
      const stackOf = (n: number) => Array.from({ length: n }, (_, i) => values[Math.min(values.length - 1, Math.floor((i / n) * Math.min(3, values.length)))]);
      paintFelt(board, { shape: 'ellipse', width: chips.diameter * 2.6, stroke: 1.5 }, { x: W / 2, y: H * 0.66, color: 'rgba(207, 234, 208, 0.25)' });
      const stack = pieces.stack({ id: 'subject', x: W / 2, y: H * 0.66, messy: 0.25, chips: stackOf(MAX_PARTS + 2) });
      pieces.stack({ id: 'beside', x: W / 2 - chips.diameter * 2.6, y: H * 0.66 + chips.diameter * 0.3, messy: 0.4, chips: stackOf(6) });
      this.targets = [...stack.chips].reverse();
    } else {
      const table = createTable(board);
      const n = Math.max(5, untracked(() => this.clip()?.parts ?? 1));
      const step = Math.min(CARD_WIDTH + 12, (W - CARD_WIDTH - 40) / Math.max(1, n - 1));
      const row = table.pile({ id: 'row', x: (W - step * (n - 1)) / 2, y: H / 2, fan: 'right', step, faceUp: true });
      this.targets = row.put(buildDeck().filter((_, i) => i % 7 === 0).slice(0, n));
    }
    for (const t of this.targets) { const o = zeroOffset(); t.addOffset(o); this.offsets.set(t, o); }
    this.pose(untracked(() => this.clip()), untracked(() => this.time()), untracked(() => this.mirror()));
    (window as unknown as { __animEditor?: unknown }).__animEditor = { board, targets: this.targets, editor: this };
  }

  /** Every target posed as the clip has it at `ms`; the ones it does not move, at rest. */
  private pose(clip: ClipDoc | null, ms: number, mirror: boolean): void {
    if (this.live) return;
    this.targets.forEach((t, part) => {
      const o = this.offsets.get(t);
      if (!o) return;
      if (clip && part < clip.parts) clipOffset(clip as Clip, part, Math.min(ms, clip.duration), o, mirror);
      else Object.assign(o, zeroOffset());
      t.offsetChanged();
    });
  }

  private rest(): void {
    for (const t of this.targets) { const o = this.offsets.get(t); if (o) { Object.assign(o, zeroOffset()); t.offsetChanged(); } }
  }

  // --- transport -----------------------------------------------------------------------

  toggle(): void {
    if (this.playing()) { this.playing.set(false); return; }
    const c = this.clip();
    if (!c || !this.board) return;
    this.stopIdle();
    if (this.time() >= c.duration) this.time.set(0);
    this.playing.set(true);
    this.board.tweens.tick((ms) => {
      if (!this.playing()) return false;
      const clip = this.clip();
      if (!clip) { this.playing.set(false); return false; }
      let t = this.time() + ms * this.speed();
      if (t >= clip.duration) {
        if (this.loop()) t %= clip.duration;
        else { this.time.set(clip.duration); this.playing.set(false); return false; }
      }
      this.time.set(t);
      return true;
    });
  }

  seek(ms: number): void {
    const c = this.clip();
    this.time.set(Math.max(0, Math.min(c?.duration ?? 0, ms)));
  }

  /** The clip as a game plays it: playClip, through the animator, on the stage's things. */
  playInGame(): void {
    const c = this.clip();
    if (!c || !this.board) return;
    this.playing.set(false);
    this.stopIdle();
    this.live = true;
    this.rest();
    void playClip(this.board, this.targets, c, { speed: this.speed(), mirror: this.mirror() }).then(() => {
      this.live = false;
      this.pose(this.clip(), this.time(), this.mirror());
    });
  }

  toggleIdle(): void {
    if (this.idling()) { this.stopIdle(); return; }
    const board = this.board;
    const clips = this.clips().filter((c) => c.subject === this.subject());
    if (!board || !clips.length) return;
    this.playing.set(false);
    this.live = true;
    this.rest();
    this.idling.set(true);
    this.idler = idle(board, { clips, targets: () => this.targets, random: this.random, gap: [500, 1600] });
  }

  private stopIdle(): void {
    if (!this.idler) return;
    this.idler.stop();
    this.idler = undefined;
    this.idling.set(false);
    this.live = false;
    this.pose(untracked(() => this.clip()), untracked(() => this.time()), untracked(() => this.mirror()));
  }

  onKey(e: KeyboardEvent): void {
    const el = e.target as HTMLElement;
    if (el.closest('input, select, textarea')) return;
    if (e.key === ' ') { e.preventDefault(); this.toggle(); }
    else if (e.key === 'Home') { e.preventDefault(); this.seek(0); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && this.key()) { e.preventDefault(); this.removeKey(); }
  }

  // --- the timeline --------------------------------------------------------------------

  private msAt(e: PointerEvent | MouseEvent, lane: HTMLElement, free = false): number {
    const c = this.clip()!;
    const r = lane.getBoundingClientRect();
    const raw = ((e.clientX - r.left) / Math.max(1, r.width)) * c.duration;
    const ms = free ? Math.round(raw) : Math.round(raw / SNAP) * SNAP;
    return Math.max(0, Math.min(c.duration, ms));
  }

  scrubStart(e: PointerEvent): void {
    const lane = this.ruler()?.nativeElement;
    if (!lane || !this.clip()) return;
    this.playing.set(false);
    lane.setPointerCapture(e.pointerId);
    this.seek(this.msAt(e, lane, e.shiftKey));
    const move = (m: PointerEvent) => this.seek(this.msAt(m, lane, m.shiftKey));
    const up = () => { lane.removeEventListener('pointermove', move); lane.removeEventListener('pointerup', up); lane.removeEventListener('pointercancel', up); };
    lane.addEventListener('pointermove', move);
    lane.addEventListener('pointerup', up);
    lane.addEventListener('pointercancel', up);
  }

  /** A key picked, and dragged along its row to retime it - never past its neighbours. */
  keyDown(e: PointerEvent, track: number, index: number): void {
    e.stopPropagation();
    const button = e.currentTarget as HTMLElement;
    const lane = button.parentElement!;
    this.playing.set(false);
    this.selTrack.set(track);
    this.selKey.set(index);
    const k = this.clip()?.tracks[track]?.keys[index];
    if (k) this.time.set(k.at);
    button.setPointerCapture(e.pointerId);
    let moved = false;
    const move = (m: PointerEvent) => {
      const keys = this.clip()?.tracks[track]?.keys;
      if (!keys) return;
      const lo = index > 0 ? keys[index - 1].at : 0;
      const hi = index < keys.length - 1 ? keys[index + 1].at : this.clip()!.duration;
      const at = Math.max(lo, Math.min(hi, this.msAt(m, lane, m.shiftKey)));
      if (at === keys[index].at) return;
      moved = true;
      this.editClip((c) => { c.tracks[track].keys[index].at = at; }, false);
      this.time.set(at);
    };
    const up = () => {
      button.removeEventListener('pointermove', move); button.removeEventListener('pointerup', up); button.removeEventListener('pointercancel', up);
      if (moved) this.editClip(() => undefined);
    };
    button.addEventListener('pointermove', move);
    button.addEventListener('pointerup', up);
    button.addEventListener('pointercancel', up);
  }

  pickTrack(index: number): void {
    if (this.selTrack() !== index) this.selKey.set(null);
    this.selTrack.set(index);
    const t = this.clip()?.tracks[index];
    if (t) this.newPart.set(t.part);
  }

  keyAtPointer(e: MouseEvent, track: number): void {
    const lane = e.currentTarget as HTMLElement;
    this.time.set(this.msAt(e, lane, e.shiftKey));
    this.selTrack.set(track);
    this.keyHere();
  }

  /** A key on the picked track at the playhead, at the value the track has there (or the key there, picked). */
  keyHere(): void {
    const c = this.clip(), i = this.selTrack();
    if (!c || i === null) return;
    const t = c.tracks[i];
    const at = Math.round(this.time());
    const there = t.keys.findIndex((k) => Math.abs(k.at - at) < 1);
    if (there >= 0) { this.selKey.set(there); return; }
    const value = Math.round(sampleTrack(t, at) * 100) / 100;
    this.editClip((d) => { d.tracks[i].keys.push({ at, value, ease: 'Sine.easeInOut' }); sortKeys(d.tracks[i]); });
    this.selKey.set(this.clip()!.tracks[i].keys.findIndex((k) => k.at === at));
  }

  // --- edits ---------------------------------------------------------------------------

  private editClip(change: (c: ClipDoc) => void, commit = true): void {
    const id = this.clip()?.id;
    if (!id) return;
    this.store.editAnimations((clips) => { const c = clips.find((x) => x.id === id); if (c) change(c); }, commit);
  }

  choose(id: string | null): void {
    this.playing.set(false);
    this.chosenId.set(id);
    this.reset(this.clip()?.id ?? null);
  }

  /** The clip shown is a different one: nothing picked in it yet, and back to its start. */
  private reset(id: string | null): void {
    this.shownId = id;
    this.selTrack.set(null);
    this.selKey.set(null);
    this.time.set(0);
    this.newPart.set(0);
  }

  presetsFor(subject: ClipSubject) { return CLIP_PRESETS.filter((p) => p.subject === subject); }
  clipsFor(subject: ClipSubject) { return this.clips().filter((c) => c.subject === subject); }

  addPreset(id: string): void {
    const preset = CLIP_PRESETS.find((p) => p.id === id);
    const chips = this.store.project()?.chips;
    if (!preset || !chips) return;
    const made = clipFromPreset(preset, newId('an'), { diameter: chips.diameter, thickness: chips.diameter * chips.thickness });
    made.name = freeClipName(this.clips(), made.name);
    this.store.editAnimations((clips) => { clips.push(made); });
    this.choose(made.id);
  }

  addEmpty(): void {
    const made = newClip(newId('an'), freeClipName(this.clips(), 'clip'), this.subject());
    this.store.editAnimations((clips) => { clips.push(made); });
    this.choose(made.id);
  }

  duplicate(): void {
    const c = this.clip();
    if (!c) return;
    const made: ClipDoc = { ...structuredClone(c), id: newId('an'), name: freeClipName(this.clips(), c.name) };
    this.store.editAnimations((clips) => { clips.splice(clips.findIndex((x) => x.id === c.id) + 1, 0, made); });
    this.choose(made.id);
  }

  remove(): void {
    const c = this.clip();
    if (!c) return;
    const at = this.clips().findIndex((x) => x.id === c.id);
    this.store.editAnimations((clips) => { clips.splice(at, 1); });
    this.choose(this.clips()[Math.max(0, at - 1)]?.id ?? null);
    this.store.log('system', `Deleted the animation "${c.name}".`);
  }

  setClip(key: 'name' | 'subject', value: string): void {
    this.editClip((c) => { if (key === 'name') c.name = value || c.name; else c.subject = value as ClipSubject; });
  }

  /** A new length: keys past it come back to it. */
  setDuration(ms: number): void {
    const d = Math.round(Math.max(50, Math.min(MAX_CLIP_MS, ms || 1000)));
    this.editClip((c) => {
      c.duration = d;
      for (const t of c.tracks) for (const k of t.keys) k.at = Math.min(k.at, d);
    });
    this.time.update((t) => Math.min(t, d));
  }

  /** Fewer parts: the tracks of the parts gone go too. */
  setParts(n: number): void {
    const parts = Math.round(Math.max(1, Math.min(MAX_PARTS, n || 1)));
    this.selTrack.set(null);
    this.selKey.set(null);
    this.editClip((c) => { c.parts = parts; c.tracks = c.tracks.filter((t) => t.part < parts); });
    this.newPart.update((p) => Math.min(p, parts - 1));
  }

  hasTrack(part: number, channel: ClipChannel): boolean {
    return !!this.clip()?.tracks.some((t) => t.part === part && t.channel === channel);
  }

  /** A track on a part and channel, keyed at rest at the start and at the end. */
  addTrack(): void {
    const c = this.clip();
    const part = this.newPart(), channel = this.newChannel();
    if (!c || this.hasTrack(part, channel)) return;
    const rest = channel === 'scale' ? 1 : 0;
    this.editClip((d) => { d.tracks.push({ part, channel, keys: [{ at: 0, value: rest, ease: 'Sine.easeInOut' }, { at: d.duration, value: rest, ease: 'Sine.easeInOut' }] }); });
    this.selTrack.set(this.clip()!.tracks.length - 1);
    this.selKey.set(null);
    const next = CHANNELS.find((ch) => !this.hasTrack(part, ch.id));
    if (next) this.newChannel.set(next.id);
  }

  removeTrack(): void {
    const i = this.selTrack();
    if (i === null) return;
    this.editClip((c) => { c.tracks.splice(i, 1); });
    this.selTrack.set(null);
    this.selKey.set(null);
  }

  setKey(key: 'value' | 'ease', value: number | string, commit = true): void {
    const t = this.selTrack(), k = this.selKey();
    if (t === null || k === null) return;
    this.editClip((c) => {
      const at = c.tracks[t]?.keys[k];
      if (!at) return;
      if (key === 'value') at.value = Number.isFinite(value as number) ? value as number : at.value;
      else at.ease = value as string;
    }, commit);
  }

  /** A key retimed by number: it keeps its place among its neighbours, as a drag does. */
  setKeyAt(ms: number): void {
    const c = this.clip(), t = this.selTrack(), k = this.selKey();
    if (!c || t === null || k === null) return;
    const keys = c.tracks[t].keys;
    const lo = k > 0 ? keys[k - 1].at : 0;
    const hi = k < keys.length - 1 ? keys[k + 1].at : c.duration;
    const at = Math.round(Math.max(lo, Math.min(hi, ms || 0)));
    this.editClip((d) => { d.tracks[t].keys[k].at = at; });
    this.time.set(at);
  }

  removeKey(): void {
    const t = this.selTrack(), k = this.selKey();
    if (t === null || k === null) return;
    this.editClip((c) => { c.tracks[t]?.keys.splice(k, 1); });
    this.selKey.set(null);
  }

  describe(x: Parameters<typeof describeClash>[0]): string { return describeClash(x); }

  channelOf(id: ClipChannel) { return CHANNELS.find((c) => c.id === id)!; }

  partName(part: number): string {
    if (this.subject() === 'cards') return part === 0 ? 'the first card' : `card ${part + 1} from the left`;
    return part === 0 ? 'the top chip' : part === 1 ? 'the chip under it' : `chip ${part + 1} from the top`;
  }
}

/** A track's curve across the lane, scaled to its own range: 1000 by 100, high values up. */
function curveOf(track: ClipTrackDoc, duration: number): string {
  const n = 120;
  const values = Array.from({ length: n + 1 }, (_, i) => sampleTrack(track, (i / n) * duration));
  const rest = track.channel === 'scale' ? 1 : 0;
  const lo = Math.min(rest, ...values), hi = Math.max(rest, ...values);
  const span = hi - lo || 1;
  return values.map((v, i) => `${((i / n) * 1000).toFixed(1)},${(92 - ((v - lo) / span) * 84).toFixed(1)}`).join(' ');
}
