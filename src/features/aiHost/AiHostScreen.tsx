import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import {
  fetchNewUserGreeting,
  sendAiHostTurn,
} from './api/aiHostClient';
import { useVoiceSession } from './hooks/useVoiceRecorder';
import { BeeTookGuideModal } from './components/BeeTookGuideModal';
import { DesuLogoSvg } from './components/DesuLogoSvg';
import {
  ArrowLeftIcon,
  BookOpenIcon,
  CloseIcon,
  HangupIcon,
  ImageIcon,
  KeyboardIcon,
  MicIcon,
  MonitorIcon,
  SendIcon,
  StopSquareIcon,
  VolumeIcon,
} from './components/Icons';
import { ScreenPermissionModal } from './components/ScreenPermissionModal';
import type {
  AiHostImageInput,
  AiHostLanguage,
  AiHostMessage,
  AiHostScreenProps,
  VoicePersona,
} from './types';

const BG_IMAGE = require('./assets/desu-bg.jpg');
const DEFAULT_IDLE_TIMEOUT_MS = 45_000;

function makeId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Self-contained Bee Took AI Host screen ("Desu" / "ደሱ").
 *
 * Props:
 * - onBack (required): returns to Bee Took's state-based router in App.tsx.
 * - onUser (optional): current signed-in Bee Took user stats/name.
 * - authToken (optional): Supabase session JWT passed to the ai-host Edge Function.
 * - onPickImage (optional): hook to pick a screenshot using Bee Took's existing picker.
 * - onStartScreenShare / onStopScreenShare (optional): native MediaProjection / browser getDisplayMedia.
 * - captureScreenFrame (optional): grabs the latest shared screen frame for the next turn.
 */
