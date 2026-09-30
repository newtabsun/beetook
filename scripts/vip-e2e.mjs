// VIP real-data check: vip_ids RPC, non-VIP hidden, self-grant blocked (wallet update/insert), subscribe needs funds.
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../src/lib/supabase.ts', import.meta.url), 'utf8');
const url = src.match(/SUPABASE_URL = '([^']+)'/)[1];
const key = src.match(/SUPABASE_ANON_KEY =\s*'([^']+)'/)[1];
const P = src.match(/const P = '([^']+)'/)[1];
class NoWS { close() {} }
const sb = createClient(url, key, { auth: { persistSession: false }, realtime: { transport: NoWS } });
const log = (ok, m) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${m}`); if (!ok) process.exitCode = 1; };
const su = await sb.auth.signUp({ email: `vip${Date.now()}@example.com`, password: 'E2e!pass12345' });
if (!su.data.session) { log(false, `signup ${su.error?.message}`); process.exit(1); }
const me = su.data.user.id;
const r1 = await sb.rpc(`${P}vip_ids`, { p_ids: [me] });
log(!r1.error, `vip_ids RPC works ${r1.error?.code ?? ''}`);
log(Array.isArray(r1.data) && !r1.data.includes(me), 'ordinary user NOT VIP');
const future = new Date(Date.now() + 864e6).toISOString();
await sb.from(`${P}wallets`).update({ vip_expires_at: future }).eq('user_id', me);
await sb.from(`${P}wallets`).upsert({ user_id: me, vip_expires_at: future });
const sub = await sb.rpc(`${P}vip_subscribe`);
console.log('subscribe:', JSON.stringify(sub.data ?? sub.error?.message));
const r2 = await sb.rpc(`${P}vip_ids`, { p_ids: [me] });
log(!(r2.data ?? []).includes(me), 'self-grant via wallets write / unfunded subscribe blocked');
const rank = await sb.rpc(`${P}vip_ranks`).then(r => r, () => null);
const all = await sb.from(`${P}wallets`).select('user_id').limit(200);
const ids = (all.data ?? []).map(w => w.user_id);
const r3 = await sb.rpc(`${P}vip_ids`, { p_ids: ids.length ? ids : [me] });
console.log(`existing VIP users visible to client: ${(r3.data ?? []).length} of ${ids.length} readable wallets`);
await sb.auth.signOut();
