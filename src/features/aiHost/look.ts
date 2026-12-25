import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchLook } from './api/aiHostClient';

const KEY = 'beetook.aiHost.background';
let known: string | null | undefined;
/** The last picture is remembered on the phone, so the page opens with it at once, also without internet. */
export function useDesuLook(): string | null {
  const [url, setUrl] = useState<string | null>(known ?? null);
  useEffect(() => {
    let on = true;
    const show = (u: string | null) => { known = u; if (on) setUrl(u); };
    void (known === undefined ? AsyncStorage.getItem(KEY).then((v) => show(v || null)).catch(() => undefined) : Promise.resolve())
      .then(fetchLook).then((u) => { show(u); void AsyncStorage.setItem(KEY, u ?? '').catch(() => undefined); }).catch(() => undefined);
    return () => { on = false; };
  }, []);
  return url;
}
