import React, { useEffect, useState } from 'react';
import { ActivityIndicator, BackHandler, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { BeeTookGuideModal } from './components/BeeTookGuideModal';
import { DesuLogoSvg } from './components/DesuLogoSvg';
import { HistoryPanel } from './components/HistoryPanel';
import { BookOpenIcon, CloseIcon, ExitIcon, ImageIcon, KeyboardIcon, MenuIcon, MicIcon, MicOffIcon, MinimizeIcon, MonitorIcon, MuteIcon, SendIcon, VolumeIcon } from './components/Icons';
import { TeamCard } from './DesuOrb';
import { FlowText } from './FlowText';
import { useDesuLook } from './look';
import { PacksCard } from './DesuPacks';
import type { Desu } from './useDesu';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboardPad } from '../../components/KeyboardInset';

const BG_IMAGE = require('./assets/desu-bg.jpg');
/** Opened by mistake: nobody spoke or touched anything for this long. */
const IDLE_MS = 60_000;
/** Ready-made questions: answered at once and free, because the answer is kept. */
const COMMON = ['How do I earn coins?', 'How do I go Live?', 'How do I withdraw my earnings?', 'What does VIP give me?'];

/** Soft dark edge, so the buttons stay readable on any background the admin chooses. */
const Shade = ({ top }: { top?: boolean }) => (
  <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, height: top ? 150 : 400, ...(top ? { top: 0 } : { bottom: 0 }) }}>
    <Svg width="100%" height="100%">
      <Defs><LinearGradient id={top ? 'desuTop' : 'desuBottom'} x1="0" y1={top ? '0' : '1'} x2="0" y2={top ? '1' : '0'}><Stop offset="0" stopColor="#000" stopOpacity="0.7" /><Stop offset="1" stopColor="#000" stopOpacity="0" /></LinearGradient></Defs>
      <Rect width="100%" height="100%" fill={`url(#${top ? 'desuTop' : 'desuBottom'})`} />
    </Svg>
  </View>
);

