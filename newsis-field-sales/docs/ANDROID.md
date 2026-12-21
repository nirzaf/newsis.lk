# NEWSIS Sales Android pilot

Package `lk.newsis.sales` bundles the TanStack Start SPA. The WebView serves local assets over the Capacitor HTTPS origin. No development server is needed. Real sign-in and syncing require the pilot Frappe endpoint at `https://sales.newsis.lk`. Use **Try a sample route** for isolated practice. That option uses sample data and browser storage. The signed-in Android route uses SQLCipher.

## Build and install

Use Bun 1.5, JDK 21, Android SDK platform 37, build tools 36.0.0 and 37.0.0, and platform tools. Set `JAVA_HOME` and `ANDROID_HOME` to your installations. The Gradle 9.8.2 wrapper verifies its distribution checksum. AGP 9.4.1 supplies Kotlin. The minimum Android API is 26, the target is 37, and the WebView must be kept current. Start in `newsis-field-sales`.

```sh
bun install --frozen-lockfile
bun run build
cd apps/mobile
bun run sync
cd android
./gradlew :app:assembleDebug :app:assembleDebugAndroidTest :app:lintDebug
adb -s "$TEST_EMULATOR" install -r app/build/outputs/apk/debug/app-debug.apk
adb -s "$TEST_EMULATOR" install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb -s "$TEST_EMULATOR" shell am instrument -w lk.newsis.sales.test/androidx.test.runner.AndroidJUnitRunner
```

Set `TEST_EMULATOR` to the serial of an isolated development emulator. Never install instrumentation on a sales handset. Run `bun run sync` after each web build to include the new SPA and regenerate portable dependency paths. Verify that `app/src/main/assets/public/index.html` matches the new `dist/client/index.html` before distribution. Android dependencies include Capacitor Android and Core 9.2.0, App 9.0.2, Camera and Geolocation 9.0.1, SQLCipher 4.22.0, SQLite 2.7.1, WorkManager 2.12.0, AndroidX Biometric 1.4.0, ZXing 3.6.0 and OkHttp 5.5.1.

A debug APK is for an isolated test device. Never put real customer, credential or financial data into a debug build. For a managed pilot increment `versionCode`, run `./gradlew :app:assembleRelease`, sign the unsigned APK using the approved organization key outside Git, and verify with `apksigner verify --verbose`. Keep the signing identity stable for in-place updates. Never uninstall an existing field application to resolve a signing mismatch.

## Sign-in and field use

1. Use a handset with a secure screen lock and automatic date and time. Start with one salesperson assigned to LORRY 1 DAG. Sign in online. A manager must approve the pending device before the salesperson signs in again and downloads the assignment. Confirm customer list, inventory, prices and date against ERPNext.
2. Optionally enable strong biometrics in More. This protects reopening a cached session after an app restart. Signing in online with a password remains available. It does not extend the offline time limit or prevent approved background deliveries.
3. Grant camera and precise location access when requested. Check in before selling. Confirm each invoice once. An unsynced invoice carries a provisional reference. Use the existing invoice for any reprint.
4. Open printer settings, use **Pair a Bluetooth printer** to discover and pair through Android Settings, return to the app, grant Nearby devices permission on Android 12 or later, and select a paired Classic Bluetooth serial printer. Select paper width and run **Test print**. Each print opens a fresh secure RFCOMM connection. The printer must support ESC/POS GS v 0 raster graphics at 384 dots for 58 mm or 576 dots for 80 mm. BLE-only printers are unsupported.
5. If a transfer fails, check power, paper and pairing. Inspect any partially printed receipt before choosing a marked duplicate. The socket confirms byte delivery only. There is no automatic blind reprint.
6. Reconnect and verify that all records show **Synced** and have server references. For **Failed** records, preserve the device and investigate the original event and its ERPNext receipt with a manager. Retry that event after resolving the cause. Never recreate the payment or invoice just because its receipt is missing.

## Native data and recovery

