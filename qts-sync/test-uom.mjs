import assert from 'node:assert/strict'
import {checkSku, rate, available, warehouse} from './policy.ts'

const template = {is_sales_item:1}
const item = {...template, is_stock_item:1, name:'N045', stock_uom:'Pcs'}
const price = {item_code:item.name, price_list:'RETAIL', currency:'LKR', packing_unit:1, price_list_rate:400}
for(const uom of ['Pcs','PCs','Nos']){
  const variant = {...item, stock_uom:uom}
  assert.equal(checkSku(template,variant),true)
  assert.equal(checkSku(template,{...variant,disabled:1}),false)
  assert.equal(rate(variant,[{...price,uom}], '2026-01-01'),400)
}
for(const uom of ['Ml','Kg','',null]){
  assert.equal(checkSku(template,{...item,stock_uom:uom}),false)
}
assert.equal(rate(item,[{...price,uom:'Nos'}], '2026-01-01'),null)
assert.equal(available({warehouse,actual_qty:2,reserved_qty:1}),1)
console.log('Piece stock, price matching, legacy units and exclusions passed')
