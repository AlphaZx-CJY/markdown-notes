import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowLeft,
  Bold,
  Check,
  ChevronDown,
  ChevronUp,
  Clipboard,
  Code2,
  Copy,
  Download,
  Heading1,
  Heading2,
  Italic,
  Link,
  History,
  ImagePlus,
  List,
  ListFilter,
  PanelRightClose,
  PanelRightOpen,
  Pin,
  Replace,
  ReplaceAll,
  Save,
  Search,
  Send,
  TextQuote,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { db } from '../../lib/db';
import { getBlogPublication } from '../../lib/blogPublications';
import { copyText } from '../../lib/clipboard';
import { directVideoMarkdown, imageMarkdown, videoMarkdown } from '../../lib/markdown';
import { remapNoteReferences } from '../../lib/links';
import { createNote, deleteNote, openNote, saveAsset, saveNoteEdit, toggleNotePin, updateNote } from '../../lib/notes';
import { createVersion, restoreVersion } from '../../lib/versions';
import { normalizeLineTarget } from '../../lib/search';
import { downloadBlob, safeFileName } from '../../lib/utils';
import { showToast } from '../../lib/toast';
import type { BlogPublication, BlogSettings, Category, Note, NoteVersion } from '../../types';
import { ConfirmDialog } from '../ConfirmDialog';
import { LinkPanel } from './LinkPanel';
import { MarkdownEditor, type MarkdownEditorHandle } from './MarkdownEditor';
import { PublishNoteDialog } from './PublishNoteDialog';

function loadVersionHistory() {
  return import('../versions/VersionHistory').then((module) => ({ default: module.VersionHistory }));
}
let versionHistoryPreload: ReturnType<typeof loadVersionHistory> | undefined;
function preloadVersionHistory(): ReturnType<typeof loadVersionHistory> {
  versionHistoryPreload ??= loadVersionHistory();
  return versionHistoryPreload;
}

const VersionHistory = lazy(preloadVersionHistory);

export interface JumpRequest {
  id: number;
  noteId: string;
  line: number;
  column?: number;
}

interface NoteWorkspaceProps {
  note: Note;
  notes: Note[];
  categories: Category[];
  jumpRequest?: JumpRequest;
  blogSettings?: BlogSettings;
  blogToken: string;
  onBlogTokenChange: (token: string) => void;
  onOpenSettings: () => void;
  onHome: () => void;
  onOpen: (noteId: string, line?: number, column?: number) => void;
}

type SaveState = 'saved' | 'dirty' | 'saving' | 'error';

