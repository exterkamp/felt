import type { Routes } from '@angular/router';

// felt studio's screens, each on a real path:
//   /             the main menu: projects, examples, a new project
//   /edit/:id     the editor
//   /play/:id     the game alone, as a player sees it
export const routes: Routes = [
  { path: '', title: 'felt studio', loadComponent: () => import('./menu/menu-page').then((m) => m.MenuPage) },
  { path: 'edit/:projectId', title: 'felt studio — editor', loadComponent: () => import('./editor/editor-page').then((m) => m.EditorPage) },
  { path: 'play/:projectId', title: 'felt studio — play', loadComponent: () => import('./play/play-page').then((m) => m.PlayPage) },
  { path: '**', redirectTo: '' },
];
