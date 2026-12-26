// Keep legacy and international addresses editable. Apply only an explicit selection.
;(() => {
  function addPicker(frm) {
    const label = __("Choose district and city")
    if (frm.doc.country !== "Sri Lanka") return
    if (!frm.perm[0]?.[frm.is_new() ? "create" : "write"]) return
    frm.add_custom_button(label, async () => {
      const original = frm.doc
      const { message: directory } = await frappe.call({
        method: "newsis_field_sales.locations.address_options",
        type: "GET",
      })
      if (frm.doc !== original || original.country !== "Sri Lanka") return
      const districts = Object.keys(directory)
      const selected = districts.includes(original.county) ? original.county : ""
      const cities = district => districts.includes(district) ? directory[district].cities : []
      const dialog = new frappe.ui.Dialog({
        title: label,
        fields: [
          {
            fieldname: "district", label: __("District"), fieldtype: "Select",
            options: ["", ...districts], default: selected, reqd: 1,
            onchange() {
              dialog.set_value("city", "")
              dialog.fields_dict.city.set_data(cities(dialog.get_value("district")).map(row => row[0]))
            },
          },
          {
            fieldname: "city", label: __("City"), fieldtype: "Autocomplete",
            options: cities(selected).map(row => row[0]), reqd: 1,
            depends_on: "eval:doc.district",
          },
        ],
        primary_action_label: __("Use location"),
        async primary_action({ district, city }) {
          const row = cities(district).find(entry => entry[0] === city)
          if (!row) return frappe.msgprint(__("Select a city from this district."))
          if (frm.doc !== original || original.country !== "Sri Lanka") return dialog.hide()
          await frm.set_value({
            county: district, city, state: directory[district].province,
            pincode: row[1] || (original.city === city && original.county === district ? original.pincode : ""),
          })
          dialog.hide()
        },
      })
      dialog.show()
    })
  }
  frappe.ui.form.on("Address", {
    refresh: addPicker,
    country(frm) {
      frm.remove_custom_button(__("Choose district and city"))
      addPicker(frm)
    },
  })
})()
