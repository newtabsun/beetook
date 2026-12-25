// Several videos and photos as one video with one clip each (Android: the phone puts them into a single file first).
import { canRender, joinMedia, mediaFacts, type JoinPart } from '../../../modules/media-compress';
import type { MediaEdit, Seg } from '../editor/edit';

export const canJoin = canRender;
export const PHOTO_SEC = 3;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

export async function joinClips(parts: JoinPart[], onPct?: (p: number) => void): Promise<{ uri: string; edit: MediaEdit; segs: Seg[] }> {
  const list = parts.map((p) => (p.photo ? { ...p, sec: p.sec ?? PHOTO_SEC } : p));
  const r = await joinMedia(list, onPct);
  const real = (await mediaFacts(r.uri)).sec;
  let at = 0;
  const segs = r.lengths.map((l) => { const s = at; at += l; return { s: r3(s), e: r3(Math.min(at, real)) }; }).filter((g) => g.e - g.s > 0.1);
  return { uri: r.uri, edit: { v: 2, segments: segs }, segs };
}
