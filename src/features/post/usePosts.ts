// Drafts are stored in Supabase; publish/schedule uploads media then writes the post row.
import { useCallback, useEffect, useState } from 'react';
import { deletePost, fetchMyPosts, savePost, type PostInput } from '../../lib/api';
import type { MediaEdit } from '../editor/edit';

export interface PostDraft { id: string; kind: 'photos' | 'video'; sources: string[]; caption: string; scheduleAt?: number; edit?: MediaEdit; remote?: boolean }

export function usePosts() {
  const [drafts, setDrafts] = useState<PostDraft[]>([]);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    try {
      const rows = await fetchMyPosts('draft');
      setDrafts(rows.map((r) => ({ id: r.id, kind: r.kind, sources: r.media_urls, caption: r.caption, edit: r.edit ?? undefined, remote: true })));
    } catch { /* not signed in / offline: keep list */ }
    setLoading(false);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const toInput = (p: PostDraft): PostInput => ({ id: p.remote ? p.id : undefined, kind: p.kind, sources: p.sources, caption: p.caption, edit: p.edit, scheduleAt: p.scheduleAt });
  return {
    drafts, loading, refresh,
    saveDraft: async (p: PostDraft) => { await savePost(toInput(p), 'draft'); await refresh(); },
    deleteDraft: async (id: string) => { await deletePost(id); setDrafts((d) => d.filter((x) => x.id !== id)); },
    publish: async (p: PostDraft) => { const r = await savePost(toInput(p), 'publish'); await refresh(); return r as 'scheduled' | 'posted'; },
  };
}
