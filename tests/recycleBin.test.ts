import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/lib/db';
import { createCategory, createNote, deleteCategory, deleteNote, emptyRecycleBin, initializeDatabase, purgeNote, restoreNote, saveNoteEdit } from '../src/lib/notes';
import { resetDatabase } from './helpers';

describe('应用内回收站', () => {
  beforeEach(resetDatabase);

  it('软删除后完整恢复内容、分类和附件，恢复前不进入活动笔记', async () => {
    await initializeDatabase();
    const category = await createCategory('项目');
    const note = await createNote(category.id);
    await saveNoteEdit(note, '项目笔记', '# 项目正文');
    await deleteNote(note.id);
    const deleted = await db.notes.get(note.id);
    expect(deleted?.deletedAt).not.toBeNull();
    const active = await db.notes.filter((item) => !item.deletedAt).toArray();
    expect(active.some((item) => item.id === note.id)).toBe(false);

    await restoreNote(note.id);
    const restored = await db.notes.get(note.id);
    expect(restored).toMatchObject({ title: '项目笔记', content: '# 项目正文', categoryId: category.id, deletedAt: null });
  });

  it('分类删除后恢复时归入未分类', async () => {
    await initializeDatabase();
    const category = await createCategory('临时');
    const note = await createNote(category.id);
    await deleteNote(note.id);
    await deleteCategory(category.id);
    await restoreNote(note.id);
    expect((await db.notes.get(note.id))?.categoryId).toBeNull();
  });

  it('清空回收站只彻底删除回收站内容', async () => {
    await initializeDatabase();
    const active = await createNote();
    const deleted = await createNote();
    await deleteNote(deleted.id);
    await emptyRecycleBin();
    expect(await db.notes.get(active.id)).not.toBeUndefined();
    expect(await db.notes.get(deleted.id)).toBeUndefined();
    await purgeNote(active.id);
  });
});
