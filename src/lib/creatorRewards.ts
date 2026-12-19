// Creator Rewards: eligible creators switch it ON and earn coins (Earnings balance) from engagement
// on their videos while it is ON. All rules live in the database (migration 055); this is only the typed client.
import { supabase } from './supabase';

export interface CreatorStatus {
  followers: number; views: number; partner_level: number;
  followers_ok: boolean; views_ok: boolean; partner_ok: boolean;
  eligible: boolean; enabled: boolean;
}
export interface CreatorLedgerRow { id: number; post_id: string; likes: number; coins: number; created_at: string }
export interface CreatorOverview extends CreatorStatus {
  pending_likes: number;
  income: { today: number; week: number; month: number; total: number };
  recent: CreatorLedgerRow[];
}

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args ?? {});
  if (error) throw new Error(error.message);
  return data as T;
}

export const creatorRewardsStatus = () => rpc<CreatorStatus>('app_9e1318caf6_creator_rewards_status');
export const creatorRewardsSet = (on: boolean) => rpc<CreatorStatus>('app_9e1318caf6_creator_rewards_set', { p_on: on });
export const creatorRewardsOverview = () => rpc<CreatorOverview>('app_9e1318caf6_creator_rewards_overview');
