import { File as NodeFile } from 'node:buffer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { syncDirectoryNow } from '../src/lib/directoryBackup';
import { db } from '../src/lib/db';
import { createNote, deleteNote, initializeDatabase, saveNoteEdit } from '../src/lib/notes';
import { resetDatabase } from './helpers';

class MemoryFileHandle {
  constructor(readonly owner: MemoryDirectory, readonly name: string) {}
  async getFile(): Promise<File> {
    const file = this.owner.files.get(this.name);
    if (!file) throw new DOMException('Not found', 'NotFoundError');
    return file;
  }
  async createWritable() {
    let data: string | Blob = '';
    return {
      write: async (chunk: string | Blob) => { data = chunk; },
      close: async () => {
        this.owner.files.set(this.name, new NodeFile([data as never], this.name) as unknown as File);
      },
      abort: async () => undefined,
    };
  }
}

class MemoryDirectory {
  directories = new Map<string, MemoryDirectory>();
  files = new Map<string, File>();
  name = 'memory';
  kind = 'directory';
  permission: PermissionState = 'granted';

  async queryPermission() { return this.permission; }
  async requestPermission() { return this.permission; }
  async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<MemoryDirectory> {
    let directory = this.directories.get(name);
    if (!directory && options?.create) {
      directory = new MemoryDirectory();
      directory.name = name;
      this.directories.set(name, directory);
    }
    if (!directory) throw new DOMException('Not found', 'NotFoundError');
    return directory;
  }
  async getFileHandle(name: string, options?: { create?: boolean }): Promise<MemoryFileHandle> {
    if (!this.files.has(name) && !options?.create) throw new DOMException('Not found', 'NotFoundError');
    return new MemoryFileHandle(this, name);
  }
  async removeEntry(name: string) {
    if (!this.files.delete(name) && !this.directories.delete(name)) throw new DOMException('Not found', 'NotFoundError');
  }
  flatten(prefix = ''): Map<string, File> {
    const result = new Map<string, File>();
    for (const [name, file] of this.files) result.set(`${prefix}${name}`, file);
    for (const [name, directory] of this.directories) {
      for (const [path, file] of directory.flatten(`${prefix}${name}/`)) result.set(path, file);
    }
    return result;
  }
}

function preserveDirectoryHandle(root: MemoryDirectory): void {
  const originalGet = db.settings.get.bind(db.settings);
  vi.spyOn(db.settings, 'get').mockImplementation((async (key: string) => {
    const value = await originalGet(key);
    if (key === 'app' && value) {
      return { ...value, directoryHandle: root as unknown as FileSystemDirectoryHandle };
    }
    return value;
  }) as never);
}

describe('单向本地目录备份', () => {
  beforeEach(resetDatabase);

  it('写入可读 Markdown 与清单，并将删除内容移入回收区', async () => {
    await initializeDatabase();
    const root = new MemoryDirectory();
    const settings = (await db.settings.get('app'))!;
    await db.settings.put({ ...settings, directoryHandle: root as unknown as FileSystemDirectoryHandle, backupDirectoryName: '测试目录' });
    preserveDirectoryHandle(root);
    const note = await createNote();
    await saveNoteEdit(note, '目录测试', '# 持久化内容');
    expect(await syncDirectoryNow()).toBe(true);
    let files = root.flatten();
    const manifest = JSON.parse(await files.get('manifest.json')!.text());
    expect(manifest.application).toBe('markdown-notes');
    expect(await files.get(`notes/${note.id}/note.md`)!.text()).toContain('# 持久化内容');

    await deleteNote(note.id);
    expect(await syncDirectoryNow()).toBe(true);
    files = root.flatten();
    expect(files.has(`notes/${note.id}/note.md`)).toBe(false);
    expect([...files.keys()].some((path) => path.startsWith('_trash/') && path.endsWith(`notes/${note.id}/note.md`))).toBe(true);
  });

  it('权限未授予时不写文件，也不删除浏览器数据', async () => {
    await initializeDatabase();
    const root = new MemoryDirectory();
    root.permission = 'prompt';
    const settings = (await db.settings.get('app'))!;
    await db.settings.put({ ...settings, directoryHandle: root as unknown as FileSystemDirectoryHandle });
    preserveDirectoryHandle(root);
    const before = await db.notes.count();
    expect(await syncDirectoryNow()).toBe(false);
    expect(root.flatten().size).toBe(0);
    expect(await db.notes.count()).toBe(before);
  });
});
