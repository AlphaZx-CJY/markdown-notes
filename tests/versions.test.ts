import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/lib/db';
import { createCategory, createNote, deleteCategory, initializeDatabase, saveNoteEdit, updateNote } from '../src/lib/notes';
import { createVersion, restoreVersion } from '../src/lib/versions';
import { resetDatabase } from './helpers';

describe('版本维护与回退', () => {
  beforeEach(resetDatabase);

  it('相同内容不重复建版', async () => {
    await initializeDatabase();
    const note = await createNote();
    expect(await createVersion(note.id, 'manual', '基线')).not.toBeNull();
    expect(await createVersion(note.id, 'manual', '重复')).toBeNull();
    expect(await db.versions.count()).toBe(1);
  });

  it('回退前保留当前状态并恢复标题正文', async () => {
    await initializeDatabase();
    const note = await createNote();
    const old = await saveNoteEdit(note, '旧标题', '旧内容');
    const baseline = await createVersion(note.id, 'manual', '旧版本');
    await saveNoteEdit(old, '新标题', '新内容');
    const restored = await restoreVersion(baseline!.id);
    expect(restored).toMatchObject({ title: '旧标题', content: '旧内容' });
    const versions = await db.versions.where('noteId').equals(note.id).toArray();
    expect(versions.some((version) => version.content === '新内容' && version.kind === 'restore')).toBe(true);
    expect(versions.length).toBeGreaterThanOrEqual(3);
  });

  it('历史分类删除后恢复为未分类', async () => {
    await initializeDatabase();
    const category = await createCategory('临时');
    const note = await createNote(category.id);
    await updateNote(note.id, { title: '带分类' });
    const version = await createVersion(note.id, 'manual');
    await deleteCategory(category.id);
    const restored = await restoreVersion(version!.id);
    expect(restored.categoryId).toBeNull();
  });

  it('只清理超限的自动版本，保留手动版本', async () => {
    await initializeDatabase();
    const note = await createNote();
    const settings = (await db.settings.get('app'))!;
    await db.settings.put({ ...settings, autoVersionLimit: 2 });
    await createVersion(note.id, 'manual', '永久');
    for (const content of ['一', '二', '三']) {
      await saveNoteEdit((await db.notes.get(note.id))!, note.title, content);
      await createVersion(note.id, 'auto');
    }
    const versions = await db.versions.where('noteId').equals(note.id).toArray();
    expect(versions.filter((version) => version.kind === 'auto')).toHaveLength(2);
    expect(versions.some((version) => version.kind === 'manual')).toBe(true);
  });
});
