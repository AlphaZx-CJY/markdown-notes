import type { Activity, Note, NoteStats } from '../types';
import { localDateKey } from './utils';

export function getFrequentNotes(notes: Note[], stats: NoteStats[], limit = 6, now = Date.now()): Note[] {
  const cutoff = now - 30 * 24 * 60 * 60 * 1000;
  const statsMap = new Map(stats.map((item) => [item.noteId, item]));
  const ranked = notes
    .filter((note) => (statsMap.get(note.id)?.recentOpens.filter((time) => time >= cutoff).length ?? 0) > 0)
    .sort((left, right) => {
      const leftStats = statsMap.get(left.id)!;
      const rightStats = statsMap.get(right.id)!;
      const leftCount = leftStats.recentOpens.filter((time) => time >= cutoff).length;
      const rightCount = rightStats.recentOpens.filter((time) => time >= cutoff).length;
      return rightCount - leftCount || rightStats.lastOpenedAt - leftStats.lastOpenedAt;
    });
  if (ranked.length) return ranked.slice(0, limit);
  return [...notes]
    .sort((left, right) => Number(right.pinned) - Number(left.pinned) || right.updatedAt - left.updatedAt)
    .slice(0, limit);
}

export interface HeatmapDay {
  date: string;
  sessions: number;
  noteIds: string[];
  future: boolean;
  level: 0 | 1 | 2 | 3 | 4;
}

export function buildHeatmapDays(activity: Activity[], anchor = new Date(), yearOffset = 0): HeatmapDay[] {
  const end = new Date(anchor);
  end.setFullYear(end.getFullYear() - yearOffset);
  end.setHours(23, 59, 59, 999);
  const start = new Date(end);
  start.setDate(start.getDate() - 363);
  start.setHours(12, 0, 0, 0);
  const mondayOffset = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - mondayOffset);
  const activityMap = new Map<string, Activity[]>();
  for (const item of activity) {
    activityMap.set(item.date, [...(activityMap.get(item.date) ?? []), item]);
  }
  const days: HeatmapDay[] = [];
  const cursor = new Date(start);
  while (cursor <= end || days.length % 7 !== 0) {
    const date = localDateKey(cursor.getTime());
    const entries = activityMap.get(date) ?? [];
    const sessions = entries.reduce((total, item) => total + item.editSessions, 0);
    const future = cursor > end;
    const level = future || sessions === 0 ? 0 : sessions === 1 ? 1 : sessions <= 3 ? 2 : sessions <= 6 ? 3 : 4;
    days.push({ date, sessions, noteIds: entries.map((item) => item.noteId), future, level });
    cursor.setDate(cursor.getDate() + 1);
  }
  return days;
}
