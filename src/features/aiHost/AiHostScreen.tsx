import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';
import { fetchNewUserGreeting, sendAiHostTurn } from './api/aiHostClient';
import { useVoiceSession } from './hooks/useVoiceRecorder';
import { BeeTookGuideModal } from './components/BeeTookGuideModal';
import { DesuLogoSvg } from './components/DesuLogoSvg';
import { HistoryPanel } from './components/HistoryPanel';
import {
  BookOpenIcon,
  CloseIcon,
  ExitIcon,
  ImageIcon,
  KeyboardIcon,
  MenuIcon,
  MicIcon,
  MonitorIcon,
  SendIcon,
  StopSquareIcon,
  VolumeIcon,
} from './components/Icons';
import { ScreenPermissionModal } from './components/ScreenPermissionModal';
import {
  historyOwner,
  loadConversations,
  saveConversation,
  titleOf,
  type AiHostConversation,
} from './history';
import { showConfirm } from '../../components/DialogHost';
import type {
  AiHostImageInput,
  AiHostMessage,
  AiHostScreenProps,
  VoicePersona,
} from './types';

const BG_IMAGE = require('./assets/desu-bg.jpg');
const DEFAULT_IDLE_TIMEOUT_MS = 45_000;
const SCREEN_CONSENT_KEY = 'beetook.aiHost.screenConsent';
const SCREEN_REASON = 'To view your Bee Took screen and guide you step-by-step.';

