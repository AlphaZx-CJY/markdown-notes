import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  Command as CommandIcon,
  Download,
  FilePlus2,
  FileText,
  History,
  ListTodo,
  Search,
  Settings,
  Trash2,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { searchNotes } from '../../lib/search';
import { excerpt } from '../../lib/utils';
import type { Category, Note, SearchResult } from '../../types';
import { Modal } from '../Modal';

export type CommandCenterCommandId =
  | 'new-note'
  | 'template-daily'
  | 'template-meeting'
  | 'template-reading'
  | 'template-task'
  | 'save-version'
  | 'export-current'
  | 'open-trash'
  | 'open-settings';

export interface CommandCenterProps {
  notes: Note[];
  categories: Category[];
  currentNote?: Note;
  onOpen: (noteId: string, line?: number, column?: number) => void;
  onCommand: (commandId: CommandCenterCommandId) => void;
  onClose: () => void;
}

interface CommandDefinition {
  id: CommandCenterCommandId;
  title: string;
  description: string;
  icon: LucideIcon;
  common?: boolean;
  requiresCurrentNote?: boolean;
}

interface CommandItem {
  key: string;
  kind: 'command';
  command: CommandDefinition;
  disabled: boolean;
}

interface NoteItem {
  key: string;
  kind: 'note';
  result: SearchResult;
}

type CommandCenterItem = CommandItem | NoteItem;

const COMMANDS: CommandDefinition[] = [
  { id: 'new-note', title: '新建笔记', description: '创建一篇空白 Markdown 笔记', icon: FilePlus2, common: true },
  { id: 'template-daily', title: '日记模板', description: '生成今日待办、记录与回顾', icon: CalendarDays, common: true },
  { id: 'template-meeting', title: '会议记录模板', description: '整理主题、参会人、议题与行动项', icon: Users },
  { id: 'template-reading', title: '阅读笔记模板', description: '记录书名、作者、进度、摘录与思考', icon: BookOpen },
  { id: 'template-task', title: '任务清单模板', description: '管理优先级、待办、等待与备注', icon: ListTodo, common: true },
  { id: 'save-version', title: '保存当前版本', description: '为当前笔记创建一个手动版本', icon: History, common: true, requiresCurrentNote: true },
  { id: 'export-current', title: '导出当前笔记', description: '将当前笔记导出为 Markdown 文件', icon: Download, requiresCurrentNote: true },
  { id: 'open-trash', title: '打开回收站', description: '查看和恢复已删除的笔记', icon: Trash2 },
  { id: 'open-settings', title: '打开设置', description: '管理存储、备份与应用选项', icon: Settings, common: true },
];

