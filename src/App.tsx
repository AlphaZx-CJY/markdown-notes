import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, GitFork, Home, Menu, Plus, Search, Settings } from 'lucide-react';
import { db } from './lib/db';
import { createNote, initializeDatabase, updateNote } from './lib/notes';
import { useBackup } from './hooks/useBackup';
import { showToast } from './lib/toast';
import { Dashboard } from './components/home/Dashboard';
import { GlobalSearchDialog } from './components/search/GlobalSearchDialog';
import { CommandCenter, type CommandCenterCommandId } from './components/search/CommandCenter';
import { getNoteTemplate, type NoteTemplateId } from './lib/templates';
import { createVersion } from './lib/versions';
import { downloadBlob, safeFileName } from './lib/utils';
import type { JumpRequest } from './components/notes/NoteWorkspace';
import { Sidebar } from './components/notes/Sidebar';
import { RecycleBinDialog } from './components/notes/RecycleBinDialog';
import { emptyRecycleBin, purgeNote, restoreNote } from './lib/notes';
import { ToastHost } from './components/ToastHost';

const NoteWorkspace = lazy(preloadNoteWorkspace);
const SettingsDialog = lazy(preloadSettings);

function loadNoteWorkspace() {
  return import('./components/notes/NoteWorkspace').then((module) => ({ default: module.NoteWorkspace }));
}
function loadSettings() {
  return import('./components/settings/SettingsDialog').then((module) => ({ default: module.SettingsDialog }));
}
let workspacePreload: ReturnType<typeof loadNoteWorkspace> | undefined;
let settingsPreload: ReturnType<typeof loadSettings> | undefined;

function preloadNoteWorkspace(): ReturnType<typeof loadNoteWorkspace> {
  workspacePreload ??= loadNoteWorkspace();
  return workspacePreload;
}

function preloadSettings(): ReturnType<typeof loadSettings> {
  settingsPreload ??= loadSettings();
  return settingsPreload;
}

