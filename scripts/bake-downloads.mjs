// Bakes existing posts into ONE MP4 (video + final audio) with ffmpeg, uploads it to Cloudflare Stream and prints
// SQL that stores the Stream uid in edit.dlUid. Download then fetches that MP4 as-is (no on-device render).
// Usage: node scripts/bake-downloads.mjs <postId...>   (env: CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_STREAM_API_TOKEN)
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';

const SB = 'https://klxynisbmxqmyszkdrxj.supabase.co';
const KEY = readFileSync(new URL('../src/lib/supabase.ts', import.meta.url), 'utf8').match(/eyJ[\w.-]+/)[0];
const TABLE = 'app_9e1318caf6_posts';
const W = 1080, H = 1920, DIR = '/tmp/bake';
mkdirSync(DIR, { recursive: true });

const ff = (args) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args], { stdio: 'inherit' });
const probe = (f) => execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,duration', '-of', 'csv=p=0', f]).toString().trim().split('\n');
const dur = (f) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString());
const hasAudio = (f) => probe(f).some((l) => l.startsWith('audio'));
const fit = `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:black,setsar=1`;

async function fetchPost(id) {
  const r = await fetch(`${SB}/rest/v1/${TABLE}?id=eq.${id}&select=id,kind,media_urls,edit,stream_uid`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } });
  const [p] = await r.json();
  if (!p) throw new Error(`post ${id} not found`);
  return p;
}
const videoSrc = (p) => (p.stream_uid ? `https://videodelivery.net/${p.stream_uid}/downloads/default.mp4` : p.media_urls[0]);

/** Video + added sound: segments/trim applied, original kept only for mix && !muted (same rule as the app). */
function bakeVideo(p, out) {
  const e = p.edit ?? {};
  const src = videoSrc(p);
  const seg = e.segments?.length ? e.segments : null;
  const vf = seg ? seg.map((s, i) => `[0:v]trim=${s.s}:${s.e},setpts=PTS-STARTPTS[v${i}]`).join(';') + `;${seg.map((_, i) => `[v${i}]`).join('')}concat=n=${seg.length}:v=1:a=0,${fit}[v]` : `[0:v]${fit}[v]`;
  ff(['-i', src, '-t', '1', '-f', 'null', '-']); // fail early on unreachable source
  const len = seg ? seg.reduce((a, s) => a + (s.e - s.s), 0) : dur(src);
  const keep = !!e.mix && !e.muted && hasAudio(src);
  const snd = `[1:a]atrim=0:${len},asetpts=PTS-STARTPTS,volume=${e.soundVolume ?? 1}[s]`;
  const orig = keep ? (seg ? seg.map((s, i) => `[0:a]atrim=${s.s}:${s.e},asetpts=PTS-STARTPTS[a${i}]`).join(';') + `;${seg.map((_, i) => `[a${i}]`).join('')}concat=n=${seg.length}:v=0:a=1,volume=${e.volume ?? 1}[o]` : `[0:a]volume=${e.volume ?? 1}[o]`) : '';
  const af = keep ? `${snd};${orig};[o][s]amix=inputs=2:duration=first:normalize=0[a]` : `${snd};[s]anull[a]`;
  ff(['-i', src, '-stream_loop', '-1', '-i', e.soundUrl, '-filter_complex', `${vf};${af}`, '-map', '[v]', '-map', '[a]', '-t', String(len),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out]);
}

/** Photo slideshow + sound: each photo `seconds` long, 1080x1920, sound looped/trimmed to the slideshow length. */
function bakePhotos(p, out) {
  const e = p.edit ?? {};
  const per = Math.max(0.3, Number(e.seconds ?? 2));
  const urls = p.media_urls.filter(Boolean);
  const len = per * urls.length;
  const ins = urls.flatMap((u) => ['-loop', '1', '-t', String(per), '-i', u]);
  const vf = urls.map((_, i) => `[${i}:v]${fit},fps=30,format=yuv420p[v${i}]`).join(';') + `;${urls.map((_, i) => `[v${i}]`).join('')}concat=n=${urls.length}:v=1:a=0[v]`;
  const s = urls.length;
  const af = e.soundUrl && !e.muted ? `;[${s}:a]atrim=0:${len},asetpts=PTS-STARTPTS,volume=${e.soundVolume ?? 1}[a]` : '';
  ff([...ins, ...(af ? ['-stream_loop', '-1', '-i', e.soundUrl] : []), '-filter_complex', vf + af, '-map', '[v]', ...(af ? ['-map', '[a]'] : []), '-t', String(len),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out]);
}

async function uploadStream(file) {
  const acc = process.env.CLOUDFLARE_ACCOUNT_ID, tok = process.env.CLOUDFLARE_STREAM_API_TOKEN;
  const fd = new FormData();
  fd.append('file', new Blob([readFileSync(file)], { type: 'video/mp4' }), 'bake.mp4');
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${acc}/stream`, { method: 'POST', headers: { Authorization: `Bearer ${tok}` }, body: fd });
  const j = await r.json();
  if (!j.success) throw new Error(`stream upload: ${JSON.stringify(j.errors)}`);
  return j.result.uid;
}

const sql = [];
for (const id of process.argv.slice(2)) {
  const p = await fetchPost(id);
  const out = `${DIR}/${p.id}.mp4`;
  if (p.kind === 'photos') bakePhotos(p, out); else bakeVideo(p, out);
  const streams = probe(out);
  console.log(`${p.id} ${p.kind} ${(statSync(out).size / 1e6).toFixed(1)}MB format=${dur(out).toFixed(3)} streams=${streams.join(' ')}`);
  if (process.env.UPLOAD === '1') {
    const uid = await uploadStream(out);
    sql.push(`update ${TABLE} set edit = coalesce(edit,'{}'::jsonb) || jsonb_build_object('dlUid','${uid}') where id='${p.id}';`);
  }
}
if (sql.length) { writeFileSync(`${DIR}/update.sql`, sql.join('\n')); console.log(sql.join('\n')); }
