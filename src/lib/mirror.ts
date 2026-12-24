// "Mirror my camera": the creator's own view and what viewers get are always the same picture. On (default) = like a mirror;
// off = text and logos in front of the camera read the right way round. Applies to the front camera only.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { supabase, T } from './supabase';
import { useActiveInterval } from './appActive';

const KEY = 'bee.live.mirror';
let on = true;
const subs = new Set<() => void>();
void AsyncStorage.getItem(KEY).then((v) => { if (v === '0') { on = false; subs.forEach((f) => f()); } }).catch(() => undefined);
export function setMirror(v: boolean) { on = v; subs.forEach((f) => f()); void AsyncStorage.setItem(KEY, v ? '1' : '0').catch(() => undefined); }
export const useMirror = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => on, () => on);

/** The other player's camera in a game: his seat lives in his own room. */
export function useRoomMirror(roomId: string | null | undefined): boolean {
  const [m, setM] = useState(false);
  const load = async () => {
    if (!roomId) return;
    const { data } = await supabase.from(T.liveSeats).select('mirror').eq('room_id', roomId).eq('idx', 0).maybeSingle();
    if (data) setM(!!(data as { mirror?: boolean }).mirror);
  };
  useEffect(() => { setM(false); void load(); }, [roomId]); // eslint-disable-line react-hooks/exhaustive-deps
  useActiveInterval(() => void load(), 8000, !!roomId);
  return m;
}
