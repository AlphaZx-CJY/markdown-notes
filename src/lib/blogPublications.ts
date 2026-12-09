import { db } from './db';
import type { BlogPublication, BlogSettings } from '../types';

export function blogPublicationId(noteId: string, settings: Pick<BlogSettings, 'repository' | 'branch'>): string {
  return `${settings.repository}/${settings.branch}#${noteId}`;
}

export async function getBlogPublication(noteId: string, settings: Pick<BlogSettings, 'repository' | 'branch'>): Promise<BlogPublication | undefined> {
  return db.publications.get(blogPublicationId(noteId, settings));
}

export async function listBlogPublications(settings: Pick<BlogSettings, 'repository' | 'branch'>): Promise<BlogPublication[]> {
  const records = await db.publications.where('repository').equals(settings.repository).toArray();
  return records.filter((record) => record.branch === settings.branch);
}
