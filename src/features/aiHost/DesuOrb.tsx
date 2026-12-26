import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Animated, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { DesuLogoSvg } from './components/DesuLogoSvg';
import { CloseIcon, ExpandIcon, MicIcon, VolumeIcon } from './components/Icons';
import { FlowText } from './FlowText';
import { PacksCard } from './DesuPacks';
import type { Desu } from './useDesu';

export type OrbProps = { d: Desu; onExpand: () => void; onClose: () => void; onShare: () => void };

// The button is drawn by the topmost place, so it also stays reachable above sheets (gifts, share, options …).
let props: OrbProps | null = null; let places: number[] = []; let seq = 0; let version = 0;
const subs = new Set<() => void>();
const emit = () => { version++; subs.forEach((f) => f()); };
let old = ''; // the answer that was already read on the full page
export function setOrb(p: OrbProps | null) { if (p === props) return; if (p && !props) old = p.d.answer; if (p && (p.d.thinking || p.d.isRecording)) old = ''; props = p; emit(); }
/** Put once at the app root and once inside every sheet. */
export function OrbPlace() {
  const [id] = useState(() => ++seq);
  useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => version, () => version);
  useEffect(() => { places = [...places, id]; emit(); return () => { places = places.filter((x) => x !== id); emit(); }; }, [id]);
  return props && places[places.length - 1] === id ? <DesuOrb {...props} /> : null;
}

const SIZE = 58; const H = 104; const EDGE = 8;
let gone = ''; // the bubble that has already left; opening a sheet must not bring it back
const spot = { side: 'right' as 'left' | 'right', y: -1 }; // where the person put it, kept between pages

function DesuOrb({ d, onExpand, onClose, onShare }: OrbProps) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState(spot.side); const [y, setY] = useState(spot.y);
  const drag = useRef(new Animated.ValueXY()).current;
  const at = useRef({ box, side, y }); at.current = { box, side, y };
  const top = box.h ? Math.max(40, Math.min(y < 0 ? box.h * 0.52 : y, box.h - H - 70)) : 0;
  const topRef = useRef(top); topRef.current = top;
  const micRef = useRef(d.mic); micRef.current = d.mic;

  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) + Math.abs(g.dy) > 6,
    onPanResponderTerminationRequest: () => false,
    onPanResponderMove: Animated.event([null, { dx: drag.x, dy: drag.y }], { useNativeDriver: false }),
    onPanResponderRelease: (_, g) => {
      if (Math.abs(g.dx) + Math.abs(g.dy) < 8) { drag.setValue({ x: 0, y: 0 }); gone = ''; setOpen(true); void micRef.current(); return; }
      const { box: b, side: from } = at.current; const x = (from === 'right' ? b.w - SIZE - EDGE : EDGE) + g.dx + SIZE / 2;
      const s = x < b.w / 2 ? 'left' : 'right'; const ny = Math.max(40, Math.min(topRef.current + g.dy, b.h - H - 70));
      spot.side = s; spot.y = ny; setSide(s); setY(ny); drag.setValue({ x: 0, y: 0 });
    },
    onPanResponderTerminate: () => drag.setValue({ x: 0, y: 0 }),
  })).current;

  // In an open conversation he listens most of the time: his last answer stays readable, the green ring shows that he hears.
  const status = d.thinking ? 'Thinking…' : d.isRecording && (!d.answer || d.answer === old) ? 'Listening… just speak' : '';
  const body = d.error || (status || d.answer === old ? '' : d.answer);
  // The bubble leaves by itself when Desu is done, unless he is waiting for a decision.
  const waiting = d.thinking || d.isSpeaking || !!d.team || d.needScreen || !!d.offer;
  const key = `${status}|${body}|${d.team?.state ?? ''}|${d.needScreen}|${d.offer ? 'offer' : ''}`;
  useEffect(() => { if (key !== gone) { gone = ''; setOpen(true); } else setOpen(false); }, [key]);
  useEffect(() => { if (waiting || !open) return undefined; const t = setTimeout(() => { gone = key; setOpen(false); }, Math.max(6000, body.length * 95)); return () => clearTimeout(t); }, [waiting, open, body, key]);
  const hint = d.sharing ? 'Open any page, tap me once and talk.' : 'Tap me once and just talk.';

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill} onLayout={(e) => { const { width: w, height: h } = e.nativeEvent.layout; setBox((b) => (b.w === w && b.h === h ? b : { w, h })); }}>
      {box.w > 0 && (<>
        {open && (
          <View pointerEvents="box-none" style={[o.bubbleAt, { top: Math.max(8, top - 6), maxHeight: box.h - top - 20 }, side === 'right' ? { right: SIZE + EDGE * 2, alignItems: 'flex-end' } : { left: SIZE + EDGE * 2, alignItems: 'flex-start' }]}>
            <View style={[o.bubble, { maxWidth: Math.min(270, box.w - SIZE - EDGE * 4) }]} testID="desu-bubble">
              <Pressable onPress={onExpand} accessibilityLabel="Open Desu">
                {status ? <Text style={o.status}>{status}</Text> : null}
                {d.error ? <Text style={o.err}>{d.error}</Text> : body ? null : !status && !d.team && !d.needScreen && !d.offer ? <Text style={o.status}>{hint}</Text> : null}
              </Pressable>
              {!d.error && !!body && <FlowText text={body} speaking={d.isSpeaking} height={170} style={o.text} onPress={onExpand} />}
              {d.needScreen && !status && (
                <View style={o.row}>
                  <Pressable onPress={onShare} style={o.yes}><Text style={o.yesT}>Show my screen</Text></Pressable>
                  <Pressable onPress={d.dropNeedScreen} style={o.no}><Text style={o.noT}>Not now</Text></Pressable>
                </View>
              )}
              {d.team && !status && <TeamCard d={d} />}
              {!status && <PacksCard d={d} />}
            </View>
          </View>
        )}
        <Animated.View style={[o.dock, { top }, side === 'right' ? { right: EDGE } : { left: EDGE }, { transform: drag.getTranslateTransform() }]}>
          <View {...pan.panHandlers} accessible accessibilityRole="button" accessibilityLabel={d.isTalking ? 'Turn the mic off' : 'Talk to Desu'} testID="desu-orb"
            style={[o.orb, d.isRecording && { borderColor: '#34d399', borderWidth: 3 + d.level * 5 }, d.isSpeaking && { borderColor: '#22d3ee' }]}>
            {d.thinking ? <ActivityIndicator color="#fbbf24" /> : d.isRecording ? <MicIcon size={26} color="#34d399" /> : d.isSpeaking ? <VolumeIcon size={26} color="#22d3ee" /> : <DesuLogoSvg size={40} />}
          </View>
          {d.sharing && <View style={o.dot} />}
          <View style={o.pill}>
            <Pressable onPress={onExpand} hitSlop={8} accessibilityLabel="Open Desu page" testID="desu-expand" style={o.mini}><ExpandIcon size={15} color="#fff" /></Pressable>
            <Pressable onPress={onClose} hitSlop={8} accessibilityLabel={d.sharing ? 'Stop sharing and close Desu' : 'Close Desu'} testID="desu-close" style={o.mini}><CloseIcon size={15} color="#fca5a5" /></Pressable>
          </View>
        </Animated.View>
      </>)}
    </View>
  );
}

