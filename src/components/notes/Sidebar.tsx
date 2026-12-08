import { useMemo, useRef, useState } from 'react';
import { BookOpen, Check, ChevronDown, Ellipsis, Folder, FolderCog, FolderInput, Home, Pin, Plus, Search, Settings, Tag, Trash2, X } from 'lucide-react';
import { createCategory, deleteCategory, toggleNotePin, updateCategory, updateNote } from '../../lib/notes';
import { showToast } from '../../lib/toast';
import { formatDateTime } from '../../lib/utils';
import type { BackupStatus, Category, Note } from '../../types';
import { ConfirmDialog } from '../ConfirmDialog';
import { Modal } from '../Modal';

interface SidebarProps {
  notes: Note[];
  categories: Category[];
  selectedNoteId?: string;
  isHome: boolean;
  mobileOpen: boolean;
  backupStatus: BackupStatus;
  onCloseMobile: () => void;
  onHome: () => void;
  onOpen: (noteId: string) => void;
  onNew: (categoryId?: string | null) => void;
  onSearch: () => void;
  onSettings: () => void;
  onTrash: () => void;
  deletedCount?: number;
}

export function Sidebar({ notes, categories, selectedNoteId, isHome, mobileOpen, backupStatus, onCloseMobile, onHome, onOpen, onNew, onSearch, onSettings, onTrash, deletedCount = 0 }: SidebarProps) {
  const [managing, setManaging] = useState(false);
  const [newCategory, setNewCategory] = useState('');
  const [movingNote, setMovingNote] = useState<Note | null>(null);
  const [deletingCategory, setDeletingCategory] = useState<Category | null>(null);
  const [focusedCategoryId, setFocusedCategoryId] = useState<string | null>(null);
  const newCategoryInputRef = useRef<HTMLInputElement>(null);
  const { sortedCategories, pinned, groupedNotes, categoryCounts } = useMemo(() => {
    const sorted = [...categories].sort((left, right) => left.sortOrder - right.sortOrder);
    const pinnedNotes = notes
      .filter((note) => note.pinned)
      .sort((left, right) => (right.pinnedAt ?? 0) - (left.pinnedAt ?? 0));
    const groups = new Map<string | null, Note[]>();
    const counts = new Map<string, number>();
    for (const note of notes) {
      if (note.categoryId) counts.set(note.categoryId, (counts.get(note.categoryId) ?? 0) + 1);
      const key = note.categoryId || null;
      const group = groups.get(key);
      if (group) group.push(note);
      else groups.set(key, [note]);
    }
    for (const [key, group] of groups) {
      groups.set(key, group.sort((left, right) => right.updatedAt - left.updatedAt));
    }
    return { sortedCategories: sorted, pinned: pinnedNotes, groupedNotes: groups, categoryCounts: counts };
  }, [categories, notes]);

  const renderNote = (note: Note) => (
    <div className={`note-row ${selectedNoteId === note.id ? 'active' : ''}`} key={note.id}>
      <button className="note-main" onClick={() => { onOpen(note.id); onCloseMobile(); }}>
        <span className="note-title">{note.title}</span>
        <span className="note-meta">{formatDateTime(note.updatedAt)}</span>
      </button>
      <div className="note-actions">
        <button className="move-note-button" aria-label={`移动 ${note.title} 到分类`} title="移动到分类" onClick={() => setMovingNote(note)}><FolderInput size={14} /></button>
        <button className={`pin-button ${note.pinned ? 'pinned' : ''}`} aria-label={note.pinned ? `取消置顶 ${note.title}` : `置顶 ${note.title}`} title={note.pinned ? '取消置顶' : '置顶'} onClick={() => void toggleNotePin(note)}><Pin size={13} fill={note.pinned ? 'currentColor' : 'none'} /></button>
      </div>
    </div>
  );

  const categoryBlock = (category: Category | null, categoryNotes: Note[]) => {
    const categoryName = category?.name ?? '未分类';
    return (
      <div className="category-shell" key={category?.id ?? 'uncategorized'} data-category-id={category?.id ?? 'uncategorized'}>
        <details className="category-block" open>
          <summary className="category-header"><ChevronDown size={13} /><span className="category-dot" /><span className="category-name">{categoryName}</span><small>{categoryNotes.length}</small></summary>
          <div className="note-list">{categoryNotes.map(renderNote)}{!categoryNotes.length && <p className="category-empty">暂无笔记</p>}</div>
        </details>
        <div className="category-tools">
          {category && <button className="icon-button" aria-label={`管理分类 ${category.name}`} title="重命名或删除分类" onClick={() => { setFocusedCategoryId(category.id); setManaging(true); }}><Ellipsis size={16} /></button>}
          <button className="category-add icon-button" aria-label={`在${categoryName}下新建笔记`} title={`在${categoryName}下新建笔记`} onClick={() => onNew(category?.id ?? null)}><Plus size={14} /></button>
        </div>
      </div>
    );
  };

  const moveToCategory = async (categoryId: string | null) => {
    if (!movingNote) return;
    try {
      await updateNote(movingNote.id, { categoryId });
      showToast(`已移动到${categories.find((category) => category.id === categoryId)?.name ?? '未分类'}`);
      setMovingNote(null);
    } catch (error) {
      showToast(error instanceof Error ? error.message : '移动笔记失败', 'error');
    }
  };

  const closeCategoryManager = () => {
    setManaging(false);
    setFocusedCategoryId(null);
  };

  const addCategory = async () => {
    const name = newCategory.trim();
    if (!name) return;
    try {
      await createCategory(name);
      setNewCategory('');
      newCategoryInputRef.current?.focus();
      showToast('分类已创建');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '创建分类失败', 'error');
    }
  };

  const commitCategoryRename = (category: Category, input: HTMLInputElement) => {
    const name = input.value.trim();
    if (name === category.name) {
      input.value = category.name;
      return;
    }
    if (!name) {
      input.value = category.name;
      showToast('分类名称不能为空', 'error');
      return;
    }
    void updateCategory(category.id, name, category.color).catch((error: Error) => {
      input.value = category.name;
      showToast(error.message, 'error');
    });
  };

  return (
    <>
      {mobileOpen && <button className="sidebar-backdrop open" aria-label="关闭侧栏" onClick={onCloseMobile} />}
      <aside id="note-sidebar" className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`}>
        <div className="brand">
          <div className="brand-mark">拾</div>
          <div className="brand-copy"><strong>拾墨</strong><span>SHIMO NOTES</span></div>
          <button className="icon-button sidebar-mobile-close" onClick={onCloseMobile} aria-label="关闭侧栏"><X size={18} /></button>
        </div>
        <div className="sidebar-actions">
          <button className={`nav-item ${isHome ? 'active' : ''}`} onClick={() => { onHome(); onCloseMobile(); }}><Home size={17} />首页</button>
          <button className="nav-item" onClick={onSearch}><Search size={17} />全局搜索<kbd>⇧ F</kbd></button>
          <button className="nav-item" onClick={onTrash}><Trash2 size={17} />回收站{deletedCount > 0 && <small>{deletedCount}</small>}</button>
          <button className="new-note-button" onClick={() => onNew()}><Plus size={17} />新建笔记<span>Ctrl Alt N</span></button>
        </div>
        <div className="sidebar-scroll">
          {pinned.length > 0 && <section className="sidebar-section pinned-section"><div className="section-heading"><span><Pin size={12} />已置顶</span><small>{pinned.length}</small></div><div className="note-list">{pinned.map(renderNote)}</div></section>}
          <section className="sidebar-section">
            <div className="section-heading"><span><Folder size={12} />笔记分类</span><button className="icon-button" aria-label="管理分类" title="新建、重命名或删除分类" onClick={() => { setFocusedCategoryId(null); setManaging(true); }}><FolderCog size={15} /></button></div>
            {sortedCategories.map((category) => categoryBlock(category, groupedNotes.get(category.id) ?? []))}
            {categoryBlock(null, groupedNotes.get(null) ?? [])}
          </section>
        </div>
        <div className="sidebar-footer">
          <button className={`sync-footer status-${backupStatus.phase}`} onClick={onSettings} title={backupStatus.message}>
            <span className="sync-indicator"><i />{backupStatus.phase === 'synced' ? '目录已备份' : backupStatus.phase === 'syncing' ? '正在备份' : backupStatus.phase === 'error' ? '备份异常' : '本地存储'}</span>
            <Settings size={16} />
          </button>
          <p><BookOpen size={12} />{notes.length} 篇笔记 · 本地优先</p>
        </div>
      </aside>
      {managing && <Modal title="管理笔记分类" eyebrow="CATEGORIES" onClose={closeCategoryManager}>
        <div className="category-manager">
          <div className="category-create">
            <div className="search-dialog-input category-create-input">
              <Tag size={17} />
              <input
                ref={newCategoryInputRef}
                autoFocus={!focusedCategoryId}
                value={newCategory}
                aria-label="新分类名称"
                placeholder="新分类名称"
                onChange={(event) => setNewCategory(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    void addCategory();
                  }
                }}
              />
            </div>
            <button className="button button-primary" disabled={!newCategory.trim()} onClick={() => void addCategory()}>添加</button>
          </div>
          <div className="category-list">
            {sortedCategories.map((category) => (
              <div className="category-edit-row" key={category.id}>
                <div className="category-name-field">
                  <input
                    defaultValue={category.name}
                    autoFocus={focusedCategoryId === category.id}
                    aria-label="分类名称"
                    onFocus={(event) => {
                      if (focusedCategoryId !== category.id) return;
                      event.currentTarget.select();
                      setFocusedCategoryId(null);
                    }}
                    onBlur={(event) => commitCategoryRename(category, event.currentTarget)}
                    onKeyDown={(event) => {
                      if (event.nativeEvent.isComposing) return;
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        event.currentTarget.blur();
                      }
                      if (event.key === 'Escape') {
                        event.currentTarget.value = category.name;
                        event.currentTarget.blur();
                        event.stopPropagation();
                      }
                    }}
                  />
                </div>
                <span>{categoryCounts.get(category.id) ?? 0} 篇</span>
                <button className="icon-button danger" aria-label={`删除分类 ${category.name}`} title="删除分类" onClick={() => { closeCategoryManager(); setDeletingCategory(category); }}><Trash2 size={15} /></button>
              </div>
            ))}
            {!categories.length && <p className="dialog-description">还没有分类，先创建一个吧。</p>}
          </div>
        </div>
      </Modal>}
      {deletingCategory && <ConfirmDialog
        title={`删除分类“${deletingCategory.name}”？`}
        description={`该分类下的 ${categoryCounts.get(deletingCategory.id) ?? 0} 篇笔记会移动到未分类，笔记内容不受影响。`}
        confirmLabel="删除分类"
        destructive
        onClose={() => setDeletingCategory(null)}
        onConfirm={() => {
          const target = deletingCategory;
          setDeletingCategory(null);
          void deleteCategory(target.id)
            .then(() => showToast('分类已删除，笔记已移至未分类'))
            .catch((error: Error) => showToast(error.message, 'error'));
        }}
      />}
      {movingNote && <Modal title="移动笔记" eyebrow="MOVE TO CATEGORY" onClose={() => setMovingNote(null)}>
        <p className="dialog-description">将“{movingNote.title}”移动到：</p>
        <div className="category-move-list">
          <button onClick={() => void moveToCategory(null)}><FolderInput size={15} /><span>未分类</span>{!movingNote.categoryId && <Check size={15} />}</button>
          {sortedCategories.map((category) => (
            <button key={category.id} onClick={() => void moveToCategory(category.id)}><FolderInput size={15} /><span>{category.name}</span>{movingNote.categoryId === category.id && <Check size={15} />}</button>
          ))}
        </div>
      </Modal>}
    </>
  );
}
