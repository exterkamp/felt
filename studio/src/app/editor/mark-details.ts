import { Component, computed, inject, signal } from '@angular/core';
import { FELT_INK_SWATCHES, type LabelDoc, MARK_FONTS, type MarkFont, nameProblem } from '../../project/project';
import { EditorStore } from './editor.store';
import { ObjectScript } from './object-script';
import { naturalSize, readAsDataUrl } from './outliner-panel';

type MarkNumber = 'x' | 'y' | 'angle' | 'size' | 'spacing' | 'arc' | 'width' | 'height' | 'radius' | 'stroke' | 'opacity';

/**
 * Details for a label: words, a shape or a picture on the felt. Where it
 * is and how it is turned; its words and lettering, its outline, or its
 * picture; its paint; where it sits in the stack; and its name and script.
 */
@Component({
  selector: 'app-mark-details',
  imports: [ObjectScript],
  template: `
    @if (store.label(); as l) {
      <div class="head">
        <span class="material-symbols-outlined" aria-hidden="true">{{ icon[l.kind] }}</span>
        @if (l.kind === 'text') {
          <label for="m-text1" class="visually-hidden">Words</label>
          <input id="m-text1" class="ue-input" [value]="l.text" (input)="set(l, { text: value($event) })" (change)="store.commit()" autocomplete="off" />
        } @else {
          <span class="title">{{ l.name || (l.kind === 'shape' ? l.shape : 'image') }}</span>
        }
        <span class="type">{{ kindTitle[l.kind] }}</span>
      </div>

      <details class="cat" open>
        <summary>Transform</summary>
        <div class="props">
          <span class="lbl" id="m-loc">Location</span>
          <div class="val vec" role="group" aria-labelledby="m-loc">
            <span class="axis" data-axis="X"><input class="ue-input" type="number" aria-label="x" [value]="l.x" (input)="num(l, 'x', $event)" (change)="store.commit()" /></span>
            <span class="axis" data-axis="Y"><input class="ue-input" type="number" aria-label="y" [value]="l.y" (input)="num(l, 'y', $event)" (change)="store.commit()" /></span>
          </div>
          <label for="m-angle">Rotation (°)</label>
          <div class="val"><input id="m-angle" class="ue-input" type="number" step="5" [value]="l.angle" (input)="num(l, 'angle', $event)" (change)="store.commit()" /></div>
          @if (l.kind !== 'text') {
            <span class="lbl" id="m-size">{{ l.kind === 'shape' && l.shape === 'line' ? 'Length' : 'Size' }}</span>
            <div class="val vec" role="group" aria-labelledby="m-size">
              <span class="axis" data-axis="W"><input class="ue-input" type="number" min="1" aria-label="width" [value]="l.width" (input)="num(l, 'width', $event, 1)" (change)="store.commit()" /></span>
              @if (!(l.kind === 'shape' && l.shape === 'line')) {
                <span class="axis" data-axis="H"><input class="ue-input" type="number" min="1" aria-label="height" [value]="l.height" (input)="num(l, 'height', $event, 1)" (change)="store.commit()" /></span>
              }
            </div>
          }
          <span class="lbl">Arrange</span>
          <div class="val btns">
            <button class="ue-btn" type="button" (click)="store.centreSelected('x')" title="Centre across the table">
              <span class="material-symbols-outlined" aria-hidden="true">align_horizontal_center</span></button>
            <button class="ue-btn" type="button" (click)="store.centreSelected('y')" title="Centre down the table">
              <span class="material-symbols-outlined" aria-hidden="true">align_vertical_center</span></button>
            <span class="sep"></span>
            <button class="ue-btn" type="button" [disabled]="layerIndex() === 0" (click)="store.layer(l.id, 'back')" title="Send to the back (under every other label)">
              <span class="material-symbols-outlined" aria-hidden="true">flip_to_back</span></button>
            <button class="ue-btn" type="button" [disabled]="layerIndex() === 0" (click)="store.layer(l.id, 'backward')" title="Send backward">
              <span class="material-symbols-outlined" aria-hidden="true">arrow_downward</span></button>
            <button class="ue-btn" type="button" [disabled]="layerIndex() === layerCount() - 1" (click)="store.layer(l.id, 'forward')" title="Bring forward">
              <span class="material-symbols-outlined" aria-hidden="true">arrow_upward</span></button>
            <button class="ue-btn" type="button" [disabled]="layerIndex() === layerCount() - 1" (click)="store.layer(l.id, 'front')" title="Bring to the front (over every other label; still under the cards)">
              <span class="material-symbols-outlined" aria-hidden="true">flip_to_front</span></button>
          </div>
        </div>
      </details>

      @switch (l.kind) {
        @case ('text') {
          <details class="cat" open>
            <summary>Text</summary>
            <div class="props">
              <div class="wide">
                <label for="m-text" class="visually-hidden">Words</label>
                <textarea id="m-text" class="code words" rows="2" [value]="l.text" (input)="set(l, { text: value($event) })" (change)="store.commit()"
                  placeholder="Words (a new line for each line)"></textarea>
              </div>
              <label for="m-font">Font</label>
              <div class="val">
                <select id="m-font" class="ue-select" (change)="set(l, { font: $any(value($event)) }, true)">
                  @for (f of fonts; track f[0]) { <option [value]="f[0]" [selected]="f[0] === l.font">{{ f[1].title }}</option> }
                </select>
              </div>
              <label for="m-tsize">Size</label>
              <div class="val">
                <input id="m-tsize" class="ue-input" type="number" min="4" max="200" [value]="l.size" (input)="num(l, 'size', $event, 4, 200)" (change)="store.commit()" />
                <label class="inline"><input class="ue-check" type="checkbox" [checked]="l.bold" (change)="set(l, { bold: checked($event) }, true)" />Bold</label>
              </div>
              <label for="m-spacing">Letter Spacing</label>
              <div class="val"><input id="m-spacing" class="ue-input" type="number" step="0.05" [value]="l.spacing" (input)="num(l, 'spacing', $event, -0.5, 2)" (change)="store.commit()" /></div>
              <label for="m-arc" title="Bends the words round a circle of this radius: + over its top, - round its bottom; 0 straight">Curve</label>
              <div class="val">
                <input id="m-arc" class="ue-input" type="number" step="20" [value]="l.arc" (input)="num(l, 'arc', $event)" (change)="store.commit()" />
                <span class="hint nowrap">{{ l.arc > 0 ? 'over the top' : l.arc < 0 ? 'round the bottom' : 'straight' }}</span>
              </div>
            </div>
          </details>
        }
        @case ('shape') {
          <details class="cat" open>
            <summary>Shape</summary>
            <div class="props">
              <label for="m-shape">Shape</label>
              <div class="val">
                <select id="m-shape" class="ue-select" (change)="set(l, { shape: $any(value($event)) }, true)">
                  <option value="rect" [selected]="l.shape === 'rect'">Box</option>
                  <option value="ellipse" [selected]="l.shape === 'ellipse'">Ellipse</option>
                  <option value="line" [selected]="l.shape === 'line'">Line</option>
                </select>
              </div>
              @if (l.shape === 'rect') {
                <label for="m-radius">Corners</label>
                <div class="val"><input id="m-radius" class="ue-input" type="number" min="0" [value]="l.radius" (input)="num(l, 'radius', $event, 0)" (change)="store.commit()" /></div>
              }
              <label for="m-stroke">Outline</label>
              <div class="val">
                <input id="m-stroke" class="ue-input" type="number" min="0" step="0.5" [value]="l.stroke" (input)="num(l, 'stroke', $event, 0)" (change)="store.commit()" />
                <span class="hint nowrap">{{ l.stroke ? 'wide' : 'filled' }}</span>
              </div>
              <label for="m-dash">Dashed</label>
              <div class="val"><input id="m-dash" class="ue-check" type="checkbox" [checked]="l.dashed" [disabled]="!l.stroke" (change)="set(l, { dashed: checked($event) }, true)" /></div>
            </div>
          </details>
        }
        @case ('image') {
          <details class="cat" open>
            <summary>Image</summary>
            <div class="props">
              <div class="wide pic">
                @if (l.src) { <img [src]="l.src" alt="" width="64" height="64" /> }
                <div class="pic-side">
                  <button class="ue-btn" type="button" (click)="file.click()">
                    <span class="material-symbols-outlined" aria-hidden="true">upload</span>{{ l.src ? 'Replace…' : 'Choose…' }}</button>
                  <button class="ue-btn" type="button" [disabled]="!l.src" (click)="naturalShape(l)">Its own shape</button>
                  <span class="hint">{{ kb(l.src) }} in the project. SVG keeps it small and sharp.</span>
                </div>
                <input #file type="file" accept="image/svg+xml,image/png,image/jpeg,image/webp" hidden (change)="replace(l, $event)" />
              </div>
            </div>
          </details>
        }
      }

      <details class="cat" open>
        <summary>Appearance</summary>
        <div class="props">
          @if (l.kind !== 'image') {
            <label for="m-paint">Paint</label>
            <div class="val">
              <input id="m-paint" class="ue-color" type="color" [value]="hex(l.color)" (input)="set(l, { color: value($event) })" (change)="store.commit()" />
            </div>
            <span class="lbl">Felt Inks</span>
            <div class="val swatches" role="group" aria-label="Felt inks">
              @for (ink of inks; track ink[0]) {
                <button type="button" class="swatch" [style.background]="ink[1]" [class.on]="hex(l.color) === ink[1]" [title]="ink[0]" [attr.aria-label]="ink[0]"
                  (click)="set(l, { color: ink[1] }, true)"></button>
              }
            </div>
          }
          <label for="m-opacity">Opacity</label>
          <div class="val">
            <input id="m-opacity" type="range" min="0" max="1" step="0.05" [value]="l.opacity" (input)="num(l, 'opacity', $event, 0, 1)" (change)="store.commit()" />
            <span class="hint nowrap">{{ (l.opacity * 100).toFixed(0) }}%</span>
          </div>
        </div>
      </details>

      <details class="cat" open>
        <summary>Name</summary>
        <div class="props">
          <label for="m-name">Name</label>
          <div class="val"><input id="m-name" class="ue-input" [value]="l.name" placeholder="none: it never changes" (input)="rename(l, $event)" (change)="store.commit(); problem.set(null)"
            autocomplete="off" autocapitalize="off" spellcheck="false" /></div>
          @if (problem(); as p) { <p class="wide error" role="alert">{{ p }}</p> }
          <p class="wide hint" style="margin:0">
            @if (l.name) { The script changes it: <code>{{ l.name }}.text</code>, <code>.color</code>, <code>.visible</code>. }
            @else { Give it a name for the script to change it - a score, a counter, whose turn it is. }
          </p>
        </div>
      </details>

      <app-object-script [ref]="{ kind: 'label', id: l.id }" [script]="l.script" />

      <div class="row-actions">
        <button class="ue-btn" type="button" (click)="store.duplicateSelected()"><span class="material-symbols-outlined" aria-hidden="true">content_copy</span>Duplicate</button>
        <button class="ue-btn danger" type="button" (click)="store.removeSelected()"><span class="material-symbols-outlined" aria-hidden="true">delete</span>Delete</button>
      </div>
    }
  `,
  styleUrl: './panels.scss',
  styles: `
    .head { display: flex; align-items: center; gap: 6px; padding: 6px; border-block-end: 1px solid var(--ue-line); background: var(--ue-header); }
    .head .material-symbols-outlined { color: var(--ue-text-2); }
    .head .ue-input, .title { font-weight: 600; }
    .title { flex: 1; }
    .type { color: var(--ue-text-3); white-space: nowrap; }
    .btns { flex-wrap: wrap; gap: 2px; }
    .btns .ue-btn { padding: 0 3px; }
    .sep { width: 6px; }
    .inline { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; color: var(--ue-text-2); }
    .nowrap { white-space: nowrap; padding: 0; }
    textarea.words { resize: vertical; min-height: 40px; font-family: inherit; }
    .swatches { gap: 3px; flex-wrap: wrap; }
    .swatch { width: 18px; height: 18px; border-radius: 3px; border: 1px solid #000; cursor: pointer; padding: 0; }
    .swatch.on { outline: 2px solid var(--ue-accent); outline-offset: 1px; }
    .swatch:focus-visible { outline: 2px solid #fff; }
    .pic { display: flex; gap: 8px; align-items: flex-start; }
    .pic img { width: 64px; height: 64px; object-fit: contain; background: repeating-conic-gradient(#333 0 25%, #2a2a2a 0 50%) 0 0 / 12px 12px; border: 1px solid var(--ue-line-2); }
    .pic-side { display: grid; gap: 4px; justify-items: start; }
    input[type='range'] { flex: 1; min-width: 0; accent-color: var(--ue-accent); }
  `,
})
export class MarkDetails {
  protected readonly store = inject(EditorStore);
  protected readonly problem = signal<string | null>(null);
  protected readonly icon = { text: 'title', shape: 'category', image: 'image' } as const;
  protected readonly kindTitle = { text: 'Text', shape: 'Shape', image: 'Image' } as const;
  protected readonly fonts = Object.entries(MARK_FONTS) as [MarkFont, { title: string }][];
  protected readonly inks = Object.entries(FELT_INK_SWATCHES);
  protected readonly layerCount = computed(() => this.store.scene()?.labels.length ?? 0);
  protected readonly layerIndex = computed(() => this.store.scene()?.labels.findIndex((l) => l.id === this.store.label()?.id) ?? -1);

