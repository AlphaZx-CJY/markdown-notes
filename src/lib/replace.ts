import type { EditorView } from '@codemirror/view';
import { replaceAll, replaceNext, SearchQuery, setSearchQuery } from '@codemirror/search';

export function replaceInEditor(
  view: EditorView,
  search: string,
  replacement: string,
  all: boolean,
): number {
  if (!search) return 0;
  const query = new SearchQuery({ search, replace: replacement, literal: true });
  const countCursor = query.getCursor(view.state.doc);
  let matches = 0;
  while (!countCursor.next().done) matches += 1;
  if (!matches) return 0;

  view.dispatch({ effects: setSearchQuery.of(query) });
  if (all) {
    replaceAll(view);
    return matches;
  }

  const cursor = query.getCursor(view.state.doc, view.state.selection.main.to);
  const next = cursor.next();
  if (next.done) return 0;
  view.dispatch({ selection: { anchor: next.value.from, head: next.value.to } });
  return replaceNext(view) ? 1 : 0;
}
