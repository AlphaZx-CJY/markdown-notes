import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/lib/db';
import { createCategory, createNote, deleteCategory, deleteNote, initializeDatabase, openNote, purgeNote, saveAsset, saveNoteEdit, toggleNotePin, updateCategory } from '../src/lib/notes';
import { EDIT_SESSION_GAP } from '../src/lib/activity';
import { localDateKey } from '../src/lib/utils';
import { resetDatabase } from './helpers';

describe('笔记本地持久化', () => {
  beforeEach(resetDatabase);

  it('初始化一次且刷新后保留欢迎笔记', async () => {
    await initializeDatabase();
    await initializeDatabase();
    expect(await db.notes.count()).toBe(1);
    expect(await db.notes.toArray()).toMatchObject([{ title: '欢迎使用拾墨', pinned: true }]);
  });

  it('自动保存记录有效编辑会话和打开频率', async () => {
    await initializeDatabase();
    const note = await createNote();
    const updated = await saveNoteEdit(note, '标题', '第一版');
    await saveNoteEdit(updated, '标题', '第一版\n第二版');
    const activity = await db.activity.get(`${localDateKey()}:${note.id}`);
    expect(activity?.editSessions).toBe(1);
    expect(activity?.charactersAdded).toBeGreaterThan(0);
    await openNote(note.id);
    expect((await db.stats.get(note.id))?.openCount).toBe(1);
    expect(EDIT_SESSION_GAP).toBe(300000);
  });

  it('置顶状态可切换，删除分类不删除笔记', async () => {
    await initializeDatabase();
    const category = await createCategory('研究');
    const note = await createNote(category.id);
    await toggleNotePin(note);
    expect((await db.notes.get(note.id))?.pinned).toBe(true);
    await deleteCategory(category.id);
    expect(await db.notes.get(note.id)).toMatchObject({ categoryId: null });
    expect(await db.categories.get(category.id)).toBeUndefined();
  });

  it('分类可重命名且名称不能为空', async () => {
    await initializeDatabase();
    const category = await createCategory('旧名');
    await updateCategory(category.id, '新名', category.color);
    expect((await db.categories.get(category.id))?.name).toBe('新名');
    await expect(updateCategory(category.id, '  ', category.color)).rejects.toThrow('分类名称不能为空');
  });

  it('回收站保留数据，彻底删除才级联清理', async () => {
    await initializeDatabase();
    const note = await createNote();
    await saveAsset(note.id, new File(['image'], 'a.png', { type: 'image/png' }));
    await openNote(note.id);
    await deleteNote(note.id);
    expect((await db.notes.get(note.id))?.deletedAt).not.toBeNull();
    expect(await db.assets.where('noteId').equals(note.id).count()).toBe(1);
    await purgeNote(note.id);
    expect(await db.notes.get(note.id)).toBeUndefined();
    expect(await db.assets.where('noteId').equals(note.id).count()).toBe(0);
    expect(await db.stats.get(note.id)).toBeUndefined();
  });
});
