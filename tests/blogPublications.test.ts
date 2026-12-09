import Dexie from 'dexie';
import { beforeEach, describe, expect, it } from 'vitest';
import { blogPublicationId, getBlogPublication, listBlogPublications } from '../src/lib/blogPublications';
import { db, NotesDatabase } from '../src/lib/db';
import type { BlogPublication } from '../src/types';
import { resetDatabase } from './helpers';

const settings = { repository: 'AlphaZx-CJY/blog', branch: 'main' };
const publication: BlogPublication = {
  id: '',
  noteId: 'note-1',
  ...settings,
  slug: 'hello',
  postPath: 'posts/hello.md',
  remotePostSha: 'blob-sha',
  commitSha: 'commit-sha',
  commitUrl: 'https://github.com/AlphaZx-CJY/blog/commit/commit-sha',
  firstPublishedAt: 1,
  lastPublishedAt: 1,
  lastContentHash: 'hash',
  metadata: { title: '文章', date: '2026-12-09', category: '随笔记', tags: [], summary: '摘要' },
};
publication.id = blogPublicationId(publication.noteId, settings);

describe('博客发布映射', () => {
  beforeEach(resetDatabase);

  it('按目标仓库和分支隔离笔记映射', async () => {
    await db.publications.put(publication);
    await db.publications.put({ ...publication, id: blogPublicationId(publication.noteId, { ...settings, branch: 'draft' }), branch: 'draft' });
    expect(await getBlogPublication('note-1', settings)).toMatchObject({ slug: 'hello', remotePostSha: 'blob-sha' });
    expect(await listBlogPublications(settings)).toHaveLength(1);
    expect(JSON.stringify(await db.publications.toArray())).not.toContain('token');
  });

  it('v2 数据升级后保留笔记并创建发布表', async () => {
    const name = `blog-migration-${crypto.randomUUID()}`;
    const legacy = new Dexie(name);
    legacy.version(1).stores({ notes: 'id, categoryId, updatedAt, pinned, pinnedAt', settings: 'key' });
    legacy.version(2).stores({ notes: 'id, categoryId, updatedAt, pinned, pinnedAt, deletedAt' });
    await legacy.open();
    await legacy.table('notes').add({ id: 'legacy-note', title: '旧数据', content: '保留', categoryId: null, pinned: false, pinnedAt: null, createdAt: 1, updatedAt: 1, revision: 1, deletedAt: null });
    legacy.close();

    const migrated = new NotesDatabase(name);
    await migrated.open();
    expect((await migrated.notes.get('legacy-note'))?.content).toBe('保留');
    expect(await migrated.publications.count()).toBe(0);
    await migrated.delete();
  });
});
