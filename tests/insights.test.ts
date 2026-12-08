import { describe, expect, it } from 'vitest';
import { buildHeatmapDays, getFrequentNotes } from '../src/lib/insights';
import { localDateKey } from '../src/lib/utils';
import { makeNote } from './helpers';

describe('首页洞察', () => {
  it('按近 30 天打开次数计算常用笔记', () => {
    const now = Date.now();
    const notes = [makeNote({ id: 'a' }), makeNote({ id: 'b' })];
    const result = getFrequentNotes(notes, [
      { noteId: 'a', openCount: 2, recentOpens: [now, now - 100], lastOpenedAt: now },
      { noteId: 'b', openCount: 3, recentOpens: [now - 40 * 86400000], lastOpenedAt: now + 100 },
    ]);
    expect(result.map((note) => note.id)).toEqual(['a']);
  });

  it('按有效会话生成热力等级并汇总笔记', () => {
    const date = localDateKey();
    const days = buildHeatmapDays([
      { id: '1', date, noteId: 'n1', editSessions: 4, charactersAdded: 10, charactersDeleted: 2, lastEditedAt: Date.now() },
      { id: '2', date, noteId: 'n2', editSessions: 3, charactersAdded: 8, charactersDeleted: 0, lastEditedAt: Date.now() },
    ]);
    const today = days.find((day) => day.date === date)!;
    expect(today.sessions).toBe(7);
    expect(today.level).toBe(4);
    expect(new Set(today.noteIds).size).toBe(2);
    expect(days.length % 7).toBe(0);
  });
});
