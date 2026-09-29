// Port of Shell.tsx PostSteps: Edit → Details → Review, draft save, schedule, simulated posting.
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { PhotoEditorScreen } from '../editor/PhotoEditorScreen';
import { PostMedia } from '../editor/PostMedia';
import { VideoEditorScreen } from '../editor/VideoEditorScreen';
import { colors } from '../../theme';
import type { PostDraft } from './usePosts';

const STEPS = ['Edit', 'Details', 'Review'] as const;
const SCHEDULES = [{ label: 'Now', min: 0 }, { label: '+1h', min: 60 }, { label: '+1 day', min: 1440 }];


export function PostFlowScreen({ drafts, onPost, onDraft, onDeleteDraft, onClose }: {
  drafts: PostDraft[];
  onPost: (p: PostDraft) => Promise<'scheduled' | 'posted'>;
  onDraft: (p: PostDraft) => Promise<void>;
  onDeleteDraft: (id: string) => Promise<void>;
  onClose: (posted?: string) => void;
}) {
  const [post, setPost] = useState<PostDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch (e) { Alert.alert('Error', (e as Error).message); }
    setBusy(false);
  };
  const [step, setStep] = useState(0);
  const [sched, setSched] = useState(0);
  const [editing, setEditing] = useState(false);
  const { width } = useWindowDimensions();

  const pick = async (kind: PostDraft['kind']) => {
    const r = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: kind === 'photos' ? ['images'] : ['videos'], allowsMultipleSelection: kind === 'photos', selectionLimit: 10, quality: 0.8,
    });
    if (r.canceled) return;
    setPost({ id: `p${Date.now()}`, kind, sources: r.assets.map((a) => a.uri), caption: post?.caption ?? '' });
    setStep(0);
    setEditing(true);
  };

  if (post && editing) {
    const done = (edit: typeof post.edit) => { setPost({ ...post, edit }); setEditing(false); };
    return post.kind === 'photos'
      ? <PhotoEditorScreen sources={post.sources} initial={post.edit} onDone={done} onCancel={() => setEditing(false)} />
      : <VideoEditorScreen uri={post.sources[0]} initial={post.edit} onDone={done} onCancel={() => setEditing(false)} />;
  }

  if (!post) {
    return (
      <ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} contentContainerStyle={s.pad}>
        <Header onClose={() => onClose()} title="New post" />
        <Pressable style={s.primary} onPress={() => pick('photos')}><Text style={s.primaryT}>Photos (slideshow)</Text></Pressable>
        <Pressable style={s.outline} onPress={() => pick('video')}><Text style={s.outlineT}>Video reel</Text></Pressable>
        <Text style={s.section}>Drafts ({drafts.length})</Text>
        {drafts.map((d) => (
          <View key={d.id} style={s.draft}>
            <Image source={{ uri: d.sources[0] }} style={s.thumb} />
            <Text style={s.draftT} numberOfLines={2}>{d.caption || '(no caption)'}</Text>
            <Pressable onPress={() => { setPost(d); setStep(1); }}><Text style={s.link}>Open</Text></Pressable>
            <Pressable onPress={() => void run(() => onDeleteDraft(d.id))}><Text style={[s.link, { color: '#E53935' }]}>Delete</Text></Pressable>
          </View>
        ))}
      </ScrollView>
    );
  }

  const captionOk = post.caption.trim().length > 0;
  const scheduleAt = SCHEDULES[sched].min ? Date.now() + SCHEDULES[sched].min * 60000 : undefined;
  const preview = <PostMedia kind={post.kind} sources={post.sources} edit={post.edit} width={width - 32} height={step === 2 ? 220 : 360} />;
  const saveDraft = () => run(async () => { await onDraft({ ...post, scheduleAt }); Alert.alert('Draft saved'); onClose(); });

  return (
    <ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} contentContainerStyle={s.pad}>
      <Header onClose={() => onClose()} title={post.kind === 'photos' ? 'Photo post' : 'Reel'} />
      <View style={s.steps}>
        {STEPS.map((l, i) => (
          <View key={l} style={s.stepRow}>
            <View style={[s.dot, i <= step && { backgroundColor: colors.primary }]}><Text style={[s.dotT, i <= step && { color: '#000' }]}>{i < step ? 'Done' : i + 1}</Text></View>
            <Text style={[s.stepL, i === step && { color: '#fff' }]}>{l}</Text>
          </View>
        ))}
      </View>
      {step === 0 && (<>{preview}
        {post.kind === 'photos' && <FlatList showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} horizontal data={post.sources} keyExtractor={(u) => u} renderItem={({ item }) => <Image source={{ uri: item }} style={s.thumb} />} />}
        <Pressable style={s.outline} onPress={() => setEditing(true)}><Text style={s.outlineT}>{post.kind === 'photos' ? 'Theme & duration' : 'Trim / speed'}</Text></Pressable>
        <Pressable onPress={() => pick(post.kind)}><Text style={s.change}>Change {post.kind === 'photos' ? 'photos' : 'video'}</Text></Pressable></>)}
      {step === 1 && (<>
        <TextInput value={post.caption} onChangeText={(caption) => setPost({ ...post, caption })} placeholder="Write a caption… #tags"
          placeholderTextColor="rgba(255,255,255,0.4)" multiline style={s.input} />
        <Text style={s.section}>Schedule</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {SCHEDULES.map((o, i) => (
            <Pressable key={o.label} onPress={() => setSched(i)} style={[s.chip, sched === i && { backgroundColor: colors.primary }]}>
              <Text style={[s.chipT, sched === i && { color: '#000' }]}>{o.label}</Text>
            </Pressable>
          ))}
        </View>
        {!captionOk && <Text style={s.muted}>Add a caption to continue.</Text>}</>)}
      {step === 2 && (<>{preview}
        <View style={s.review}>
          <Text style={s.muted}>CAPTION</Text><Text style={{ color: '#fff' }} numberOfLines={3}>{post.caption}</Text>
          <Text style={s.muted}>{post.kind === 'photos' ? `${post.sources.length} photo(s)` : 'Original reel'} · {scheduleAt ? `scheduled ${new Date(scheduleAt).toLocaleString()}` : 'posts now'}</Text>
        </View>
        <Pressable disabled={!captionOk || busy} style={[s.primary, (!captionOk || busy) && { opacity: 0.4 }]} onPress={() => void run(async () => {
          const r = await onPost({ ...post, scheduleAt });
          onClose(r === 'scheduled' ? `Scheduled for ${new Date(scheduleAt!).toLocaleString()}` : 'Posted');
        })}>{busy ? <ActivityIndicator color="#000" /> : <Text style={s.primaryT}>{scheduleAt ? 'Schedule post' : 'Post'}</Text>}</Pressable></>)}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {step > 0 && <Pressable style={[s.outline, { flex: 1 }]} onPress={() => setStep(step - 1)}><Text style={s.outlineT}>Back</Text></Pressable>}
        {step < 2 && <Pressable disabled={step === 1 && !captionOk} style={[s.primary, { flex: 1 }, step === 1 && !captionOk && { opacity: 0.4 }]} onPress={() => setStep(step + 1)}><Text style={s.primaryT}>Next</Text></Pressable>}
      </View>
      <Pressable style={s.outline} disabled={busy} onPress={() => void saveDraft()}><Text style={s.outlineT}>Save as draft</Text></Pressable>
    </ScrollView>
  );
}

