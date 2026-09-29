// Drafts, scheduled and published user posts (local only; mirrors web publishWithOptions/saveDraft).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';

import type { MediaEdit } from '../editor/edit';

export interface PostDraft { id: string; kind: 'photos' | 'video'; sources: string[]; caption: string; scheduleAt?: number; edit?: MediaEdit }

const KEY = 'beetook_posts_v1';
type Store = { drafts: PostDraft[]; scheduled: PostDraft[]; published: PostDraft[] };
const EMPTY: Store = { drafts: [], scheduled: [], published: [] };

export function usePosts() {
  const [store, setStore] = useState<Store>(EMPTY);
  useEffect(() => {
    AsyncStorage.getItem(KEY).then((raw) => { if (raw) try { setStore({ ...EMPTY, ...JSON.parse(raw) }); } catch { /* ignore */ } });
  }, []);
  const update = useCallback((fn: (s: Store) => Store) => {
    setStore((prev) => { const next = fn(prev); AsyncStorage.setItem(KEY, JSON.stringify(next)); return next; });
  }, []);

  // Move due scheduled posts to published.
  useEffect(() => {
    const t = setInterval(() => update((s) => {
      const due = s.scheduled.filter((p) => (p.scheduleAt ?? 0) <= Date.now());
      return due.length ? { ...s, scheduled: s.scheduled.filter((p) => !due.includes(p)), published: [...due, ...s.published] } : s;
    }), 5000);
    return () => clearInterval(t);
  }, [update]);

  const without = (list: PostDraft[], id: string) => list.filter((p) => p.id !== id);
  return {
    ...store,
    saveDraft: (p: PostDraft) => update((s) => ({ ...s, drafts: [p, ...without(s.drafts, p.id)] })),
    deleteDraft: (id: string) => update((s) => ({ ...s, drafts: without(s.drafts, id) })),
    publish: (p: PostDraft): 'scheduled' | 'posted' => {
      const scheduled = !!p.scheduleAt && p.scheduleAt > Date.now();
      update((s) => ({
        drafts: without(s.drafts, p.id),
        scheduled: scheduled ? [p, ...s.scheduled] : s.scheduled,
        published: scheduled ? s.published : [p, ...s.published],
      }));
      return scheduled ? 'scheduled' : 'posted';
    },
  };
}
