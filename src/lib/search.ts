import type { Note, SearchResult } from '../types';

export function searchNotes(
  notes: Note[],
  rawQuery: string,
  categoryId: string | null = null,
  limit = 200,
): SearchResult[] {
  const query = rawQuery.trim().toLocaleLowerCase('zh-CN');
  if (!query) return [];
  const results: SearchResult[] = [];

  const rankedNotes = [...notes].sort((left, right) => {
    const leftTitle = left.title.toLocaleLowerCase('zh-CN').includes(query) ? 1 : 0;
    const rightTitle = right.title.toLocaleLowerCase('zh-CN').includes(query) ? 1 : 0;
    return rightTitle - leftTitle || right.updatedAt - left.updatedAt;
  });

  for (const note of rankedNotes) {
    if (categoryId && note.categoryId !== categoryId) continue;
    if (note.title.toLocaleLowerCase('zh-CN').includes(query)) {
      results.push({
        noteId: note.id,
        noteTitle: note.title,
        categoryId: note.categoryId,
        line: null,
        column: 0,
        snippet: note.title,
        updatedAt: note.updatedAt,
        titleMatch: true,
      });
    }
    const lines = note.content.split('\n');
    for (const [index, line] of lines.entries()) {
      const column = line.toLocaleLowerCase('zh-CN').indexOf(query);
      if (column < 0) continue;
      results.push({
        noteId: note.id,
        noteTitle: note.title,
        categoryId: note.categoryId,
        line: index + 1,
        column: column + 1,
        snippet: line.trim() || '空白行',
        updatedAt: note.updatedAt,
        titleMatch: false,
      });
      if (results.length >= limit) return results;
    }
  }
  return results;
}

export interface LineTarget {
  line: number;
  column: number;
}

export function normalizeLineTarget(
  input: string,
  content: string,
): { target?: LineTarget; error?: string } {
  const match = /^(\d+)(?::(\d+))?$/.exec(input.trim());
  if (!match) return { error: '请输入“行号”或“行号:列号”，例如 24 或 24:3。' };
  const line = Number(match[1]);
  const column = match[2] ? Number(match[2]) : 1;
  const lines = content.split('\n');
  if (line < 1 || line > lines.length) return { error: `行号应在 1–${lines.length} 之间。` };
  if (column < 1 || column > lines[line - 1].length + 1) {
    return { error: `第 ${line} 行的列号应在 1–${lines[line - 1].length + 1} 之间。` };
  }
  return { target: { line, column } };
}
