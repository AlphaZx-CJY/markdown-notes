import Dexie, { type Table } from 'dexie';
import type {
  Activity,
  AppSettings,
  BlogPublication,
  Asset,
  Category,
  Note,
  NoteStats,
  NoteVersion,
  SyncState,
} from '../types';

export class NotesDatabase extends Dexie {
  notes!: Table<Note, string>;
  categories!: Table<Category, string>;
  assets!: Table<Asset, string>;
  versions!: Table<NoteVersion, string>;
  stats!: Table<NoteStats, string>;
  activity!: Table<Activity, string>;
  settings!: Table<AppSettings, string>;
  syncStates!: Table<SyncState, string>;
  publications!: Table<BlogPublication, string>;

  constructor(name = 'shimo-markdown-notes') {
    super(name);
    this.version(1).stores({
      notes: 'id, categoryId, updatedAt, pinned, pinnedAt',
      categories: 'id, sortOrder, name',
      assets: 'id, noteId, createdAt',
      versions: 'id, noteId, createdAt, [noteId+createdAt]',
      stats: 'noteId, lastOpenedAt',
      activity: 'id, date, noteId, [date+noteId], lastEditedAt',
      settings: 'key',
      syncStates: 'key, updatedAt',
    });
    this.version(2).stores({
      notes: 'id, categoryId, updatedAt, pinned, pinnedAt, deletedAt',
    });
    this.version(3).stores({
      publications: 'id, noteId, repository, branch, lastPublishedAt',
    });
  }
}

export const db = new NotesDatabase();

export function notifyDataChanged(): void {
  window.dispatchEvent(new CustomEvent('shimo:data-changed'));
}
