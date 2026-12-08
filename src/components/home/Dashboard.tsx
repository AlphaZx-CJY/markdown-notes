import { useMemo } from 'react';
import { ArrowRight, BookOpen, Clock3, FilePlus2, FolderSearch, Pin, Sparkles } from 'lucide-react';
import { getFrequentNotes } from '../../lib/insights';
import { excerpt, formatDateTime } from '../../lib/utils';
import type { Activity, Category, Note, NoteStats } from '../../types';
import { Heatmap } from './Heatmap';

interface DashboardProps {
  notes: Note[];
  categories: Category[];
  stats: NoteStats[];
  activity: Activity[];
  onOpen: (noteId: string) => void;
  onQuickOpen: () => void;
  onNew: () => void;
}

export function Dashboard({ notes, categories, stats, activity, onOpen, onQuickOpen, onNew }: DashboardProps) {
  const frequent = useMemo(() => getFrequentNotes(notes, stats), [notes, stats]);
  const recent = useMemo(() => [...notes].sort((left, right) => right.updatedAt - left.updatedAt).slice(0, 5), [notes]);
  const categoryMap = useMemo(() => new Map(categories.map((category) => [category.id, category])), [categories]);
  const today = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' }).format(new Date());

  const noteCard = (note: Note) => {
    const category = note.categoryId ? categoryMap.get(note.categoryId) : undefined;
    return (
      <button className="note-card" key={note.id} onClick={() => onOpen(note.id)}>
        <div className="note-card-category">
          {category?.name ?? '未分类'}
          {note.pinned && <Pin size={13} fill="currentColor" />}
        </div>
        <h3 className="note-card-title">{note.title}</h3>
        <p className="note-card-excerpt">{excerpt(note.content)}</p>
        <div className="note-card-footer"><span>{formatDateTime(note.updatedAt)}</span><ArrowRight size={16} /></div>
      </button>
    );
  };

  return (
    <div className="home-page">
      <section className="home-hero">
        <div className="hero-date"><Sparkles size={15} />{today}</div>
        <span className="eyebrow">YOUR LOCAL KNOWLEDGE ARCHIVE</span>
        <h1>让想法，<em>有迹可循。</em></h1>
        <p className="hero-subtitle">写下、连接、回望。你的每一篇笔记都只属于这台设备，<br />每一次思考都能在下一次打开时继续。</p>
        <div className="hero-actions">
          <button className="button button-primary" onClick={onNew}><FilePlus2 size={18} />新建笔记</button>
          <button className="button button-ghost" onClick={onQuickOpen}><FolderSearch size={18} />打开笔记<kbd>Ctrl K</kbd></button>
        </div>
      </section>

      <div className="home-grid">
        <section className="frequent-section">
          <div className="section-title-row">
            <div><span className="eyebrow">FREQUENTLY OPENED</span><h2>常用笔记</h2></div>
            <button className="text-button" onClick={onQuickOpen}>全部笔记 <ArrowRight size={15} /></button>
          </div>
          {frequent.length ? <div className="note-card-grid">{frequent.map(noteCard)}</div> : (
            <div className="empty-state"><BookOpen size={30} /><h3>从第一篇开始</h3><p>你的常用笔记会按近 30 天的打开频率出现在这里。</p><button className="button button-primary" onClick={onNew}>写下第一篇</button></div>
          )}
        </section>

        <aside className="dashboard-card recent-card">
          <div className="section-title-row"><div><span className="eyebrow">CONTINUE</span><h2>最近编辑</h2></div><Clock3 size={18} /></div>
          <div className="recent-list">
            {recent.map((note) => (
              <button key={note.id} onClick={() => onOpen(note.id)}>
                <span className="recent-marker" />
                <span><strong>{note.title}</strong><small>{formatDateTime(note.updatedAt)}</small></span>
                <ArrowRight size={14} />
              </button>
            ))}
            {!recent.length && <p>暂无编辑记录</p>}
          </div>
        </aside>
      </div>

      <Heatmap activity={activity} notes={notes} onOpen={onOpen} />
      <footer className="home-footer"><BookOpen size={14} />共 {notes.length} 篇笔记 · {categories.length} 个分类 · 所有内容仅存储在本地</footer>
    </div>
  );
}
