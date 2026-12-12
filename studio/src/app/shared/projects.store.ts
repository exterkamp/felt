import { patchState, signalStore, withMethods, withState } from '@ngrx/signals';
import { type BoardDoc, type ProjectDoc, newProject } from '../../project/project';
import {
  type ProjectSummary, copyProject, deleteProject, downloadProject, importProjectFile, listProjects, loadProject,
  saveProject,
} from '../../project/store';

// The projects kept in this browser, for the main menu. The rows live in
// IndexedDB (project/store.ts); this is the list of them the menu shows, and
// the actions on whole projects.

interface ProjectsState {
  projects: ProjectSummary[];
  status: 'idle' | 'loading' | 'loaded' | 'error';
  error: string | null;
}

export const ProjectsStore = signalStore(
  { providedIn: 'root' },
  withState<ProjectsState>({ projects: [], status: 'idle', error: null }),
  withMethods((store) => {
    async function refresh(): Promise<void> {
      patchState(store, { status: store.status() === 'loaded' ? 'loaded' : 'loading', error: null });
      try {
        patchState(store, { projects: await listProjects(), status: 'loaded' });
      } catch (error) {
        patchState(store, { status: 'error', error: String(error) });
      }
    }
    /** Keeps a project and lists it; answers its id. */
    async function keep(project: ProjectDoc): Promise<string> {
      await saveProject(project);
      await refresh();
      return project.id;
    }
    return {
      refresh,
      create: (name: string, board: BoardDoc) => keep(newProject(name, board)),
      fromExample: (make: () => ProjectDoc) => keep(make()),
      async importFile(file: File): Promise<string> {
        const project = await importProjectFile(file);
        await refresh();
        return project.id;
      },
      async duplicate(id: string): Promise<void> {
        const project = await loadProject(id);
        if (project) await copyProject(project);
        await refresh();
      },
      async remove(id: string): Promise<void> {
        await deleteProject(id);
        await refresh();
      },
      async exportFile(id: string): Promise<void> {
        const project = await loadProject(id);
        if (project) downloadProject(project);
      },
    };
  }),
);
