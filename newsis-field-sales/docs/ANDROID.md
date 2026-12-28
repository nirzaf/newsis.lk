# NEWSIS Sales Android pilot

Training 2.3 (version code 14) of `lk.newsis.sales` bundles the TanStack Start SPA. The WebView serves local assets over the Capacitor HTTPS origin. No development server is needed. Real sign-in and syncing require the pilot Frappe endpoint at `https://saledemo.newsis.lk`. Use **Try a sample route** for isolated practice. That option uses sample data and browser storage. The signed-in Android route uses SQLCipher.

## Test a printer before check-in

The app sends printable English text in ESC/POS text mode. The Android logo and lines with unsupported characters use bitmap graphics. Android negotiates larger BLE packets where supported. For an upgrade check, time the sample from tapping Print until the final feed, check both balances and compare the left and right margins. Verify that Sinhala and Tamil names are legible on a synthetic receipt. Never repeat a real sale to measure printing speed.

Sign in to NEWSIS Sales and open **More → Printer**. If posting is disabled, expand Printer on the browse screen.

- **Bluetooth Classic** — pair in Android Settings. Select **Find paired printers (Classic)** in the app, or **Choose Bluetooth Classic printer** in Chrome. Try this first for MPT-III. Android automatically selects a single recognized paired CX80B or MPT-III if no printer is saved.
- **Bluetooth Low Energy** — select **Find BLE printer** and choose your own powered printer. Android scans for six seconds. Allow Nearby devices on Android 12+, or location on older Android. Browsers need Web Bluetooth over HTTPS. Chrome selections last for this page session. The chooser can include non-printers. Only select a trusted device.
- Select 58 or 80 mm to match the roll. Print a demo before sending customer data. BLE requires a supported writable serial service and ESC/POS raster support. Common service and receive pairs include 18F0/2AF1, FF00/FF02, FFE0/FFE1, FFF0/FFF2, AE30/AE01 and Nordic UART RX. A Bluetooth name alone does not establish compatibility.

**Print receipt** sends centered receipt content without a QR code directly to the thermal printer even when the default sheet printer is Epson. No PDF viewer or print service is involved. If printing fails, check the paper for a partial receipt before reprinting. Only the Epson sheet actions use the system print dialog.

- Choose 80 mm for the CX80B or 58 mm for a narrow roll. **Print demo receipt** includes two items, one free unit, a discount and a partial payment. Check the net value of LKR 2,403.00 and balance of LKR 1,403.00.
- **Print sample collection receipt** shows LKR 500.00 against a simulated invoice and LKR 903.00 remaining.
- Use **Print sample invoice** or **Print sample collection on sheet** with the Epson LQ-310. Use blank 5.5 × 11 inch stock, portrait, actual size, headers and footers off.
- Managers can open **Business settings → Printing & sharing** to run the same tests without publishing settings.

Check the sample warning, columns and signatures on paper. Only sheet samples include a QR code. One copy is generated per request without using customer data, recording an event, or marking any real document as printed.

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

Set `TEST_EMULATOR` to the serial of an isolated development emulator. Never install instrumentation on a sales handset. Run `bun run sync` after each web build to include the new SPA and regenerate portable dependency paths. Verify that `app/src/main/assets/public/index.html` matches the new `dist/client/index.html` before distribution. Android dependencies include Capacitor Android and Core 9.2.0, App 9.0.2, Camera and Geolocation 9.0.1, SQLCipher 4.22.0, SQLite 2.7.1, WorkManager 2.12.0, AndroidX Biometric 1.4.0 and OkHttp 5.5.1.

A debug APK is for an isolated test device. Never put real customer, credential or financial data into a debug build. Never uninstall an existing field application to resolve a signing mismatch.

## Live release signing

The Live target uses `lk.newsis.sales.live`, version 2.6.1 (code 18), and `https://sales.newsis.lk`. Confirm the package and approved certificate against the previous Live installation before enabling it. A differently named Windows APK is insufficient evidence. If either differs, stop and resolve the mismatch without clearing device data. Increase the Live version code before shipping an update.

CI builds and checks both apps. The Live web build, Capacitor sync and Gradle release must all use `VITE_FIELD_ENV=production`. Training remains the default. Never use a debug key for Live.

1. In the NEWSIS repository, keep the `production` environment restricted to the `main` branch. Have the release owner configure these environment secrets from the existing approved keystore using secure input. Never commit the key, print it in a terminal or paste credentials into chat.
   - `NEWSIS_ANDROID_KEYSTORE_BASE64` holds the keystore encoded as a single line of Base64. On a trusted Mac, use `base64 < "$KEYSTORE_PATH" | tr -d '\n' | gh secret set NEWSIS_ANDROID_KEYSTORE_BASE64 --env production --repo nirzaf/newsis.lk`.
   - `NEWSIS_ANDROID_KEY_ALIAS`, `NEWSIS_ANDROID_STORE_PASSWORD` and `NEWSIS_ANDROID_KEY_PASSWORD` select and unlock the approved entry.
   - `NEWSIS_ANDROID_CERT_SHA256` is the SHA-256 fingerprint of the approved signing certificate from the release record or a previously verified APK. Use the certificate fingerprint, not the APK file checksum.