function Highlight({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>;
  const index = text.toLocaleLowerCase('zh-CN').indexOf(query.toLocaleLowerCase('zh-CN'));
  if (index < 0) return <>{text}</>;
  return <>{text.slice(0, index)}<mark>{text.slice(index, index + query.length)}</mark>{text.slice(index + query.length)}</>;
}

function isDisabled(item: CommandCenterItem): boolean {
  return item.kind === 'command' && item.disabled;
}

export function CommandCenter({ notes, categories, currentNote, onOpen, onCommand, onClose }: CommandCenterProps) {
  const [query, setQuery] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const normalizedQuery = query.trim();
  const commandMode = normalizedQuery.startsWith('>');
  const categoryMap = useMemo(() => new Map(categories.map((category) => [category.id, category])), [categories]);

  const visibleCommands = useMemo<CommandDefinition[]>(() => {
    if (normalizedQuery && !commandMode) return [];
    const commands = commandMode ? COMMANDS : COMMANDS.filter((command) => command.common);
    const commandQuery = commandMode ? normalizedQuery.slice(1).trim().toLocaleLowerCase('zh-CN') : '';
    if (!commandQuery) return commands;
    return commands.filter((command) => `${command.id} ${command.title} ${command.description}`
      .toLocaleLowerCase('zh-CN')
      .includes(commandQuery));
  }, [commandMode, normalizedQuery]);

  const results = useMemo<SearchResult[]>(() => {
    if (commandMode) return [];
    if (normalizedQuery) return searchNotes(notes, normalizedQuery, categoryId || null);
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
  }, [categoryId, commandMode, normalizedQuery, notes]);

  const items = useMemo<CommandCenterItem[]>(() => [
    ...visibleCommands.map((command): CommandItem => ({
      key: `command:${command.id}`,
      kind: 'command',
      command,
      disabled: command.requiresCurrentNote === true && !currentNote,
    })),
    ...results.map((result, index): NoteItem => ({
      key: `note:${result.noteId}:${result.line ?? 'title'}:${index}`,
      kind: 'note',
      result,
    })),
  ], [currentNote, results, visibleCommands]);
  const enabledItems = useMemo(() => items.filter((item) => !isDisabled(item)), [items]);
  const safeActive = Math.min(activeIndex, Math.max(0, enabledItems.length - 1));
  const activeKey = enabledItems[safeActive]?.key;

  const runCommand = (command: CommandDefinition) => {
    if (command.requiresCurrentNote && !currentNote) return;
    onCommand(command.id);
    onClose();
  };

  const openResult = (result: SearchResult) => {
    onOpen(result.noteId, result.line ?? undefined, result.column || undefined);
    onClose();
  };

  const activateItem = (item: CommandCenterItem) => {
    if (item.kind === 'command') runCommand(item.command);
    else openResult(item.result);
  };

  const selectItem = (key: string) => {
    const index = enabledItems.findIndex((item) => item.key === key);
    if (index >= 0) setActiveIndex(index);
  };

  return (
    <Modal title="命令中心" eyebrow="COMMAND CENTER · CTRL K" onClose={onClose} wide className="command-center-modal">
      <div className="filter-row">
        <div className="search-dialog-input">
          {commandMode ? <CommandIcon size={19} /> : <Search size={19} />}
          <input
            autoFocus
            value={query}
            placeholder="搜索笔记，或输入 > 使用命令…"
            aria-label="搜索笔记或命令"
            onChange={(event) => { setQuery(event.target.value); setActiveIndex(0); }}
            onKeyDown={(event) => {
              if (!enabledItems.length) return;
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActiveIndex(Math.min(enabledItems.length - 1, safeActive + 1));
              }
              if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActiveIndex(Math.max(0, safeActive - 1));
              }
              if (event.key === 'Enter') {
                event.preventDefault();
                const activeItem = enabledItems[safeActive];
                if (activeItem) activateItem(activeItem);
              }
            }}
          />
          <kbd>↵ 选择</kbd>
        </div>
        <select
          aria-label="按分类筛选"
          title={categoryMap.get(categoryId)?.name ?? '全部分类'}
          value={categoryId}
          onChange={(event) => { setCategoryId(event.target.value); setActiveIndex(0); }}
        >
          <option value="">全部分类</option>
          {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
        </select>
      </div>

      <div className="search-results command-center-results">
        {visibleCommands.length > 0 && <div className="section-heading">命令与模板 · 输入 &gt; 查看更多</div>}
        {visibleCommands.map((command) => {
          const key = `command:${command.id}`;
          const disabled = command.requiresCurrentNote === true && !currentNote;
          const Icon = command.icon;
          return (
            <button
              type="button"
              className={`search-result command-center-command ${key === activeKey ? 'active' : ''}`}
              key={key}
              disabled={disabled}
              title={disabled ? '请先打开一篇笔记' : command.description}
              onMouseEnter={() => selectItem(key)}
              onClick={() => runCommand(command)}
            >
              <Icon size={18} />
              <span className="search-result-content">
                <span className="search-result-title">{command.title}<small>{command.id}</small></span>
                <span className="search-result-snippet">{disabled ? `${command.description}（请先打开一篇笔记）` : command.description}</span>
              </span>
              <ArrowUpRight size={16} />
            </button>
          );
        })}

        {results.length > 0 && <div className="section-heading">{normalizedQuery ? '笔记搜索结果' : '最近笔记'}</div>}
        {results.map((result, index) => {
          const key = `note:${result.noteId}:${result.line ?? 'title'}:${index}`;
          const category = result.categoryId ? categoryMap.get(result.categoryId) : undefined;
          return (
            <button
              type="button"
              className={`search-result ${key === activeKey ? 'active' : ''}`}
              title={result.line ? '打开笔记并跳转到匹配行' : '打开笔记'}
              key={key}
              onMouseEnter={() => selectItem(key)}
              onClick={() => openResult(result)}
            >
              <FileText size={18} />
              <span className="search-result-content">
                <span className="search-result-title"><Highlight text={result.noteTitle} query={normalizedQuery} /><small>{category?.name ?? '未分类'}</small></span>
                <span className="search-result-snippet">{result.line && <b>{result.line}:{result.column}</b>}<Highlight text={result.snippet} query={normalizedQuery} /></span>
              </span>
              <ArrowUpRight size={16} />
            </button>
          );
        })}

        {commandMode && !visibleCommands.length && <div className="empty-state compact"><CommandIcon size={26} /><h3>没有匹配的命令</h3><p>输入 &gt; 查看全部命令，或尝试命令名称与 ID。</p></div>}
        {!commandMode && normalizedQuery && !results.length && <div className="empty-state compact"><Search size={26} /><h3>没有找到“{normalizedQuery}”</h3><p>试试更短的关键词，或切换到全部分类。</p></div>}
        {!commandMode && !normalizedQuery && !results.length && <div className="empty-state compact"><FileText size={26} /><h3>暂无最近笔记</h3><p>使用“新建笔记”或模板命令开始记录。</p></div>}
      </div>
    </Modal>
  );
}
