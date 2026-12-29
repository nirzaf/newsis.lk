import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { runInNewContext } from "node:vm"

test("automatic numbering stays confined to new Raw Material items", () => {
  let handlers
  const script = readFileSync(new URL("../newsis_sidebar/public/js/raw-material.js", import.meta.url), "utf8")
  runInNewContext(script, {
    __: text => text,
    frappe: { ui: { form: { on(doctype, events) {
      assert.equal(doctype, "Item")
      handlers = events
    } } } },
  })
  const doc = { item_group: "Trading", item_code: "T099", item_name: "Original" }
  const df = { read_only: 0, description: "Original hint" }
  const frm = {
    doc, is_new: () => true, fields_dict: { item_code: { df } },
    set_df_property: (_, key, value) => { df[key] = value },
    set_value: (key, value) => { doc[key] = value },
  }
  handlers.refresh(frm)
  assert.equal(doc.item_code, "T099")
  doc.item_group = "Raw Material"
  handlers.item_group(frm)
  handlers.refresh(frm)
  assert.equal(doc.item_code, "RM-AUTO")
  assert.equal(df.read_only, 1)
  doc.item_group = "Trading"
  handlers.item_group(frm)
  assert.equal(doc.item_code, "T099")
  assert.equal(doc.item_name, "Original")
  assert.deepEqual(df, { read_only: 0, description: "Original hint" })
  frm.is_new = () => false
  doc.item_group = "Raw Material"
  handlers.refresh(frm)
  assert.equal(doc.item_code, "T099")
})