The [Capacitor plugin](https://capacitorjs.com/docs/plugins/android) exposes the interface in `plugins/native.ts`. Passwords are used for online login only. The app keeps the server session and CSRF token inside [SQLCipher](https://github.com/sqlcipher/sqlcipher-android) and returns identity, expiry, device ID and roles to the UI. An installation-specific random database secret is wrapped with an [Android Keystore](https://developer.android.com/privacy-and-security/keystore) AES-GCM key. Database and envelope stay in private no-backup storage. Logout removes the active login and preserves each user's records. A new online sign-in is required after 12 hours. A device can learn of revocation only when it reconnects. A denied request or rejected registration invalidates the matching cached session.

Schema version 1 contains the login, per-user/device state and outbox. A single write transaction checks the state version, stock deductions, invoice lines and cash, then saves the snapshot and new permanent event IDs. A collision rolls back the whole change. [WorkManager](https://developer.android.com/develop/background-work/background-tasks/persistent/getting-started/define-work) and manual sync share ordered 120-second claims, per-attempt fencing and exponential retry with jitter. Outgoing photos travel with their original event. A permanent failure blocks later dependent work. Network-constrained one-time work runs after commits and launches. A 15-minute periodic task provides recovery subject to Android's scheduler and power policy. A user force-stop requires reopening the app.

Never clear app data or remove the app with unsynced records. Preserve the original handset, user, app ID, signing key and Android Keystore. Unknown schema versions, missing envelopes and unreadable keys fail closed. Future migrations must run in a transaction, preserve outbox IDs and test recovery against a copy of synthetic old data. For rollback ship a higher-version compatible build with the same signing identity. If the keystore key is lost, unsynced data may be unrecoverable. No automatic purge policy has been configured. Retention, storage growth for a route full of photos and recovery procedures need approval and a real-device trial before rollout.

## Verification and hardware compatibility

The final build included all 18 files from the SPA, verified byte for byte in both the debug and unsigned release APKs. The debug APK passed Android signature verification. Android lint reported zero errors and four warnings about two available dependency updates, Capacitor-generated XML and a Kotlin style suggestion.

An isolated Android 15 API 35 arm64 emulator exercised eight instrumentation tests. They cover loading the packaged login and native plugins, encrypted close/reopen with a 2.2 MB payload, account isolation and expiry, optimistic conflicts, duplicate rollback, atomic sale and overselling, ordered leases, a simulated lost server response and revocation, representative English, Sinhala and Tamil glyph support, and decoding QR pixels from both widths of raster commands. An additional two-phase reboot check restored the same synthetic pending event after reboot. Run on a dedicated emulator and wait for a completed boot between commands.

```sh
./verify-reboot.sh
```

An in-place update test installed an earlier debug build containing `routes-CRHNEA6l.js`, wrote a synthetic pending event with the recovery test, installed the final APK containing `routes-B9Vk4Uba.js` and its test APK with `adb install -r`, and read the same state and pending event ID. The emulator kept its app data. Both packages used the same debug signing identity, version code and schema version 1. A real version increase, database schema change, signing or encryption key rotation and physical handset upgrade remain untested.

In airplane mode the bundled pilot opened to sign-in. In the sample route, Sell was blocked before simulated attendance. After sample check-in a one-item LKR 450 cash sale yielded a provisional invoice and two pending records.

| Area | Remaining verification |
| --- | --- |
| Handset | Test the actual handset, WebView, camera, GPS accuracy, scanner, biometric enrollment and cancellation. |
| Printing | Record printer model, firmware, paper width and character legibility in English, Sinhala and Tamil. Scan QR on paper. Exercise power loss, failed transfers and duplicate labeling. No physical printer has been certified. |
| Background processing | With a non-production ERPNext account, interrupt a push, reboot offline and restore connectivity with the WebView closed. Check one invoice, one stock deduction and one payment in ERPNext. Repeat under battery restrictions and after device revocation. |
| Release | Verify approved signing and in-place upgrade with pending work. Complete ERPNext access, payment and end-of-day reconciliation tests before field use. |
