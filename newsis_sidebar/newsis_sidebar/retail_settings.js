// These dialogs are bundled only with the Website Retail page.
window.newsis_retail_settings = async function () {
  const api = "newsis_sidebar.retail.";
  const { message: data } = await frappe.call({ method: api + "policy", type: "GET" });
  const labels = {
    allow_cash: __("Cash"), allow_cod: __("Cash on delivery"), allow_card: __("Card / PayHere"),
    return_days: __("Unopened returns (calendar days)"), refund_days: __("Initiate refunds within (business days)")
  };
  const dialog = new frappe.ui.Dialog({
    title: __("Website retail settings · Revision {0}", [data.revision]),
    fields: [
      {fieldtype: "Section Break", label: __("Payment tracking"),
       description: __("Controls ERPNext review only. This does not activate a gateway, post payments or change checkout.")},
      ...Object.keys(labels).map(fieldname => ({
        fieldname, label: labels[fieldname], fieldtype: fieldname.endsWith("_days") ? "Int" : "Check",
        default: data.settings[fieldname]
      })),
      {fieldtype:"Small Text", fieldname:"reason", label:__("Reason for change"), reqd:1}
    ],
    primary_action_label: __("Save retail settings"),
    async primary_action({ reason, ...values }) {
      await frappe.call({method: api + "update_policy", type:"POST", freeze:true,
        args: {values:JSON.stringify(Object.fromEntries(Object.keys(labels).map(k => [k, Number(values[k] || 0)]))), reason, revision:data.revision}});
      dialog.hide();
      frappe.show_alert({message:__("Website retail settings saved"), indicator:"green"});
    }
  });
  dialog.show();
};

window.newsis_retail_performance = async function () {
  const { message: data } = await frappe.call({method:"newsis_sidebar.retail_reports.performance", type:"GET"});
  const modal = new frappe.ui.Dialog({title:__("Channel performance · Month to date"), size:"large",
    fields:[{fieldname:"report",fieldtype:"HTML"}]});
  const body = modal.fields_dict.report.$wrapper;
  const currency = n => n == null ? "—" : Number(n).toLocaleString("en-LK", {minimumFractionDigits:2,maximumFractionDigits:2});
  $("<p>").text(__("{0} to {1} · LKR · Posted sales and delivery vouchers", [data.start,data.end])).appendTo(body);
  const table = $("<table class='table table-bordered'>").appendTo($("<div class='table-responsive'>").appendTo(body));
  const head = $("<tr>").appendTo(table);
  for (const label of [__("Channel"), __("Revenue today"), __("Revenue"), __("Cost of goods"), __("Gross margin")]) $("<th>").text(label).appendTo(head);
  for (const row of data.channels) {
    const tr = $("<tr>").appendTo(table);
    $("<td>").text(row.channel).appendTo(tr);
    for (const n of [row.today,row.revenue,row.margin == null ? null : row.cost,row.margin]) $("<td>").text(currency(n)).appendTo(tr);
  }
  $("<p class='text-muted'>").text(__("A dash means no posted cost of goods. Prior untagged entries remain unclassified. Figures exclude operating expenses and manually tracked fees.")).appendTo(body);
  $("<h5>").text(__("Website Retail")).appendTo(body);
  $("<p>").text(__("{0} historical profiles · {1} added · {2} repeat buyers this month. New buyer details are in Medusa.", [data.customers,data.new_customers,data.repeat_customers])).appendTo(body);
  $("<p>").text(__("{0} submitted orders · Average order value {1}",[data.orders,currency(data.average)])).appendTo(body);
  modal.show();
};
