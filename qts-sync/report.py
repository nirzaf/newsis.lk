"""Read-only verification of the initial 27-SKU migration on the VPS."""
import csv,subprocess,decimal,sys
from pathlib import Path
def rows(*args):
    return [x.split('\t') for x in subprocess.check_output(args,text=True).splitlines()]
erp=rows('docker','exec','erpnext-backend-1','bench','--site','srv2293778.hstgr.cloud','mariadb','-N','-e',"""
select t.item_name,t.name,i.item_code,a.attribute_value,p.price_list_rate,i.image,coalesce(b.actual_qty,0)
from tabItem i join tabItem t on i.variant_of=t.name
join `tabItem Variant Attribute` a on a.parent=i.name and a.attribute='Size'
join `tabItem Price` p on p.item_code=i.name and p.price_list='RETAIL' and p.currency='LKR' and p.uom=i.stock_uom
left join tabBin b on b.item_code=i.name and b.warehouse='FINISHED GOODS STORES - NCH'
where t.custom_qts_handle!='' and not i.disabled order by i.item_code""")
qts=rows('docker','exec','medusa-db-1','psql','-U','medusa','-At','-F','\t','-c',"""
select v.sku,p.title,p.metadata->>'erp_template',v.title,pr.amount,l.stocked_quantity,l.reserved_quantity,im.url
from product p join product_variant v on v.product_id=p.id
join product_variant_price_set ps on ps.variant_id=v.id join price pr on pr.price_set_id=ps.price_set_id
join product_variant_inventory_item vi on vi.variant_id=v.id join inventory_item inv on inv.id=vi.inventory_item_id and inv.sku=v.sku
join inventory_level l on l.inventory_item_id=inv.id join stock_location sl on sl.id=l.location_id
join product_variant_product_image pv on pv.variant_id=v.id join image im on pv.image_id=im.id and im.url=v.thumbnail
where sl.name='FINISHED GOODS STORES - NCH' and v.manage_inventory and not v.allow_backorder and p.status='published'
and pr.currency_code='lkr' and pr.deleted_at is null and l.deleted_at is null and v.deleted_at is null and pv.deleted_at is null""")
d={x[0]:x[1:] for x in qts}
assert len(erp)==len(qts)==len(d)==27 and len(set(x[1] for x in erp))==20
out=[]
for name,template,sku,size,rate,path,stock in erp:
    title,code,label,price,qty,res,image=d[sku]
    assert (name,template,size)==(title,code,label) and decimal.Decimal(rate)==decimal.Decimal(price),sku
    assert decimal.Decimal(stock)==decimal.Decimal(qty)==decimal.Decimal(res)==0,sku
    out.append([name,template,sku,size,decimal.Decimal(rate).quantize(decimal.Decimal('.01')),price,stock,qty,res,'https://erp.newsis.lk'+path,image])
with Path('initial-verification.csv').open('w',encoding='utf-8-sig',newline='') as f:
    w=csv.writer(f)
    w.writerow(['Product','ERPNext template','SKU','Size','ERP RETAIL LKR','QTS LKR','ERP physical','QTS stocked','QTS reserved','ERPNext image','QTS image'])
    w.writerows(out)
print('All 27 SKU mappings verified')
