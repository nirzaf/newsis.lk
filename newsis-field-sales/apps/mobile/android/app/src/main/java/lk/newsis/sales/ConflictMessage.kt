package lk.newsis.sales

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

internal object ConflictMessage {
    // Only display public FieldConflict text. Exception strings can also contain
    // document names, SQL, credentials or a traceback.
    private val reasons = setOf(
        "Insufficient unreserved depot stock. Ask the warehouse to replenish stock.",
        "Depot or assigned vehicle changed. Contact the warehouse.",
        "Load contains an unavailable or unsupported item.",
        "Transaction ID conflict",
        "Attendance requires a selfie",
        "Missing transaction GPS. Preserve the original and contact your supervisor.",
        "Advance balance changed. Refresh the register.",
        "Allocation reference is already in use",
        "Approval was used or the basket changed. Request a new review.",
        "Bounced cheque. Finance must release this customer's credit hold.",
        "Case size changed",
        "Check the existing outlet with management before continuing",
        "Choose an outlet value from the current master list",
        "Credit sales are disabled. Cover the full invoice amount.",
        "Discount exceeds the item limit. Review the price.",
        "ERP invoice differs from submitted pricing",
        "ERPNext blocked negative stock. Replenish the vehicle or review item stock settings and retry.",
        "Insufficient stock for this Pre Order. Reduce quantities or replenish stock.",
        "Invoice balance changed or a payment is pending finance review",
        "Invoice balance changed or pending finance review",
        "Offline credit exceeded. Ask a supervisor to review the queued transaction.",
        "Order changed. Refresh the SMS status.",
        "Outlet changed. Request a fresh review.",
        "Overdue invoices. Request approval or collect cash.",
        "Pricing changed or requires review",
        "Refresh approved towns",
        "Refresh the order before requesting another confirmation.",
        "Replenish vehicle stock before retrying.",
        "Return credit changed. Refresh and review the allocation.",
        "Return exceeds remaining quantity",
        "Return price changed. Request fresh approval.",
        "Return tax allocation changed. Reject and resubmit after review.",
        "Return tax changed. Reject and resubmit for approval of the gross amount.",
        "Return warehouse changed. Review the return again.",
        "Review complex invoice tax rows in ERPNext.",
        "Review delivery date",
        "Review duplicate sales tax accounts.",
        "Review fractional returns in ERPNext.",
        "Review missing item tax allocation.",
        "Review the default sales tax template before field posting.",
        "Unsupported product. Review serial, batch, price and unit requirements.",
    )

    private fun reason(text: String): String? {
        val cause = text.substringAfter("FieldConflict: ").substringBefore(" Review the ").trim()
        if (cause.startsWith("Missing vehicle valuation for ")) {
            return "Vehicle stock has no valuation. Ask Accounts to set the item cost."
        }
        if (cause !in reasons) return null
        // Recovery is different for an already queued event. Keep the cause,
        // without instructions to edit or resubmit a second transaction.
        val summary = when (cause) {
            "Replenish vehicle stock before retrying." -> "Vehicle stock is insufficient. Ask for a replenishment."
            "Return tax allocation changed. Reject and resubmit after review.",
            "Return tax changed. Reject and resubmit for approval of the gross amount.",
            "Overdue invoices. Request approval or collect cash.",
            "ERPNext blocked negative stock. Replenish the vehicle or review item stock settings and retry." -> cause.substringBefore(". ")
            else -> cause
        }
        return if (summary.endsWith('.')) summary else "$summary."
    }

    private fun readObject(text: String) = try { JSONObject(text) } catch (_: JSONException) { null }

    private fun explanation(body: String): String? {
        val data = readObject(body) ?: return reason(body)
        val message = data.optJSONObject("message") ?: data
        for (key in listOf("reason", "message", "exception")) {
            reason(message.optString(key))?.let { return it }
        }
        // Frappe can encode both the list and each message as JSON strings.
        val entries = try { JSONArray(data.optString("_server_messages")) } catch (_: JSONException) { null }
        if (entries != null) for (i in 0 until entries.length()) {
            val entry = entries.optString(i)
            reason(readObject(entry)?.optString("message") ?: entry)?.let { return it }
        }
        return when (data.optString("exc_type").substringAfterLast('.')) {
            "TimestampMismatchError" -> "The record changed on the server."
            "DuplicateEntryError", "UniqueValidationError" -> "A matching record already exists."
            else -> null
        }
    }

    fun http(operation: String, body: String): String {
        val task = when (operation) {
            "bootstrap" -> "Route refresh"
            "login", "session" -> "Sign-in"
            "register" -> "Device check"
            "backup_pending" -> "Backup"
            "restore_pending" -> "Restore"
            "push" -> "Upload"
            else -> "Sync"
        }
        val next = when (operation) {
            "bootstrap" -> "Open Sync activity and tap Download route data. If blocked, contact your manager."
            "login", "session", "register" -> "Ask your manager to check your account and device."
            "push" -> "Ask your manager to check the original before approving a retry. Do not re-enter it."
            else -> "Check Sync activity with your manager. Do not re-enter the record."
        }
        val why = explanation(body) ?: "No specific reason is available."
        return "$task conflict (409). $why $next"
    }

    fun receipt(data: JSONObject): String {
        val why = reason(data.optString("reason")) ?: "ERPNext flagged this record for review."
        return if (data.optString("state") == "Rejected") {
            "Retry rejected. $why Contact your manager. Do not re-enter the record."
        } else {
            "$why Sync retries automatically when online after manager approval. Do not re-enter the record."
        }
    }
}
