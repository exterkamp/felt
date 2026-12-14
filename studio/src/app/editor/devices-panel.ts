import {
  Component, DestroyRef, Directive, ElementRef, computed, effect, inject, input, signal, untracked, viewChild, viewChildren,
} from '@angular/core';
import { exportProblems } from '../../project/export';
import { DEFAULT_DEVICES, DEVICES, type Device, type Preview, checkDevice, makePreview } from '../shared/device-preview';
import { EditorStore } from './editor.store';

/**
 * Points an iframe at a URL we made ourselves (a preview's blob: URL) - set
 * on the element, so nothing has to bypass Angular's URL sanitizing.
 */
@Directive({ selector: 'iframe[appFrameSrc]' })
export class FrameSrc {
  readonly appFrameSrc = input.required<string>();
  readonly element = inject(ElementRef) as ElementRef<HTMLIFrameElement>;
  constructor() {
    effect(() => {
      const url = this.appFrameSrc();
      if (this.element.nativeElement.src !== url) this.element.nativeElement.src = url;
    });
  }
}

/** A device being shown: which, and whether it is turned. */
interface Shown { id: string; turned: boolean; custom?: { width: number; height: number } }
const KEY = 'felt-studio-devices';

function readShown(): Shown[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Shown[] | null;
    if (Array.isArray(saved) && saved.length) return saved;
  } catch { /* none kept */ }
  return DEFAULT_DEVICES.map((id) => ({ id, turned: false }));
}

/**
 * Devices: the game on several screens at once - phones, tablets, laptops,
 * either way up - each the exported player itself, in a frame of that size,
 * playable. Check looks at every one and says what does not fit.
 */
