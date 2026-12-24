// Both stock forms load this script. Register once per Desk session.
;(() => {
  if (frappe.ui.form.newsisStockApproval) return
  frappe.ui.form.newsisStockApproval = true

  async function call(method, args) {
    const { message } = await frappe.call({
      method: "newsis_sidebar.stock_approval." + method,
      type: "POST",
      args,
    })
    return message
  }

  function promptForCode(args, request) {
    return new Promise((resolve) => {
      let approved = false
      let busy = false
      const dialog = new frappe.ui.Dialog({
        title: args.operation === "submit" ? __("Approve stock change") : __("Approve stock reversal"),
        fields: [
          { fieldtype: "HTML", fieldname: "notice" },
          {
            fieldtype: "Password",
            fieldname: "password",
            label: __("Six-digit approval code"),
            reqd: 1,
            description: __("Only the global administrator receives the code. It expires after 10 minutes."),
          },
        ],
        primary_action_label: args.operation === "submit" ? __("Verify and submit") : __("Verify reversal"),
        async primary_action({ password }) {
          if (busy) return
          if (!/^[0-9]{6}$/.test(password)) {
            frappe.msgprint(__("Enter all six digits of the approval code."))
            return
          }
          busy = true
          try {
            const result = await call("verify_code", { ...args, password })
            if (result?.approved && dialog.display) {
              approved = true
              dialog.hide()
            }
          } catch {
            // Desk displays the server's validation message. Keep the dialog open.
          } finally {
            dialog.set_value("password", "")
            busy = false
          }
        },
        secondary_action_label: __("Resend code"),
        async secondary_action() {
          if (busy) return
          busy = true
          try {
            const resent = await call("request_code", { ...args, resend: 1 })
            if (resent?.reference) showReference(resent)
          } catch {
            // Keep the existing reference during the one-minute cooldown.
          } finally {
            busy = false
          }
        },
        onhide() {
          dialog.set_value("password", "")
          resolve(approved)
        },
      })
      function showReference(result) {
        const note = dialog.fields_dict.notice.$wrapper.empty()
        $("<p>").text(result.sent
          ? __("Approval email sent. Ask the administrator to check this request.")
          : __("An approval code has already been sent for this change.")).appendTo(note)
        $("<p>").addClass("font-weight-bold").css("overflow-wrap", "anywhere")
          .text(args.document_name + " \u00b7 " + result.reference).appendTo(note)
        dialog.set_value("password", "")
      }
      dialog.show()
      // This is a short code, not a password to submit for strength scoring.
      dialog.fields_dict.password.disable_password_checks()
      dialog.fields_dict.password.$input.attr({
        inputmode: "numeric", autocomplete: "one-time-code", maxlength: 6,
        "aria-label": __("Six-digit approval code"),
      }).css({ "min-height": "42px", "letter-spacing": "0.25em", "font-size": "16px" })
      showReference(request)
    })
  }

  async function authorize(frm, operation) {
    if (!frappe.validated) return
    if (frm.is_dirty()) {
      frappe.validated = false
      frappe.msgprint(__("Save changes before requesting inventory approval."))
      return
    }
    const args = { document_type: frm.doctype, document_name: frm.docname, operation }
    try {
      const request = await call("request_code", args)
      if (request?.required === false) return
      if (!request?.reference || !(await promptForCode(args, request))) {
        frappe.validated = false
      }
    } catch {
      frappe.validated = false
    }
  }

  for (const doctype of ["Stock Reconciliation", "Stock Entry"]) {
    frappe.ui.form.on(doctype, {
      before_submit: (frm) => authorize(frm, "submit"),
      before_cancel: (frm) => authorize(frm, "cancel"),
    })
  }
})()
