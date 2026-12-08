import { db } from '../src/lib/db';
import type { Note } from '../src/types';

export async function resetDatabase(): Promise<void> {
  await db.delete();
  await db.open();
}

export function makeNote(patch: Partial<Note> = {}): Note {
  const now = Date.now();
  return {
    id: patch.id ?? crypto.randomUUID(),
    title: '测试笔记',
    content: '第一行\n第二行',
    categoryId: null,
    pinned: false,
    pinnedAt: null,
    createdAt: now,
    updatedAt: now,
    revision: 1,
    ...patch,
  };
}
