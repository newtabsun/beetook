import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { AiHostScreen, type AiHostImageInput, type AiHostUser } from './index';
import { createScreenShareSession } from './screenShare';
import { getDeviceId } from './deviceId';
import { fetchMyProfile } from '../../lib/api';
import { partnerOverview } from '../../lib/partner';
import { useMyVip } from '../../components/Vip';
import { supabase } from '../../lib/supabase';

/** Wraps the Desu AI Host screen with the signed-in user's Bee Took stats, the screenshot picker and screen sharing. */
export function AiHostPage({ onBack }: { onBack: () => void }) {
  const vip = useMyVip();
  const [me, setMe] = useState<Omit<AiHostUser, 'isVip'> | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const screenShare = useMemo(() => createScreenShareSession(), []);
  const sharingRef = useRef(false);

  useEffect(() => {
    let alive = true;
    void getDeviceId().then((id) => { if (alive) setDeviceId(id); });
    void supabase.auth.getSession().then(({ data }) => { if (alive) setToken(data.session?.access_token ?? null); }).catch(() => undefined);
    const sub = supabase.auth.onAuthStateChange((_e, session) => { if (alive) setToken(session?.access_token ?? null); });
    void Promise.all([
      fetchMyProfile(),
      partnerOverview().catch(() => null),
    ]).then(([p, partner]) => {
      if (!alive || !p) return;
      const level = partner?.level ?? 0;
      setMe({
        id: p.id,
        displayName: p.display_name || p.username,
        followersCount: p.followers_count ?? 0,
        totalViews: p.views_count ?? 0,
        partnerLevel: level >= 2 ? 'L2' : level === 1 ? 'L1' : 'none',
      });
    }).catch(() => undefined);
    return () => {
      alive = false;
      sub.data.subscription.unsubscribe();
      if (sharingRef.current) {
        sharingRef.current = false;
        screenShare.stop();
      }
    };
  }, [screenShare]);

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onBack(); return true; });
    return () => sub.remove();
  }, [onBack]);

  const pickImage = useCallback(async (): Promise<AiHostImageInput | null> => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return null;
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.6 });
    if (r.canceled) return null;
    const a = r.assets[0];
    if (!a?.base64) return null;
    return { base64: a.base64, mimeType: a.mimeType || 'image/jpeg', uri: a.uri };
  }, []);

  const startScreenShare = useCallback(async (): Promise<boolean> => {
    const ok = await screenShare.start();
    sharingRef.current = ok;
    return ok;
  }, [screenShare]);

  const stopScreenShare = useCallback(() => {
    sharingRef.current = false;
    screenShare.stop();
  }, [screenShare]);

  const captureScreenFrame = useCallback(async (): Promise<AiHostImageInput | null> => {
    if (!sharingRef.current) return null;
    return screenShare.captureFrame();
  }, [screenShare]);

  const user: AiHostUser | null = me ? { ...me, isVip: vip } : null;

  return (
    <AiHostScreen
      onBack={onBack}
      onUser={user}
      authToken={token}
      deviceId={deviceId}
      initialLanguage="en"
      onPickImage={pickImage}
      onStartScreenShare={startScreenShare}
      onStopScreenShare={stopScreenShare}
      captureScreenFrame={captureScreenFrame}
    />
  );
}
