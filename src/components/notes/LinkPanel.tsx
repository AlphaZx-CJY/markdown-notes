import { ArrowDownLeft, ArrowUpRight, Link2, Plus, Unlink } from 'lucide-react';
import { getBacklinks, getOutgoingLinks } from '../../lib/links';
import type { Note } from '../../types';

interface LinkPanelProps {
  note: Note;
  content: string;
  notes: Note[];
  onOpen: (noteId: string, line?: number) => void;
  onCreateForBrokenLink: (targetId: string, label: string) => void;
}

export function LinkPanel({ note, content, notes, onOpen, onCreateForBrokenLink }: LinkPanelProps) {
  const outgoing = getOutgoingLinks({ ...note, content }, notes);
  const backlinks = getBacklinks(note.id, notes);
  return (
    <aside className="relation-panel">
      <div className="relation-heading"><Link2 size={16} /><span>笔记关联</span><small>{outgoing.length + backlinks.length}</small></div>
      <section className="relation-section">
        <h3><ArrowUpRight size={14} />本篇出链 <span>{outgoing.length}</span></h3>
        {outgoing.map((link, index) => link.target ? (
          <button className="relation-item" key={`${link.targetId}:${index}`} onClick={() => onOpen(link.targetId)}>
            <span><strong>{link.target.title}</strong><small>第 {link.line} 行 · {link.label}</small></span><ArrowUpRight size={14} />
          </button>
        ) : (
          <div className="relation-item broken" key={`${link.targetId}:${index}`}>
            <span><strong><Unlink size={13} />{link.label}</strong><small>目标笔记不存在</small></span>
            <button aria-label="创建并修复关联" title="创建并修复关联" onClick={() => onCreateForBrokenLink(link.targetId, link.label)}><Plus size={14} /></button>
          </div>
        ))}
        {!outgoing.length && <p className="relation-empty">在正文输入 <code>[[</code>，连接另一篇笔记。</p>}
      </section>
      <section className="relation-section">
        <h3><ArrowDownLeft size={14} />反向链接 <span>{backlinks.length}</span></h3>
        {backlinks.map((link, index) => (
          <button className="relation-item" key={`${link.source.id}:${index}`} onClick={() => onOpen(link.source.id, link.line)}>
            <span><strong>{link.source.title}</strong><small>第 {link.line} 行引用了本篇</small></span><ArrowUpRight size={14} />
          </button>
        ))}
        {!backlinks.length && <p className="relation-empty">还没有其他笔记引用这里。</p>}
      </section>
      <div className="relation-tip"><Link2 size={14} /><p>关联使用稳定 ID。目标笔记改名后，链接仍然有效。</p></div>
    </aside>
  );
}
