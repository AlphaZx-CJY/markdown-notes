import { useDeferredValue, useMemo, useState } from 'react';
import { ArrowUpRight, FileText, Search } from 'lucide-react';
import { searchNotes } from '../../lib/search';
import { excerpt } from '../../lib/utils';
import type { Category, Note, SearchResult } from '../../types';
import { Modal } from '../Modal';

interface GlobalSearchDialogProps {
  notes: Note[];
  categories: Category[];
  quickOpen?: boolean;
  onClose: () => void;
  onOpen: (noteId: string, line?: number, column?: number) => void;
}

function Highlight({ text, query }: { text: string; query: string }) {
  if (!query.trim()) return <>{text}</>;
  const index = text.toLocaleLowerCase('zh-CN').indexOf(query.toLocaleLowerCase('zh-CN'));
  if (index < 0) return <>{text}</>;
  return <>{text.slice(0, index)}<mark>{text.slice(index, index + query.length)}</mark>{text.slice(index + query.length)}</>;
}

export function GlobalSearchDialog({ notes, categories, quickOpen = false, onClose, onOpen }: GlobalSearchDialogProps) {
  const [query, setQuery] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const deferredQuery = useDeferredValue(query);
  const categoryMap = useMemo(() => new Map(categories.map((category) => [category.id, category])), [categories]);
  const results = useMemo<SearchResult[]>(() => {
    if (deferredQuery.trim()) return searchNotes(notes, deferredQuery, categoryId || null);
    if (!quickOpen) return [];
    return [...notes]
      .filter((note) => !categoryId || note.categoryId === categoryId)
      .sort((left, right) => right.updatedAt - left.updatedAt)
      .slice(0, 30)
      .map((note) => ({
        noteId: note.id,
        noteTitle: note.title,
        categoryId: note.categoryId,
        line: null,
        column: 0,
        snippet: excerpt(note.content),
        updatedAt: note.updatedAt,
        titleMatch: true,
      }));
  }, [notes, deferredQuery, categoryId, quickOpen]);
  const safeActive = Math.min(activeIndex, Math.max(0, results.length - 1));

  const openResult = (result: SearchResult) => {
    onOpen(result.noteId, result.line ?? undefined, result.column || undefined);
    onClose();
  };

  return (
    <Modal title={quickOpen ? '打开一篇笔记' : '在所有笔记中搜索'} eyebrow={quickOpen ? 'QUICK OPEN' : 'GLOBAL SEARCH'} onClose={onClose} wide>
      <div className="filter-row">
        <div className="search-dialog-input"><Search size={19} /><input
          autoFocus
          value={query}
          placeholder={quickOpen ? '输入标题或正文…' : '搜索标题、正文或关联内容…'}
          onChange={(event) => { setQuery(event.target.value); setActiveIndex(0); }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') { event.preventDefault(); setActiveIndex(Math.min(results.length - 1, safeActive + 1)); }
            if (event.key === 'ArrowUp') { event.preventDefault(); setActiveIndex(Math.max(0, safeActive - 1)); }
            if (event.key === 'Enter' && results[safeActive]) { event.preventDefault(); openResult(results[safeActive]); }
          }}
        /><kbd>↵ 打开</kbd></div>
        <select aria-label="按分类筛选" title={categoryMap.get(categoryId)?.name ?? '全部分类'} value={categoryId} onChange={(event) => { setCategoryId(event.target.value); setActiveIndex(0); }}>
          <option value="">全部分类</option>
          {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
        </select>
      </div>
      <div className="search-results">
        {results.map((result, index) => {
          const category = result.categoryId ? categoryMap.get(result.categoryId) : undefined;
          return (
            <button className={`search-result ${index === safeActive ? 'active' : ''}`} title={result.line ? '打开笔记并跳转到匹配行' : '打开笔记'} key={`${result.noteId}:${result.line ?? 'title'}:${index}`} onMouseEnter={() => setActiveIndex(index)} onClick={() => openResult(result)}>
              <FileText size={18} />
              <span className="search-result-content">
                <span className="search-result-title"><Highlight text={result.noteTitle} query={deferredQuery} /><small>{category?.name ?? '未分类'}</small></span>
                <span className="search-result-snippet">{result.line && <b>{result.line}:{result.column}</b>}<Highlight text={result.snippet} query={deferredQuery} /></span>
              </span>
              <ArrowUpRight size={16} />
            </button>
          );
        })}
        {!results.length && deferredQuery && <div className="empty-state compact"><Search size={26} /><h3>没有找到“{deferredQuery}”</h3><p>试试更短的关键词，或切换到全部分类。</p></div>}
        {!results.length && !deferredQuery && !quickOpen && <div className="search-hint"><Search size={28} /><p>搜索会定位到 Markdown 的具体行号。</p><span>↑ ↓ 选择 · Enter 打开 · Esc 关闭</span></div>}
      </div>
    </Modal>
  );
}