/** Nothing goes to the team before the person says yes. */
export function TeamCard({ d }: { d: Desu }) {
  if (!d.team) return null;
  if (d.team.state === 'sent') return <Text style={[o.status, { marginTop: 8, color: '#34d399' }]}>Sent. The answer comes in Help & support.</Text>;
  return (
    <View style={{ marginTop: 8, gap: 6 }} testID="desu-team">
      <Text style={o.q}>Send this to the Bee Took team?</Text>
      <Text numberOfLines={4} style={o.quote}>{d.team.text}</Text>
      <View style={o.row}>
        <Pressable disabled={d.team.state === 'sending'} onPress={() => void d.sendTeam()} style={o.yes}><Text style={o.yesT}>{d.team.state === 'sending' ? 'Sending…' : 'Send'}</Text></Pressable>
        <Pressable onPress={d.dropTeam} style={o.no}><Text style={o.noT}>No</Text></Pressable>
      </View>
    </View>
  );
}

const o = StyleSheet.create({
  dock: { position: 'absolute', width: SIZE, alignItems: 'center', zIndex: 2 },
  orb: { width: SIZE, height: SIZE, borderRadius: SIZE / 2, backgroundColor: '#121214', borderWidth: 2, borderColor: '#f59e0b', alignItems: 'center', justifyContent: 'center', elevation: 8, shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, cursor: 'pointer', userSelect: 'none' },
  dot: { position: 'absolute', top: 2, right: 2, width: 13, height: 13, borderRadius: 7, backgroundColor: '#ef4444', borderWidth: 2, borderColor: '#121214' },
  pill: { flexDirection: 'row', marginTop: 5, backgroundColor: 'rgba(18,18,20,0.92)', borderRadius: 15, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  mini: { width: 32, height: 30, alignItems: 'center', justifyContent: 'center' },
  bubbleAt: { position: 'absolute', overflow: 'hidden' },
  bubble: { backgroundColor: 'rgba(18,18,20,0.95)', borderRadius: 16, borderWidth: 1, borderColor: 'rgba(251,191,36,0.4)', paddingHorizontal: 12, paddingVertical: 10 },
  text: { color: '#fff', fontSize: 14, lineHeight: 21 }, err: { color: '#fca5a5', fontSize: 13, lineHeight: 19 }, status: { color: '#fde68a', fontSize: 13, fontWeight: '700' },
  q: { color: '#fff', fontSize: 13, fontWeight: '700' }, quote: { color: 'rgba(255,255,255,0.7)', fontSize: 12, lineHeight: 17 },
  row: { flexDirection: 'row', gap: 8, marginTop: 8 },
  yes: { backgroundColor: '#f59e0b', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9 }, yesT: { color: '#121214', fontWeight: '800', fontSize: 13 },
  no: { backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9 }, noT: { color: '#fff', fontWeight: '700', fontSize: 13 },
});
