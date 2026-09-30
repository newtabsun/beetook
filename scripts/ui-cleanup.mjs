// Removes data created by the browser UI E2E user (posts, live rooms, uploaded media) using its saved session.
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const src = readFileSync(new URL('../src/lib/supabase.ts', import.meta.url), 'utf8');
const url = src.match(/SUPABASE_URL = '([^']+)'/)[1];
const key = src.match(/SUPABASE_ANON_KEY =\s*'([^']+)'/)[1];
const prefix = src.match(/const P = '([^']+)'/)[1];
const B = `${prefix}media`;
const T = (n) => `${prefix}${n}`;
class NoWS { constructor() {} close() {} }

const state = JSON.parse(readFileSync('/tmp/pw/state.json', 'utf8'));
const item = state.origins.flatMap((o) => o.localStorage).find((x) => x.name.includes('auth-token'));
const session = JSON.parse(item.value);
const sb = createClient(url, key, { auth: { persistSession: false }, realtime: { transport: NoWS } });
await sb.auth.setSession({ access_token: session.access_token, refresh_token: session.refresh_token });
const me = session.user.id;
const rooms = await sb.from(T('live_rooms')).delete().eq('host_id', me).select('id');
const posts = await sb.from(T('posts')).delete().eq('user_id', me).select('id');
const files = [];
for (const dir of [me, `${me}/covers`, `${me}/posts`]) {
  const { data } = await sb.storage.from(B).list(dir, { limit: 1000 });
  for (const f of data ?? []) if (f.id) files.push(`${dir}/${f.name}`);
}
const rm = files.length ? await sb.storage.from(B).remove(files) : { data: [] };
console.log('CLEANUP rooms', rooms.data?.length ?? rooms.error?.message, 'posts', posts.data?.length ?? posts.error?.message, 'files', rm.data?.length ?? rm.error?.message);