/** Desu's own page. All of his work happens in useDesu, so the page can close while the talk goes on. English-only UI. */
export const AiHostScreen: React.FC<{ d: Desu; onClose: () => void; onMinimize: () => void; onShare: () => void }> = ({ d, onClose, onMinimize, onShare }) => {
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState('');
  const [guide, setGuide] = useState(false);
  const [history, setHistory] = useState(false);
  const kb = useKeyboardPad();
  const inset = useSafeAreaInsets(); // the picture fills the whole screen, the buttons stay clear of the system bars
  const look = useDesuLook();
  const { sharing } = d;

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    // While the screen is shared, "back" must not end the help: Desu becomes small.
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { if (sharing) onMinimize(); else onClose(); return true; });
    return () => sub.remove();
  }, [onClose, onMinimize, sharing]);
  useEffect(() => { if (d.pendingImage) setTyping(true); }, [d.pendingImage]);
  const idle = !d.acted && !d.isTalking && !guide && !history && !typing && !sharing;
  useEffect(() => { if (!idle) return undefined; const t = setTimeout(onClose, IDLE_MS); return () => clearTimeout(t); }, [idle, onClose]);

  const send = () => {
    const text = draft.trim(); const image = d.pendingImage;
    if ((!text && !image) || d.thinking) return;
    setDraft(''); d.setPendingImage(null); void d.ask(text, { image });
  };
  const status = d.thinking ? 'Desu is thinking…' : d.isRecording ? 'Listening… just speak' : d.isSpeaking || (d.isTalking && d.isReplying) ? 'Desu is speaking' : d.isTalking ? 'One moment…' : d.acted ? 'Mic is off · tap it to talk' : 'Tap the mic once and just talk';

  return (
    <View style={styles.root} testID="desu-page" onLayout={kb.onLayout}>
      <Image source={look ? { uri: look } : BG_IMAGE} placeholder={BG_IMAGE} placeholderContentFit="cover" transition={200} contentFit="cover" contentPosition="center" style={StyleSheet.absoluteFill} />
      <Shade top />
      <Shade />

      <View style={[styles.flex, { paddingTop: inset.top, paddingBottom: Math.max(kb.pad, inset.bottom) }]}>
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <Pressable onPress={() => setHistory(true)} accessibilityLabel="Conversation history" testID="ai-host-history" style={styles.menuBtn}><MenuIcon size={22} color="#ffffff" /></Pressable>
            <DesuLogoSvg size={28} />
            <Text style={styles.brandText}>Desu</Text>
          </View>
          <View style={styles.headerLeft}>
            <Pressable onPress={() => setGuide(true)} accessibilityLabel="Bee Took Guide" style={styles.guideBtn}><BookOpenIcon size={15} color="#fde68a" /><Text style={styles.guideBtnText}>Guide</Text></Pressable>
            <Pressable onPress={d.toggleVoice} accessibilityLabel={d.voiceOn ? 'Turn voice off' : 'Turn voice on'} testID="desu-voice" style={styles.menuBtn}>{d.voiceOn ? <VolumeIcon size={20} color="#ffffff" /> : <MuteIcon size={20} color="#fca5a5" />}</Pressable>
            <Pressable onPress={onMinimize} accessibilityLabel="Make Desu small" testID="desu-minimize" style={styles.menuBtn}><MinimizeIcon size={20} color="#ffffff" /></Pressable>
          </View>
        </View>

        {sharing && (
          <View style={styles.shareBadge}>
            <View style={styles.liveDot} />
            <Text style={styles.shareBadgeText}>Desu can see your screen</Text>
            <Pressable onPress={onMinimize} style={styles.goBtn}><Text style={styles.goT}>Go to a page</Text></Pressable>
            <Pressable onPress={d.stopShare} style={styles.stopShareBtn}><Text style={styles.stopShareText}>Stop</Text></Pressable>
          </View>
        )}

        <View style={styles.stage}>
          <Pressable onPress={() => { if (d.isSpeaking) d.stopPlayback(); else if (d.isRecording) void d.sendNow(); /* a loud place: no need to wait for silence */ }} style={[styles.statusPill, d.isRecording && { borderColor: '#34d399' }]}>
            {d.thinking ? <ActivityIndicator size="small" color="#22d3ee" /> : d.isRecording ? <View style={[styles.liveDot, { transform: [{ scale: 1 + d.level }] }]} /> : d.isSpeaking ? <VolumeIcon size={15} color="#fbbf24" /> : null}
            <Text style={styles.statusText}>{status}</Text>
          </Pressable>
          {!!(d.error || d.question || d.answer || d.offer) && (
            <View style={styles.captionCard}>
              {!!d.question && <Text numberOfLines={2} style={styles.userCaption}>{d.question}</Text>}
              {!!d.answer && (
                <FlowText text={d.answer} speaking={d.isSpeaking} height={typing || d.offer || d.team ? 130 : 210} style={styles.desuCaption} testID="desu-answer" />
              )}
              {!!d.error && <Text style={styles.errorText}>{d.error}</Text>}
              <TeamCard d={d} />
              <PacksCard d={d} />
              {(d.canRead || d.needScreen) && (
                <View style={styles.smallRow}>
                  {d.canRead && <Pressable onPress={() => void d.read()} style={styles.chip}><Text style={styles.chipT}>Listen</Text></Pressable>}
                  {d.needScreen && <Pressable onPress={onShare} style={styles.chip}><Text style={styles.chipT}>Show my screen</Text></Pressable>}
                </View>
              )}
            </View>
          )}
          {!d.acted && !typing && !d.isRecording && (
            <View style={styles.smallRow}>
              {COMMON.map((q) => <Pressable key={q} onPress={() => void d.ask(q, { topic: true })} style={styles.chip}><Text style={styles.chipT}>{q}</Text></Pressable>)}
            </View>
          )}
        </View>

        <View style={styles.dock}>
          {!d.error && !d.offer && d.left !== null && d.left <= 3 && (
            <Pressable onPress={() => void d.openOffer()} hitSlop={8} testID="desu-left">
              <Text style={styles.leftT}>{d.left > 0 ? `${d.left} free ${d.left === 1 ? 'answer' : 'answers'} left today` : d.credits > 0 ? `${d.credits} bought ${d.credits === 1 ? 'answer' : 'answers'} left` : 'That was your last free answer today'} · <Text style={{ color: '#fde68a', fontWeight: '800' }}>Get more</Text></Text>
            </Pressable>
          )}
          {typing && (
            <View style={styles.textSection}>
              {d.pendingImage && (
                <View style={styles.imageChip}>
                  {!!d.pendingImage.uri && <Image source={{ uri: d.pendingImage.uri }} contentFit="cover" style={styles.imageThumb} />}
                  <Text style={styles.imageChipText}>Screenshot attached</Text>
                  <Pressable onPress={() => d.setPendingImage(null)} hitSlop={8}><CloseIcon size={16} color="#e5e7eb" /></Pressable>
                </View>
              )}
              <View style={styles.inputRow}>
                <Pressable onPress={() => void d.pickImage()} accessibilityLabel="Attach a screenshot" style={styles.iconAction}><ImageIcon size={18} color="#fde68a" /></Pressable>
                <TextInput value={draft} onChangeText={setDraft} maxLength={1000} placeholder="Ask about Bee Took…" placeholderTextColor="rgba(255,255,255,0.5)" returnKeyType="send" onSubmitEditing={send} style={styles.textInput} />
                <Pressable onPress={send} accessibilityLabel="Send" disabled={d.thinking || (!draft.trim() && !d.pendingImage)} style={[styles.sendBtn, (d.thinking || (!draft.trim() && !d.pendingImage)) && styles.sendBtnDisabled]}><SendIcon size={17} color="#121214" /></Pressable>
              </View>
            </View>
          )}
          <View style={styles.controlsRow}>
            <Pressable onPress={onShare} accessibilityLabel={sharing ? 'Stop screen sharing' : 'Share screen'} testID="desu-share" style={[styles.ctrlBtn, sharing && styles.ctrlBtnAmber]}><MonitorIcon size={24} color={sharing ? '#121214' : '#ffffff'} /></Pressable>
            <Pressable onPress={() => void d.mic()} accessibilityRole="switch" accessibilityState={{ checked: d.isTalking }} accessibilityLabel={d.isTalking ? 'Turn the mic off' : 'Turn the mic on'} testID="desu-mic"
              style={[styles.ctrlBtn, !d.isTalking && !d.acted && styles.micStart, d.isTalking && styles.micOn, d.isTalking && d.isRecording && { borderWidth: 3 + d.level * 6 }]}>{d.isTalking ? <MicIcon size={26} color="#052e1b" /> : !d.acted ? <MicIcon size={26} color="#ffffff" /> : <MicOffIcon size={26} color="#ffffff" />}</Pressable>
            <Pressable onPress={() => setTyping((v) => !v)} accessibilityLabel="Toggle text input" style={[styles.ctrlBtn, typing && styles.ctrlBtnCyan]}><KeyboardIcon size={24} color={typing ? '#041e49' : '#ffffff'} /></Pressable>
            <Pressable onPress={onClose} accessibilityLabel="Exit Desu" testID="ai-host-hangup" style={[styles.ctrlBtn, styles.exitBtn]}><ExitIcon size={24} color="#ffffff" /></Pressable>
          </View>
        </View>
      </View>

      <BeeTookGuideModal visible={guide} user={d.user} onClose={() => setGuide(false)} onAskTopic={(q, own) => void d.ask(q, { topic: !own })} onRequestScreenHelp={onShare} />
      <HistoryPanel visible={history} conversations={d.conversations} activeId={d.convId} messages={d.messages} isThinking={d.thinking} errorText={d.error}
        onClose={() => setHistory(false)} onOpen={d.openConversation} onNew={d.newConversation} onSend={(t) => void d.ask(t)} />
    </View>
  );
};

