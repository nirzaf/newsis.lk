#!/usr/bin/env bash
# Run only on a disposable emulator with both debug APKs already installed.
set -euo pipefail

serial="${TEST_EMULATOR:?Set TEST_EMULATOR to the serial of the isolated test emulator}"
if [[ ! "$serial" =~ ^emulator-[0-9]+$ ]]; then
  echo "A dedicated Android emulator is required." >&2
  exit 2
fi

function test_device() {
  adb -s "$serial" "$@"
}

function run_phase() {
  local output
  output=$(test_device shell am instrument -w -e class lk.newsis.sales.RecoveryTest \
    -e newsisRecovery "$1" lk.newsis.sales.test/androidx.test.runner.AndroidJUnitRunner)
  printf '%s\n' "$output"
  grep -Fq 'OK (1 test)' <<< "$output"
}

[[ "$(test_device shell getprop ro.kernel.qemu | tr -d '\r')" == 1 ]]
before=$(test_device shell cat /proc/sys/kernel/random/boot_id)
run_phase write
test_device reboot
for (( attempt=1; attempt<=120; attempt++ )); do
  sleep 2
  if [[ "$(test_device shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" == 1 ]] &&
     [[ "$(test_device shell cat /proc/sys/kernel/random/boot_id)" != "$before" ]]; then
    run_phase read
    exit 0
  fi
done
echo "The test emulator did not complete its reboot in time." >&2
exit 1