function currentRoute(): { home: boolean; noteId?: string } {
  const match = /^#\/note\/([^/]+)/.exec(window.location.hash);
  return match ? { home: false, noteId: decodeURIComponent(match[1]) } : { home: true };
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [initializationError, setInitializationError] = useState('');
  const [route, setRoute] = useState(currentRoute);
  const [searchMode, setSearchMode] = useState<'global' | 'quick' | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState(false);
  const [jumpRequest, setJumpRequest] = useState<JumpRequest | undefined>();
  const [blogToken, setBlogToken] = useState('');
  const backup = useBackup();
  const notes = useLiveQuery(() => db.notes.filter((note) => !note.deletedAt).toArray(), [], []) ?? [];
  const deletedNotes = useLiveQuery(async () => (await db.notes.filter((note) => Boolean(note.deletedAt)).sortBy('deletedAt')).reverse(), [], []) ?? [];
  const categories = useLiveQuery(() => db.categories.toArray(), [], []) ?? [];
  const stats = useLiveQuery(() => db.stats.toArray(), [], []) ?? [];
  const activity = useLiveQuery(() => db.activity.toArray(), [], []) ?? [];
  const settings = useLiveQuery(() => db.settings.get('app'), [], undefined);
  const selectedNote = route.noteId ? notes.find((note) => note.id === route.noteId) : undefined;

  useEffect(() => {
    if (!ready) return;
    const preload = () => {
      void preloadNoteWorkspace();
      void preloadSettings();
    };
    if (typeof window.requestIdleCallback === 'function') {
      const idleId = window.requestIdleCallback(preload, { timeout: 2500 });
      return () => window.cancelIdleCallback(idleId);
    }
    const timer = window.setTimeout(preload, 800);
    return () => window.clearTimeout(timer);
  }, [ready]);

  useEffect(() => {
    if (!window.location.hash) window.history.replaceState(null, '', '#/home');
    const hashChange = () => setRoute(currentRoute());
    window.addEventListener('hashchange', hashChange);
    void initializeDatabase()
      .catch((error) => setInitializationError(error instanceof Error ? error.message : '本地数据库初始化失败'))
      .finally(() => setReady(true));
    return () => window.removeEventListener('hashchange', hashChange);
  }, []);

  const openNote = useCallback((noteId: string, line?: number, column?: number) => {
    if (line) setJumpRequest({ id: Date.now() + Math.random(), noteId, line, column });
    else setJumpRequest(undefined);
    window.location.hash = `#/note/${encodeURIComponent(noteId)}`;
  }, []);

  const newNote = useCallback(async (categoryId: string | null = null) => {
    try {
      const note = await createNote(categoryId);
      openNote(note.id);
      setMobileOpen(false);
    } catch (error) {
      showToast(error instanceof Error ? error.message : '新建笔记失败', 'error');
    }
  }, [openNote]);

  const executeCommand = useCallback(async (commandId: CommandCenterCommandId) => {
    try {
      if (commandId === 'open-trash') {
        setTrashOpen(true);
        return;
      }
      if (commandId === 'open-settings') {
        setSettingsOpen(true);
        return;
      }
      if (commandId === 'new-note') {
        await newNote();
        return;
      }
      if (commandId.startsWith('template-')) {
        const templateId = commandId.slice('template-'.length) as NoteTemplateId;
        const template = getNoteTemplate(templateId);
        const note = await createNote();
        await updateNote(note.id, { title: template.title, content: template.content });
        openNote(note.id);
        showToast('已按模板创建笔记');
        return;
      }
      if (!selectedNote) return;
      if (commandId === 'save-version') {
        const version = await createVersion(selectedNote.id, 'manual', '命令中心版本');
        showToast(version ? '版本已保存' : '内容没有变化，无需重复建版', version ? 'success' : 'info');
        return;
      }
      if (commandId === 'export-current') {
        downloadBlob(
          new Blob([selectedNote.content], { type: 'text/markdown;charset=utf-8' }),
          `${safeFileName(selectedNote.title, '笔记')}.md`,
        );
        showToast('Markdown 已导出');
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : '命令执行失败', 'error');
    }
  }, [newNote, openNote, selectedNote]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key === 'f' && event.shiftKey) { event.preventDefault(); setSearchMode('global'); }
      if (key === 'k') { event.preventDefault(); setSearchMode('quick'); }
      if (key === 'n' && event.altKey) { event.preventDefault(); void newNote(); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [newNote]);

  if (!ready) return <div className="loading-screen"><div className="brand-mark">拾</div><span>正在打开你的纸上档案馆…</span><i /></div>;
  if (initializationError) return <div className="error-state"><AlertTriangle size={32} /><h1>无法打开本地数据库</h1><p>{initializationError}</p><button className="button button-primary" onClick={() => window.location.reload()}>重试</button></div>;

  return (
    <div className={`app-shell ${desktopSidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
      <Sidebar
        notes={notes}
        categories={categories}
        selectedNoteId={selectedNote?.id}
        isHome={route.home}
        mobileOpen={mobileOpen}
        backupStatus={backup}
        onCloseMobile={() => setMobileOpen(false)}
        onHome={() => { window.location.hash = '#/home'; }}
        onOpen={openNote}
        onNew={(categoryId) => void newNote(categoryId ?? null)}
        onSearch={() => setSearchMode('global')}
        onSettings={() => setSettingsOpen(true)}
        onTrash={() => setTrashOpen(true)}
        deletedCount={deletedNotes.length}
      />
      <main className="main-shell">
        <header className="topbar">
          <button className="icon-button mobile-menu" aria-label="切换侧栏" aria-controls="note-sidebar" onClick={() => {
            if (window.matchMedia('(max-width: 760px)').matches) setMobileOpen((open) => !open);
            else setDesktopSidebarCollapsed((collapsed) => !collapsed);
          }}><Menu size={20} /></button>
          <div className="breadcrumb">
            <button onClick={() => { window.location.hash = '#/home'; }}><Home size={14} />首页</button>
            {selectedNote && <><span>/</span><strong>{selectedNote.title}</strong></>}
          </div>
          <div className="topbar-actions">
            <a className="github-link" href="https://github.com/AlphaZx-CJY/markdown-notes" target="_blank" rel="noopener noreferrer" aria-label="在 GitHub 中打开开源项目" title="在 GitHub 中打开开源项目"><GitFork size={17} /><span>GitHub</span></a>
            <button className="topbar-search" onClick={() => setSearchMode('quick')}><Search size={16} /><span>快速打开</span><kbd>Ctrl K</kbd></button>
            <button className="icon-button topbar-new" aria-label="新建笔记" onClick={() => void newNote()}><Plus size={19} /></button>
            <button className="icon-button" aria-label="应用设置" title="应用设置" onClick={() => setSettingsOpen(true)}><Settings size={18} /></button>
          </div>
        </header>
        <div className="main-content">
          {route.home ? (
            <Dashboard notes={notes} categories={categories} stats={stats} activity={activity} onOpen={openNote} onQuickOpen={() => setSearchMode('quick')} onNew={() => void newNote()} />
          ) : selectedNote ? (
            <Suspense fallback={<div className="loading-screen"><span>正在铺开笔记…</span><i /></div>}>
              <NoteWorkspace key={selectedNote.id} note={selectedNote} notes={notes} categories={categories} jumpRequest={jumpRequest} blogSettings={settings?.blog} blogToken={blogToken} onBlogTokenChange={setBlogToken} onOpenSettings={() => setSettingsOpen(true)} onHome={() => { window.location.hash = '#/home'; }} onOpen={openNote} />
            </Suspense>
          ) : (
            <div className="error-state"><AlertTriangle size={30} /><h1>这篇笔记不存在</h1><p>它可能已被删除，或当前链接来自另一个浏览器。</p><button className="button button-primary" onClick={() => { window.location.hash = '#/home'; }}>返回首页</button></div>
          )}
        </div>
      </main>
      {searchMode === 'quick' && <CommandCenter notes={notes} categories={categories} currentNote={selectedNote} onClose={() => setSearchMode(null)} onOpen={openNote} onCommand={(commandId) => void executeCommand(commandId)} />}
      {searchMode === 'global' && <GlobalSearchDialog notes={notes} categories={categories} quickOpen={false} onClose={() => setSearchMode(null)} onOpen={openNote} />}
      <Suspense fallback={<div className="modal-backdrop"><div className="modal-panel dialog-loading" role="status">正在加载设置…</div></div>}>
        {settingsOpen && settings && <SettingsDialog settings={settings} backupStatus={backup} onSync={backup.syncNow} blogToken={blogToken} onBlogTokenChange={setBlogToken} onClose={() => setSettingsOpen(false)} />}
      </Suspense>
      {trashOpen && <RecycleBinDialog
        notes={deletedNotes}
        categories={categories}
        onRestore={async (noteId) => {
          try {
            await restoreNote(noteId);
            showToast('笔记已恢复');
          } catch (error) {
            showToast(error instanceof Error ? error.message : '恢复失败', 'error');
          }
        }}
        onPurge={async (noteId) => {
          try {
            await purgeNote(noteId);
            showToast('已彻底删除');
          } catch (error) {
            showToast(error instanceof Error ? error.message : '删除失败', 'error');
          }
        }}
        onEmpty={async () => {
          try {
            await emptyRecycleBin();
            showToast('回收站已清空');
          } catch (error) {
            showToast(error instanceof Error ? error.message : '清空失败', 'error');
          }
        }}
        onClose={() => setTrashOpen(false)}
      />}
      <ToastHost />
    </div>
  );
}