  protected value(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  protected set(l: LabelDoc, patch: Partial<LabelDoc>, commit = false): void {
    this.store.updateLabel(l.id, patch, commit);
  }

  protected num(l: LabelDoc, key: MarkNumber, event: Event, min = -Infinity, max = Infinity): void {
    const raw = this.value(event);
    const n = Number(raw);
    if (raw === '' || !Number.isFinite(n)) return;
    this.store.updateLabel(l.id, { [key]: Math.min(max, Math.max(min, n)) });
  }

  protected rename(l: LabelDoc, event: Event): void {
    const name = this.value(event).trim();
    const scene = this.store.scene();
    const problem = name && scene ? nameProblem(name, scene, l, 'A label', this.store.project()?.pages) ?? null : null;
    this.problem.set(problem);
    if (!problem) this.store.updateLabel(l.id, { name });
  }

  protected async replace(l: LabelDoc, event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > 1024 * 1024) { this.store.log('error', `"${file.name}" is over 1 MB: keep pictures small (an SVG is best).`); return; }
    const src = await readAsDataUrl(file);
    const size = await naturalSize(src);
    const scale = Math.min(1, 200 / Math.max(size.width, size.height, 1));
    this.store.updateLabel(l.id, { src, width: Math.round(size.width * scale), height: Math.round(size.height * scale) }, true);
  }

  /** The picture's own proportions, at its present width. */
  protected async naturalShape(l: LabelDoc): Promise<void> {
    const size = await naturalSize(l.src);
    this.store.updateLabel(l.id, { height: Math.round(l.width * size.height / Math.max(1, size.width)) }, true);
  }

  protected kb(src: string): string {
    return `${Math.max(1, Math.round(src.length * 0.75 / 1024))} KB`;
  }

  protected hex(color: string): string {
    if (/^#[0-9a-f]{6}$/i.test(color)) return color.toLowerCase();
    if (/^#[0-9a-f]{3}$/i.test(color)) return `#${[...color.slice(1)].map((c) => c + c).join('')}`.toLowerCase();
    return '#7fae86';
  }
}
