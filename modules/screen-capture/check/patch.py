# Only for the test build: loudness comes from the test server, everything else (recorder, player, screen) is real.
p = 'src/features/aiHost/hooks/useVoiceRecorder.ts'
s = open(p).read()
a = 'const db = recorder.getStatus().metering;'
assert s.count(a) == 1
s = s.replace(a, "const real = recorder.getStatus().metering; if (Math.random() < 0.02) console.log('real level', real); const db = typeof real === 'number' ? testLevel : real;")
s += """
let testLevel = -60;
const poll = () => { void fetch(process.env.EXPO_PUBLIC_DESU_URL + '/level').then((r) => r.text()).then((x) => { testLevel = Number(x); }).catch(() => undefined).finally(() => setTimeout(poll, 60)); };
poll();
"""
open(p, 'w').write(s)
