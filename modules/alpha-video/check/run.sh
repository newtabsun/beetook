#!/bin/bash
# Gift animations on a real Android system: sends each gift, takes pictures while it plays, looks for crashes and leftovers.
set -u
APK=$PWD/$1; APP=com.beetook.app; sudo apt-get install -y -q imagemagick >/dev/null 2>&1
for x in v.mp4 s.webp; do cp public/gifts/tiger_roar_1-$x public/gifts/newer_gift_1-$x; done
python3 modules/alpha-video/check/slow_server.py public 8123 1500 200000 > /tmp/web.log 2>&1 < /dev/null &
trap 'kill %1' EXIT  # a server left behind keeps the whole job waiting
dump() { for _ in 1 2 3; do adb shell uiautomator dump /sdcard/ui.xml 2>/dev/null | grep -q dumped && break; done; adb shell cat /sdcard/ui.xml; }
where() { dump | tr '>' '\n' | grep -m1 -F "text=\"$1\"" | sed -E 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/' | awk '{print int(($1+$3)/2), int(($2+$4)/2)}'; }
shot() { echo "shot $1 $(adb shell date +%H:%M:%S.%N | cut -c1-12)"; adb exec-out screencap -p > "s-$1.png"; }
send() { convert "s-$1.png" -resize 250x -quality 45 s.jpg && base64 -w 3000 s.jpg | awk -v n="$1" '{print "IMG screen-" n " " NR-1 " " $0}'; }
adb shell settings put global hide_error_dialogs 1; adb logcat -c; adb install -r "$APK" || exit 1
adb shell am start -n $APP/.MainActivity >/dev/null
for i in $(seq 1 15); do sleep 4; dump | grep -q "Royal Lion" && break; done; [ -z "$(where 'Royal Lion')" ] && { echo 'NO BUTTONS'; shot small; send small; adb logcat -d -s ReactNativeJS:V AndroidRuntime:E | tail -30; exit 1; }
F=$(where Football); K=$(where "The King"); L=$(where "Royal Lion"); B=$(where "Broken Video"); N=$(where "Newer Gift"); echo "buttons $F / $K / $L / $N / $B"; sleep 2
adb shell input tap $F; sleep 1; shot small
adb shell input tap $K; for i in 1 2 3; do sleep 0.4; shot king$i; done; sleep 4
adb shell input tap $L; for i in 1 2 3 4 5 6; do sleep 0.7; shot lion$i; done; sleep 6; shot after
adb shell input tap $N; for i in 1 2 3 4 5 6 7; do sleep 1; shot newer$i; done; sleep 7
adb shell input tap $B; for i in 1 2; do sleep 1; shot broken$i; done; sleep 5
adb shell input tap $L; sleep 9; adb shell input tap $L; sleep 3; shot again; adb shell input keyevent 3; sleep 2; adb shell am start -n $APP/.MainActivity >/dev/null; sleep 9; shot end
for n in small king1 king2 lion1 lion2 lion3 lion4 newer1 newer3 newer5 newer6 newer7 broken1 broken2 again end; do send $n; done
grep -E "range=" /tmp/web.log | tail -12; adb shell dumpsys audio | grep -iE "$APP" | tail -5
adb logcat -d -v time -s ReactNativeJS:V AndroidRuntime:E MediaPlayer:E MediaPlayerNative:E AlphaVideo:I | tail -40 | cut -c1-300
adb shell ps -A | grep $APP; adb shell dumpsys gfxinfo $APP | grep -E "Total frames|Janky|90th|95th" | head -5