export const AiHostScreen: React.FC<AiHostScreenProps> = ({
  onBack,
  onUser = null,
  authToken = null,
  deviceId = null,
  edgeFunctionUrl,
  initialLanguage = 'am',
  initialHistory = [],
  onHistoryChange,
  onPickImage,
  onStartScreenShare,
  onStopScreenShare,
  captureScreenFrame,
  idleTimeoutMs = DEFAULT_IDLE_TIMEOUT_MS,
}) => {
  const [language, setLanguage] = useState<AiHostLanguage>(initialLanguage);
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
  const [screenShareActive, setScreenShareActive] = useState(false);
  const [screenPrompt, setScreenPrompt] = useState<{ reason: string } | null>(
    null
  );

  const greetedRef = useRef(false);
  const messagesRef = useRef<AiHostMessage[]>(initialHistory);
  messagesRef.current = messages;
  const userActedRef = useRef(false);
  const [activityTick, setActivityTick] = useState(0);

  const isAm = language === 'am';
  const touchActivity = useCallback(() => setActivityTick((t) => t + 1), []);

  const {
    isRecording,
    isSpeaking,
    startRecording,
    stopRecording,
    playBase64Audio,
    stopPlayback,
  } = useVoiceSession();

  const clientOptions = useMemo(
    () => ({ edgeFunctionUrl, authToken, deviceId }),
    [edgeFunctionUrl, authToken, deviceId]
  );

  const appendTurn = useCallback(
    (userText: string, assistantText: string, hasImage = false) => {
      const now = Date.now();
      const nextEntries: AiHostMessage[] = [];
      if (userText.trim()) {
        nextEntries.push({
          id: makeId(),
          role: 'user',
          text: userText.trim(),
          createdAt: now,
          hasImage,
        });
      }
      if (assistantText.trim()) {
        nextEntries.push({
          id: makeId(),
          role: 'assistant',
          text: assistantText.trim(),
          createdAt: now + 1,
        });
      }
      if (nextEntries.length === 0) return;

      const updated = [...messagesRef.current, ...nextEntries];
      setMessages(updated);
      onHistoryChange?.(updated);
    },
    [onHistoryChange]
  );

  // Proactive greeting only for users with no prior conversation history (the server decides).
  useEffect(() => {
    if (greetedRef.current || messagesRef.current.length > 0) return;
    greetedRef.current = true;
    let cancelled = false;

    const runGreeting = async () => {
      try {
        setIsThinking(true);
        const res = await fetchNewUserGreeting(
          language,
          voicePersona,
          clientOptions
        );
        if (cancelled || res.skipped || !res.replyText) return;
        setDesuCaption(res.replyText);
        if (res.audioBase64) {
          await playBase64Audio(res.audioBase64, res.audioMimeType);
        }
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
    // Run strictly once on initial mount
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

      // While the user is sharing their screen, grab the current frame for Desu to look at.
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
          // Look at what the user said without a frame
        }
      }

      const shownUser =
        params.text?.trim() ||
        (params.image
          ? isAm
            ? 'ፎቶ / ስክሪንሾት ተልኳል'
            : 'Screenshot sent'
          : screenFrame
          ? isAm
            ? 'ስክሪን ተመልክቷል'
            : 'Looking at your screen'
          : isAm
          ? 'በድምፅ እያነጋገሩ ነው...'
          : 'Processing voice...');
      setUserCaption(shownUser);
      setDesuCaption('');

      try {
        const hasHistory = messagesRef.current.length > 0;
        const res = await sendAiHostTurn(
          {
            action: params.action,
            language,
            voicePersona,
            hasHistory,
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

        if (res.voicePersona && res.voicePersona !== voicePersona) {
          setVoicePersona(res.voicePersona);
        }

        appendTurn(finalUserText, res.replyText, Boolean(turnImage));

        if (res.audioBase64) {
          await playBase64Audio(res.audioBase64, res.audioMimeType);
        }

        if (res.needsScreenHelp && !screenShareActive) {
          setScreenPrompt({
            reason:
              res.screenHelpReason ||
              (isAm
                ? 'የ Bee Took መተግበሪያ ስክሪንዎን አይቼ በደረጃ እንድረዳዎት።'
                : 'To view your Bee Took screen and guide you step-by-step.'),
          });
        }
      } catch (err) {
        setUserCaption('');
        setErrorText(
          err instanceof Error
            ? err.message
            : isAm
            ? 'ከደሱ ጋር መገናኘት አልተቻለም።'
            : 'Unable to reach Desu right now.'
        );
      } finally {
        setIsThinking(false);
        touchActivity();
      }
    },
    [
      appendTurn,
      captureScreenFrame,
      clientOptions,
      isAm,
      language,
      onUser,
      playBase64Audio,
      screenShareActive,
      stopPlayback,
      touchActivity,
      voicePersona,
    ]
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
        await handleTurn({
          action: 'voice_turn',
          audio: clip,
          image: pendingImage,
        });
        setPendingImage(null);
      }
      return;
    }
    const ok = await startRecording();
    if (!ok) {
      setErrorText(
        isAm
          ? 'ድምፅ ለመቀበል የማይክሮፎን ፈቃድ ያስፈልጋል።'
          : 'Microphone permission is required to speak with Desu.'
      );
    }
  };

  const handleSendText = () => {
    const clean = draftText.trim();
    if (!clean && !pendingImage) return;
    const img = pendingImage;
    setDraftText('');
    setPendingImage(null);
    void handleTurn({
      action: 'chat',
      text: clean,
      image: img,
    });
  };

  const handlePickScreenshot = async () => {
    touchActivity();
    if (!onPickImage) {
      setErrorText(
        isAm
          ? 'ስክሪንሾት መምረጫ በዋናው አፕ ውስጥ አልተያያዘም።'
          : 'Screenshot picker is not connected yet.'
      );
      return;
    }
    try {
      const picked = await onPickImage();
      if (picked) {
        setPendingImage(picked);
        setShowTextBar(true);
      }
    } catch {
      setErrorText(
        isAm ? 'ፎቶውን መክፈት አልተቻለም።' : 'Unable to open screenshot.'
      );
    }
  };

  const statusText = isThinking
    ? isAm
      ? 'ደሱ ምላሽ በማዘጋጀት ላይ ነው...'
      : 'Desu is thinking...'
    : isRecording
    ? isAm
      ? 'እያዳመጥኩ ነው — ሲጨርሱ ይጫኑ'
      : 'Listening — tap to send'
    : isSpeaking
    ? isAm
      ? 'ደሱ እየተናገረ ነው...'
      : 'Desu is speaking...'
    : screenShareActive
    ? isAm
      ? 'ስክሪንዎን እያየሁ ነው — ለመናገር ማይኩን ይጫኑ'
      : 'Viewing your screen — tap the mic to talk'
    : isAm
    ? 'እንኳን ደህና መጡ — ለመነጋገር ማይኩን ይጫኑ'
    : 'Welcome — tap the mic to talk';

  const handleClose = useCallback(() => {
    stopPlayback();
    if (screenShareActive) {
      onStopScreenShare?.();
      setScreenShareActive(false);
    }
    onBack();
  }, [onBack, onStopScreenShare, screenShareActive, stopPlayback]);

  // Auto-close: the user opened Desu but has not said anything yet.
  useEffect(() => {
    if (userActedRef.current || guideOpen || screenPrompt) return undefined;
    const t = setTimeout(() => {
      if (!userActedRef.current) handleClose();
    }, idleTimeoutMs);
    return () => clearTimeout(t);
  }, [activityTick, guideOpen, screenPrompt, idleTimeoutMs, handleClose]);

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />

      {/* Full-bleed uploaded Bee Took host artwork */}
      <Image
        source={BG_IMAGE}
        contentFit="cover"
        contentPosition="center"
        style={StyleSheet.absoluteFill}
      />

      {/* Subtle legibility scrims */}
      <View pointerEvents="none" style={styles.topScrim} />
      <View pointerEvents="none" style={styles.bottomScrim} />

      <SafeAreaView style={styles.safeArea}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          {/* Top Header */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Pressable
                onPress={handleClose}
                accessibilityLabel={isAm ? 'ተመለስ' : 'Go back'}
                style={styles.backBtn}
              >
                <ArrowLeftIcon size={22} color="#ffffff" />
              </Pressable>
              <DesuLogoSvg size={28} />
              <Text style={styles.brandText}>
                {isAm ? 'ደሱ አስተናጋጅ' : 'Desu Host'}
              </Text>
            </View>

            <Pressable
              onPress={() => setGuideOpen(true)}
              accessibilityLabel={isAm ? 'የ Bee Took መመሪያ' : 'Bee Took Guide'}
              style={styles.guideBtn}
            >
              <BookOpenIcon size={15} color="#fde68a" />
              <Text style={styles.guideBtnText}>
                {isAm ? 'መመሪያ' : 'Guide'}
              </Text>
            </Pressable>
          </View>

          {/* Active screen-sharing badge */}
          {screenShareActive && (
            <View style={styles.shareBadge}>
              <View style={styles.liveDot} />
              <Text style={styles.shareBadgeText}>
                {isAm ? 'ስክሪን እየታየ ነው' : 'Reading screen'}
              </Text>
              <Pressable
                onPress={() => {
                  onStopScreenShare?.();
                  setScreenShareActive(false);
                }}
                style={styles.stopShareBtn}
              >
                <Text style={styles.stopShareText}>
                  {isAm ? 'አቁም' : 'Stop'}
                </Text>
              </Pressable>
            </View>
          )}

          {/* Open center stage showing artwork; tap to interrupt speech */}
          <Pressable
            onPress={() => {
              if (isSpeaking) stopPlayback();
            }}
            style={styles.stage}
          >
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
                    {userCaption ? (
                      <Text numberOfLines={2} style={styles.userCaption}>
                        {userCaption}
                      </Text>
                    ) : null}
                    {desuCaption ? (
                      <Text numberOfLines={5} style={styles.desuCaption}>
                        {desuCaption}
                      </Text>
                    ) : null}
                  </>
                )}
              </View>
            )}
          </Pressable>

          {/* Bottom Controls Dock */}
          <View style={styles.dock}>
            {showTextBar && (
              <View style={styles.textSection}>
                {pendingImage && (
                  <View style={styles.imageChip}>
                    {pendingImage.uri ? (
                      <Image
                        source={{ uri: pendingImage.uri }}
                        contentFit="cover"
                        style={styles.imageThumb}
                      />
                    ) : null}
                    <Text style={styles.imageChipText}>
                      {isAm ? 'ስክሪንሾት ተያይዟል' : 'Screenshot attached'}
                    </Text>
                    <Pressable onPress={() => setPendingImage(null)}>
                      <CloseIcon size={16} color="#e5e7eb" />
                    </Pressable>
                  </View>
                )}

                <View style={styles.inputRow}>
                  {onPickImage && (
                    <Pressable
                      onPress={() => void handlePickScreenshot()}
                      style={styles.iconAction}
                    >
                      <ImageIcon size={18} color="#fde68a" />
                    </Pressable>
                  )}
                  <TextInput
                    value={draftText}
                    onChangeText={(t) => {
                      touchActivity();
                      setDraftText(t);
                    }}
                    placeholder={
                      isAm
                        ? 'መልዕክት ይጻፉ ወይም ስክሪንሾት ያስገቡ...'
                        : 'Type a message or attach screenshot...'
                    }
                    placeholderTextColor="rgba(255,255,255,0.5)"
                    returnKeyType="send"
                    onSubmitEditing={handleSendText}
                    style={styles.textInput}
                  />
                  <Pressable
                    onPress={handleSendText}
                    disabled={!draftText.trim() && !pendingImage}
                    style={[
                      styles.sendBtn,
                      !draftText.trim() && !pendingImage && styles.sendBtnDisabled,
                    ]}
                  >
                    <SendIcon size={17} color="#121214" />
                  </Pressable>
                </View>
              </View>
            )}

            <View style={styles.controlsRow}>
              <Pressable
                onPress={() => {
                  touchActivity();
                  if (screenShareActive) {
                    onStopScreenShare?.();
                    setScreenShareActive(false);
                  } else {
                    setScreenPrompt({
                      reason: isAm
                        ? 'የ Bee Took መተግበሪያ ስክሪንዎን አይቼ በደረጃ እንድረዳዎት።'
                        : 'To view your Bee Took screen and guide you step-by-step.',
                    });
                  }
                }}
                accessibilityLabel={isAm ? 'ስክሪን አጋራ' : 'Share screen'}
                style={[
                  styles.ctrlBtn,
                  screenShareActive && styles.ctrlBtnAmber,
                ]}
              >
                <MonitorIcon
                  size={20}
                  color={screenShareActive ? '#121214' : '#ffffff'}
                />
              </Pressable>

              <Pressable
                onPress={() => void handleMicPress()}
                accessibilityLabel={
                  isRecording
                    ? isAm
                      ? 'ድምፅ ላክ'
                      : 'Stop and send'
                    : isAm
                    ? 'ማይክሮፎን ጀምር'
                    : 'Start speaking'
                }
                style={[
                  styles.micBtn,
                  isRecording && styles.micBtnActive,
                ]}
              >
                {isRecording ? (
                  <StopSquareIcon size={22} color="#121214" />
                ) : (
                  <MicIcon size={26} color="#ffffff" />
                )}
              </Pressable>

              <Pressable
                onPress={() => {
                  touchActivity();
                  setShowTextBar((v) => !v);
                }}
                accessibilityLabel={isAm ? 'በፅሁፍ ጻፍ' : 'Toggle text input'}
                style={[styles.ctrlBtn, showTextBar && styles.ctrlBtnCyan]}
              >
                <KeyboardIcon
                  size={20}
                  color={showTextBar ? '#041e49' : '#ffffff'}
                />
              </Pressable>
            </View>

            {/* Clear exit: red phone end-call button */}
            <View style={styles.hangupRow}>
              <Pressable
                onPress={handleClose}
                accessibilityLabel={isAm ? 'ደሱን ዝጋ' : 'Close Desu'}
                testID="ai-host-hangup"
                style={styles.hangupBtn}
              >
                <HangupIcon size={26} color="#ffffff" />
              </Pressable>
              <Text style={styles.hangupLabel}>
                {isAm ? 'ዝጋ' : 'Close'}
              </Text>
            </View>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>

      {/* Right Slide-Over Bee Took Guide & Eligibility Checker */}
      <BeeTookGuideModal
        visible={guideOpen}
        language={language}
        user={onUser}
        onClose={() => setGuideOpen(false)}
        onToggleLanguage={() => setLanguage((l) => (l === 'am' ? 'en' : 'am'))}
        onAskTopic={(prompt) => {
          void handleTurn({ action: 'chat', text: prompt });
        }}
        onRequestScreenHelp={() =>
          setScreenPrompt({
            reason: isAm
              ? 'የ Bee Took መተግበሪያ ስክሪንዎን አይቼ በደረጃ እንድረዳዎት።'
              : 'To view your Bee Took screen and guide you step-by-step.',
          })
        }
      />

      {/* Explicit Screen-Share Permission Modal */}
      <ScreenPermissionModal
        visible={Boolean(screenPrompt)}
        language={language}
        reason={
          screenPrompt?.reason ||
          (isAm
            ? 'የ Bee Took መተግበሪያ ስክሪንዎን አይቼ በደረጃ እንድረዳዎት።'
            : 'To view your Bee Took screen and guide you step-by-step.')
        }
        hasNativeScreenShare={Boolean(onStartScreenShare)}
        hasImagePicker={Boolean(onPickImage)}
        onAllowScreenShare={async () => {
          const reason = screenPrompt?.reason || '';
          setScreenPrompt(null);
          touchActivity();
          if (!onStartScreenShare) return;
          const started = await onStartScreenShare(reason);
          setScreenShareActive(Boolean(started));
          if (!started) {
            setErrorText(
              isAm
                ? 'ስክሪን ማጋራት አልተፈቀደም። እባክዎ ፈቃድ ሰጥተው እንደገና ይሞክሩ።'
                : 'Screen sharing was not allowed. Please grant permission and try again.'
            );
          }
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

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
  },
  flex: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
    paddingTop: Platform.OS === 'android' ? StatusBar.currentHeight || 24 : 0,
  },
  topScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 120,
    backgroundColor: 'rgba(0,0,0,0.42)',
  },
  bottomScrim: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 300,
    backgroundColor: 'rgba(0,0,0,0.52)',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  brandText: {
    color: '#ffffff',
    fontSize: 17,
    fontWeight: '700',
  },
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
  guideBtnText: {
    color: '#fde68a',
    fontSize: 12,
    fontWeight: '700',
  },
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
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#34d399',
  },
  shareBadgeText: {
    color: '#fde68a',
    fontSize: 11,
    fontWeight: '600',
  },
  stopShareBtn: {
    backgroundColor: 'rgba(239,68,68,0.22)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  stopShareText: {
    color: '#fca5a5',
    fontSize: 11,
    fontWeight: '700',
  },
  stage: {
    flex: 1,
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingBottom: 14,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 7,
  },
  statusText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '600',
  },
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
  userCaption: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 12,
    textAlign: 'center',
  },
  desuCaption: {
    color: '#fde68a',
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
  },
  errorText: {
    color: '#fca5a5',
    fontSize: 13,
    textAlign: 'center',
  },
  dock: {
    paddingHorizontal: 18,
    paddingBottom: 18,
    gap: 12,
  },
  textSection: {
    gap: 8,
  },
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
  imageThumb: {
    width: 34,
    height: 34,
    borderRadius: 8,
  },
  imageChipText: {
    color: '#ffffff',
    fontSize: 12,
  },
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
  iconAction: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textInput: {
    flex: 1,
    color: '#ffffff',
    fontSize: 14,
    paddingVertical: 8,
  },
  sendBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#fbbf24',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: {
    opacity: 0.4,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 20,
  },
  ctrlBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctrlBtnAmber: {
    backgroundColor: '#fbbf24',
  },
  ctrlBtnCyan: {
    backgroundColor: '#22d3ee',
  },
  micBtn: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#f59e0b',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
  },
  micBtnActive: {
    backgroundColor: '#fde68a',
  },
  hangupRow: {
    alignItems: 'center',
    paddingTop: 4,
    gap: 4,
  },
  hangupBtn: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: '#dc2626',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.25)',
    elevation: 8,
    shadowColor: '#000000',
    shadowOpacity: 0.4,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
  },
  hangupLabel: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 11,
    fontWeight: '700',
  },
});

export default AiHostScreen;
