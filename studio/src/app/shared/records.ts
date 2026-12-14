import { type RecordStore, recordStore } from '../../runtime/records';

/** One store of games per project, shared by the editor's Play, the play page and the Statistics tab. */
const stores = new Map<string, RecordStore>();

export function recordsFor(project: string): RecordStore {
  let store = stores.get(project);
  if (!store) stores.set(project, (store = recordStore(project)));
  return store;
}
