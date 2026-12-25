// Android: edited post → ONE finished MP4. What the editor shows is what is in the file, so nothing is applied a second time later.
import { Image } from 'react-native';
import { canRender, mediaFacts, renderStudio, type StudioSpec } from '../../../modules/media-compress';
import { isLowMemoryDevice } from '../../lib/device';
import type { MediaEdit, ObjOverlay } from '../editor/edit';
import { base64Of, FPS, framesOf } from './bake';
import { toLocal } from './files';
import { shootMarks } from './markShots';
import { clipsOf, lengthOf, lookOf, MAX_LEN, photoClips, upgrade } from './model';

export { canRender };
const size = (uri: string) => new Promise<{ w: number; h: number }>((ok, bad) => Image.getSize(uri, (w, h) => ok({ w, h }), bad));

export async function renderPost(p: { kind: 'photos' | 'video'; sources: string[]; edit?: MediaEdit | null }, onPct?: (pct: number) => void): Promise<string> {
  const photos = p.kind === 'photos';
  const src = photos ? null : await toLocal(p.sources[0], 'mp4');
  const facts = src ? await mediaFacts(src) : null;
  const edit = upgrade(p.edit, facts?.sec ?? 0);
  const clips = photos ? photoClips(edit, p.sources.length) : clipsOf(edit, facts!.sec);
  const total = Math.min(MAX_LEN, lengthOf(clips));
  if (total < 0.2) throw new Error('The edited video is empty');
  onPct?.(1);

  const pics = photos ? await Promise.all(p.sources.map((u) => toLocal(u, 'jpg'))) : [];
  // Pictures on top are drawn as they are; texts and stickers are photographed.
  const list = (edit.overlays ?? []).filter((o) => o.kind !== 'media' || o.mediaType !== 'video');
  const words = list.filter((o) => o.kind !== 'media'); const media = list.filter((o) => o.kind === 'media');
  const shots = await shootMarks(words);
  const files = await Promise.all(media.map((o) => toLocal(o.content, 'png')));
  const ratio: Record<string, number> = {};
  for (let i = 0; i < media.length; i++) { const s = await size(files[i]).catch(() => ({ w: 1, h: 1 })); ratio[media[i].id] = s.w / Math.max(1, s.h); }

  let duet: StudioSpec['duet'] = null; let otherAspect: number | undefined;
  if (edit.duet && !photos) {
    const uri = await toLocal(edit.duet.url, 'mp4'); const f = await mediaFacts(uri);
    otherAspect = f.h ? f.w / f.h : undefined;
    duet = { uri, vol: edit.duet.vol ?? 1 };
  }
  const music: StudioSpec['music'] = edit.soundUrl
    ? { uri: await toLocal(edit.soundUrl, 'm4a'), start: edit.soundStart ?? 0, vol: photos && edit.muted ? 0 : edit.soundVolume ?? 1, loop: edit.soundLoop !== false && !edit.soundDuration, fade: edit.soundFade ?? 0, ...(edit.soundDuration ? { max: edit.soundDuration } : {}) } : null;
  const big = !isLowMemoryDevice && (photos || Math.min(facts!.w, facts!.h) >= 1080);
  onPct?.(4);
  const spec: StudioSpec = {
    w: big ? 1080 : 720, h: big ? 1920 : 1280, fps: FPS, dur: total, bitrate: big ? 4_000_000 : 2_600_000,
    frames: base64Of(framesOf({ edit, clips, photos, marks0: pics.length, markIds: [...words, ...media].map((o: ObjOverlay) => o.id), ratio, otherAspect }, total)),
    bitmaps: [...pics, ...shots, ...files], look: lookOf(edit),
    video: src ? { uri: src, audio: !edit.muted && (!edit.soundUrl || !!edit.mix), clips: clips.map((c) => ({ s: c.s, e: c.e, sp: c.sp, vol: Math.min(2, c.vol * (edit.volume ?? 1)) })) } : null,
    duet, music: music && music.vol > 0 ? music : null,
  };
  return renderStudio(spec, (n) => onPct?.(4 + n * 0.96));
}
