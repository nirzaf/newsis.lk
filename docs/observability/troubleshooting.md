# Verification and troubleshooting

Run from the repository root with Node 24, Python 3.12 and dependencies from ops/observability/requirements.txt. The following commands use the external pinned checkout.

```sh
out=$HOME/newsis-observability
repo=$PWD
python -B -m unittest discover -s ops/observability
python -B ops/observability/integration.py
python -B ops/observability/fixture.py "$out"
python -B ops/observability/library.py staging "$out/library.json"
(cd "$out/loglane" && LOGLANE_TELEMETRY=0 bun "$repo/ops/observability/verify.ts" "$out")
```

Use the storefront build arguments from CI, explicitly set VITE_STOREFRONT_URL=https://newsis.lk and VITE_NEWSIS_TELEMETRY=1, and install Playwright 1.63 with Chrome. Run ops/observability/browser.py with ports 9100, 5190, 5191 and UDP 4319 free. Confirm mock API URLs before running. It checks canary removal, then benchmarks the mock storefront with the receiver absent. The Linux CI suite avoids Windows Vite resolution and file-mode differences.

If data is absent check `systemctl status newsis-probe.timer`, `journalctl -u newsis-probe.service -n 30`, the control switch, collector status, IP membership, release SHA and stage. Never dump environment variables or Docker inspect output with secrets. A 403 can mean a wrong dataset, Access policy or token. For 429 reduce browser volume and check rate limits. Check clock skew, workspace and the time window before treating empty charts as outages.

For a sync alert inspect the existing audit record, queue status and last success. Do not replay orders or payments as diagnostics. Check ERP and commerce read-only health independently before restarting anything.
