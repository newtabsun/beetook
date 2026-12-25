#!/bin/bash
# Runs the studio test build and prints its log; pictures are printed as text because the log is all that can be read from outside.
set -u
APP=com.beetook.app; sudo apt-get install -y -q imagemagick >/dev/null 2>&1
dump() { adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb shell cat /sdcard/ui.xml; }
tap() { local b; b=$(dump | tr '>' '\n' | grep -m1 -E "(text|content-desc)=\"$1\"" | sed -E 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/'); [ -z "$b" ] && { echo "NOT FOUND: $1"; return 1; }; set -- $b; adb shell input tap $((($1+$3)/2)) $((($2+$4)/2)); }
shot() { adb exec-out screencap -p > s.png; convert s.png -resize 300x -quality 55 s.jpg; base64 -w 3000 s.jpg | awk -v n="$1" '{print "IMG screen-" n " " NR-1 " " $0}'; }
adb shell settings put global hide_error_dialogs 1; adb logcat -G 16M; adb logcat -c
adb install -r "$1" || exit 1
adb shell am start -n $APP/.MainActivity >/dev/null
for i in $(seq 1 60); do sleep 5; adb logcat -d -s ReactNativeJS:V | grep -q "\[studio\] READY" && break; done
sleep 6; shot open
SZ=$(adb shell wm size | grep -oE '[0-9]+x[0-9]+' | tail -1); adb shell input tap $((${SZ%x*}*52/100)) $((${SZ#*x}*637/1000)); sleep 2; tap Templates; sleep 4; shot templates; tap Hype; sleep 3; shot hype; tap Done; sleep 1; shot line
W=$(adb shell wm size | grep -oE '[0-9]+x' | tail -1); W=${W%x}; H=$(adb shell wm size | grep -oE 'x[0-9]+' | tail -1); H=${H#x}
adb shell input swipe $((W*3/4)) $((H*80/100)) $((W/4)) $((H*80/100)) 700; sleep 2; shot scrubbed
tap Split; sleep 1; shot split; tap "Back to all tools"; tap Text; sleep 2; adb shell input keyevent 4; sleep 1; shot text; tap Neon; sleep 1; shot neon; tap Done; sleep 1; shot texted
swp() { adb shell input swipe $((W*$1/1000)) $((H*$2/1000)) $((W*$3/1000)) $((H*$4/1000)) 600; sleep 1; }
swp 750 774 900 774; shot longer; swp 500 319 600 420; shot moved; tap Next; sleep 1; adb logcat -d -s ReactNativeJS:V | grep -E 'studio\] edit'
adb logcat -d -v time -s ReactNativeJS:V AndroidRuntime:E | sed 's/^.*ReactNativeJS([ 0-9]*): //' | grep -E "studio\]|IMG|rror|FATAL|at |Exception" | cut -c1-3200
