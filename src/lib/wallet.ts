import { friendlyError } from './errors';
// Server-owned wallet: balance is read via RPC; only server functions can change it.
import { useCallback, useEffect, useState } from 'react';
import { getWallet } from './api';

export const formatCoins = (n: number) => n.toLocaleString('en-US');

export function useWallet() {
  const [coins, setCoins] = useState<number | null>(null);
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    try { setCoins(await getWallet()); setError(''); } catch (e) { setError(friendlyError(e)); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  return { coins, setCoins, refresh, error };
}
