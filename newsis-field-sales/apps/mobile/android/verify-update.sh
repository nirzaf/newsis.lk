#!/usr/bin/env bash
# Run only on a dedicated, disconnected pilot emulator. Do not clear data.
set -euo pipefail

serial="${TEST_EMULATOR:?Set TEST_EMULATOR to an isolated emulator serial}"
old="${PILOT_V1_APKS:?Set PILOT_V1_APKS to the archived original debug and test APK directory}"
current="$(cd "$(dirname "$0")" && pwd)/app/build/outputs/apk"
if [[ ! "$serial" =~ ^emulator-[0-9]+$ ]]; then
  echo "The upgrade test needs an isolated emulator." >&2
  exit 2
fi

function test_device() {
  adb -s "$serial" "$@"
}

function test_build() {
  local path="$1" expected="$2" phase="$3" output
  test_device install -r "$path/debug/app-debug.apk"
  test_device install -r "$path/androidTest/debug/app-debug-androidTest.apk"
  test_device shell dumpsys package lk.newsis.sales | grep -E "versionCode=$expected "
  output=$(test_device shell am instrument -w -e class lk.newsis.sales.RecoveryTest \
    -e newsisRecovery "$phase" lk.newsis.sales.test/androidx.test.runner.AndroidJUnitRunner)
  printf '%s\n' "$output"
  grep -Fq 'OK (1 test)' <<< "$output"
}

[[ "$(test_device shell getprop ro.kernel.qemu | tr -d '\r')" == 1 ]]
[[ "$(test_device shell cmd connectivity airplane-mode | tr -d '\r')" == enabled ]]
test_build "$old" 1 write
test_build "$current" 2 readLegacy
