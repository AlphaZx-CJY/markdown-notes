import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, PenLine } from 'lucide-react';
import { buildHeatmapDays } from '../../lib/insights';
import type { Activity, Note } from '../../types';

interface HeatmapProps {
  activity: Activity[];
  notes: Note[];
  onOpen: (noteId: string) => void;
}

export function Heatmap({ activity, notes, onOpen }: HeatmapProps) {
  const [yearOffset, setYearOffset] = useState(0);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const days = useMemo(() => buildHeatmapDays(activity, new Date(), yearOffset), [activity, yearOffset]);
  const totalSessions = days.reduce((total, day) => total + day.sessions, 0);
  const activeDays = days.filter((day) => day.sessions > 0 && !day.future).length;
  const selected = days.find((day) => day.date === selectedDate && !day.future);
  const selectedNotes = selected ? notes.filter((note) => selected.noteIds.includes(note.id)) : [];

  return (
    <section className="dashboard-card heatmap-card">
      <div className="heatmap-header">
        <div>
          <span className="eyebrow">WRITING RHYTHM</span>
          <h2>编写频率</h2>
          <p>{activeDays} 个创作日 · {totalSessions} 次有效编辑会话</p>
        </div>
        <div className="heatmap-year-controls">
          <button className="icon-button" aria-label="查看前一年" onClick={() => { setYearOffset((value) => value + 1); setSelectedDate(null); }}><ChevronLeft size={18} /></button>
          <span>{yearOffset === 0 ? '近 12 个月' : `${new Date().getFullYear() - yearOffset} 年前后`}</span>
          <button className="icon-button" aria-label="查看后一年" disabled={yearOffset === 0} onClick={() => { setYearOffset((value) => Math.max(0, value - 1)); setSelectedDate(null); }}><ChevronRight size={18} /></button>
        </div>
      </div>
      <div className="heatmap-wrap">
        <div className="heatmap-grid" role="grid" aria-label="笔记编辑活动热力图">
          {days.map((day) => (
            <button
              key={day.date}
              className={`heat-day level-${day.level} ${day.future ? 'future' : ''} ${selectedDate === day.date ? 'selected' : ''}`}
              disabled={day.future}
              title={`${day.date} · ${day.sessions} 次编辑会话 · ${new Set(day.noteIds).size} 篇笔记`}
              aria-label={`${day.date}，${day.sessions} 次编辑会话`}
              onClick={() => setSelectedDate(day.date)}
            />
          ))}
        </div>
      </div>
      <div className="heatmap-legend"><span>少</span>{[0, 1, 2, 3, 4].map((level) => <i key={level} aria-hidden="true" className={`heat-day level-${level}`} />)}<span>多</span></div>
      <div className="activity-detail">
        {selected ? (
          <>
            <div><PenLine size={16} /><strong>{selected.date}</strong><span>{selected.sessions} 次会话</span></div>
            {selectedNotes.length ? selectedNotes.map((note) => <button key={note.id} onClick={() => onOpen(note.id)}>{note.title}<span>打开 →</span></button>) : <p>这一天没有编辑记录，留白也是节奏的一部分。</p>}
          </>
        ) : <p>选择一个日期，回看当天写下的内容。</p>}
      </div>
    </section>
  );
}
