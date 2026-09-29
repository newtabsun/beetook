// Local demo wallet (same key as web). Real coins are server-owned later — never trusted from client.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';

const KEY = 'beetook_wallet_v2';
const SEED = 5000;

export const formatCoins = (n: number) => n.toLocaleString('en-US');

export function useWallet() {
  const [coins, setCoins] = useState(SEED);
  useEffect(() => {
    AsyncStorage.getItem(KEY).then((raw) => {
      if (!raw) return;
      try { setCoins(JSON.parse(raw).coins ?? SEED); } catch { /* keep seed */ }
    });
  }, []);
  const adjust = useCallback((delta: number) => {
    setCoins((c) => {
      const next = Math.max(0, c + delta);
      AsyncStorage.setItem(KEY, JSON.stringify({ coins: next }));
      return next;
    });
  }, []);
  return { coins, adjust };
}