const BTN = 60;

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFill, backgroundColor: '#000000', zIndex: 50, elevation: 20 },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  menuBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  brandText: { color: '#ffffff', fontSize: 17, fontWeight: '700' },
  guideBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.48)',
    borderWidth: 1,
    borderColor: 'rgba(251,191,36,0.4)',
  },
  guideBtnText: { color: '#fde68a', fontSize: 12, fontWeight: '700' },
  shareBadge: {
    alignSelf: 'center',
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(0,0,0,0.72)',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: 'rgba(251,191,36,0.45)',
  },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#34d399' },
  shareBadgeText: { color: '#fde68a', fontSize: 11, fontWeight: '600' },
  goBtn: { backgroundColor: '#fbbf24', paddingHorizontal: 9, paddingVertical: 4, borderRadius: 8 },
  goT: { color: '#121214', fontSize: 11, fontWeight: '800' },
  stopShareBtn: { backgroundColor: 'rgba(239,68,68,0.22)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  stopShareText: { color: '#fca5a5', fontSize: 11, fontWeight: '700' },
  stage: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: 18, paddingBottom: 14 },
  statusPill: {
    borderWidth: 1,
    borderColor: 'transparent',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 7,
  },
  statusText: { color: '#ffffff', fontSize: 14, fontWeight: '600' },
  captionCard: {
    marginTop: 10,
    width: '100%',
    maxWidth: 420,
    backgroundColor: 'rgba(0,0,0,0.74)',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    gap: 4,
  },
  userCaption: { color: 'rgba(255,255,255,0.72)', fontSize: 12, textAlign: 'center' },
  desuCaption: { color: '#fde68a', fontSize: 14, lineHeight: 21, textAlign: 'center' },
  smallRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center', marginTop: 10 },
  chip: { backgroundColor: 'rgba(0,0,0,0.6)', borderWidth: 1, borderColor: 'rgba(251,191,36,0.45)', borderRadius: 999, paddingHorizontal: 13, paddingVertical: 9 },
  chipT: { color: '#fde68a', fontSize: 13, fontWeight: '600' },
  leftT: { color: 'rgba(255,255,255,0.7)', fontSize: 11, textAlign: 'center' },
  errorText: { color: '#fca5a5', fontSize: 13, textAlign: 'center' },
  dock: { paddingHorizontal: 18, paddingBottom: 22, gap: 14 },
  textSection: { gap: 8 },
  imageChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderRadius: 12,
    padding: 6,
    paddingRight: 10,
  },
  imageThumb: { width: 34, height: 34, borderRadius: 8 },
  imageChipText: { color: '#ffffff', fontSize: 12 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 8,
    paddingVertical: 5,
    gap: 6,
  },
  iconAction: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  textInput: { flex: 1, color: '#ffffff', fontSize: 14, paddingVertical: 8 },
  sendBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#fbbf24',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: { opacity: 0.4 },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
  },
  ctrlBtn: {
    width: BTN,
    height: BTN,
    borderRadius: BTN / 2,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctrlBtnAmber: { backgroundColor: '#fbbf24' },
  ctrlBtnCyan: { backgroundColor: '#22d3ee' },
  micStart: { backgroundColor: '#f59e0b', elevation: 6 },
  micOn: { backgroundColor: '#34d399', borderColor: 'rgba(255,255,255,0.75)', elevation: 6 },
  exitBtn: {
    backgroundColor: '#dc2626',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.25)',
    elevation: 6,
  },
});
