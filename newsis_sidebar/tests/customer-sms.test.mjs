import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { runInNewContext } from "node:vm"

const script = readFileSync(new URL("../newsis_sidebar/public/js/customer-sms.js", import.meta.url), "utf8")

test("Desk can start before routing and only attach balance SMS on the authorised report", () => {
  let route = null
  let observe
  let buttons = 0
  const events = {}
  const frappe = {
    boot: { newsis_customer_sms: true },
    get_route: () => route,
    query_report: {
      report_name: "Accounts Receivable",
      page: {
        inner_toolbar: { find: () => ({ length: buttons }) },
        add_inner_button(label) {
          assert.equal(label, "Send balance SMS")
          buttons++
        },
      },
    },
  }
  runInNewContext(script, {
    frappe,
    document: { querySelector: () => null, body: {} },
    $: () => ({
      on(names, handler) {
        for (const name of names.split(" ")) events[name.split(".")[0]] = handler
      },
    }),
    MutationObserver: class {
      constructor(callback) { this.callback = callback }
      observe() { observe = this.callback }
      disconnect() { observe = undefined }
    },
  })

  // Frappe 16 emits app_ready while the initial route is still being parsed.
  events.app_ready()
  route = ["Workspaces", "Home"]
  events["page-change"]()
  route = ["query-report", "Accounts Payable"]
  events["page-change"]()
  frappe.boot.newsis_customer_sms = false
  route = ["query-report", "Accounts Receivable"]
  events["page-change"]()
  assert.equal(observe, undefined)
  assert.equal(buttons, 0)

  frappe.boot.newsis_customer_sms = true
  events["page-change"]()
  assert.equal(buttons, 1)
  observe()
  assert.equal(buttons, 1)
  route = null
  events["page-change"]()
  assert.equal(observe, undefined)
})
