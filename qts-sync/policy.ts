export const warehouse='FINISHED GOODS STORES - NCH'
export function rate(item,prices,day){
 const rows=prices.filter(x=>x.item_code===item.name && x.price_list==='RETAIL' && x.currency==='LKR' &&
   x.uom===item.stock_uom && !x.customer && !x.batch_no && +x.packing_unit<=1 &&
   (!x.valid_from||x.valid_from<=day)&&(!x.valid_upto||x.valid_upto>=day))
   .sort((a,b)=>(b.valid_from||'').localeCompare(a.valid_from||''))
 if(!rows.length || (rows.length>1 && rows[0].valid_from===rows[1].valid_from))return null
 const n=Number(rows[0].price_list_rate)
 return Number.isFinite(n)&&n>0?n:null
}
export function available(bin, overlap=0, returned=0){
 if(!bin)return 0
 if(bin.warehouse!==warehouse)throw Error('Unexpected warehouse')
 const n=k=>Math.max(0,Number(bin[k]??0))
 // Explicit stock reservations can already be included in ERP commitments.
 if(![overlap,returned].every(x=>Number.isSafeInteger(x)&&x>=0))throw Error('Invalid reservation projection')
 // Medusa subtracts its own reservations. ERP also reopens returned units on a linked SO.
 const committed=Math.max(0,n('reserved_qty')-overlap-returned)+n('reserved_qty_for_production')+n('reserved_qty_for_production_plan')+n('reserved_qty_for_sub_contract')
 const result=Math.max(0,Math.floor(n('actual_qty')-Math.max(committed,n('reserved_stock'))))
 if(!Number.isSafeInteger(result))throw Error('Invalid inventory balance')
 return result
}
export function image(path){
 if(!path)return null
 if(!path.startsWith('/files/')||path.includes('..')||path.includes('\\'))throw Error('Use a public ERPNext Item image')
 return new URL(path,'https://erp.newsis.lk').href
}
export function lines(value){return (value||'').split(/\r?\n/).filter(Boolean)}
export function checkSku(t,v){
 return !t.disabled && !!t.is_sales_item && !v.disabled && !!v.is_stock_item && !!v.is_sales_item && (v.stock_uom==='Pcs'||v.stock_uom==='PCs'||v.stock_uom==='Nos')
}
