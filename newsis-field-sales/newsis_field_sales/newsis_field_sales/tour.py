"""Route sequencing and attendance evidence for an already authorised sales session."""

import hmac
import json
import re

from .access import require, timestamp
from .policy import route_info


def ordered_customers(ctx, customers: list[dict]) -> list[dict]:
    """Order only the downloaded rows. Keep unlisted stops in catalogue order."""
    sequence = route_info(ctx).get("sequence")
    if not isinstance(sequence, list) or not sequence:
        return customers
    ranks = {}
    for index, customer_id in enumerate(sequence):
        if isinstance(customer_id, str):
            ranks.setdefault(customer_id, index)
    return sorted(customers, key=lambda row: ranks.get(row["id"], len(sequence)))


def record_attendance(ctx, payload: dict, record, *, started_at: str | None = None):
    """Snapshot the assigned crew and verify any optional scan before saving the event."""
    route = route_info(ctx)
    require("qr" not in payload and payload.get("route", ctx.route) == ctx.route)
    details = json.loads(record.details)
    details.update(
        route=ctx.route,
        driver=str(route.get("driver") or "")[:140],
        helper=str(route.get("helper") or "")[:140],
        qrVerified=False,
    )
    if "qrProof" in payload:
        code = route.get("qr")
        require(
            isinstance(code, str) and bool(code.strip()), "Attendance QR is not enabled"
        )
        proof = payload["qrProof"]
        require(
            isinstance(proof, dict)
            and set(proof) == {"scannedAt", "digest"}
            and isinstance(proof["scannedAt"], str)
            and len(proof["scannedAt"]) == 24
            and isinstance(proof["digest"], str)
            and re.fullmatch("[0-9a-f]{64}", proof["digest"]),
            "Invalid attendance QR evidence",
        )
        scanned = timestamp(proof["scannedAt"])
        require(
            scanned.isoformat(timespec="milliseconds").replace("+00:00", "Z")
            == proof["scannedAt"]
            and scanned <= timestamp(record.occurred)
            and (started_at is None or timestamp(started_at) <= scanned),
            "Invalid attendance scan time",
        )
        # The check-in event ID is assigned only after scanning. Checkout has a session.
        session = record.session_id if record.kind == "checkout" else ""
        message = json.dumps(
            [ctx.device, ctx.route, record.kind, session, proof["scannedAt"]],
            ensure_ascii=False,
            separators=(",", ":"),
        )
        expected = hmac.digest(code.encode(), message.encode(), "sha256").hex()
        require(
            hmac.compare_digest(expected, proof["digest"]), "Incorrect attendance QR"
        )
        details.update(qrVerified=True, qrScannedAt=proof["scannedAt"])
    record.details = json.dumps(details)
