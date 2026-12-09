import { db, notifyDataChanged } from './db';
import { recordEditActivity, recordNoteOpen } from './activity';
import { uid } from './utils';
import type { Asset, Category, Note } from '../types';

const DEFAULT_CATEGORY: Category = {
  id: 'category-inbox',
  name: '随笔记',
  color: '#737373',
  sortOrder: 0,
  createdAt: Date.now(),
};

const WELCOME_CONTENT = `# 欢迎来到拾墨

这里是你的本地笔记工作台。内容默认保存在当前浏览器，不会上传到服务器。

## 开始记录

- 在同一页面直接编辑并即时渲染，无需切换编辑或预览模式。
- 点击侧栏的 **新建笔记**，或从首页快速打开已有笔记。
- 输入 \`[[\` 可以关联另一篇笔记，关联面板会自动显示反向链接。
- 直接粘贴截图，或从工具栏插入图片、视频。
- 按 **Ctrl+G** 跳转到指定行，按 **Ctrl+Shift+F** 搜索所有笔记。
- 按 **Ctrl+S** 创建命名版本，之后可以在版本历史中比较和回退。

## Markdown 示例

> 笔记只保存在当前浏览器。配置本地目录备份，或定期导出 ZIP。

- [x] 本地自动保存
- [x] 分类、置顶与双链
- [ ] 写下第一篇笔记

| 操作 | 快捷键 |
| --- | --- |
| 快速打开 | Ctrl+K |
| 页内搜索 | Ctrl+F |
| 行号跳转 | Ctrl+G |

\`\`\`ts
const localFirst = true;
\`\`\`
`;

export async function initializeDatabase(): Promise<void> {
  const existing = await db.settings.get('app');
  if (existing?.initialized) return;
  const now = Date.now();
  const noteId = uid();
  await db.transaction('rw', [db.notes, db.categories, db.settings, db.stats], async () => {
    if ((await db.categories.count()) === 0) await db.categories.add(DEFAULT_CATEGORY);
    if ((await db.notes.count()) === 0) {
      await db.notes.add({
        id: noteId,
        title: '欢迎使用拾墨',
        content: WELCOME_CONTENT,
        categoryId: DEFAULT_CATEGORY.id,
        pinned: true,
        pinnedAt: now,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      });
    }
    await db.settings.put({
      key: 'app',
      initialized: true,
      autoVersionLimit: existing?.autoVersionLimit ?? 100,
      directoryHandle: existing?.directoryHandle,
      backupDirectoryName: existing?.backupDirectoryName,
      blog: existing?.blog,
    });
  });
}

export async function createNote(categoryId: string | null = null): Promise<Note> {
  const now = Date.now();
  const note: Note = {
    id: uid(),
    title: '未命名笔记',
    content: '',
    categoryId,
    pinned: false,
    pinnedAt: null,
    createdAt: now,
    updatedAt: now,
    revision: 1,
    deletedAt: null,
  };
  await db.transaction('rw', [db.notes, db.stats], async () => {
    await db.notes.add(note);
    await db.stats.put({ noteId: note.id, openCount: 0, recentOpens: [], lastOpenedAt: 0 });
  });
  notifyDataChanged();
  return note;
}

export async function updateNote(id: string, patch: Partial<Note>): Promise<Note> {
  let updated!: Note;
  await db.transaction('rw', db.notes, async () => {
    const note = await db.notes.get(id);
    if (!note) throw new Error('笔记不存在，可能已在其他标签页删除。');
    updated = {
      ...note,
      ...patch,
      id: note.id,
      createdAt: note.createdAt,
      updatedAt: Date.now(),
      revision: note.revision + 1,
    };
    await db.notes.put(updated);
  });
  notifyDataChanged();
  return updated;
}

export async function saveNoteEdit(note: Note, title: string, content: string): Promise<Note> {
  let updated!: Note;
  await db.transaction('rw', [db.notes, db.activity], async () => {
    const current = await db.notes.get(note.id);
    if (!current) throw new Error('笔记不存在，无法保存。');
    if (current.content !== content) await recordEditActivity(note.id, current.content, content);
    updated = {
      ...current,
      title: title.trim() || '未命名笔记',
      content,
      updatedAt: Date.now(),
      revision: current.revision + 1,
    };
    await db.notes.put(updated);
  });
  notifyDataChanged();
  return updated;
}

