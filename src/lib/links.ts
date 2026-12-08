import type { Note, NoteLink } from '../types';

const WIKI_LINK_PATTERN = /\[\[([^|\]\n]+)(?:\|([^\]\n]+))?\]\]/g;

export function parseNoteLinks(content: string): NoteLink[] {
  const links: NoteLink[] = [];
  for (const [lineIndex, line] of content.split('\n').entries()) {
    for (const match of line.matchAll(WIKI_LINK_PATTERN)) {
      links.push({
        targetId: match[1].trim(),
        label: match[2]?.trim() || match[1].trim(),
        line: lineIndex + 1,
        raw: match[0],
      });
    }
  }
  return links;
}

export function getOutgoingLinks(note: Note | undefined, notes: Note[]) {
  if (!note) return [];
  return parseNoteLinks(note.content).map((link) => ({
    ...link,
    target: notes.find((candidate) => candidate.id === link.targetId),
  }));
}

export function getBacklinks(noteId: string, notes: Note[]) {
  return notes
    .filter((note) => note.id !== noteId)
    .flatMap((note) =>
      parseNoteLinks(note.content)
        .filter((link) => link.targetId === noteId)
        .map((link) => ({ ...link, source: note })),
    );
}

export function remapNoteReferences(content: string, idMap: Map<string, string>): string {
  let result = content.replace(WIKI_LINK_PATTERN, (raw, id: string, label?: string) => {
    const nextId = idMap.get(id.trim());
    if (!nextId) return raw;
    return `[[${nextId}${label ? `|${label}` : ''}]]`;
  });
  for (const [oldId, newId] of idMap) {
    result = result.replaceAll(`asset:${oldId}`, `asset:${newId}`);
  }
  return result;
}
