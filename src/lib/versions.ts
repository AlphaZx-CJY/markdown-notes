import { db, notifyDataChanged } from './db';
import { hashText, uid } from './utils';
import type { Note, NoteVersion, VersionKind } from '../types';

function signature(title: string, content: string, categoryId: string | null): string {
  return hashText(JSON.stringify([title, content, categoryId]));
}

function snapshot(note: Note, kind: VersionKind, label?: string): NoteVersion {
  return {
    id: uid(),
    noteId: note.id,
    title: note.title,
    content: note.content,
    categoryId: note.categoryId,
    kind,
    label: label?.trim() || undefined,
    contentHash: signature(note.title, note.content, note.categoryId),
    createdAt: Date.now(),
  };
}

async function pruneAutoVersions(noteId: string): Promise<void> {
  const settings = await db.settings.get('app');
  const limit = settings?.autoVersionLimit ?? 100;
  if (limit <= 0) return;
  const automatic = (await db.versions.where('noteId').equals(noteId).toArray())
    .filter((version) => version.kind === 'auto')
    .sort((left, right) => right.createdAt - left.createdAt);
  const obsolete = automatic.slice(limit);
  await Promise.all(obsolete.map((version) => db.versions.delete(version.id)));
}

export async function createVersion(
  noteId: string,
  kind: VersionKind = 'manual',
  label?: string,
): Promise<NoteVersion | null> {
  let created: NoteVersion | null = null;
  await db.transaction('rw', [db.notes, db.versions, db.settings], async () => {
    const note = await db.notes.get(noteId);
    if (!note) throw new Error('笔记不存在，无法创建版本。');
    const latest = (await db.versions.where('noteId').equals(noteId).toArray()).sort(
      (left, right) => right.createdAt - left.createdAt,
    )[0];
    const contentHash = signature(note.title, note.content, note.categoryId);
    if (
      latest?.contentHash === contentHash &&
      latest.title === note.title &&
      latest.content === note.content &&
      latest.categoryId === note.categoryId
    ) {
      return;
    }
    created = snapshot(note, kind, label);
    await db.versions.add(created);
    if (kind === 'auto') await pruneAutoVersions(noteId);
  });
  if (created) notifyDataChanged();
  return created;
}

export async function restoreVersion(versionId: string): Promise<Note> {
  let restored!: Note;
  await db.transaction('rw', [db.notes, db.versions, db.categories], async () => {
    const version = await db.versions.get(versionId);
    if (!version) throw new Error('所选版本不存在。');
    const note = await db.notes.get(version.noteId);
    if (!note) throw new Error('所属笔记不存在。');
    const category = version.categoryId ? await db.categories.get(version.categoryId) : null;
    await db.versions.add(snapshot(note, 'restore', '回退前自动保留'));
    restored = {
      ...note,
      title: version.title,
      content: version.content,
      categoryId: version.categoryId && category ? version.categoryId : null,
      updatedAt: Date.now(),
      revision: note.revision + 1,
    };
    await db.notes.put(restored);
    await db.versions.add(snapshot(restored, 'restore', `恢复自 ${new Date(version.createdAt).toLocaleString('zh-CN')}`));
  });
  notifyDataChanged();
  return restored;
}
