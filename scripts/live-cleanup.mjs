// Removes all data created by the two Live E2E accounts (host + viewer) and reports remaining counts.
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const src = readFileSync(new URL('../src/lib/supabase.ts', import.meta.url), 'utf8');
const url = src.match(/SUPABASE_URL = '([^']+)'/)[1];
const key = src.match(/SUPABASE_ANON_KEY =\s*'([^']+)'/)[1];
const prefix = src.match(/const P = '([^']+)'/)[1];
const T = (n) => `${prefix}${n}`;
const B = `${prefix}media`;
class NoWS { close() {} }
const creds = JSON.parse(readFileSync('/tmp/pw/live-cred.json', 'utf8'));

const TABLES = [['live_events', 'user_id'], ['live_viewers', 'user_id'], ['follows', 'follower_id'], ['live_rooms', 'host_id'], ['posts', 'user_id']];
for (let pass = 0; pass < 2; pass++) {
  for (const who of ['viewer', 'host']) {
    const sb = createClient(url, key, { auth: { persistSession: false }, realtime: { transport: NoWS } });
    const { data, error } = await sb.auth.signInWithPassword({ email: creds[who].email, password: creds[who].password });
    if (error) { console.log(who, 'login', error.message); continue; }
    const me = data.user.id;
    const out = [];
    for (const [t, col] of TABLES) {
      const d = await sb.from(T(t)).delete().eq(col, me);
      const c = await sb.from(T(t)).select('*', { count: 'exact', head: true }).eq(col, me);
      out.push(`${t}:${d.error ? `ERR ${d.error.message}` : c.count ?? c.error?.message}`);
    }
    const files = [];
    for (const dir of [me, `${me}/covers`, `${me}/posts`]) {
      const { data: l } = await sb.storage.from(B).list(dir, { limit: 1000 });
      for (const f of l ?? []) if (f.id) files.push(`${dir}/${f.name}`);
    }
    if (files.length) await sb.storage.from(B).remove(files);
    if (pass === 1) console.log('CLEAN', who, out.join(' '), 'files removed', files.length);
  }
}