export async function openNote(noteId: string): Promise<void> {
  await recordNoteOpen(noteId);
  notifyDataChanged();
}

export async function toggleNotePin(note: Note): Promise<void> {
  await updateNote(note.id, { pinned: !note.pinned, pinnedAt: note.pinned ? null : Date.now() });
}

export async function deleteNote(noteId: string): Promise<void> {
  const note = await db.notes.get(noteId);
  if (!note) return;
  const now = Date.now();
  await db.notes.put({ ...note, deletedAt: now, updatedAt: now, revision: note.revision + 1 });
  notifyDataChanged();
}

export async function restoreNote(noteId: string): Promise<void> {
  const note = await db.notes.get(noteId);
  if (!note) throw new Error('回收站中的笔记不存在或已恢复。');
  const category = note.categoryId ? await db.categories.get(note.categoryId) : null;
  const now = Date.now();
  await db.notes.put({
    ...note,
    categoryId: note.categoryId && category ? note.categoryId : null,
    deletedAt: null,
    updatedAt: now,
    revision: note.revision + 1,
  });
  notifyDataChanged();
}

export async function purgeNote(noteId: string): Promise<void> {
  await db.transaction(
    'rw',
    [db.notes, db.assets, db.versions, db.stats, db.activity],
    async () => {
      await db.notes.delete(noteId);
      await db.assets.where('noteId').equals(noteId).delete();
      await db.versions.where('noteId').equals(noteId).delete();
      await db.stats.delete(noteId);
      await db.activity.where('noteId').equals(noteId).delete();
    },
  );
  notifyDataChanged();
}

export async function emptyRecycleBin(): Promise<void> {
  const deleted = await db.notes.filter((note) => Boolean(note.deletedAt)).toArray();
  await db.transaction(
    'rw',
    [db.notes, db.assets, db.versions, db.stats, db.activity],
    async () => {
      for (const note of deleted) {
        await db.notes.delete(note.id);
        await db.assets.where('noteId').equals(note.id).delete();
        await db.versions.where('noteId').equals(note.id).delete();
        await db.stats.delete(note.id);
        await db.activity.where('noteId').equals(note.id).delete();
      }
    },
  );
  notifyDataChanged();
}

export async function saveAsset(noteId: string, file: File): Promise<Asset> {
  const asset: Asset = {
    id: uid(),
    noteId,
    name: file.name || (file.type.startsWith('video/') ? '视频.mp4' : '截图.png'),
    mime: file.type,
    size: file.size,
    blob: file,
    createdAt: Date.now(),
  };
  if (navigator.storage?.estimate) {
    const estimate = await navigator.storage.estimate();
    if (estimate.quota !== undefined && estimate.usage !== undefined) {
      const remaining = estimate.quota - estimate.usage;
      if (file.size > remaining * 0.9) throw new Error('浏览器可用存储空间不足，请先导出备份或清理空间。');
    }
  }
  await db.assets.add(asset);
  notifyDataChanged();
  return asset;
}

export async function createCategory(name: string, color = '#737373'): Promise<Category> {
  const count = await db.categories.count();
  const category: Category = {
    id: uid(),
    name: name.trim(),
    color,
    sortOrder: count,
    createdAt: Date.now(),
  };
  if (!category.name) throw new Error('分类名称不能为空。');
  await db.categories.add(category);
  notifyDataChanged();
  return category;
}

export async function updateCategory(id: string, name: string, color: string): Promise<void> {
  if (!name.trim()) throw new Error('分类名称不能为空。');
  await db.categories.update(id, { name: name.trim(), color });
  notifyDataChanged();
}

export async function deleteCategory(id: string): Promise<void> {
  await db.transaction('rw', [db.categories, db.notes, db.versions], async () => {
    await db.categories.delete(id);
    await db.notes.where('categoryId').equals(id).modify({ categoryId: null });
  });
  notifyDataChanged();
}
