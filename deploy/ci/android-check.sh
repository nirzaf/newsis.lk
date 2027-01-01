#!/usr/bin/env bash
# Run from newsis-field-sales. Overlap the cold boot with compilation. Keep the
# device idle during Gradle and reserve both instrumentation and Live for later.
set -euo pipefail
test -c /dev/kvm
sudo chgrp "$(id -gn)" /dev/kvm
sudo chmod g+rw /dev/kvm
export ANDROID_SERIAL=emulator-5554
echo no | avdmanager create avd --name newsis-expense-ci --package "system-images;android-35;google_apis;x86_64" --force
log=$(mktemp)
"$ANDROID_HOME/emulator/emulator" -avd newsis-expense-ci -port 5554 -no-window -no-audio -no-snapshot \
  -no-boot-anim -cores 2 -memory 2048 -gpu swiftshader_indirect -accel on >"$RUNNER_TEMP/expense-emulator.log" 2>&1 &
emulator_pid=$!
cleanup() {
  rm -f "$log"
  if kill -0 "$emulator_pid" 2>/dev/null; then
    timeout 10 adb emu kill >/dev/null 2>&1 || kill "$emulator_pid"
  fi
}
trap cleanup EXIT

training() (
  cd apps/mobile
  bun run sync
  cd android
  tasks=(:app:assembleDebug :app:assembleDebugAndroidTest :app:lintDebug :app:assembleRelease --max-workers=4 --parallel --build-cache)
  if ./gradlew "${tasks[@]}" 2>&1 | tee "$log"; then
    exit 0
  fi
  if ! grep -Eiq 'status code 429|HTTP[^[:space:]]* 429|429 Too Many Requests' "$log"; then
    exit 1
  fi
  echo "::warning::Repository rate limit. Retrying all Android tasks with cached dependencies."
  if ./gradlew --offline "${tasks[@]}" 2>&1 | tee "$log"; then
    exit 0
  fi
  if ! grep -Eiq 'no cached .*available for offline mode|no cached version|not available for offline mode' "$log"; then
    exit 1
  fi
  echo "::warning::Incomplete dependency cache. Backing off before one final online attempt."
  sleep 60
  ./gradlew "${tasks[@]}"
)

training
echo "Training Gradle and concurrent device boot: ${SECONDS}s" >> "$GITHUB_STEP_SUMMARY"
kill -0 "$emulator_pid"
timeout 180 adb wait-for-device
deadline=$((SECONDS + 240))
until [[ "$(timeout 10 adb shell getprop sys.boot_completed | tr -d '\r')" == 1 ]] &&
  timeout 10 adb shell pm path android | grep -q '^package:'; do
  kill -0 "$emulator_pid"
  if ((SECONDS >= deadline)); then
    echo "::error::Android framework or package manager did not become ready"
    exit 1
  fi
  sleep 2
done
[[ "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" == "1" ]]
adb install apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk
adb install apps/mobile/android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb shell svc wifi disable
adb shell svc data disable
start=$SECONDS
result=$(timeout 840 adb shell am instrument -w -e class lk.newsis.sales.ExpenseSyncTest lk.newsis.sales.test/androidx.test.runner.AndroidJUnitRunner)
printf '%s\n' "$result"
grep -Eq 'OK \([1-9][0-9]* tests?\)' <<< "$result"
echo "ExpenseSyncTest: $((SECONDS - start))s" >> "$GITHUB_STEP_SUMMARY"
