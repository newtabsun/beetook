// Only in the test build (EXPO_PUBLIC_STUDIO_TEST=1): makes real videos on the phone through the same code as posting and prints small
// pictures of them into the log, then opens the editor.
import * as FileSystem from 'expo-file-system/legacy';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { mediaFacts } from '../../../modules/media-compress';
import type { MediaEdit, ObjOverlay } from '../editor/edit';
import type { PostDraft } from '../post/usePosts';
import { findBeat } from './beats';
import { joinClips } from './clips';
import { toLocal } from './files';
import { MarkStudio } from './markShots';
import { renderPost } from './render';
import { waveFor } from './sound';
import { Studio } from './Studio';
import { applyTheme } from './templates';

const AT = 'https://raw.githubusercontent.com/newtabsun/beetook/live-improvements/modules/media-compress/android/src/androidTest/assets/';
const log = (x: string) => console.info(`[studio] ${x}`);
const mark = (id: string, o: Partial<ObjOverlay>): ObjOverlay => ({ id, kind: 'text', content: '', x: 50, y: 50, size: 32, opacity: 100, rotate: 0, ...o });

async function show(name: string, uri: string, times: number[]) {
  const f = await mediaFacts(uri); log(`${name} ${f.w}x${f.h} ${f.sec.toFixed(2)}s audio=${f.audio}`);
  for (const t of times) {
    const th = await VideoThumbnails.getThumbnailAsync(uri, { time: t * 1000, quality: 0.8 });
    const small = await (await ImageManipulator.manipulate(th.uri).resize({ width: 180 }).renderAsync()).saveAsync({ compress: 0.6, format: SaveFormat.JPEG });
    const b = await FileSystem.readAsStringAsync(small.uri, { encoding: 'base64' });
    for (let i = 0; i * 3000 < b.length; i++) console.info(`IMG ${name}@${t} ${i} ${b.slice(i * 3000, (i + 1) * 3000)}`);
  }
}
async function step(name: string, run: () => Promise<void>) { const t = Date.now(); try { await run(); log(`${name} OK in ${Date.now() - t} ms`); } catch (e) { log(`${name} FAILED ${(e as Error).message}`); } }

export function SelfTest() {
  const [post, setPost] = useState<PostDraft | null>(null);
  useEffect(() => { void (async () => {
    await new Promise((r) => setTimeout(r, 1500));
    const music = `${AT}m.m4a`;
    await step('beat', async () => { const b = findBeat(await waveFor(music)); log(`beat ${JSON.stringify(b)}`); });
    await step('video', async () => {
      const edit: MediaEdit = { v: 2, segments: [{ s: 4, e: 6 }, { s: 0, e: 4, sp: 2, tr: 'whip' }], fit: 'fit', filter: 'cinema', fx: [{ id: 'f', type: 'e:zoomIn', at: 0, dur: 2 }], beat: 0.5, soundUrl: music, mix: true, soundVolume: 0.7, soundFade: 1,
        overlays: [mark('1', { content: 'Outline 🔥', bg: 'outline', y: 15, size: 40 }), mark('2', { content: 'ሰላም Bee Took', bg: 'pill', color: '#FFD400', y: 30, anim: 'rise' }), mark('3', { content: 'Neon', bg: 'neon', color: '#FF4FD8', font: 'script', y: 45, size: 54, rotate: -12 }), mark('4', { content: 'Boxed text that is long enough for two lines', bg: 'box', font: 'serif', y: 62 }), mark('5', { kind: 'media', mediaType: 'image', content: `${AT}p-orange.jpg`, y: 82, size: 22, rotate: 10 }), mark('6', { kind: 'label', styleId: 'live', content: '● LIVE', x: 80, y: 82, size: 24 })] };
      await show('video', await renderPost({ kind: 'video', sources: [`${AT}a.mp4`], edit }), [0.8, 3.5]);
    });
    const pics = ['cyan', 'orange', 'white'].map((c) => `${AT}p-${c}.jpg`);
    await step('photos', async () => { await show('photos', await renderPost({ kind: 'photos', sources: pics, edit: { v: 2, soundUrl: music, beat: 0.5, ...applyTheme({ v: 2, beat: 0.5 }, 2101, 3), overlays: [mark('t', { content: 'My trip', color: '#FF3B30' })] } }), [0.5, 1.2, 2.5]); });
    await step('duet', async () => { await show('duet', await renderPost({ kind: 'video', sources: [`${AT}a.mp4`], edit: { v: 2, segments: [{ s: 0, e: 3 }], duet: { postId: '', url: `${AT}b.mp4`, username: 'x', x: 0.05, y: 0.1, scale: 0.34, mode: 'react' }, overlays: [mark('t', { content: 'Duet', y: 12 })] } }), [1]); });
    await step('join', async () => {
      const j = await joinClips([{ uri: await toLocal(`${AT}a.mp4`, 'mp4') }, { uri: await toLocal(pics[1], 'jpg'), photo: true }, { uri: await toLocal(`${AT}b.mp4`, 'mp4') }]);
      log(`join ${JSON.stringify(j.segs)}`); await show('join', j.uri, [1, 7]);
      setPost({ id: 'x', kind: 'video', sources: [j.uri], caption: '', edit: { ...j.edit, overlays: [mark('t', { content: 'Hello', start: 0, end: 4 })] } });
    });
    log('READY');
  })(); }, []);
  return (
    <SafeAreaProvider><SafeAreaView style={{ flex: 1, backgroundColor: '#000' }}>
      {post ? <Studio post={post} update={(f) => setPost((p) => (p ? f(p) : p))} busy={false} active onBack={() => undefined} onNext={() => log(`edit ${JSON.stringify(post.edit).slice(0, 1500)}`)} onDraft={() => undefined} /> : <Text style={{ color: '#fff', margin: 60 }}>Studio test</Text>}
      <MarkStudio />
    </SafeAreaView></SafeAreaProvider>
  );
}
