// Desk rebuilds the toolbar when route filters change. Keep the action scoped to this report.
(() => {
  const reportName = "Accounts Receivable"
  const method = "newsis_field_sales.customer_sms.balance"
  const label = "Send balance SMS"
  let observer

  function selection(report) {
    const value = report.get_filter_value("party")
    const parties = Array.isArray(value) ? value : [value]
    if (report.get_filter_value("party_type") !== "Customer" || parties.length !== 1 || !parties[0]) {
      frappe.throw("Select exactly one Customer in the Party filter.")
    }
    const company = report.get_filter_value("company")
    if (!company) frappe.throw("Select a company first.")
    return { company, customer: parties[0] }
  }

  async function preview(report) {
    const selected = selection(report)
    const info = await frappe.xcall(method, selected)
    const dialog = new frappe.ui.Dialog({
      title: "Send outstanding balance",
      fields: [
        { fieldname: "customer", label: "Customer", fieldtype: "Data", read_only: 1, default: selected.customer },
        { fieldname: "company", label: "Company", fieldtype: "Data", read_only: 1, default: selected.company },
        { fieldname: "amount", label: "Full outstanding as of " + info.date, fieldtype: "Data",
          read_only: 1, default: info.amount },
        { fieldname: "phone", label: "Send to mobile", fieldtype: "Data", reqd: 1, default: info.mobile,
          description: "Confirm this number belongs to the customer. Changes apply to this SMS only." },
      ],
      primary_action_label: "Send SMS",
      async primary_action({ phone }) {
        const current = selection(report)
        if (current.customer !== selected.customer || current.company !== selected.company) {
          frappe.throw("Selection changed. Reopen the balance preview.")
        }
        dialog.disable_primary_action()
        try {
          const result = await frappe.xcall(method, { ...selected, phone, expected: info.expected })
          dialog.hide()
          frappe.msgprint({
            Pending: "Balance SMS queued.",
            Accepted: "Text.lk already accepted this balance SMS today.",
            Sending: "This SMS is being processed.",
            Review: "Check the customer SMS log before retrying.",
          }[result])
        } finally {
          dialog.enable_primary_action()
        }
      },
    })
    dialog.show()
  }

  function mount() {
    observer?.disconnect()
    // Desk can fire app_ready before the first route resolves. page-change retries.
    const route = frappe.get_route() ?? []
    if (route[0] !== "query-report" || route[1] !== reportName || !frappe.boot.newsis_customer_sms) return
    function attach() {
      const report = frappe.query_report
      if (report?.report_name !== reportName || !report.page?.inner_toolbar) return
      if (report.page.inner_toolbar.find("[data-newsis-balance]").length) return
      report.page.add_inner_button(label, () => preview(report))?.attr("data-newsis-balance", "1")
    }
    observer = new MutationObserver(attach)
    observer.observe(document.querySelector(".main-section") || document.body, { childList: true, subtree: true })
    attach()
  }
  $(document).on("app_ready.newsisSMS page-change.newsisSMS", mount)
})()
