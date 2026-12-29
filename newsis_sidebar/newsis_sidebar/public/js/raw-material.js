// The server allocates the actual number only when the item is inserted.
frappe.ui.form.on("Item", {
  refresh: configureRawMaterial,
  item_group: configureRawMaterial,
})

function configureRawMaterial(frm) {
  if (!frm.is_new()) return
  if (frm.doc.item_group === "Raw Material") {
    if (!frm.__newsisCode) {
      const field = frm.fields_dict.item_code.df
      frm.__newsisCode = {
        value: frm.doc.item_code === "RM-AUTO" ? "" : frm.doc.item_code || "",
        description: field.description || "",
        readOnly: field.read_only || 0,
      }
    }
    frm.set_df_property("item_code", "read_only", 1)
    frm.set_df_property("item_code", "description", __("Assigned on save, starting at RM-0001."))
    if (frm.doc.item_code !== "RM-AUTO") return frm.set_value("item_code", "RM-AUTO")
  } else if (frm.__newsisCode) {
    const previous = frm.__newsisCode
    delete frm.__newsisCode
    frm.set_df_property("item_code", "read_only", previous.readOnly)
    frm.set_df_property("item_code", "description", previous.description)
    if (frm.doc.item_name === "RM-AUTO") frm.set_value("item_name", "")
    return frm.set_value("item_code", previous.value)
  }
}
