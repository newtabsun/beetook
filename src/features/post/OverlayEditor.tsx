import { useSmoothProgress } from '../../lib/useSmoothProgress';
// Editing (Studio), then caption, audience and the final preview.
import { useEffect, useState } from 'react';
import { ActivityIndicator, BackHandler, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { showConfirm } from '../../components/DialogHost';
import { Icon } from '../../components/Icons';
import { RichTextInput, richToPlain } from '../../components/RichText';
import { colors } from '../../theme';
import { DEFAULT_PUBLISH_OPTIONS, parseSchedule, PartnerToggle, PostOptionsPanel, scheduleError } from './PostOptions';
import { PostMedia } from '../editor/PostMedia';
import { Studio } from '../studio/Studio';
import type { PostDraft } from './usePosts';

function confirmDiscard(onYes: () => void) {
  void showConfirm({ title: 'Discard edits?', message: 'Discard edits and go back to the camera?', ok: 'Discard', cancel: 'Keep editing', destructive: true })
    .then((y) => { if (y) onYes(); });
}

export function OverlayEditor({ post, update, busy, progress, onBack, onPublish, onDraft }: {
  post: PostDraft;
  update: (fn: (p: PostDraft) => PostDraft) => void;
  busy: boolean;
  progress: number | null;
  onBack: () => void;
  onPublish: (scheduleAt?: PostDraft['scheduleAt']) => void;
  onDraft: (scheduleAt?: PostDraft['scheduleAt']) => void;
}) {
  // Measure the app frame (maxWidth 430), not the browser window: on wide web screens the window is wider
  // than the frame, which made the media overflow to the left under correctly-placed overlay icons.
  const [box, setBox] = useState({ w: 0, h: 0 });
  const W = box.w, H = box.h;
  const [step, setStep] = useState(0);
  const details = step > 0;
  const [pv, setPv] = useState({ w: 0, h: 0 });
  useEffect(() => {
    if (Platform.OS !== 'android' || step === 0) return undefined;
    const h = BackHandler.addEventListener('hardwareBackPress', () => { if (!busy) setStep(step - 1); return true; });
    return () => h.remove();
  }, [step, busy]);

  const opts = post.options ?? DEFAULT_PUBLISH_OPTIONS;
  const schedErr = scheduleError(opts);
  const scheduleAt = parseSchedule(opts.scheduleAt) ?? undefined;
  const captionOk = !schedErr;
  const shown = useSmoothProgress(progress);

  return (
    <View style={st.root} onLayout={(e) => { const { width, height } = e.nativeEvent.layout; if (width !== W || height !== H) setBox({ w: width, h: height }); }}>
      {W > 0 && <Studio post={post} update={update} busy={busy} active={!details} onBack={() => (post.edit ? confirmDiscard(onBack) : onBack())} onNext={() => setStep(1)} onDraft={() => onDraft(scheduleAt)} />}

      {details && (
        <View style={[StyleSheet.absoluteFill, st.flow]}>
          <View style={st.flowHead}>
            <Pressable accessibilityLabel="Back" disabled={busy} onPress={() => setStep(step - 1)} style={st.round}><Icon name="back" size={20} /></Pressable>
            <Text style={st.title}>{['', 'Caption & cover', 'Audience & schedule', 'Preview'][step]}</Text>
            <Text style={st.stepT}>{step}/3</Text>
          </View>
          <View style={st.dots}>{[1, 2, 3].map((i) => <View key={i} style={[st.dot, i <= step && { backgroundColor: colors.primary }]} />)}</View>
          {step < 3 ? (
            <ScrollView key={step} contentContainerStyle={{ gap: 12, padding: 16 }} keyboardShouldPersistTaps="handled">
              {step === 1 && (<>
                <View style={[st.miniPv, { height: 180 }]}>
                  <View style={{ borderRadius: 10, overflow: 'hidden' }}><PostMedia kind={post.kind} silent sources={post.sources} edit={post.edit} width={101} height={180} /></View>
                </View>
                <RichTextInput label="Caption" multiline value={post.captionHtml ?? post.caption} placeholder="Write a caption… #tags @mentions"
                  onChange={(h) => update((x) => ({ ...x, captionHtml: h, caption: richToPlain(h) }))} />
                {step === 1 && !post.caption.trim() && <Text style={st.muted}>Caption is optional.</Text>}
                <PartnerToggle on={opts.partner !== false} set={(v) => update((x) => ({ ...x, options: { ...opts, partner: v } }))} />
                <PostOptionsPanel part="cover" value={opts} onChange={(o) => update((x) => ({ ...x, options: o }))} captionHtml={post.captionHtml ?? post.caption}
                  images={post.kind === 'video' ? undefined : post.sources} />
              </>)}
              {step === 2 && <PostOptionsPanel part="audience" value={opts} onChange={(o) => update((x) => ({ ...x, options: o }))} captionHtml={post.captionHtml ?? post.caption} />}
            </ScrollView>
          ) : (
            <View style={{ flex: 1 }}>
              <View testID="final-preview-area" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 10 }}
                onLayout={(e) => { const { width: w, height: h } = e.nativeEvent.layout; if (w !== pv.w || h !== pv.h) setPv({ w, h }); }}>
                {pv.w > 0 && (() => {
                  // The finished 9:16 video, whole.
                  const k = Math.min(pv.w / 360, (pv.h - 10) / 640);
                  return <View testID="final-preview" style={{ borderRadius: 12, overflow: 'hidden' }}><PostMedia kind={post.kind} sound sources={post.sources} edit={post.edit} width={360 * k} height={640 * k} /></View>;
                })()}
              </View>
              <View style={st.pvCap}>
                <Text style={[st.title, { fontSize: 14 }]} numberOfLines={2}>{post.caption}</Text>
                <Text style={st.muted}>{scheduleAt ? `Scheduled · ${opts.scheduleAt}` : 'Posts now'}</Text>
              </View>
            </View>
          )}
          <View style={st.flowFoot}>
            {shown !== null && <View style={st.track}><View style={[st.fill, { width: `${shown}%` }]} /></View>}
            {step < 3 ? (
              <Pressable disabled={step === 2 && !!schedErr} onPress={() => setStep(step + 1)}
                style={[st.next, step === 2 && !!schedErr && { opacity: 0.45 }]}><Text style={st.nextT}>Next</Text></Pressable>
            ) : (
              <Pressable disabled={!captionOk || busy} onPress={() => onPublish(scheduleAt)} style={[st.next, (!captionOk || busy) && { opacity: 0.45 }]}>
                {busy ? <ActivityIndicator color="#000" /> : <Text style={st.nextT}>{scheduleAt ? 'Schedule' : 'Post'}{shown !== null ? ` · ${shown}%` : ''}</Text>}
              </Pressable>
            )}
          </View>
        </View>
      )}
    </View>
  );
}

const shadow = { textShadowColor: 'rgba(0,0,0,0.65)', textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } };
const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000', overflow: 'hidden' },
  flow: { backgroundColor: '#0c0c0c', zIndex: 20 },
  flowHead: { paddingTop: 44, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepT: { color: colors.primary, fontWeight: '900', width: 44, textAlign: 'center' },
  dots: { flexDirection: 'row', gap: 6, paddingHorizontal: 16, paddingTop: 10 },
  dot: { flex: 1, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.2)' },
  miniPv: { alignItems: 'center', gap: 6 },
  pvCap: { paddingHorizontal: 16, paddingTop: 8, gap: 2 },
  flowFoot: { padding: 16, paddingBottom: 28, gap: 8 },
  title: { color: '#fff', fontWeight: '800', fontSize: 15, ...shadow },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  next: { flex: 1, minHeight: 48, borderRadius: 24, backgroundColor: colors.primary, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' },
  nextT: { color: '#000', fontWeight: '900', fontSize: 16 },
  muted: { color: 'rgba(255,255,255,0.6)', fontSize: 12 },
  track: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.15)', overflow: 'hidden' },
  fill: { height: 6, backgroundColor: colors.primary },
});
