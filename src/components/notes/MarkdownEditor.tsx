import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';
import { minimalSetup } from 'codemirror';
import { markdown } from '@codemirror/lang-markdown';
import { bracketMatching, indentOnInput } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import {
  EditorView,
  highlightActiveLine,
  keymap,
  placeholder,
} from '@codemirror/view';
import { indentWithTab } from '@codemirror/commands';
import { autocompletion, completionKeymap, startCompletion, type CompletionContext } from '@codemirror/autocomplete';
import {
  findNext,
  findPrevious,
  SearchQuery,
  search,
  setSearchQuery,
} from '@codemirror/search';
import type { Asset, Note } from '../../types';
import { createLivePreview, refreshLivePreview } from './livePreview';
import { replaceInEditor } from '../../lib/replace';
import { applyMarkdownFormat, type FormatKind } from '../../lib/editorFormat';

export interface MarkdownEditorHandle {
  insert: (text: string) => void;
  selectAll: () => void;
  jumpTo: (line: number, column?: number) => void;
  search: (query: string, direction?: 1 | -1) => void;
  countMatches: (query: string) => number;
  replace: (query: string, replacement: string, all: boolean) => number;
  format: (kind: FormatKind) => void;
  focus: () => void;
}

interface MarkdownEditorProps {
  value: string;
  currentNoteId: string;
  notes: Note[];
  assets: Asset[];
  onChange: (value: string) => void;
  onMediaFiles: (files: File[]) => Promise<string[]>;
  onSaveVersion: () => void;
  onGoToLine: () => void;
  onPageSearch: () => void;
}

