// Drafts are stored in Supabase; publish/schedule uploads media then writes the post row.
import { useCallback, useEffect, useState } from 'react';
import { deletePost, fetchMyPosts, savePost, type PostInput } from '../../lib/api';
import { DEFAULT_PUBLISH_OPTIONS, type PublishOptions } from './PostOptions';
import type { MediaEdit } from '../editor/edit';

export interface PostDraft { id: string; kind: 'photos' | 'video'; sources: string[]; caption: string; captionHtml?: string; options?: PublishOptions; scheduleAt?: number; edit?: MediaEdit; remote?: boolean }

export function usePosts() {
  const [drafts, setDrafts] = useState<PostDraft[]>([]);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    try {
      const rows = await fetchMyPosts('draft');
      setDrafts(rows.map((r) => ({ id: r.id, kind: r.kind, sources: r.media_urls, caption: r.caption, captionHtml: r.caption_html || r.caption, edit: r.edit ?? undefined, remote: true,
        options: { ...DEFAULT_PUBLISH_OPTIONS, thumbnail: r.thumbnail_url ?? null, privacy: r.privacy ?? 'everyone', download: r.allow_download ?? true,
          comments: r.allow_comments ?? true, duet: r.allow_duet ?? true, ageRestricted: r.age_restricted ?? false, location: r.location ?? '' } })));
    } catch { /* not signed in / offline: keep list */ }
    setLoading(false);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const toInput = (p: PostDraft): PostInput => ({ id: p.remote ? p.id : undefined, kind: p.kind, sources: p.sources, caption: p.caption, captionHtml: p.captionHtml ?? p.caption, edit: p.edit, scheduleAt: p.scheduleAt,
    settings: (({ scheduleAt: _s, ...rest }) => rest)(p.options ?? DEFAULT_PUBLISH_OPTIONS) });
  return {
    drafts, loading, refresh,
    saveDraft: async (p: PostDraft) => { await savePost(toInput(p), 'draft'); await refresh(); },
    deleteDraft: async (id: string) => { await deletePost(id); setDrafts((d) => d.filter((x) => x.id !== id)); },
    publish: async (p: PostDraft, onProgress?: (done: number, total: number) => void) => { const r = await savePost(toInput(p), 'publish', onProgress); await refresh(); return r as 'scheduled' | 'posted'; },
  };
}