@Component({
  selector: 'app-devices-panel',
  imports: [FrameSrc],
  template: `
    <div class="bar" role="toolbar" aria-label="Devices">
      <button class="ue-btn primary" type="button" [disabled]="!preview()" (click)="check()">
        <span class="material-symbols-outlined" aria-hidden="true">fact_check</span>Check Layouts</button>
      <button class="ue-btn" type="button" (click)="reload()">
        <span class="material-symbols-outlined" aria-hidden="true">refresh</span>Reload</button>
      <label class="auto"><input class="ue-check" type="checkbox" [checked]="auto()" (change)="auto.set($any($event.target).checked)" />Reload as I edit</label>
      <span class="sep"></span>
      <label class="visually-hidden" for="dev-add">Add a device</label>
      <select id="dev-add" class="ue-select add" (change)="add($any($event.target).value); $any($event.target).value = ''">
        <option value="" selected disabled>Add a device…</option>
        @for (d of all; track d.id) { <option [value]="d.id">{{ d.name }} - {{ d.width }}×{{ d.height }}</option> }
        <option value="custom">Custom size…</option>
      </select>
      @if (customOpen()) {
        <span class="custom" role="group" aria-label="Custom size">
          <input class="ue-input" type="number" min="240" max="3840" aria-label="width" [value]="customW()" (input)="customW.set(+$any($event.target).value)" />
          ×
          <input class="ue-input" type="number" min="240" max="3840" aria-label="height" [value]="customH()" (input)="customH.set(+$any($event.target).value)" />
          <button class="ue-btn" type="button" (click)="addCustom()">Add</button>
          <button class="ue-btn flat icon" type="button" aria-label="Cancel" (click)="customOpen.set(false)">
            <span class="material-symbols-outlined" aria-hidden="true">close</span></button>
        </span>
      }
      <span class="spacer"></span>
      <label class="zoom">Scale
        <input type="range" min="0.15" max="1" step="0.05" [value]="scale()" (input)="zoom.set(+$any($event.target).value)" aria-label="Scale" />
        <span>{{ (scale() * 100).toFixed(0) }}%</span>
      </label>
      <button class="ue-btn flat" type="button" (click)="zoom.set(null)" [class.on]="zoom() === null" title="Fit every device in view">Fit</button>
    </div>

    <div class="frames" #frames>
      @if (problems().length) {
        <div class="blocked" role="alert">
          <p>The game cannot be previewed yet - as it could not be exported:</p>
          @for (x of problems(); track x) { <p class="error">{{ x }}</p> }
        </div>
      } @else {
        @for (d of devices(); track d.key) {
          <figure class="device" [class.bad]="results()[d.key]?.length" [class.good]="results()[d.key]?.length === 0">
            <figcaption>
              <span class="name">{{ d.name }}</span>
              <span class="size">{{ d.width }}×{{ d.height }}</span>
              <button class="ue-btn flat icon" type="button" (click)="turn(d.index)" [attr.aria-label]="'Turn the ' + d.name" title="Turn it">
                <span class="material-symbols-outlined" aria-hidden="true">screen_rotation</span></button>
              <button class="ue-btn flat icon" type="button" (click)="remove(d.index)" [attr.aria-label]="'Remove the ' + d.name" title="Remove it">
                <span class="material-symbols-outlined" aria-hidden="true">close</span></button>
            </figcaption>
            <div class="screen" [style.width.px]="d.width * scale()" [style.height.px]="d.height * scale()">
              <iframe class="device-frame" [appFrameSrc]="preview()!.url" [attr.data-device]="d.key" [title]="d.name + ' preview'"
                [width]="d.width" [height]="d.height" [style.transform]="'scale(' + scale() + ')'"></iframe>
            </div>
            @if (results()[d.key]; as found) {
              <ul class="found" [attr.aria-label]="d.name + ': what was found'">
                @for (x of found; track x) { <li>{{ x }}</li> } @empty { <li class="ok">Fits: everything on screen, nothing too small.</li> }
              </ul>
            }
          </figure>
        } @empty {
          <p class="hint">No devices: add one above.</p>
        }
      }
    </div>
  `,
  styles: `
    :host { display: flex; flex-direction: column; height: 100%; min-height: 0; background: #161616; }
    .bar { display: flex; gap: 6px; align-items: center; padding: 3px 6px; background: var(--ue-header); border-block-end: 1px solid var(--ue-line); flex-wrap: wrap; }
    .sep { width: 1px; height: 16px; background: var(--ue-line-2); }
    .spacer { flex: 1; }
    .auto, .zoom { display: inline-flex; align-items: center; gap: 4px; color: var(--ue-text-2); white-space: nowrap; }
    .zoom input { width: 90px; accent-color: var(--ue-accent); }
    .zoom span { width: 3em; color: var(--ue-text-3); font-variant-numeric: tabular-nums; }
    .add { width: auto; }
    .custom { display: inline-flex; align-items: center; gap: 3px; color: var(--ue-text-3); }
    .custom .ue-input { width: 64px; }
    .frames { flex: 1; min-height: 0; overflow: auto; display: flex; flex-wrap: wrap; align-items: flex-start; gap: 14px; padding: 12px; }
    .device { margin: 0; display: grid; gap: 4px; }
    figcaption { display: flex; align-items: center; gap: 6px; font-size: 11.5px; }
    .name { font-weight: 600; color: #e0e0e0; }
    .size { color: var(--ue-text-3); font-variant-numeric: tabular-nums; }
    figcaption .ue-btn { height: 18px; }
    figcaption .ue-btn .material-symbols-outlined { font-size: 14px; }
    .screen { position: relative; overflow: hidden; border-radius: 8px; box-shadow: 0 0 0 2px #000, 0 0 0 4px #3a3a3a, 0 8px 24px rgb(0 0 0 / 0.5); background: #000; }
    .device.good .screen { box-shadow: 0 0 0 2px #000, 0 0 0 4px var(--ue-play), 0 8px 24px rgb(0 0 0 / 0.5); }
    .device.bad .screen { box-shadow: 0 0 0 2px #000, 0 0 0 4px var(--ue-danger), 0 8px 24px rgb(0 0 0 / 0.5); }
    iframe { position: absolute; left: 0; top: 0; border: 0; transform-origin: 0 0; background: #000; }
    .found { margin: 2px 0 0; padding: 0 0 0 16px; max-width: 320px; font-size: 11px; color: #ff8f86; }
    .found .ok { color: var(--ue-play); list-style: none; margin-left: -16px; }
    .blocked { padding: 12px; }
    .error { color: var(--ue-danger); font: 11.5px var(--ue-mono); margin: 2px 0; }
  `,
})
export class DevicesPanel {
  protected readonly store = inject(EditorStore);
  protected readonly all = DEVICES;
  private readonly framesEl = viewChild<ElementRef<HTMLElement>>('frames');
  private readonly frames = viewChildren(FrameSrc);

  protected readonly shown = signal<Shown[]>(readShown());
  protected readonly customOpen = signal(false);
  protected readonly customW = signal(600);
  protected readonly customH = signal(900);
  protected readonly auto = signal(true);
  /** The scale chosen; null to fit every device in view. */
  protected readonly zoom = signal<number | null>(null);
  private readonly room = signal({ width: 800, height: 600 });
  protected readonly preview = signal<Preview | null>(null);
  /** What Check found on each device, by its key; none checked yet, nothing. */
  protected readonly results = signal<Record<string, string[]>>({});

