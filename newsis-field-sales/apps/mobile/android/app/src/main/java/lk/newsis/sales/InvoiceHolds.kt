package lk.newsis.sales

import org.json.JSONObject

// Same rules as packages/invoice-holds.ts. A stop shares a visit anchor and
// chronological departure time. Rebuild from the encrypted queue after restart.
internal class InvoiceHolds {
    enum class Action { READY, WAIT, STOP }
    private val held = mutableSetOf<String>()
    private var session = ""
    val active get() = held.isNotEmpty()

    private fun references(event: JSONObject): List<String> = buildList {
        add(event.optString("stopId"))
        val payload = event.optJSONObject("payload") ?: return@buildList
        when (event.optString("type")) {
            "payment" -> payload.optJSONArray("allocations")?.let { allocations ->
                for (i in 0 until allocations.length()) add(allocations.getJSONObject(i).optString("invoiceId"))
            }
            "return" -> add(payload.optString("invoiceId"))
            "order", "sale" -> {
                add(payload.optString("targetId"))
                add(payload.optString("replaces"))
                add(payload.optString("discountApproval"))
                add(payload.optString("creditApproval"))
                payload.optJSONObject("returnCredit")?.let { add(it.optString("note")) }
            }
            else -> Unit
        }
    }

    fun hold(event: JSONObject) {
        session = event.optString("sessionId")
        held.add(event.getString("id"))
        references(event).filterTo(held) { it.isNotEmpty() && it != "null" }
    }

    fun next(event: JSONObject): Action {
        if (!active) return Action.READY
        if (session.isEmpty() || event.optString("sessionId") != session) return Action.STOP
        when (event.optString("type")) {
            "sale", "order", "payment", "return", "visit", "customer", "load", "transfer" -> Unit
            else -> return Action.STOP
        }
        if (references(event).none { it in held }) return Action.READY
        hold(event)
        return Action.WAIT
    }
}
