import { Component, type ElementRef, computed, inject, linkedSignal, signal, viewChild } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltip } from '@angular/material/tooltip';
import { Router } from '@angular/router';
import { EXAMPLES } from '../../project/examples';
import { BOARD_PRESETS, type ProjectDoc } from '../../project/project';
import { type ProjectSummary, type Thumb, thumbOf } from '../../project/store';
import { dialogs } from '../shared/dialogs';
import { ProjectsStore } from '../shared/projects.store';
import { ThumbView } from '../shared/thumb';

// The main menu, after Unreal's Project Browser: categories on the left, a
// dense grid of tiles in the middle, the chosen tile's details on the
// right, and a new project's name and table along the bottom.

type Category = 'recent' | 'examples';
interface Tile {
  key: string;
  kind: 'project' | 'example';
  id: string;
  name: string;
  thumb: Thumb;
  meta: string;
  blurb: string;
  updated?: number;
  make?: () => ProjectDoc;
}

@Component({
  selector: 'app-menu-page',
  imports: [ThumbView, MatTooltip],
  templateUrl: './menu-page.html',
  styleUrl: './menu-page.scss',
})
export class MenuPage {
  protected readonly store = inject(ProjectsStore);
  private readonly router = inject(Router);
  private readonly snack = inject(MatSnackBar);
  private readonly ask = dialogs();
  private readonly fileInput = viewChild.required<ElementRef<HTMLInputElement>>('file');
  protected readonly presets = Object.entries(BOARD_PRESETS).map(([key, p]) => ({ key, title: p.title }));

  protected readonly category = signal<Category>('recent');
  protected readonly filter = signal('');
  protected readonly newName = signal('MyCardGame');
  protected readonly newPreset = signal('portrait');

  private readonly examples: Tile[] = EXAMPLES.map((ex) => {
    const project = ex.make();
    return {
      key: `example:${ex.id}`, kind: 'example', id: ex.id, name: ex.name, thumb: thumbOf(project), blurb: ex.blurb,
      meta: `${project.scenes.length} scene · ${project.scenes[0].zones.length} zones`, make: ex.make,
    };
  });
  private readonly projects = computed<Tile[]>(() => this.store.projects().map((p: ProjectSummary) => ({
    key: `project:${p.id}`, kind: 'project', id: p.id, name: p.name, thumb: p.thumb, updated: p.updated,
    meta: `${p.scenes} scene${p.scenes === 1 ? '' : 's'} · ${p.zones} zone${p.zones === 1 ? '' : 's'}`,
    blurb: `Edited ${this.ago(p.updated)}.`,
  })));
  protected readonly counts = computed(() => ({ recent: this.projects().length, examples: this.examples.length }));
  protected readonly tiles = computed(() => {
    const all = this.category() === 'recent' ? this.projects() : this.examples;
    const q = this.filter().trim().toLowerCase();
    return q ? all.filter((t) => t.name.toLowerCase().includes(q)) : all;
  });
  /** The chosen tile: the first one, until another is clicked. */
  protected readonly chosenKey = linkedSignal<Tile[], string | null>({
    source: this.tiles,
    computation: (tiles, previous) => (previous && tiles.some((t) => t.key === previous.value) ? previous.value : tiles[0]?.key ?? null),
  });
  protected readonly chosen = computed(() => this.tiles().find((t) => t.key === this.chosenKey()) ?? null);

  constructor() {
    void this.store.refresh().then(() => {
      // Nothing of one's own yet: start on the examples.
      if (!this.store.projects().length) this.category.set('examples');
    });
  }

  protected async open(tile: Tile): Promise<void> {
    if (tile.kind === 'project') { void this.router.navigate(['/edit', tile.id]); return; }
    const id = await this.store.fromExample(tile.make!);
    void this.router.navigate(['/edit', id]);
  }

  protected play(tile: Tile): void {
    void this.router.navigate(['/play', tile.id]);
  }

  protected async create(): Promise<void> {
    const name = this.newName().trim() || 'Untitled';
    const id = await this.store.create(name, BOARD_PRESETS[this.newPreset()] ?? BOARD_PRESETS['portrait']);
    void this.router.navigate(['/edit', id]);
  }

  protected openFile(): void {
    this.fileInput().nativeElement.click();
  }

  protected async importFile(): Promise<void> {
    const input = this.fileInput().nativeElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const id = await this.store.importFile(file);
      void this.router.navigate(['/edit', id]);
    } catch (error) {
      this.snack.open(`That file could not be opened: ${error instanceof Error ? error.message : String(error)}`, 'OK');
    }
  }

  protected async remove(tile: Tile): Promise<void> {
    const yes = await this.ask.confirm({
      title: `Delete "${tile.name}"?`,
      message: 'It is only kept in this browser: once deleted it is gone, unless you exported it.',
      confirm: 'Delete',
    });
    if (yes) await this.store.remove(tile.id);
  }

  /** Arrow keys move the choice through the grid; Enter opens it. */
  protected gridKey(event: KeyboardEvent): void {
    const tiles = this.tiles();
    const at = tiles.findIndex((t) => t.key === this.chosenKey());
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 4, ArrowUp: -4 }[event.key];
    if (event.key === 'Enter' && tiles[at]) { void this.open(tiles[at]); return; }
    if (!step) return;
    event.preventDefault();
    const next = tiles[Math.min(tiles.length - 1, Math.max(0, at + step))];
    if (next) this.chosenKey.set(next.key);
  }

  protected ago(time: number): string {
    const s = Math.round((Date.now() - time) / 1000);
    if (s < 45) return 'just now';
    const units: [number, string][] = [[604800, 'week'], [86400, 'day'], [3600, 'hour'], [60, 'minute']];
    const [size, name] = units.find(([u]) => s >= u) ?? units[3];
    const n = Math.max(1, Math.round(s / size));
    return `${n} ${name}${n === 1 ? '' : 's'} ago`;
  }
}
