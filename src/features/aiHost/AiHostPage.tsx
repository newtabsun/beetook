import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { AiHostScreen, type AiHostImageInput, type AiHostUser } from './index';
import { fetchMyProfile } from '../../lib/api';
import { partnerOverview } from '../../lib/partner';
import { useMyVip } from '../../components/Vip';
import { supabase } from '../../lib/supabase';

/** Wraps the Desu AI Host screen with the signed-in user's Bee Took stats and the screenshot picker. */
export function AiHostPage({ onBack }: { onBack: () => void }) {
  const vip = useMyVip();
  const [me, setMe] = useState<Omit<AiHostUser, 'isVip'> | null>(null);
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void supabase.auth.getSession().then(({ data }) => { if (alive) setToken(data.session?.access_token ?? null); }).catch(() => undefined);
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
    return () => { alive = false; };
  }, []);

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

  const user: AiHostUser | null = me ? { ...me, isVip: vip } : null;

  return <AiHostScreen onBack={onBack} onUser={user} authToken={token} onPickImage={pickImage} />;
}
