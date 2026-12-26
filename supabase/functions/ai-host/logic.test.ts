import { cost, sameQuestion, Speaker, Splitter, wav } from './logic.ts';
const eq = (a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`); };
Deno.test('hidden line never shows, wherever the pieces break', () => {
  const full = 'Tap Wallet. Then Redeem.\n@@{"heard":"how","screen":true,"ask_team":"","unknown":false,"voice":""}';
  for (let n = 1; n < 40; n++) { const s = new Splitter(); let seen = ''; for (let i = 0; i < full.length; i += n) { seen += s.push(full.slice(i, i + n)); if (seen.includes('@')) throw new Error(seen); } seen += s.push('', true); eq(seen, 'Tap Wallet. Then Redeem.'); eq(s.text, 'Tap Wallet. Then Redeem.'); eq(s.meta().heard, 'how'); eq(s.meta().screen, true); }
});
Deno.test('no or broken hidden line', () => { const s = new Splitter(); eq(s.push('Hello') + s.push('', true), 'Hello'); eq(s.meta().heard, ''); const b = new Splitter(); b.push('Hi\n@@{"heard":'); eq(b.meta().askTeam, ''); eq(b.text, 'Hi'); });
Deno.test('speech pieces', () => {
  const t = 'ሰላም! ወደ Wallet ይሂዱ እና Redeem የሚለውን ይንኩ። ከዚያ መጠኑን ያስገቡ። ቢያንስ 25,000 ኮይን ያስፈልጋል። 3.5 አይቆረጥም።';
  const s = new Speaker(); const out: string[] = []; for (let i = 1; i <= t.length; i += 3) out.push(...s.next(t.slice(0, i), false)); out.push(...s.next(t, true));
  eq(out.join(' '), t); if (out.length < 2 || out.length > 3) throw new Error(String(out.length)); eq(s.next(t, true), []);
});
Deno.test('same question', () => eq(sameQuestion(' How do I  go LIVE?? '), sameQuestion('how do i go live')));
Deno.test('wav + cost', () => { eq(wav(new Uint8Array(10), 16000).length, 54); eq(cost('gemini-3.8-flash-lite-tts', 0, 1e6), 12); });
import { fromB64, joinClips, toB64 } from './logic.ts';
Deno.test('join clips', () => { const a = { b64: toB64(wav(new Uint8Array([1, 2, 3, 4]), 16000)), mime: 'audio/wav' }; const j = joinClips([a, a])!; const b = fromB64(j.b64); eq(b.length, 52); eq([...b.slice(44)], [1, 2, 3, 4, 1, 2, 3, 4]); const m = { b64: toB64(new Uint8Array([9])), mime: 'audio/mpeg' }; eq([...fromB64(joinClips([m, m])!.b64)], [9, 9]); eq(joinClips([a, m]), null); eq(joinClips([]), null); });
Deno.test('only noise', () => { const s = new Splitter(); eq(s.push('@@{"heard":"","skip":true}') + s.push('', true), ''); eq(s.meta().skip, true); eq(s.text, ''); });
