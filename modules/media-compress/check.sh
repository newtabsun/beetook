#!/bin/bash
# Installs the renderer tests and prints everything they saw.
T=$(find modules/media-compress/android/build -name '*androidTest*.apk' | head -1)
adb install -r -t "$T"
ID=$(adb shell pm list instrumentation | grep -i mediacompress | head -1 | sed 's/instrumentation:\([^ ]*\).*/\1/' | tr -d '\r')
echo "runner $ID"
adb logcat -G 8M; adb logcat -c
adb shell am instrument -w "$ID" | tee /tmp/r.txt
echo ===== STUDIO; adb logcat -d -s STUDIO:V AndroidRuntime:E | tail -300
grep -q '^OK (' /tmp/r.txt
