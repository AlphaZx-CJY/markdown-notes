import { diffChars } from 'diff';
import { db } from './db';
import { localDateKey } from './utils';

export const EDIT_SESSION_GAP = 5 * 60 * 1000;

export async function recordEditActivity(
  noteId: string,
  previousContent: string,
  nextContent: string,
  timestamp = Date.now(),
): Promise<void> {
  if (previousContent === nextContent) return;
  const date = localDateKey(timestamp);
  const id = `${date}:${noteId}`;
  const existing = await db.activity.get(id);
  const isNewSession = !existing || timestamp - existing.lastEditedAt >= EDIT_SESSION_GAP;
  let charactersAdded = 0;
  let charactersDeleted = 0;
  for (const part of diffChars(previousContent, nextContent)) {
    if (part.added) charactersAdded += part.value.length;
    if (part.removed) charactersDeleted += part.value.length;
  }
  await db.activity.put({
    id,
    date,
    noteId,
    editSessions: (existing?.editSessions ?? 0) + (isNewSession ? 1 : 0),
    charactersAdded: (existing?.charactersAdded ?? 0) + charactersAdded,
    charactersDeleted: (existing?.charactersDeleted ?? 0) + charactersDeleted,
    lastEditedAt: timestamp,
  });
}

export async function recordNoteOpen(noteId: string, timestamp = Date.now()): Promise<void> {
  const existing = await db.stats.get(noteId);
  if (existing && timestamp - existing.lastOpenedAt < 1000) return;
  const cutoff = timestamp - 30 * 24 * 60 * 60 * 1000;
  const recentOpens = [...(existing?.recentOpens ?? []), timestamp]
    .filter((item) => item >= cutoff)
    .slice(-200);
  await db.stats.put({
    noteId,
    openCount: (existing?.openCount ?? 0) + 1,
    recentOpens,
    lastOpenedAt: timestamp,
  });
}
