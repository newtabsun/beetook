// Turns texts and stickers into transparent pictures of the whole frame, exactly as they look on this phone (fonts, emoji, shadows).
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import type { ObjOverlay } from '../editor/edit';
import { MarkBody, MarkBox } from './Mark';
import { FH, FW } from './model';

type Job = { o: ObjOverlay; ok: (uri: string) => void; bad: (e: Error) => void };
let push: ((j: Job) => void) | null = null;

export async function shootMarks(list: ObjOverlay[]): Promise<string[]> {
  const out: string[] = [];
  for (const o of list) {
    out.push(await new Promise<string>((ok, bad) => {
      if (!push) { bad(new Error('Texts cannot be drawn right now')); return; }
      const t = setTimeout(() => bad(new Error('Drawing a text took too long')), 8000);
      push({ o, ok: (u) => { clearTimeout(t); ok(u); }, bad: (e) => { clearTimeout(t); bad(e); } });
    }));
  }
  return out;
}

/** Mounted once in App, outside the visible screen. */
export function MarkStudio() {
  const [job, setJob] = useState<Job | null>(null);
  const box = useRef<View>(null);
  useEffect(() => { push = setJob; return () => { push = null; }; }, []);
  useEffect(() => {
    if (!job) return undefined;
    // Two frames: laid out, then drawn.
    const t = setTimeout(() => {
      captureRef(box, { format: 'png', quality: 1, result: 'tmpfile' }).then(job.ok, (e: Error) => job.bad(e)).finally(() => setJob(null));
    }, 80);
    return () => clearTimeout(t);
  }, [job]);
  if (!job) return null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: -2000, top: 0, width: FW, height: FH }}>
      <View ref={box} collapsable={false} style={{ width: FW, height: FH, overflow: 'hidden' }}>
        <MarkBox o={job.o}><MarkBody o={job.o} /></MarkBox>
      </View>
    </View>
  );
}
