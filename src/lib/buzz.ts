// Buzz: a one-line text that promotes a live inside every other running live. 1000 coins = 3 showings of 10 s, all phones at
// the same moment (the server books the times). Coins of showings that never ran come back when the live ends early.
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase, T } from './supabase';
import { fetchLiveRoomById, fetchMiniProfiles, subscribeTables, type LiveRoom, type MiniProfile } from './api';
import { useActiveInterval } from './appActive';
import { observeServerTime, serverNow } from './serverClock';

const P = 'app_9e1318caf6_';
const TABLE = `${P}buzz`;
export const BUZZ_PRICE = 1000;
export const BUZZ_MAX = 80;
export const BUZZ_SHOWS = 3;
const SHOW_MS = 10_000;

export interface Buzz { id: string; user_id: string; room_id: string; body: string; coins: number; shows: string[]; ends_at: string; joins: number; refunded: number; hidden: boolean; created_at: string }
export interface BuzzShow { buzz: Buzz; room: LiveRoom; host?: MiniProfile; until: number }

const fail = (m: string) => { throw new Error(/does not exist|schema cache|Could not find/i.test(m) ? 'Buzz is not ready on the server yet' : m); };

export async function sendBuzz(roomId: string, text: string): Promise<Buzz> {
  const { data, error } = await supabase.rpc(`${P}buzz_send`, { p_room: roomId, p_text: text });
  if (error) fail(error.message);
  observeServerTime((data as Buzz).created_at, true);
  return data as Buzz;
}
export const countBuzzJoin = (id: string) => { void supabase.rpc(`${P}buzz_join`, { p_id: id }).then(() => undefined, () => undefined); };
/** My own Buzzes for this live, newest first. */
export async function myBuzzes(roomId: string, me: string): Promise<Buzz[]> {
  const { data } = await supabase.from(TABLE).select('*').eq('room_id', roomId).eq('user_id', me).order('created_at', { ascending: false }).limit(5);
  return (data as Buzz[] | null) ?? [];
}
/** Lives (other than this one) that a Buzz sent now would reach. */
export async function otherLives(roomId: string): Promise<number | null> {
  const { count } = await supabase.from(T.live).select('id', { count: 'exact', head: true }).eq('is_live', true).neq('id', roomId).gte('host_seen_at', new Date(Date.now() - 75_000).toISOString());
  return count;
}
export const shownCount = (b: Buzz) => b.shows.filter((t) => Date.parse(t) <= serverNow()).length;

const hiddenHere = new Set<string>();

/** The Buzz on the screen of this live right now (never about this live itself), or null. */
export function useBuzz(roomId: string, enabled: boolean) {
  const [now, setNow] = useState<BuzzShow | null>(null);
  const [list, setList] = useState<Buzz[]>([]);
  const listRef = useRef(list); listRef.current = list;
  const load = useCallback(async () => {
    const { data } = await supabase.from(TABLE).select('*').gt('ends_at', new Date(serverNow()).toISOString()).eq('hidden', false).neq('room_id', roomId).limit(50);
    if (data) setList(data as Buzz[]);
  }, [roomId]);
  useEffect(() => {
    if (!enabled) return undefined;
    void load();
    return subscribeTables(`buzz-${roomId}`, [{ table: TABLE }], (row) => {
      const known = listRef.current.find((b) => b.id === row.id);
      if (known && Array.isArray(row.shows) && row.shows.length === known.shows.length) return; // only its join counter moved
      void load();
    });
  }, [enabled, load, roomId]);
  useActiveInterval(() => void load(), 45_000, enabled);

  const gone = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!enabled) { setNow(null); return undefined; }
    let dead = false; let timer: ReturnType<typeof setTimeout> | null = null;
    const next = () => {
      if (dead) return;
      const t = serverNow();
      const queue = list.filter((b) => !hiddenHere.has(b.id)).flatMap((b) => b.shows.map((x) => ({ b, at: Date.parse(x) }))).filter((x) => x.at + SHOW_MS - 2500 > t).sort((x, y) => x.at - y.at);
      const q = queue[0];
      if (!q) return;
      // Looked up 3 s early: the live must still be running, and the banner appears complete and on time.
      timer = setTimeout(() => {
        void (async () => {
          const [room, still] = await Promise.all([fetchLiveRoomById(q.b.room_id).catch(() => null), supabase.from(TABLE).select('id').eq('id', q.b.id).eq('hidden', false).gt('ends_at', new Date(serverNow()).toISOString()).maybeSingle()]);
          const host = room ? (await fetchMiniProfiles([room.host_id]).catch(() => ({} as Record<string, MiniProfile>)))[room.host_id] : undefined;
          if (dead) return;
          const ok = !!room && (room as LiveRoom & { is_live?: boolean }).is_live !== false && !!still.data;
          timer = setTimeout(() => {
            if (dead) return;
            if (ok && !hiddenHere.has(q.b.id)) setNow({ buzz: q.b, room: room!, host, until: q.at + SHOW_MS });
            if (gone.current) clearTimeout(gone.current);
            gone.current = setTimeout(() => setNow((c) => (c?.buzz.id === q.b.id ? null : c)), Math.max(0, q.at + SHOW_MS - serverNow()));
            timer = setTimeout(next, Math.max(500, q.at + SHOW_MS - serverNow() + 200));
          }, Math.max(0, q.at - serverNow()));
        })();
      }, Math.max(0, q.at - t - 3000));
    };
    next();
    return () => { dead = true; if (timer) clearTimeout(timer); };
  }, [list, enabled]);
  useEffect(() => () => { if (gone.current) clearTimeout(gone.current); }, []);

  const hide = useCallback((id: string) => { hiddenHere.add(id); setNow((c) => (c?.buzz.id === id ? null : c)); }, []);
  return { show: now, hide };
}
