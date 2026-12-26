#!/bin/bash
# Desu on a real Android system: shares the screen, walks to other pages, talks, and prints what the server received.
set -u
cd "$(dirname "$0")"; APK=$OLDPWD/$1; APP=com.beetook.app
sudo apt-get install -y -q imagemagick ffmpeg >/dev/null 2>&1
ffmpeg -v error -y -f lavfi -i "sine=440:duration=5" -b:a 48k beep.mp3; ffmpeg -v error -y -f lavfi -i "sine=200:duration=1.8" -af "tremolo=f=4:d=0.7" -ar 44100 voice.wav; python3 server.py > server.log 2>&1 &
dump() { for _ in 1 2 3; do adb shell uiautomator dump /sdcard/ui.xml 2>/dev/null | grep -q dumped && break; done; adb shell cat /sdcard/ui.xml; }
tap() { local b; b=$(dump | tr '>' '\n' | grep -m1 -E "(text|content-desc)=\"$1\"" | sed -E 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/'); [ -z "$b" ] && { echo "NOT FOUND: $1"; return 1; }; set -- $b; adb shell input tap $((($1+$3)/2)) $((($2+$4)/2)); }
pic() { convert "$1" -resize 270x -quality 50 s.jpg && base64 -w 3000 s.jpg | awk -v n="$2" '{print "IMG screen-" n " " NR-1 " " $0}'; }
shot() { adb exec-out screencap -p > s.png; pic s.png "$1"; }
say() { dump | tr '>' '\n' | grep -oE 'text="[^"]+"' | tr '\n' ' '; echo; }
adb shell settings put global hide_error_dialogs 1; adb logcat -c
adb install -r "$APK" || exit 1; adb shell pm grant $APP android.permission.RECORD_AUDIO
adb shell am start -n $APP/.MainActivity >/dev/null
for i in $(seq 1 40); do sleep 3; dump | grep -q "Open Desu" && break; done
tap "Open Desu"; sleep 5; shot page; say
tap "Share screen"; sleep 2; tap "Allow &amp; Share Screen"; sleep 3; shot dialog; tap "Start now"; sleep 5; shot small; say
for i in 1 2 3; do tap "Next page"; sleep 1; done
speak() { paplay --device=mic --volume=${1:-65536} voice.wav; }; reqs() { grep -c voice_turn server.log; }
tap "Talk to Desu"; sleep 2; shot listening; speak; sleep 5; shot speaking; echo "one tap, one sentence: $(reqs) question"; [ -f frame.jpg ] && pic frame.jpg frame3
sleep 12; speak; sleep 5; echo "second sentence without touching: $(reqs)"; sleep 12
tap "Next page"; rm -f frame.jpg; speak; sleep 5; echo "third, on another page: $(reqs)"; [ -f frame.jpg ] && pic frame.jpg frame4; sleep 1
speak; sleep 5; echo "cut in while he speaks: $(reqs)"; sleep 12
L=$(pactl load-module module-loopback source=out.monitor sink=mic latency_msec=30); speak; sleep 5; N=$(reqs); echo "now the microphone hears the loudspeaker: $N"; sleep 16; echo "did he talk to himself? $(( $(reqs) - N )) extra"
speak; sleep 5; echo "still answers: $(reqs)"; pactl unload-module $L; sleep 12
adb shell dumpsys audio | grep -iE "session.*(rec|src)|VOICE_COMM" | head -4
tap "Turn the mic off"; sleep 2; N=$(reqs); speak; sleep 5; echo "mic off, extra questions: $(( $(reqs) - N ))"; echo "recording now:"; adb shell dumpsys audio | grep -A3 -i "recording activity" | head -5
ffprobe -v error -show_entries stream=codec_name,sample_rate,channels,duration,bit_rate -of csv voice.m4a
tap "Open Desu page"; sleep 2; shot full; adb shell input keyevent 4; sleep 2; echo "after back:"; say
adb shell dumpsys media_projection | head -8; adb shell dumpsys audio | grep -iE "com.beetook|player piid.*(started|released|stopped)" | tail -14
tap "Talk to Desu"; sleep 1; speak; sleep 3; for i in 1 2 3; do adb shell dumpsys audio | grep -E 'AudioPlaybackConfiguration.*state:started' | head -2; sleep 0.6; done; sleep 3
tap "Stop sharing and close Desu"; sleep 2; echo "closed:"; say; adb shell dumpsys media_projection | head -5; adb shell dumpsys activity services $APP | grep -c ScreenCaptureService
cat server.log
adb logcat -d -v time -s ReactNativeJS:V AndroidRuntime:E MediaRecorder:E | tail -40 | cut -c1-400
# Last reason to run: open conversation (the microphone stays on, people can cut in).