function Header({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <View style={s.head}><Text style={s.title}>{title}</Text><Pressable onPress={onClose} hitSlop={10}><Text style={s.title}>Close</Text></Pressable></View>
  );
}

const s = StyleSheet.create({
  pad: { padding: 16, gap: 12 },
  head: { flexDirection: 'row', justifyContent: 'space-between' },
  title: { color: '#fff', fontWeight: '900', fontSize: 18 },
  primary: { backgroundColor: colors.primary, borderRadius: 99, padding: 13, alignItems: 'center' },
  primaryT: { color: '#000', fontWeight: '900' },
  outline: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)', borderRadius: 99, padding: 13, alignItems: 'center' },
  outlineT: { color: '#fff', fontWeight: '700' },
  section: { color: 'rgba(255,255,255,0.6)', fontWeight: '800', marginTop: 6 },
  draft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  draftT: { flex: 1, color: '#fff' },
  thumb: { width: 56, height: 56, borderRadius: 8, marginRight: 6 },
  link: { color: colors.primary, fontWeight: '800' },
  steps: { flexDirection: 'row', justifyContent: 'space-between' },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 24, height: 24, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center' },
  dotT: { color: 'rgba(255,255,255,0.5)', fontWeight: '900', fontSize: 11 },
  stepL: { color: 'rgba(255,255,255,0.45)', fontWeight: '700' },
  change: { color: 'rgba(255,255,255,0.6)', textAlign: 'center', fontWeight: '700' },
  videoBox: { borderRadius: 16, backgroundColor: '#1c1c1c', alignItems: 'center', justifyContent: 'center' },
  input: { backgroundColor: '#1c1c1c', color: '#fff', borderRadius: 14, padding: 12, minHeight: 110, textAlignVertical: 'top' },
  chip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.1)' },
  chipT: { color: '#fff', fontWeight: '700' },
  muted: { color: 'rgba(255,255,255,0.5)', fontSize: 12 },
  review: { borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', padding: 12, gap: 4 },
});
