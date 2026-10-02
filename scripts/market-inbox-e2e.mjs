// E2E: buyer's prefilled marketplace inquiry reaches the seller's main Inbox (messages table).
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../src/lib/supabase.ts', import.meta.url), 'utf8');
const url = src.match(/SUPABASE_URL = '([^']+)'/)[1];
const key = src.match(/SUPABASE_ANON_KEY =\s*'([^']+)'/)[1];
const P = src.match(/const P = '([^']+)'/)[1]; const T = (n) => `${P}${n}`;
class NoWS { close() {} }
const mk = () => createClient(url, key, { auth: { persistSession: false }, realtime: { transport: NoWS } });
const log = (ok, m) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${m}`); if (!ok) process.exitCode = 1; };
const seller = mk(); const buyer = mk();
const s = await seller.auth.signUp({ email: `ms${Date.now()}@example.com`, password: 'E2e!pass12345' });
const b = await buyer.auth.signUp({ email: `mb${Date.now()}@example.com`, password: 'E2e!pass12345' });
log(!!s.data.session && !!b.data.session, 'signup seller + buyer');
const sid = s.data.user.id; const bid = b.data.user.id;
const body = `Hello, Seller I am interested in buying the 'handmade Habesha scarf' for 3,500 coins. Is it still available?\nሰላም፣ Seller 'handmade Habesha scarf' በ (3,500 ሳንቲሞች) የመግዛት ፍላጎት አለኝ። አሁንም አለ? (edited)`;
const ins = await buyer.from(T('messages')).insert({ sender_id: bid, recipient_id: sid, body });
log(!ins.error, `buyer sends inquiry ${ins.error?.message ?? ''}`);
const got = await seller.from(T('messages')).select('body,sender_id').eq('sender_id', bid).eq('recipient_id', sid);
log(got.data?.some((m) => m.body === body), 'seller Inbox receives exact (edited, bilingual) message');
const rep = await seller.from(T('messages')).insert({ sender_id: sid, recipient_id: bid, body: 'Yes, available' });
const back = await buyer.from(T('messages')).select('body').eq('sender_id', sid);
log(!rep.error && back.data?.some((m) => m.body === 'Yes, available'), 'seller replies in same main Inbox thread');
const d1 = await buyer.from(T('messages')).delete().eq('sender_id', bid);
const d2 = await seller.from(T('messages')).delete().eq('sender_id', sid);
console.log('cleanup', d1.error?.message ?? 'ok', d2.error?.message ?? 'ok');
