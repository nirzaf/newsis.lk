// Offline Desk contract test. Does not connect to any site.
const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");
const fs = require("node:fs");
const vm = require("node:vm");

test("Desk dialog displays evidence as text, retries failed submissions and refreshes on success", async () => {
  const calls = [];
  let success = false;
  let refreshed = 0;
  const order = {
    sales_order: "SO-1", total: 100, return_days: 7, refund_days: 7,
    balance: { method: "", status: "Pending", pending: 100, collected: 0, refunded: 0,
      refund_pending: 0, fee: 0, settled: 0, courier_due: 0, gateway_due: 0,
      unmatched: {}, cases: { RET: { due: "2026-01-20", amount: 50, overdue: true } } },
    actions: ["Pending", "Collect"], methods: ["COD", "PayHere"], reasons: ["Wrong item"],
    documents: [], history: [{ action: "Decline return", amount: 0, note: "<b>example</b>" }],
  };
  class Dialog {
    constructor(config) {
      Object.assign(this, config);
      this.fields_dict = { overview: { $wrapper: [] }, history: { $wrapper: [] } };
    }
    show() { this.visible = true; }
    hide() { this.visible = false; }
    disable_primary_action() { this.disabled = true; }
    enable_primary_action() { this.disabled = false; }
  }
  const context = {
    window: {},
    __: (text, values) => text.replace(/\{(\d+)\}/g, (_, i) => values[i]),
    $: () => ({
      addClass() { return this; },
      text(value) { this.value = value; return this; },
      appendTo(parent) { parent.push(this.value); },
    }),
    frappe: { ui: { Dialog }, show_alert() {}, async call(request) {
      calls.push(request);
      if (request.type === "GET") return { message: order };
      if (!success) throw Error("Rejected");
      return { message: "REF" };
    } },
  };
  const file = path.resolve(__dirname, "../newsis_sidebar/newsis_sidebar/retail_finance.js");
  vm.runInNewContext(fs.readFileSync(file, "utf8"), context);
  const dialog = await context.window.newsis_retail_finance({}, "order_TEST", () => refreshed++);
  assert.equal(calls[0].method, "newsis_sidebar.retail_finance.details");
  assert.ok(dialog.visible);
  assert.match(dialog.fields_dict.history.$wrapper[0], /<b>example<\/b>/);
  assert.match(dialog.fields_dict.overview.$wrapper.join(" "), /2026-01-20.*Overdue/);
  const values = { action: "Pending", amount: "100", reference: "REF", method: "COD", extra: "ignore" };
  await assert.rejects(dialog.primary_action(values), /Rejected/);
  assert.ok(dialog.visible && !dialog.disabled);
  assert.equal(refreshed, 0);
  success = true;
  await dialog.primary_action(values);
  assert.equal(calls[2].type, "POST");
  assert.equal(calls[2].method, "newsis_sidebar.retail_finance.record");
  assert.deepEqual({ ...calls[2].args }, {
    order_id: "order_TEST", action: "Pending", amount: "0", reference: "REF", method: "COD",
  });
  assert.equal(dialog.visible, false);
  assert.equal(refreshed, 1);
});