2. Set the **repository Actions variable** `NEWSIS_ANDROID_LIVE_ID` to `lk.newsis.sales.live` last. This enables automatic signing on verified main pushes. Leave it unset to build and check without requesting a signature. A manual **Field Sales verification** run on main with **Sign the verified Live APK** selected requires the same settings.
3. Download only the **NEWSIS-Sales-Live-signed** artifact and verify its enclosed SHA-256 checksum and signature using `apksigner verify --verbose --print-certs NEWSIS-Sales-Live.apk`. The one-day internal unsigned input only transfers the candidate between isolated jobs. A failed signing step produces no signed release. Initial installation requires the existing production signer and Android user approval.

### Live automatic updates from 2.0 (code 11)

In a browser, open https://sales.newsis.lk/ and select **Download Android app**. The button reads the current signed release manifest on each click. Check the installed version on the Live sign-in screen or under **More → Check for updates** from 2.1 onward. Android Settings → Apps → NEWSIS Sales Live also shows the version.

Install the signed Live APK once over the existing app. Never uninstall or clear data. Live checks on launch and on resume after an hour. More → Check for updates retries on demand. A newer APK downloads privately from https://sales.newsis.lk/assets/android/ and must match the installed signer, package, release version, size and SHA-256. Finish drafts and sync all users before installing. Allow updates from NEWSIS Sales Live when prompted and confirm in Android. Later defers optional prompts for 24 hours. Training and browser users do not install these packages.

Increment the Live version code and name for each Android release. After approval for **public** GitHub release assets, set repository variable NEWSIS_ANDROID_PUBLISH=true alongside the signing settings above. A main push after successful deployment publishes sales-live-v<code> once. NEWSIS_ANDROID_MINIMUM defaults to 0. For a critical release set this repository variable to the oldest permitted version code and keep it monotonic. Older clients with a verified update must install or close after syncing. This is a local prompt, not server-side access control.

On the VPS install deploy/ci/android_feed.py root-owned in /usr/local/lib/newsis-android/, create the newsis-android system account without login, install both newsis-android-feed units into /etc/systemd/system/, reload systemd and enable the timer with --now. Mount /var/lib/newsis-android:/srv/newsis-android:ro on field-web and serve /assets/android/ from that alias in the active nginx override. Check latest.json after changes. Code 0 is idle. The five-minute mirror preserves the previous manifest on failure. Test on a spare device with a lower signed version, verify permission denial and retry, then confirm identity, queued data and CX80B demo printing after upgrade.

## Sign-in and field use

1. Use a handset with a secure screen lock and automatic date and time. Start with one salesperson assigned to LORRY 1 DAG. Sign in online. A manager must approve the pending device before the salesperson signs in again and downloads the assignment. Confirm customer list, inventory, prices and date against ERPNext.
2. Optionally enable strong biometrics in More. This protects reopening a cached session after an app restart. Signing in online with a password remains available. It does not extend the offline time limit or prevent approved background deliveries.
3. Grant camera and precise location access when requested. Check in before selling. Confirm each invoice once. An unsynced invoice carries a provisional reference. Use the existing invoice for any reprint.
4. Open printer settings, use **Pair a Bluetooth printer** to discover and pair through Android Settings, return to the app, grant Nearby devices permission on Android 12 or later, and select a paired Classic Bluetooth serial printer. Select paper width and run **Test print**. Classic uses RFCOMM. For BLE use **Find BLE printer** instead. The printer must support ESC/POS GS v 0 raster graphics at 384 dots for 58 mm or 576 dots for 80 mm.
5. If a transfer fails, check power, paper and pairing. Inspect any partially printed receipt before choosing a marked duplicate. A completed transfer does not confirm paper output. There is no automatic blind reprint.
6. Reconnect and verify that all records show **Synced** and have server references. For **Failed** records, preserve the device and investigate the original event and its ERPNext receipt with a manager. Retry that event after resolving the cause. Never recreate the payment or invoice just because its receipt is missing.

## Native data and recovery