export function NoteWorkspace({ note, notes, categories, jumpRequest, blogSettings, blogToken, onBlogTokenChange, onOpenSettings, onHome, onOpen }: NoteWorkspaceProps) {
  const [title, setTitle] = useState(note.title);
  const [content, setContent] = useState(note.content);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [showRelations, setShowRelations] = useState(true);
  const [showVersions, setShowVersions] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [showLineJump, setShowLineJump] = useState(false);
  const [lineInput, setLineInput] = useState('');
  const [lineError, setLineError] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCount, setSearchCount] = useState(0);
  const [searchIndex, setSearchIndex] = useState(0);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [replaceValue, setReplaceValue] = useState('');
  const [showPublish, setShowPublish] = useState(false);
  const [publishPublication, setPublishPublication] = useState<BlogPublication | undefined>();
  const editorRef = useRef<MarkdownEditorHandle>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef(note);
  const titleRef = useRef(title);
  const contentRef = useRef(content);
  const dirtyRef = useRef(false);
  const baselineRef = useRef<Promise<unknown> | null>(null);
  const savingRef = useRef<Promise<Note> | null>(null);
  noteRef.current = note;
  titleRef.current = title;
  contentRef.current = content;

  const assets = useLiveQuery(() => db.assets.where('noteId').equals(note.id).toArray(), [note.id], []) ?? [];
  const versions = useLiveQuery(() => db.versions.where('noteId').equals(note.id).toArray(), [note.id], []) ?? [];

  useEffect(() => {
    const timer = window.setTimeout(() => void preloadVersionHistory(), 600);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (dirtyRef.current) return;
    setTitle(note.title);
    setContent(note.content);
    titleRef.current = note.title;
    contentRef.current = note.content;
    noteRef.current = note;
    dirtyRef.current = false;
    baselineRef.current = null;
    setSaveState('saved');
    setSearchQuery('');
    setSearchOpen(false);
    setReplaceOpen(false);
    setReplaceValue('');
    void openNote(note.id);
  }, [note.id]);

  const prepareEdit = () => {
    if (!dirtyRef.current) {
      baselineRef.current = createVersion(note.id, 'auto', '编辑前快照').catch(() => null);
    }
    dirtyRef.current = true;
    setSaveState('dirty');
  };

  const changeTitle = (value: string) => {
    prepareEdit();
    titleRef.current = value;
    setTitle(value);
  };
  const changeContent = (value: string) => {
    prepareEdit();
    contentRef.current = value;
    setContent(value);
  };

  const flushSave = useCallback(async (): Promise<Note> => {
    if (savingRef.current) return savingRef.current;
    if (!dirtyRef.current) return noteRef.current;
    const operation = (async () => {
      setSaveState('saving');
      try {
        if (baselineRef.current) {
          await baselineRef.current;
          baselineRef.current = null;
        }
        let latest = noteRef.current;
        while (dirtyRef.current) {
          const savedTitle = titleRef.current;
          const savedContent = contentRef.current;
          latest = await saveNoteEdit(noteRef.current, savedTitle, savedContent);
          noteRef.current = latest;
          if (titleRef.current === savedTitle && contentRef.current === savedContent) dirtyRef.current = false;
        }
        setSaveState('saved');
        return latest;
      } catch (error) {
        setSaveState('error');
        throw error;
      }
    })();
    savingRef.current = operation;
    try { return await operation; }
    finally { savingRef.current = null; }
  }, []);

  useEffect(() => {
    if (!dirtyRef.current) return;
    const timer = window.setTimeout(() => {
      void flushSave().catch((error: Error) => showToast(`自动保存失败：${error.message}`, 'error'));
    }, 700);
    return () => window.clearTimeout(timer);
  }, [title, content, flushSave]);

  useEffect(() => {
    const visibility = () => {
      if (document.hidden && dirtyRef.current) void flushSave().catch(() => undefined);
    };
    document.addEventListener('visibilitychange', visibility);
    const interval = window.setInterval(() => {
      if (!dirtyRef.current) void createVersion(note.id, 'auto');
    }, 5 * 60 * 1000);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.clearInterval(interval);
      if (dirtyRef.current) {
        void flushSave()
          .then(() => createVersion(note.id, 'auto', '编辑会话结束'))
          .catch(() => undefined);
      }
    };
  }, [note.id, flushSave]);

  const saveManualVersion = useCallback(async () => {
    try {
      await flushSave();
      const label = window.prompt('为这个版本留一句备注（可留空）', '');
      if (label === null) return;
      const version = await createVersion(note.id, 'manual', label || undefined);
      showToast(version ? '版本已保存' : '内容没有变化，无需重复建版', version ? 'success' : 'info');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '保存版本失败', 'error');
    }
  }, [flushSave, note.id]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key === 's') { event.preventDefault(); void saveManualVersion(); }
      if (key === 'g') { event.preventDefault(); setLineInput(''); setLineError(''); setShowLineJump(true); }
      if (key === 'f' && !event.shiftKey) { event.preventDefault(); setSearchOpen(true); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [saveManualVersion]);

  useEffect(() => {
    if (!jumpRequest || jumpRequest.noteId !== note.id) return;
    const timer = window.setTimeout(() => editorRef.current?.jumpTo(jumpRequest.line, jumpRequest.column), 80);
    return () => window.clearTimeout(timer);
  }, [jumpRequest, note.id]);

  useEffect(() => {
    if (!searchOpen) return;
    setSearchIndex(0);
    const count = editorRef.current?.countMatches(searchQuery) ?? 0;
    setSearchCount(count);
    if (searchQuery) editorRef.current?.search(searchQuery, 1);
  }, [searchQuery, searchOpen, content]);

  const nextSearch = (direction: 1 | -1) => {
    if (!searchQuery || !searchCount) return;
    const next = (searchIndex + direction + searchCount) % searchCount;
    setSearchIndex(next);
    editorRef.current?.search(searchQuery, direction);
  };

  const closeInlineSearch = () => {
    setSearchOpen(false);
    setSearchQuery('');
    setReplaceOpen(false);
    setReplaceValue('');
  };

  const replaceMatches = (all: boolean) => {
    if (!searchQuery || !searchCount) {
      showToast('请先输入有匹配结果的查找内容', 'info');
      return;
    }
    const replaced = editorRef.current?.replace(searchQuery, replaceValue, all) ?? 0;
    if (!replaced) {
      showToast('没有可替换的匹配项', 'info');
      return;
    }
    setSearchIndex(0);
    showToast(all ? `已替换 ${replaced} 处匹配` : '已替换当前匹配');
  };

  const jumpToLine = () => {
    const result = normalizeLineTarget(lineInput, content);
    if (!result.target) { setLineError(result.error ?? '位置无效'); return; }
    setShowLineJump(false);
    window.setTimeout(() => editorRef.current?.jumpTo(result.target!.line, result.target!.column), 50);
  };

  const insertMedia = async (files: File[]): Promise<string[]> => {
    const snippets: string[] = [];
    for (const file of files) {
      if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) {
        showToast(`${file.name} 不是支持的图片或视频`, 'error');
        continue;
      }
      try {
        const asset = await saveAsset(note.id, file);
        snippets.push(file.type.startsWith('image/') ? imageMarkdown(asset.id, asset.name) : videoMarkdown(asset.id, asset.name));
        showToast(`${file.name} 已插入`);
      } catch (error) {
        showToast(error instanceof Error ? error.message : '附件保存失败', 'error');
      }
    }
    return snippets;
  };

  const insertMarkdown = (markdown: string) => {
    if (editorRef.current) editorRef.current.insert(markdown);
    else changeContent(`${contentRef.current}${markdown}`);
  };

  const selectAllContent = () => {
    editorRef.current?.selectAll();
  };

  const copyAllContent = async () => {
    try {
      await copyText(contentRef.current);
      showToast('完整 Markdown 已复制');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '复制失败', 'error');
    }
  };

  const insertDirectVideo = () => {
    const url = window.prompt('粘贴 HTTPS 视频直链（MP4 / WebM / Ogg）');
    if (!url) return;
    try {
      insertMarkdown(`\n${directVideoMarkdown(url)}\n`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : '视频地址无效', 'error');
    }
  };

  const restore = async (version: NoteVersion) => {
    try {
      await flushSave();
      const restored = await restoreVersion(version.id);
      noteRef.current = restored;
      titleRef.current = restored.title;
      contentRef.current = restored.content;
      dirtyRef.current = false;
      setTitle(restored.title);
      setContent(restored.content);
      setSaveState('saved');
      setShowVersions(false);
      showToast('已恢复所选版本，恢复前内容也已保留');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '版本恢复失败', 'error');
    }
  };

  const createForBrokenLink = async (targetId: string, label: string) => {
    const created = await createNote(note.categoryId);
    await updateNote(created.id, { title: label || '关联笔记' });
    changeContent(remapNoteReferences(content, new Map([[targetId, created.id]])));
    showToast('已创建关联笔记并修复当前引用');
  };

  const openBlogPublish = async () => {
    try {
      const latest = await flushSave();
      noteRef.current = latest;
      if (!blogSettings) {
        showToast('请先配置个人博客仓库和公开地址', 'info');
        onOpenSettings();
        return;
      }
      setPublishPublication(await getBlogPublication(note.id, blogSettings));
      setShowPublish(true);
    } catch (error) {
      showToast(error instanceof Error ? error.message : '无法打开发布设置', 'error');
    }
  };

  const saveStateLabels: Record<SaveState, string> = {
    saved: '已保存', dirty: '待保存', saving: '保存中…', error: '保存失败',
  };

  return (
    <div className="workspace">
      <header className="workspace-header">
        <button className="icon-button workspace-back" onClick={onHome} aria-label="返回首页"><ArrowLeft size={19} /></button>
        <div className="workspace-title-wrap">
          <div className="workspace-kicker"><span>{categories.find((category) => category.id === note.categoryId)?.name ?? '未分类'}</span><i />最后编辑 {new Date(note.updatedAt).toLocaleString('zh-CN')}</div>
          <input className="note-title-input" value={title} aria-label="笔记标题" placeholder="未命名笔记" onChange={(event) => changeTitle(event.target.value)} />
        </div>
        <div className="workspace-header-actions">
          <span className={`save-state state-${saveState}`}>{saveState === 'saved' ? <Check size={14} /> : <span className="save-dot" />}{saveStateLabels[saveState]}</span>
          <select className="category-select" aria-label="笔记分类" value={note.categoryId ?? ''} onChange={(event) => void updateNote(note.id, { categoryId: event.target.value || null })}>
            <option value="">未分类</option>{categories.map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}
          </select>
          <button className={`icon-button ${note.pinned ? 'accent' : ''}`} title={note.pinned ? '取消置顶' : '置顶'} onClick={() => void toggleNotePin(note)}><Pin size={18} fill={note.pinned ? 'currentColor' : 'none'} /></button>
          <button className="icon-button danger" title="删除笔记" onClick={() => setShowDelete(true)}><Trash2 size={18} /></button>
        </div>
      </header>

      <div className="workspace-toolbar">
        <div className="toolbar-group editor-tools format-tools">
          <button aria-label="粗体" title="粗体" onClick={() => editorRef.current?.format('bold')}><Bold size={16} /><span>粗体</span></button>
          <button aria-label="斜体" title="斜体" onClick={() => editorRef.current?.format('italic')}><Italic size={16} /><span>斜体</span></button>
          <button aria-label="一级标题" title="一级标题" onClick={() => editorRef.current?.format('heading-1')}><Heading1 size={16} /><span>H1</span></button>
          <button aria-label="二级标题" title="二级标题" onClick={() => editorRef.current?.format('heading-2')}><Heading2 size={16} /><span>H2</span></button>
          <button aria-label="链接" title="插入链接" onClick={() => editorRef.current?.format('link')}><Link size={16} /><span>链接</span></button>
          <button aria-label="行内代码" title="行内代码" onClick={() => editorRef.current?.format('inline-code')}><Code2 size={16} /><span>代码</span></button>
          <button aria-label="列表" title="无序列表" onClick={() => editorRef.current?.format('bullet')}><List size={16} /><span>列表</span></button>
          <button aria-label="引用" title="引用" onClick={() => editorRef.current?.format('quote')}><TextQuote size={16} /><span>引用</span></button>
        </div>
        <div className="toolbar-group editor-tools">
          <button onClick={() => fileInputRef.current?.click()} title="插入图片或视频"><ImagePlus size={16} /><span>媒体</span></button>
          <button onClick={insertDirectVideo} title="插入 HTTPS 视频直链"><Video size={16} /><span>视频链接</span></button>
          <input ref={fileInputRef} hidden type="file" accept="image/*,video/*" multiple onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = '';
            void insertMedia(files).then((snippets) => { if (snippets.length) insertMarkdown(`\n${snippets.join('\n\n')}\n`); });
          }} />
          <button onClick={() => { setLineInput(''); setLineError(''); setShowLineJump(true); }} title="行号跳转 Ctrl+G"><ListFilter size={16} /><span>跳行</span></button>
          <button onClick={() => setSearchOpen(true)} title="页内搜索 Ctrl+F"><Search size={16} /><span>页内搜索</span></button>
        </div>
        <div className="toolbar-group editor-tools secondary-tools">
          <button onClick={selectAllContent} title="全选 Markdown"><Clipboard size={16} /><span>全选</span></button>
          <button onClick={() => void copyAllContent()} title="复制完整 Markdown"><Copy size={16} /><span>复制全部</span></button>

          <button onClick={() => void saveManualVersion()} title="保存命名版本 Ctrl+S"><Save size={16} /><span>存版本</span></button>
          <button className={showVersions ? 'active' : ''} onClick={() => setShowVersions(true)} title="版本历史"><History size={16} /><span>历史</span><b>{versions.length}</b></button>
          <button onClick={() => void openBlogPublish()} title="发布到个人博客"><Send size={16} /><span>发布</span></button>
          <button onClick={() => {
            downloadBlob(new Blob([content], { type: 'text/markdown;charset=utf-8' }), `${safeFileName(title, '笔记')}.md`);
          }} title="导出当前 Markdown"><Download size={16} /></button>
          <button onClick={() => setShowRelations((value) => !value)} title="关联面板">{showRelations ? <PanelRightClose size={17} /> : <PanelRightOpen size={17} />}</button>
        </div>
      </div>

      <div className={`editor-layout live-workspace ${showRelations ? 'with-relations' : ''}`}>
        {searchOpen && <div className="inline-search">
          <div className="inline-search-main">
            <Search size={16} /><input autoFocus aria-label="查找内容" value={searchQuery} placeholder="在当前笔记中搜索…" onChange={(event) => setSearchQuery(event.target.value)} onKeyDown={(event) => {
              if (event.key === 'Enter') { event.preventDefault(); nextSearch(event.shiftKey ? -1 : 1); }
              if (event.key === 'Escape') closeInlineSearch();
            }} />
            <span className="search-count">{searchQuery ? `${searchCount ? searchIndex + 1 : 0} / ${searchCount}` : '输入关键词'}</span>
            <button className="icon-button search-nav-button" aria-label="上一个匹配" title="上一个匹配（Shift+Enter）" onClick={() => nextSearch(-1)} disabled={!searchCount}><ChevronUp size={16} /></button>
            <button className="icon-button search-nav-button" aria-label="下一个匹配" title="下一个匹配（Enter）" onClick={() => nextSearch(1)} disabled={!searchCount}><ChevronDown size={16} /></button>
            <button className={`icon-button ${replaceOpen ? 'active' : ''}`} aria-label={replaceOpen ? '收起替换' : '展开替换'} title={replaceOpen ? '收起替换' : '展开替换'} onClick={() => setReplaceOpen((open) => !open)}><ReplaceAll size={16} /></button>
            <button className="icon-button" aria-label="关闭页内搜索" onClick={closeInlineSearch}><X size={16} /></button>
          </div>
          {replaceOpen && <div className="inline-replace-row">
            <Replace size={16} /><input aria-label="替换为" value={replaceValue} placeholder="替换为（可为空）" onChange={(event) => setReplaceValue(event.target.value)} onKeyDown={(event) => {
              if (event.key === 'Enter') { event.preventDefault(); replaceMatches(false); }
              if (event.key === 'Escape') { event.preventDefault(); setReplaceOpen(false); }
            }} />
            <button className="button button-ghost button-sm" disabled={!searchCount} onClick={() => replaceMatches(false)} title="替换当前匹配"><Replace size={14} />替换当前</button>
            <button className="button button-ghost button-sm replace-all-button" disabled={!searchCount} onClick={() => replaceMatches(true)} title="替换当前笔记中的全部匹配"><ReplaceAll size={14} />全部替换</button>
          </div>}
        </div>}
        <div className="editor-pane">
          <MarkdownEditor
            key={note.id}
            ref={editorRef}
            value={content}
            currentNoteId={note.id}
            notes={notes}
            assets={assets}
            onChange={changeContent}
            onMediaFiles={insertMedia}
            onSaveVersion={() => void saveManualVersion()}
            onGoToLine={() => { setLineInput(''); setLineError(''); setShowLineJump(true); }}
            onPageSearch={() => setSearchOpen(true)}
          />
        </div>
        {showRelations && <LinkPanel note={note} content={content} notes={notes} onOpen={onOpen} onCreateForBrokenLink={(targetId, label) => void createForBrokenLink(targetId, label)} />}
      </div>

      {showPublish && blogSettings && <PublishNoteDialog
        note={noteRef.current}
        assets={assets}
        categoryName={categories.find((category) => category.id === note.categoryId)?.name ?? '未分类'}
        settings={blogSettings}
        token={blogToken}
        initialPublication={publishPublication}
        onTokenChange={onBlogTokenChange}
        onPublished={setPublishPublication}
        onClose={() => setShowPublish(false)}
      />}
      {showVersions && <Suspense fallback={<div className="modal-backdrop"><div className="modal-panel history-loading">正在加载版本历史…</div></div>}>
        <VersionHistory currentContent={content} versions={versions} assets={assets} notes={notes} onClose={() => setShowVersions(false)} onRestore={restore} />
      </Suspense>}
      {showDelete && <ConfirmDialog title="将笔记移至回收站？" description={`“${title}”将进入回收站，附件、${versions.length} 个版本和统计都会保留，可以随时恢复。`} confirmLabel="移至回收站" destructive onClose={() => setShowDelete(false)} onConfirm={() => {
        void deleteNote(note.id).then(() => { setShowDelete(false); showToast('已移至回收站'); onHome(); }).catch((error: Error) => showToast(error.message, 'error'));
      }} />}
      {showLineJump && <div className="line-jump-popover">
        <form onSubmit={(event) => { event.preventDefault(); jumpToLine(); }}>
          <div><ListFilter size={18} /><span><strong>跳转到指定行</strong><small>当前共 {content.split('\n').length} 行</small></span><button type="button" className="icon-button" onClick={() => setShowLineJump(false)}><X size={16} /></button></div>
          <div className="line-jump-controls"><div className="line-jump-input"><ListFilter size={16} /><input autoFocus value={lineInput} placeholder="例如 24 或 24:3" onChange={(event) => { setLineInput(event.target.value); setLineError(''); }} /></div><button className="button button-primary" type="submit">跳转</button></div>
          {lineError && <p role="alert">{lineError}</p>}
        </form>
      </div>}
    </div>
  );
}