  protected readonly problems = computed(() => {
    const p = this.store.project();
    return p ? exportProblems(p) : [];
  });

  protected readonly devices = computed(() => this.shown().flatMap((s, index) => {
    const base = s.custom ? { id: 'custom', name: 'Custom', ...s.custom } : DEVICES.find((d) => d.id === s.id);
    if (!base) return [];
    const [width, height] = s.turned ? [base.height, base.width] : [base.width, base.height];
    return [{ index, key: `${index}:${base.id}:${width}x${height}`, name: base.name, width, height }];
  }));

  /** One scale for every device, so their sizes compare truly: fit, unless chosen. */
  protected readonly scale = computed(() => {
    const chosen = this.zoom();
    if (chosen !== null) return chosen;
    const list = this.devices();
    if (!list.length) return 0.5;
    const room = this.room();
    const tallest = Math.max(...list.map((d) => d.height));
    const widest = Math.max(...list.map((d) => d.width));
    return Math.max(0.15, Math.min(1, (room.height - 70) / tallest, (room.width - 40) / widest));
  });

  constructor() {
    const destroyRef = inject(DestroyRef);
    // Kept in this browser: which devices, either way up.
    effect(() => {
      try { localStorage.setItem(KEY, JSON.stringify(this.shown())); } catch { /* not kept */ }
    });
    // The room there is, for fitting.
    effect((onCleanup) => {
      const el = this.framesEl()?.nativeElement;
      if (!el) return;
      const watch = new ResizeObserver(() => this.room.set({ width: el.clientWidth, height: el.clientHeight }));
      watch.observe(el);
      onCleanup(() => watch.disconnect());
    });
    // A fresh preview of the project as it is: at once, then - reloading as I edit - shortly after each change.
    let timer: ReturnType<typeof setTimeout> | undefined;
    effect(() => {
      const project = this.store.project();
      const blocked = this.problems().length > 0;
      untracked(() => {
        if (!project || blocked) { this.setPreview(null); return; }
        if (!this.preview()) { this.setPreview(makePreview(project)); return; }
        if (!this.auto()) return;
        clearTimeout(timer);
        timer = setTimeout(() => this.reload(), 700);
      });
    });
    destroyRef.onDestroy(() => { clearTimeout(timer); this.preview()?.revoke(); });
  }

  private setPreview(next: Preview | null): void {
    const old = this.preview();
    this.preview.set(next);
    this.results.set({});
    // The old one's blobs are let go once the frames have moved on.
    if (old) setTimeout(() => old.revoke(), 5000);
  }

  reload(): void {
    const project = this.store.project();
    if (project && !this.problems().length) this.setPreview(makePreview(project));
  }

  /** Looks at every device's page now: what runs off the screen, what is too small. */
  check(): void {
    const layout = this.store.scene()?.hudLayout ?? 'around';
    const out: Record<string, string[]> = {};
    for (const frame of this.frames()) {
      const el = frame.element.nativeElement;
      const key = el.dataset['device'];
      if (!key || !el.contentWindow) continue;
      try {
        out[key] = checkDevice(el.contentWindow, layout);
      } catch (error) {
        out[key] = [`Could not be looked at: ${error instanceof Error ? error.message : String(error)}`];
      }
    }
    this.results.set(out);
    const bad = Object.values(out).filter((x) => x.length).length;
    this.store.log(bad ? 'error' : 'system', `Check Layouts: ${Object.keys(out).length - bad} of ${Object.keys(out).length} devices fit.`);
  }

  protected add(id: string): void {
    if (id === 'custom') { this.customOpen.set(true); return; }
    if (id) this.shown.update((s) => [...s, { id, turned: false }]);
  }

  protected addCustom(): void {
    const clamp = (n: number) => Math.min(3840, Math.max(240, Math.round(n) || 240));
    this.shown.update((s) => [...s, { id: 'custom', turned: false, custom: { width: clamp(this.customW()), height: clamp(this.customH()) } }]);
    this.customOpen.set(false);
  }

  protected turn(index: number): void {
    this.shown.update((s) => s.map((d, i) => (i === index ? { ...d, turned: !d.turned } : d)));
  }

  protected remove(index: number): void {
    this.shown.update((s) => s.filter((_, i) => i !== index));
  }
}
