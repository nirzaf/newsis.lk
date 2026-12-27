// Desk only. All evidence and balances are validated again on the server.
window.newsis_retail_finance = async function (wrapper, order_id, refresh) {
  const rpc = "newsis_sidebar.retail_finance.";
  const { message: order } = await frappe.call({
    method: rpc + "details", type: "GET", args: { order_id },
  });
  if (!order) return;
  const b = order.balance;
  const money = (n) => Number(n).toLocaleString("en-LK", {
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  });
  const on = (...actions) => (doc) => actions.includes(doc.action);
  const review = on("Approve return", "Decline return");
  const withAmount = (doc) => !["Pending", "Match", "Decline return"].includes(doc.action);
  const select = (fieldname, label, options, depends_on) => ({
    fieldname, fieldtype: "Select", label, options: ["", ...options], depends_on,
  });
  const sources = Object.keys(b.unmatched);
  const dialog = new frappe.ui.Dialog({
    title: __("Website reconciliation"),
    size: "large",
    fields: [
      { fieldname: "overview", fieldtype: "HTML" },
      { fieldtype: "Section Break", label: __("Record manual evidence") },
      { ...select("action", __("Action"), order.actions), reqd: 1 },
      { ...select("method", __("Payment method"), b.method ? [b.method] : order.methods,
          on("Collect", "Pending")), default: b.method, mandatory_depends_on: on("Collect", "Pending") },
      { fieldname: "amount", fieldtype: "Data", label: __("Amount (LKR)"),
        depends_on: withAmount, mandatory_depends_on: withAmount,
        description: __("Enter a positive amount without commas. Record fees separately from net settlements.") },
      select("source", __("Unmatched QTS evidence"), sources, (doc) =>
        sources.length > 0 && on("Collect", "Refund", "Match")(doc)),
      { fieldname: "related", fieldtype: "Data", label: __("Original reference"),
        description: __("Use the approval reference for refund steps, or an existing collection or refund for Match."),
        depends_on: on("Initiate refund", "Refund", "Match"), mandatory_depends_on: on("Initiate refund", "Refund", "Match") },
      { fieldtype: "Column Break" },
      { fieldname: "reference", fieldtype: "Data", label: __("New unique reference"), reqd: 1,
        description: __("Use a receipt, transaction, remittance line or case ID. Never enter card or bank details.") },
      { ...select("reason", __("Return reason"), order.reasons, review), mandatory_depends_on: review },
      ...[["delivered", __("Delivery date")], ["requested", __("Request date")]].map(([fieldname, label]) => ({
        fieldname, label, fieldtype: "Date", depends_on: review, mandatory_depends_on: on("Approve return"),
      })),
      { fieldname: "unopened", fieldtype: "Check", label: __("Unused, unopened and original seals intact"),
        depends_on: (doc) => review(doc) && doc.reason === "Change of mind" },
      { fieldname: "note", label: __("Evidence and review notes"), fieldtype: "Small Text",
        mandatory_depends_on: review, description: __("For returns include items, quantities, discounts and inspection outcome.") },
      { fieldtype: "Section Break", label: __("Review history"), collapsible: 1 },
      { fieldname: "history", fieldtype: "HTML" },
    ],
    primary_action_label: __("Save evidence"),
    async primary_action(values) {
      const args = { order_id };
      for (const key of ["action", "method", "amount", "source", "reference", "related",
        "reason", "delivered", "requested", "unopened", "note"]) {
        if (values[key] !== undefined && values[key] !== null && values[key] !== "") args[key] = values[key];
      }
      if (!withAmount(values)) args.amount = "0";
      dialog.disable_primary_action();
      try {
        const result = await frappe.call({ method: rpc + "record", type: "POST", args });
        if (!result.message) return;
        dialog.hide();
        frappe.show_alert({ message: __("Evidence saved"), indicator: "green" });
        await refresh();
      } finally {
        dialog.enable_primary_action();
      }
    },
  });
  const overview = dialog.fields_dict.overview.$wrapper;
  const history = dialog.fields_dict.history.$wrapper;
  // Keep all external IDs, actor names and review notes in text nodes.
  const line = (parent, text, style = "") =>
    $("<div>").addClass("mb-1 text-break " + style).text(text).appendTo(parent);
  line(overview, [order.display_id || order_id, order.sales_order, order.fulfillment_status,
    order.payment_status, b.method, b.status].filter(Boolean).join(" · "), "font-weight-bold");
  line(overview, __("LKR {0} total · {1} pending · {2} collected · {3} refunded · {4} refund pending",
    [order.total, b.pending, b.collected, b.refunded, b.refund_pending].map(money)));
  line(overview, __("Fees {0} · Settled {1} · Courier due {2} · Gateway due {3}",
    [b.fee, b.settled, b.courier_due, b.gateway_due].map(money)));
  for (const doc of order.documents) {
    line(overview, [doc.doctype, doc.name, doc.source, doc.state].join(" · "), "text-muted");
  }
  for (const [id, item] of Object.entries(b.unmatched)) {
    line(overview, [id, item.provider, item.state, "LKR " + money(item.amount)].filter(Boolean).join(" · "), "text-warning");
  }
  for (const [id, item] of Object.entries(b.cases)) {
    if (item.stage === "Refund") continue;
    line(overview, [id, "LKR " + money(item.amount), item.stage ? __("Initiated") :
      __("Initiate by {0}", [item.due]), item.overdue && __("Overdue")].filter(Boolean).join(" · "),
    item.overdue ? "text-danger" : "text-warning");
  }
  line(overview, __("Manual log only. No payouts or accounting entries. Match links late QTS evidence without changing totals."), "text-muted");
  line(overview, __("Change of mind within {0} days of delivery requires intact goods. Exclude delivery and customer-paid return shipping. For missing, wrong, damaged or defective goods we cover return shipping and applicable delivery charges. Initiate approved refunds within {1} business days. Refund PayHere cards to the same card.", [order.return_days, order.refund_days]), "small text-muted");
  for (const item of order.history) {
    line(history, [item.at, item.actor, item.reference, item.action, item.method, "LKR " + money(item.amount),
      item.source, item.related, item.reason, item.delivered, item.requested,
      item.unopened && __("Sealed"), item.due && __("Due {0}", [item.due]), item.note].filter(Boolean).join(" · "));
  }
  dialog.show();
  return dialog;
};
