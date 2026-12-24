#!/bin/bash
# Runs the real app on an Android phone (emulator) without an account: watch videos, close the app, cut the internet, open again.
set -u
APK=$1; APP=com.beetook.app; OUT=out; mkdir -p $OUT
# A picture for people and, in the log, the texts that are on screen at that moment.
shot() { adb exec-out screencap -p > $OUT/$1.png; echo "-- $1: $(dump | tr '>' '\n' | grep -oE '(text|content-desc)="[^"]+"' | cut -d'"' -f2 | sort -u | head -40 | tr '\n' '|' | cut -c1-330)"; }
dump() { adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb shell cat /sdcard/ui.xml; }
tap() { # tap the first element whose text or label contains $1
  local b; b=$(dump | tr '>' '\n' | grep -i -m1 -E "(text|content-desc)=\"[^\"]*$1" | sed -E 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/')
  [ -z "$b" ] && { echo "NOT FOUND: $1"; return 1; }
  set -- $b; adb shell input tap $((($1+$3)/2)) $((($2+$4)/2)); }
open() { adb shell am start -n $APP/.MainActivity >/dev/null; for i in 1 2 3 4 5 6 7 8 9 10; do sleep 4; tap "$GUEST" && return 0; done; shot no-guest-button; return 1; }
mark() { adb shell log -t E2E "$1"; echo "== $1"; }
GUEST="guest"
adb shell settings put global hide_error_dialogs 1; adb shell settings put secure immersive_mode_confirmations confirmed
adb logcat -G 8M; adb logcat -c
adb install -r "$APK" || exit 1
adb shell pm grant $APP android.permission.POST_NOTIFICATIONS 2>/dev/null
mark "online start"; open; sleep 14; shot 01-first; dump > $OUT/ui.xml
S=$(adb shell wm size | grep -o '[0-9]*x[0-9]*' | tail -1); W=${S%x*}; H=${S#*x}
for i in 2 3 4 5; do adb shell input swipe $((W/2)) $((H*7/10)) $((W/2)) $((H*2/10)) 250; sleep 32; shot 0$i-online; done
mark "slow line 1 Mbit/s"; adb emu network speed 1000:1000; adb emu network delay 150
for i in 6 7 8; do adb shell input swipe $((W/2)) $((H*7/10)) $((W/2)) $((H*2/10)) 250; sleep 28; shot 0$i-slow; done
adb emu network speed full; adb emu network delay none
mark "closed, no internet"; adb shell am force-stop $APP; adb shell cmd connectivity airplane-mode enable; sleep 5
open; sleep 8; shot 10-offline; sleep 3; shot 11-offline
for i in 12 13 14; do adb shell input swipe $((W/2)) $((H*7/10)) $((W/2)) $((H*2/10)) 250; sleep 5; shot $i-offline; sleep 2; shot $i-offline-b; done
mark "internet back"; adb shell cmd connectivity airplane-mode disable; sleep 20; shot 15-back
adb logcat -d -v time > $OUT/logcat.txt
echo "size $W x $H"; echo "=================== video log"; grep -E "\[video\]|E2E|AndroidRuntime|FATAL|ReactNativeJS.*(Error|error)" $OUT/logcat.txt | cut -c1-260 | head -150