function makeId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Bee Took AI Host screen ("Desu"). English-only UI. */
export const AiHostScreen: React.FC<AiHostScreenProps> = ({
  onBack,
  onUser = null,
  authToken = null,
  deviceId = null,
  edgeFunctionUrl,
  initialHistory = [],
  onHistoryChange,
  onPickImage,
  onStartScreenShare,
  onStopScreenShare,
  captureScreenFrame,
  idleTimeoutMs = DEFAULT_IDLE_TIMEOUT_MS,
}) => {
  const language = 'en' as const;
  const [voicePersona, setVoicePersona] = useState<VoicePersona>('young_male');
  const [messages, setMessages] = useState<AiHostMessage[]>(initialHistory);
  const [isThinking, setIsThinking] = useState(false);
  const [userCaption, setUserCaption] = useState('');
  const [desuCaption, setDesuCaption] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);

  const [showTextBar, setShowTextBar] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [pendingImage, setPendingImage] = useState<AiHostImageInput | null>(null);

  const [guideOpen, setGuideOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [screenShareActive, setScreenShareActive] = useState(false);
  const [screenPrompt, setScreenPrompt] = useState<{ reason: string } | null>(null);

  const [owner, setOwner] = useState<string | null>(null);
  const [conversations, setConversations] = useState<AiHostConversation[]>([]);
  const [convId, setConvId] = useState(makeId);
  const convIdRef = useRef(convId);
  convIdRef.current = convId;

  const greetedRef = useRef(false);
  const messagesRef = useRef<AiHostMessage[]>(initialHistory);
  messagesRef.current = messages;
  const userActedRef = useRef(false);
  const screenConsentRef = useRef(false);
  const sharingBusyRef = useRef(false);
  const [activityTick, setActivityTick] = useState(0);
  const touchActivity = useCallback(() => setActivityTick((t) => t + 1), []);

  const { isRecording, isSpeaking, startRecording, stopRecording, playBase64Audio, stopPlayback } =
    useVoiceSession();

  const clientOptions = useMemo(
    () => ({ edgeFunctionUrl, authToken, deviceId }),
    [edgeFunctionUrl, authToken, deviceId]
  );

  useEffect(() => {
    let alive = true;
    void AsyncStorage.getItem(SCREEN_CONSENT_KEY)
      .then((v) => {
        screenConsentRef.current = v === '1';
      })
      .catch(() => undefined);
    void historyOwner().then(async (o) => {
      const list = await loadConversations(o);
      if (!alive) return;
      setOwner(o);
      setConversations(list);
    });
    return () => {
      alive = false;
    };
  }, []);

  const persist = useCallback(
    (updated: AiHostMessage[]) => {
      if (!owner || updated.length === 0) return;
      const conv: AiHostConversation = {
        id: convIdRef.current,
        title: titleOf(updated),
        updatedAt: Date.now(),
        messages: updated,
      };
      void saveConversation(owner, conv).then(setConversations).catch(() => undefined);
    },
    [owner]
  );

  const appendTurn = useCallback(
    (userText: string, assistantText: string, hasImage = false) => {
      const now = Date.now();
      const next: AiHostMessage[] = [];
      if (userText.trim()) {
        next.push({ id: makeId(), role: 'user', text: userText.trim(), createdAt: now, hasImage });
      }
      if (assistantText.trim()) {
        next.push({ id: makeId(), role: 'assistant', text: assistantText.trim(), createdAt: now + 1 });
      }
      if (next.length === 0) return;
      const updated = [...messagesRef.current, ...next];
      messagesRef.current = updated;
      setMessages(updated);
      onHistoryChange?.(updated);
      persist(updated);
    },
    [onHistoryChange, persist]
  );

  // Proactive greeting only for users with no prior conversation history (the server decides).
  useEffect(() => {
    if (greetedRef.current || messagesRef.current.length > 0) return;
    greetedRef.current = true;
    let cancelled = false;
    const runGreeting = async () => {
      try {
        setIsThinking(true);
        const res = await fetchNewUserGreeting(language, voicePersona, clientOptions);
        if (cancelled || res.skipped || !res.replyText) return;
        setDesuCaption(res.replyText);
        if (res.audioBase64) await playBase64Audio(res.audioBase64, res.audioMimeType);
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : '';
        if (msg) setErrorText(msg);
      } finally {
        if (!cancelled) setIsThinking(false);
      }
    };
    void runGreeting();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleTurn = useCallback(
    async (params: {
      action: 'chat' | 'voice_turn';
      text?: string;
      image?: AiHostImageInput | null;
      audio?: { base64: string; mimeType: string } | null;
    }) => {
      userActedRef.current = true;
      touchActivity();
      stopPlayback();
      setErrorText(null);
      setIsThinking(true);

      let turnImage = params.image ?? null;
      let screenFrame = false;
      if (!turnImage && screenShareActive && captureScreenFrame) {
        try {
          const frame = await captureScreenFrame();
          if (frame) {
            turnImage = frame;
            screenFrame = true;
          }
        } catch {
          // continue without a frame
        }
      }

      const shownUser =
        params.text?.trim() ||
        (params.image ? 'Screenshot sent' : screenFrame ? 'Looking at your screen' : 'Processing voice...');
      setUserCaption(shownUser);
      setDesuCaption('');

      try {
        const res = await sendAiHostTurn(
          {
            action: params.action,
            language,
            voicePersona,
            hasHistory: messagesRef.current.length > 0,
            history: messagesRef.current,
            user: onUser,
            text: params.text,
            image: turnImage,
            screenFrame,
            audio: params.audio,
            includeAudio: true,
          },
          clientOptions
        );
        const finalUserText =
          res.userTranscript || params.text?.trim() || (params.image ? shownUser : '');
        setUserCaption('');
        setDesuCaption(res.replyText);
        if (res.voicePersona && res.voicePersona !== voicePersona) setVoicePersona(res.voicePersona);
        appendTurn(finalUserText, res.replyText, Boolean(turnImage));
        if (res.audioBase64) await playBase64Audio(res.audioBase64, res.audioMimeType);
        if (res.needsScreenHelp && !screenShareActive) {
          setScreenPrompt({ reason: res.screenHelpReason || SCREEN_REASON });
        }
      } catch (err) {
        setUserCaption('');
        setErrorText(err instanceof Error ? err.message : 'Unable to reach Desu right now.');
      } finally {
        setIsThinking(false);
        touchActivity();
      }
    },
    [appendTurn, captureScreenFrame, clientOptions, onUser, playBase64Audio, screenShareActive, stopPlayback, touchActivity, voicePersona]
  );

  const handleMicPress = async () => {
    touchActivity();
    if (isSpeaking) {
      stopPlayback();
      return;
    }
    if (isRecording) {
      const clip = await stopRecording();
      if (clip) {
        await handleTurn({ action: 'voice_turn', audio: clip, image: pendingImage });
        setPendingImage(null);
      }
      return;
    }
    const perm = await startRecording();
    if (perm === 'granted') return;
    if (perm === 'blocked') {
      setErrorText('Microphone access is turned off for Bee Took.');
      const open = await showConfirm({
        title: 'Allow microphone',
        message: 'Turn on microphone access for Bee Took in Settings to talk with Desu.',
        ok: 'Open Settings',
        cancel: 'Not now',
      });
      if (open && Platform.OS !== 'web') void Linking.openSettings().catch(() => undefined);
      return;
    }
    setErrorText('Microphone permission is required to speak with Desu.');
  };

  const handleSendText = () => {
    const clean = draftText.trim();
    if (!clean && !pendingImage) return;
    const img = pendingImage;
    setDraftText('');
    setPendingImage(null);
    void handleTurn({ action: 'chat', text: clean, image: img });
  };

  const handlePickScreenshot = async () => {
    touchActivity();
    if (!onPickImage) {
      setErrorText('Screenshot picker is not connected yet.');
      return;
    }
    try {
      const picked = await onPickImage();
      if (picked) {
        setPendingImage(picked);
        setShowTextBar(true);
      }
    } catch {
      setErrorText('Unable to open screenshot.');
    }
  };

  const startShare = useCallback(
    async (reason: string) => {
      if (!onStartScreenShare || sharingBusyRef.current) return;
      sharingBusyRef.current = true;
      try {
        const started = await onStartScreenShare(reason);
        setScreenShareActive(Boolean(started));
        if (!started) setErrorText('Screen sharing was not allowed. Tap the screen button to try again.');
      } finally {
        sharingBusyRef.current = false;
        touchActivity();
      }
    },
    [onStartScreenShare, touchActivity]
  );

  /** In-app consent is asked once; afterwards only the required system dialog is shown. */
  const requestScreenShare = useCallback(
    (reason: string) => {
      if (screenShareActive) return;
      if (screenConsentRef.current && onStartScreenShare) void startShare(reason);
      else setScreenPrompt({ reason });
    },
    [onStartScreenShare, screenShareActive, startShare]
  );

  const stopShare = useCallback(() => {
    onStopScreenShare?.();
    setScreenShareActive(false);
  }, [onStopScreenShare]);

  const statusText = isThinking
    ? 'Desu is thinking...'
    : isRecording
    ? 'Listening — tap to send'
    : isSpeaking
    ? 'Desu is speaking...'
    : screenShareActive
    ? 'Viewing your screen — tap the mic to talk'
    : 'Welcome — tap the mic to talk';

  const handleClose = useCallback(() => {
    stopPlayback();
    if (screenShareActive) stopShare();
    onBack();
  }, [onBack, screenShareActive, stopPlayback, stopShare]);

  // Auto-close: the user opened Desu but has not said anything yet.
  useEffect(() => {
    if (userActedRef.current || guideOpen || historyOpen || screenPrompt) return undefined;
    const t = setTimeout(() => {
      if (!userActedRef.current) handleClose();
    }, idleTimeoutMs);
    return () => clearTimeout(t);
  }, [activityTick, guideOpen, historyOpen, screenPrompt, idleTimeoutMs, handleClose]);

  const openConversation = (c: AiHostConversation) => {
    userActedRef.current = true;
    stopPlayback();
    setConvId(c.id);
    convIdRef.current = c.id;
    messagesRef.current = c.messages;
    setMessages(c.messages);
    setErrorText(null);
    setUserCaption('');
    const lastDesu = [...c.messages].reverse().find((m) => m.role === 'assistant');
    setDesuCaption(lastDesu?.text ?? '');
  };

  const newConversation = () => {
    userActedRef.current = true;
    stopPlayback();
    const id = makeId();
    setConvId(id);
    convIdRef.current = id;
    messagesRef.current = [];
    setMessages([]);
    setErrorText(null);
    setUserCaption('');
    setDesuCaption('');
  };

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />
      <Image source={BG_IMAGE} contentFit="cover" contentPosition="center" style={StyleSheet.absoluteFill} />
      <View pointerEvents="none" style={styles.topScrim} />
      <View pointerEvents="none" style={styles.bottomScrim} />

      <SafeAreaView style={styles.safeArea}>
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Pressable
                onPress={() => {
                  touchActivity();
                  setHistoryOpen(true);
                }}
                accessibilityLabel="Conversation history"
                testID="ai-host-history"
                style={styles.menuBtn}
              >
                <MenuIcon size={22} color="#ffffff" />
              </Pressable>
              <DesuLogoSvg size={28} />
              <Text style={styles.brandText}>Desu Host</Text>
            </View>
            <Pressable onPress={() => setGuideOpen(true)} accessibilityLabel="Bee Took Guide" style={styles.guideBtn}>
              <BookOpenIcon size={15} color="#fde68a" />
              <Text style={styles.guideBtnText}>Guide</Text>
            </Pressable>
          </View>

          {screenShareActive && (
            <View style={styles.shareBadge}>
              <View style={styles.liveDot} />
              <Text style={styles.shareBadgeText}>Reading screen</Text>
              <Pressable onPress={stopShare} style={styles.stopShareBtn}>
                <Text style={styles.stopShareText}>Stop</Text>
              </Pressable>
            </View>
          )}

          <Pressable onPress={() => { if (isSpeaking) stopPlayback(); }} style={styles.stage}>
            <View style={styles.statusPill}>
              {isThinking ? (
                <ActivityIndicator size="small" color="#22d3ee" />
              ) : isSpeaking ? (
                <VolumeIcon size={15} color="#fbbf24" />
              ) : null}
              <Text style={styles.statusText}>{statusText}</Text>
            </View>
            {(errorText || userCaption || desuCaption) && (
              <View style={styles.captionCard}>
                {errorText ? (
                  <Text style={styles.errorText}>{errorText}</Text>
                ) : (
                  <>
                    {userCaption ? <Text numberOfLines={2} style={styles.userCaption}>{userCaption}</Text> : null}
                    {desuCaption ? <Text numberOfLines={5} style={styles.desuCaption}>{desuCaption}</Text> : null}
                  </>
                )}
              </View>
            )}
          </Pressable>

          <View style={styles.dock}>
            {showTextBar && (
              <View style={styles.textSection}>
                {pendingImage && (
                  <View style={styles.imageChip}>
                    {pendingImage.uri ? (
                      <Image source={{ uri: pendingImage.uri }} contentFit="cover" style={styles.imageThumb} />
                    ) : null}
                    <Text style={styles.imageChipText}>Screenshot attached</Text>
                    <Pressable onPress={() => setPendingImage(null)}>
                      <CloseIcon size={16} color="#e5e7eb" />
                    </Pressable>
                  </View>
                )}
                <View style={styles.inputRow}>
                  {onPickImage && (
                    <Pressable onPress={() => void handlePickScreenshot()} style={styles.iconAction}>
                      <ImageIcon size={18} color="#fde68a" />
                    </Pressable>
                  )}
                  <TextInput
                    value={draftText}
                    onChangeText={(t) => {
                      touchActivity();
                      setDraftText(t);
                    }}
                    placeholder="Type a message or attach screenshot..."
                    placeholderTextColor="rgba(255,255,255,0.5)"
                    returnKeyType="send"
                    onSubmitEditing={handleSendText}
                    style={styles.textInput}
                  />
                  <Pressable
                    onPress={handleSendText}
                    disabled={!draftText.trim() && !pendingImage}
                    style={[styles.sendBtn, !draftText.trim() && !pendingImage && styles.sendBtnDisabled]}
                  >
                    <SendIcon size={17} color="#121214" />
                  </Pressable>
                </View>
              </View>
            )}

            {/* One row, four equal buttons */}
            <View style={styles.controlsRow}>
              <Pressable
                onPress={() => {
                  touchActivity();
                  if (screenShareActive) stopShare();
                  else requestScreenShare(SCREEN_REASON);
                }}
                accessibilityLabel={screenShareActive ? 'Stop screen sharing' : 'Share screen'}
                style={[styles.ctrlBtn, screenShareActive && styles.ctrlBtnAmber]}
              >
                <MonitorIcon size={24} color={screenShareActive ? '#121214' : '#ffffff'} />
              </Pressable>

              <Pressable
                onPress={() => void handleMicPress()}
                accessibilityLabel={isRecording ? 'Stop and send' : 'Start speaking'}
                style={[styles.ctrlBtn, styles.micBtn, isRecording && styles.micBtnActive]}
              >
                {isRecording ? <StopSquareIcon size={24} color="#121214" /> : <MicIcon size={26} color="#ffffff" />}
              </Pressable>

              <Pressable
                onPress={() => {
                  touchActivity();
                  setShowTextBar((v) => !v);
                }}
                accessibilityLabel="Toggle text input"
                style={[styles.ctrlBtn, showTextBar && styles.ctrlBtnCyan]}
              >
                <KeyboardIcon size={24} color={showTextBar ? '#041e49' : '#ffffff'} />
              </Pressable>

              <Pressable
                onPress={handleClose}
                accessibilityLabel="Exit Desu"
                testID="ai-host-hangup"
                style={[styles.ctrlBtn, styles.exitBtn]}
              >
                <ExitIcon size={24} color="#ffffff" />
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>

      <BeeTookGuideModal
        visible={guideOpen}
        user={onUser}
        onClose={() => setGuideOpen(false)}
        onAskTopic={(prompt) => {
          void handleTurn({ action: 'chat', text: prompt });
        }}
        onRequestScreenHelp={() => requestScreenShare(SCREEN_REASON)}
      />

      <HistoryPanel
        visible={historyOpen}
        conversations={conversations}
        activeId={convId}
        messages={messages}
        isThinking={isThinking}
        errorText={errorText}
        onClose={() => setHistoryOpen(false)}
        onOpen={openConversation}
        onNew={newConversation}
        onSend={(text) => void handleTurn({ action: 'chat', text })}
      />

      <ScreenPermissionModal
        visible={Boolean(screenPrompt)}
        reason={screenPrompt?.reason || SCREEN_REASON}
        hasNativeScreenShare={Boolean(onStartScreenShare)}
        hasImagePicker={Boolean(onPickImage)}
        onAllowScreenShare={() => {
          const reason = screenPrompt?.reason || SCREEN_REASON;
          setScreenPrompt(null);
          screenConsentRef.current = true;
          void AsyncStorage.setItem(SCREEN_CONSENT_KEY, '1').catch(() => undefined);
          void startShare(reason);
        }}
        onUploadScreenshot={() => {
          setScreenPrompt(null);
          void handlePickScreenshot();
        }}
        onDecline={() => setScreenPrompt(null)}
      />
    </View>
  );
};

const BTN = 60;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  flex: { flex: 1 },
  safeArea: {
    flex: 1,
    paddingTop: Platform.OS === 'android' ? StatusBar.currentHeight || 24 : 0,
  },
  topScrim: { position: 'absolute', top: 0, left: 0, right: 0, height: 120, backgroundColor: 'rgba(0,0,0,0.42)' },
  bottomScrim: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 260, backgroundColor: 'rgba(0,0,0,0.52)' },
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
    alignSelf: 'flex-end',
    marginRight: 14,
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
  stopShareBtn: { backgroundColor: 'rgba(239,68,68,0.22)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  stopShareText: { color: '#fca5a5', fontSize: 11, fontWeight: '700' },
  stage: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: 18, paddingBottom: 14 },
  statusPill: {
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
    backgroundColor: 'rgba(0,0,0,0.58)',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    gap: 4,
  },
  userCaption: { color: 'rgba(255,255,255,0.72)', fontSize: 12, textAlign: 'center' },
  desuCaption: { color: '#fde68a', fontSize: 14, lineHeight: 21, textAlign: 'center' },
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
  micBtn: { backgroundColor: '#f59e0b', elevation: 6 },
  micBtnActive: { backgroundColor: '#fde68a' },
  exitBtn: {
    backgroundColor: '#dc2626',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.25)',
    elevation: 6,
  },
});

export default AiHostScreen;