export const MarkdownEditor = forwardRef<MarkdownEditorHandle, MarkdownEditorProps>(function MarkdownEditor(
  { value, currentNoteId, notes, assets, onChange, onMediaFiles, onSaveVersion, onGoToLine, onPageSearch },
  ref,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const applyingExternalValueRef = useRef(false);
  const notesRef = useRef(notes);
  const assetsRef = useRef(assets);
  const assetUrlsRef = useRef(new Map<string, string>());
  const callbacksRef = useRef({ onChange, onMediaFiles, onSaveVersion, onGoToLine, onPageSearch });
  notesRef.current = notes;
  assetsRef.current = assets;
  callbacksRef.current = { onChange, onMediaFiles, onSaveVersion, onGoToLine, onPageSearch };

  const getAssetUrl = (assetId: string): string | null => {
    const cached = assetUrlsRef.current.get(assetId);
    if (cached) return cached;
    const asset = assetsRef.current.find((candidate) => candidate.id === assetId);
    if (!asset) return null;
    const url = URL.createObjectURL(asset.blob);
    assetUrlsRef.current.set(assetId, url);
    return url;
  };

  const insertAt = (text: string, from?: number, to?: number) => {
    const view = viewRef.current;
    if (!view) return;
    const selection = view.state.selection.main;
    const start = from ?? selection.from;
    const end = to ?? (from === undefined ? selection.to : from);
    view.dispatch({
      changes: { from: start, to: end, insert: text },
      selection: { anchor: start + text.length },
      scrollIntoView: true,
    });
    view.focus();
  };

  useImperativeHandle(ref, () => ({
    insert: (text) => insertAt(text),
    selectAll: () => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } });
      view.focus();
    },
    jumpTo: (lineNumber, column = 1) => {
      const view = viewRef.current;
      if (!view) return;
      const safeLine = Math.max(1, Math.min(lineNumber, view.state.doc.lines));
      const line = view.state.doc.line(safeLine);
      const position = Math.min(line.from + column - 1, line.to);
      view.dispatch({
        selection: { anchor: position },
        effects: EditorView.scrollIntoView(position, { y: 'center' }),
      });
      view.focus();
    },
    search: (query, direction = 1) => {
      const view = viewRef.current;
      if (!view || !query) return;
      view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: query, literal: true })) });
      if (direction === 1) findNext(view);
      else findPrevious(view);
    },
    countMatches: (query) => {
      const view = viewRef.current;
      if (!view || !query) return 0;
      const cursor = new SearchQuery({ search: query, literal: true }).getCursor(view.state.doc);
      let count = 0;
      while (!cursor.next().done) count += 1;
      return count;
    },
    replace: (query, replacement, all) => {
      const view = viewRef.current;
      if (!view) return 0;
      return replaceInEditor(view, query, replacement, all);
    },
    format: (kind) => {
      const view = viewRef.current;
      if (view) applyMarkdownFormat(view, kind);
    },
    focus: () => viewRef.current?.focus(),
  }));

  useEffect(() => {
    if (!hostRef.current) return;
    const mediaHandler = async (files: File[], position?: number) => {
      const snippets = await callbacksRef.current.onMediaFiles(files);
      if (snippets.length) insertAt(`\n${snippets.join('\n\n')}\n`, position, position);
    };
    const view = new EditorView({
      parent: hostRef.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          minimalSetup,
          highlightActiveLine(),
          bracketMatching(),
          indentOnInput(),
          markdown(),
          search({ top: true }),
          createLivePreview({ getNotes: () => notesRef.current, getAssetUrl }),
          autocompletion({
            override: [
              (context: CompletionContext) => {
                const match = /\[\[([^\]\n]*)$/.exec(context.state.sliceDoc(0, context.pos));
                if (!match) return null;
                const query = match[1].toLocaleLowerCase('zh-CN');
                const from = context.pos - match[0].length;
                return {
                  from,
                  filter: false,
                  options: notesRef.current
                    .filter((note) => note.id !== currentNoteId && note.title.toLocaleLowerCase('zh-CN').includes(query))
                    .slice(0, 12)
                    .map((note) => ({
                      label: note.title,
                      detail: '关联笔记',
                      apply: (view, _completion, from, to) => {
                        const insert = `[[${note.id}|${note.title.replace(/[\]\n]/g, ' ')}]]`;
                        const hasAutoClosingBrackets = view.state.doc.sliceString(to, to + 2) === ']]';
                        view.dispatch({
                          changes: { from, to: hasAutoClosingBrackets ? to + 2 : to, insert },
                          selection: { anchor: from + insert.length },
                        });
                      },
                    })),
                };
              },
            ],
          }),
          placeholder('从这里开始，让想法慢慢长成…'),
          keymap.of([
            ...completionKeymap,
            { key: 'Mod-s', run: () => { callbacksRef.current.onSaveVersion(); return true; } },
            { key: 'Mod-g', run: () => { callbacksRef.current.onGoToLine(); return true; } },
            { key: 'Mod-f', run: () => { callbacksRef.current.onPageSearch(); return true; } },
            indentWithTab,
          ]),
          EditorView.lineWrapping,
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !applyingExternalValueRef.current) {
              callbacksRef.current.onChange(update.state.doc.toString());
            }
          }),
          EditorView.domEventHandlers({
            keyup: (event, editor) => {
              if (event.key === '[') startCompletion(editor);
            },
            paste: (event, editor) => {
              const files = Array.from(event.clipboardData?.files ?? []).filter(
                (file) => file.type.startsWith('image/') || file.type.startsWith('video/'),
              );
              if (!files.length) return;
              event.preventDefault();
              void mediaHandler(files, editor.state.selection.main.from);
            },
            drop: (event, editor) => {
              const files = Array.from(event.dataTransfer?.files ?? []).filter(
                (file) => file.type.startsWith('image/') || file.type.startsWith('video/'),
              );
              if (!files.length) return;
              event.preventDefault();
              const position = editor.posAtCoords({ x: event.clientX, y: event.clientY }) ?? editor.state.selection.main.from;
              void mediaHandler(files, position);
            },
          }),
          EditorView.theme({
            '&': { height: '100%', fontSize: '15px' },
            '.cm-scroller': { fontFamily: '"JetBrains Mono", "Microsoft YaHei UI", monospace', lineHeight: '1.85' },
            '.cm-content': { maxWidth: '880px', padding: '34px 24px 180px' },
            '.cm-gutters': { border: 'none', background: 'transparent', color: '#a3a3a3' },
            '.cm-activeLine': { background: 'rgba(0, 0, 0, 0.03)' },
            '.cm-activeLineGutter': { background: 'transparent', color: '#525252' },
            '&.cm-focused': { outline: 'none' },
          }),
        ],
      }),
    });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
      window.setTimeout(() => {
        assetUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
        assetUrlsRef.current.clear();
      }, 1000);
    };
    // The workspace keys this editor by note ID, so initialization happens once per note.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (view) refreshLivePreview(view);
  }, [assets, notes]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      applyingExternalValueRef.current = true;
      view.dispatch({ changes: { from: 0, to: current.length, insert: value } });
      applyingExternalValueRef.current = false;
    }
  }, [value]);

  return <div className="code-editor live-editor" ref={hostRef} aria-label="Markdown 即时渲染编辑器" />;
});
