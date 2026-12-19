import React from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { AiHostLanguage } from '../types';
import { ImageIcon, MonitorIcon, ShieldCheckIcon } from './Icons';

interface ScreenPermissionModalProps {
  visible: boolean;
  language: AiHostLanguage;
  reason: string;
  hasNativeScreenShare: boolean;
  hasImagePicker: boolean;
  onAllowScreenShare: () => void;
  onUploadScreenshot: () => void;
  onDecline: () => void;
}

export const ScreenPermissionModal: React.FC<ScreenPermissionModalProps> = ({
  visible,
  language,
  reason,
  hasNativeScreenShare,
  hasImagePicker,
  onAllowScreenShare,
  onUploadScreenshot,
  onDecline,
}) => {
  const isAm = language === 'am';

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onDecline}
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.headerRow}>
            <View style={styles.iconBox}>
              <MonitorIcon size={22} color="#fcd34d" />
            </View>
            <View style={styles.titleWrap}>
              <Text style={styles.title}>
                {isAm
                  ? 'ስክሪንዎን ለደሱ ማጋራት ይፈልጋሉ?'
                  : 'Share your screen with Desu?'}
              </Text>
              <Text style={styles.reason}>{reason}</Text>
            </View>
          </View>

          <View style={styles.privacyBox}>
            <ShieldCheckIcon size={16} color="#34d399" />
            <Text style={styles.privacyText}>
              {isAm
                ? 'ግላዊነትዎ የተጠበቀ ነው፦ የይለፍ ቃል (Password)፣ OTP ኮድ ወይም የካርድ መረጃ አያሳዩ። በማንኛውም ጊዜ ማቆም ይችላሉ።'
                : 'For your privacy, avoid showing passwords, OTP codes, or card details. You can stop anytime.'}
            </Text>
          </View>

          {hasNativeScreenShare && (
            <Pressable
              onPress={onAllowScreenShare}
              style={({ pressed }) => [
                styles.primaryBtn,
                pressed && styles.pressed,
              ]}
            >
              <MonitorIcon size={16} color="#121214" />
              <Text style={styles.primaryBtnText}>
                {isAm ? 'ፈቅጄ ስክሪን አጋራ' : 'Allow & Share Screen'}
              </Text>
            </Pressable>
          )}

          {hasImagePicker && (
            <Pressable
              onPress={onUploadScreenshot}
              style={({ pressed }) => [
                hasNativeScreenShare ? styles.secondaryBtn : styles.primaryBtn,
                pressed && styles.pressed,
              ]}
            >
              <ImageIcon
                size={16}
                color={hasNativeScreenShare ? '#ffffff' : '#121214'}
              />
              <Text
                style={
                  hasNativeScreenShare
                    ? styles.secondaryBtnText
                    : styles.primaryBtnText
                }
              >
                {isAm ? 'ስክሪንሾት ላክ' : 'Send Screenshot'}
              </Text>
            </Pressable>
          )}

          {!hasNativeScreenShare && !hasImagePicker && (
            <Text style={styles.fallbackHint}>
              {isAm
                ? 'የ Bee Took ችግርዎን በድምፅ ወይም በፅሁፍ ይንገሩኝ፤ በደረጃ እረዳዎታለሁ።'
                : 'Describe what you see on screen by voice or text and I will guide you step-by-step.'}
            </Text>
          )}

          <Pressable
            onPress={onDecline}
            style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}
          >
            <Text style={styles.cancelBtnText}>
              {isAm ? 'አሁን አልፈልግም' : 'Not now'}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.68)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#15161a',
    borderRadius: 24,
    padding: 20,
    borderWidth: 1,
    borderColor: 'rgba(251,191,36,0.35)',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: 'rgba(245,158,11,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(251,191,36,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleWrap: {
    flex: 1,
  },
  title: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 22,
  },
  reason: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 12,
    lineHeight: 18,
    marginTop: 4,
  },
  privacyBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 14,
    padding: 12,
    marginTop: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  privacyText: {
    flex: 1,
    color: 'rgba(255,255,255,0.78)',
    fontSize: 11,
    lineHeight: 16,
  },
  primaryBtn: {
    marginTop: 14,
    minHeight: 46,
    borderRadius: 14,
    backgroundColor: '#f59e0b',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  primaryBtnText: {
    color: '#121214',
    fontSize: 14,
    fontWeight: '700',
  },
  secondaryBtn: {
    marginTop: 8,
    minHeight: 42,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  secondaryBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '600',
  },
  fallbackHint: {
    marginTop: 12,
    color: '#fde68a',
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
  cancelBtn: {
    marginTop: 8,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    color: 'rgba(255,255,255,0.65)',
    fontSize: 13,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.85,
  },
});