The [Capacitor plugin](https://capacitorjs.com/docs/plugins/android) exposes the interface in `plugins/native.ts`. Passwords are used for online login only. The app keeps the server session and CSRF token inside [SQLCipher](https://github.com/sqlcipher/sqlcipher-android) and returns identity, expiry, device ID and roles to the UI. An installation-specific random database secret is wrapped with an [Android Keystore](https://developer.android.com/privacy-and-security/keystore) AES-GCM key. Database and envelope stay in private no-backup storage. Logout removes the active login and preserves each user's records. A new online sign-in is required after 12 hours. A device can learn of revocation only when it reconnects. A denied request or rejected registration invalidates the matching cached session.

For a 409, check the operation and reason in the banner or **More → Sync activity**. For a route refresh conflict, use **Download route data** when enabled. For a queued conflict, have the manager check the original and resolve the cause before approval. Use **Sync & retry** only after approval. If rejected, contact the manager. Never re-enter the sale or clear app storage. Android only displays recognized Field Sales reasons and safe error categories. If no specific reason is available, report the operation and time to support.

Schema version 1 contains the login, per-user/device state and outbox. A single write transaction checks the state version, stock deductions, invoice lines and cash, then saves the snapshot and new permanent event IDs. A collision rolls back the whole change. [WorkManager](https://developer.android.com/develop/background-work/background-tasks/persistent/getting-started/define-work) and manual sync share ordered 120-second claims, per-attempt fencing and exponential retry with jitter. Outgoing photos travel with their original event. A permanent failure blocks later dependent work. Network-constrained one-time work runs after commits and launches. A 15-minute periodic task provides recovery subject to Android's scheduler and power policy. A user force-stop requires reopening the app.

Never clear app data or remove the app with unsynced records. Preserve the original handset, user, app ID, signing key and Android Keystore. Unknown schema versions, missing envelopes and unreadable keys fail closed. Future migrations must run in a transaction, preserve outbox IDs and test recovery against a copy of synthetic old data. For rollback ship a higher-version compatible build with the same signing identity. If the keystore key is lost, unsynced data may be unrecoverable. No automatic purge policy has been configured. Retention, storage growth for a route full of photos and recovery procedures need approval and a real-device trial before rollout.

## Paid items, discounts and free issues

The Android route download requests `pricingVersion=2`. A missing `maxDiscountBps` sets the discount cap to zero. A missing `freeIssueAllowed` blocks free issues. Finish outstanding transactions and refresh the route online to receive new approvals. The encrypted schema stays at version 1. Existing queued events keep their IDs and payloads.

One invoice can contain one paid row and one free row for the same SKU. Both use the same stock balance. For each paid unit, percentage discounts round half up to the nearest cent. A fixed discount is in cents per unit and cannot exceed the exact percentage cap. A paid unit must retain a positive price. A free row keeps its list price, has zero payable value and cannot also carry a discount. A free-only invoice has zero cash. The transaction rolls back the invoice and queue together on a conflict or oversell.

## Verification and hardware compatibility

The 1.1 debug APK included all 18 files from the SPA, including `routes-CNc44r7N.js`, verified byte for byte. The 31,179,577-byte debug APK passed Android signature verification. Its SHA-256 digest is `f20400ab9be9c3fc2ca9473059db40e853314dd1372792ce736d369cff053285`. Android lint reported zero errors and four warnings about two available dependency updates, Capacitor-generated XML and a Kotlin style suggestion.

An isolated Android 15 API 35 arm64 emulator exercised 13 instrumentation tests. They cover loading the packaged login and native plugins, encrypted close/reopen with a 2.2 MB payload, account isolation and expiry, optimistic conflicts, duplicate rollback, atomic sale and overselling, ordered leases, a simulated lost server response and revocation, representative English, Sinhala and Tamil glyph support, and decoding QR pixels from both widths of raster commands. Five pricing tests exercise the native bootstrap request through a local HTTP interceptor, combined stock in both row orders, rounding and discount caps, free-only billing and rejection of zero-net paid lines. A separate reboot test wrote one synthetic invoice with two paid pieces and one free piece of N045, consuming all three units. After a verified emulator reboot, the encrypted ledger still held the identical invoice, zero stock and exactly one pending event with the original body. Use a dedicated emulator for the two-phase reboot test.

```sh
./verify-reboot.sh
```

An in-place update on the same isolated emulator installed the archived 1.0 debug APK (code 1) with its test APK. The original recovery test wrote a synthetic pending event in an isolated encrypted ledger. Installing 1.1 (code 2) and its test APK using `adb install -r` preserved the previous state and exactly one pending event with the same ID and body. Both APKs use the same verified debug signing identity and schema version 1. Schema migration, signing or encryption key rotation and physical handset upgrade remain untested.

For that update test, point `PILOT_V1_APKS` at the archived 1.0 Gradle APK output directory containing `debug/app-debug.apk` and `androidTest/debug/app-debug-androidTest.apk`. Use a dedicated emulator in airplane mode with version 1.0 or no installation. The script checks both version codes and refuses a physical device.

```sh
./verify-update.sh
```

The original pilot opened to sign-in in airplane mode. In the sample route, Sell was blocked before simulated attendance. After sample check-in a one-item LKR 450 cash sale yielded a provisional invoice and two pending records.

| Area | Remaining verification |
| --- | --- |
| Handset | Test the actual handset, WebView, camera, GPS accuracy, scanner, biometric enrollment and cancellation. |
| Printing | Record printer model, firmware, paper width and character legibility in English, Sinhala and Tamil. Verify thermal margins and scan the QR on Epson sheets. Exercise power loss, failed transfers and duplicate labeling. No physical printer has been certified. |
| Background processing | With a non-production ERPNext account, interrupt a push, reboot offline and restore connectivity with the WebView closed. Check one invoice, one stock deduction and one payment in ERPNext. Repeat under battery restrictions and after device revocation. |
| Release | Verify approved signing and in-place upgrade with pending work. Complete ERPNext access, payment and end-of-day reconciliation tests before field use. |
