package lk.newsis.sales

import org.json.JSONObject

// Rebuild from durable rows after restart. The old dependency column is a
// chronological predecessor, including unrelated visits, not a posting grant.
internal class InvoiceHolds {
    enum class Action { READY, WAIT, STOP }
    private val held = mutableSetOf<String>()
    private val outlets = mutableSetOf<String>()
    private var session = ""
    private val active get() = held.isNotEmpty()

    private fun references(event: JSONObject): List<String> = buildList {
        // The first event is its own stop anchor, never its own prerequisite.
        // A restored visit may appear before the anchor it needs.
        event.optString("stopId").takeUnless { it == event.opt("id") }?.let { add(it) }
        val payload = event.optJSONObject("payload") ?: return@buildList
        when (event.optString("type")) {
            "customer" -> if (payload.optString("request") == "customer_change") add(payload.optString("target"))
            "payment" -> payload.optJSONArray("allocations")?.let { allocations ->
                for (i in 0 until allocations.length()) allocations.optJSONObject(i)?.let { add(it.optString("invoiceId")) }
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
    }.filter { it.isNotEmpty() && it != "null" }

    fun prerequisites(event: JSONObject): List<String> = buildList {
        addAll(references(event))
        event.optJSONObject("payload")?.optString("customerId")?.takeIf { it.isNotBlank() }?.let { add(it) }
        if (event.optString("type") != "checkin") event.optString("sessionId").takeIf { it.isNotBlank() }?.let { add(it) }
    }

    fun hold(event: JSONObject) {
        session = event.optString("sessionId")
        held.add(event.getString("id"))
        held.addAll(references(event))
        if (event.optString("type") == "customer" && !event.getJSONObject("payload").has("request")) {
            outlets.add(event.getString("id"))
            event.optJSONObject("payload")?.optString("id")?.takeIf { it.isNotBlank() }?.let { outlets.add(it) }
        }
    }

    // If an allocation is unreadable we cannot infer all its invoice links.
    // Preserve known links and hold that entire buyer, including other stops.
    fun isolatePayment(event: JSONObject): Boolean {
        if (event.opt("type") != "payment") return false
        val buyer = event.optJSONObject("payload")?.opt("customerId") as? String ?: return false
        val shift = event.opt("sessionId") as? String ?: return false
        if (buyer.isBlank() || shift.isBlank() || (active && shift != session)) return false
        outlets.add(buyer)
        hold(event)
        return true
    }

    fun next(event: JSONObject): Action {
        if (!active) return Action.READY
        if (session.isEmpty() || event.optString("sessionId") != session) return Action.STOP
        when (event.optString("type")) {
            "sale", "order", "payment", "return", "visit", "customer", "load", "transfer", "bottle_transfer" -> Unit
            else -> return Action.STOP
        }
        val customer = event.optJSONObject("payload")?.optString("customerId")
        if (customer !in outlets && references(event).none { it in held }) return Action.READY
        hold(event)
        return Action.WAIT
    }
}
