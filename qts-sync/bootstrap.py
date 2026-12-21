"""One-time bootstrap. Run inside the ERPNext backend, from sites/."""
import json, os, hashlib
from pathlib import Path
import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields
from frappe.utils.file_manager import save_file
from frappe.utils import today

warehouse='FINISHED GOODS STORES - NCH'
folder=Path('/tmp/qts-catalog')
def insert(dt,**kwargs):
    return frappe.get_doc({'doctype':dt,**kwargs}).insert()

def seed():
    products=json.loads((folder/'catalog.json').read_text())
    vs=[v for p in products for v in p['variants']]
    assert len(products)==20 and len({v['sku'] for v in vs})==len(vs)==27
    assert not frappe.db.count('Item') and not frappe.db.count('Item Price'), 'Bootstrap requires empty catalog'
    assert frappe.db.get_value('Price List','RETAIL',['currency','selling','enabled'])==('LKR',1,1)
    company=frappe.db.get_value('Warehouse',{'name':warehouse,'is_group':0,'disabled':0},'company')
    assert company
    for v in vs:
        assert hashlib.sha256((folder/v['file']).read_bytes()).hexdigest()==v['sha']
    fields=[]
    for k,label,typ in [('handle','Online Product Handle','Data'),('gender','Audience','Data'),('benefits','Benefits (one per line)','Small Text'),('ingredients','Ingredients (one per line)','Small Text'),('usage','How to Use','Small Text'),('marketing','Marketing Details','Long Text'),('daraz','Daraz URL','Small Text')]:
        fields.append(dict(fieldname='custom_qts_'+k,label=label,fieldtype=typ,insert_after=fields[-1]['fieldname'] if fields else 'description',no_copy=1))
    create_custom_fields({'Item':fields})
    frappe.clear_cache(doctype='Item')
    attr=frappe.get_doc('Item Attribute','Size')
    sizes={x.attribute_value for x in attr.item_attribute_values}
    for v in vs:
        if v['label'] not in sizes:
            attr.append('item_attribute_values',dict(attribute_value=v['label'],abbr=v['label'].upper()))
            sizes.add(v['label'])
    attr.save()
    insert('Item Group',item_group_name='Newsis',parent_item_group='All Item Groups',is_group=1)
    for group in sorted({p['category'] for p in products}):
        insert('Item Group',item_group_name=group.title(),parent_item_group='Newsis',is_group=0)
    for p in products:
        handle=p['id']
        code='NEWSIS-'+handle.upper()
        common=dict(stock_uom='Nos',item_group=p['category'].title(),is_stock_item=1,is_sales_item=1,
                    is_purchase_item=0,description=p['description'],variant_based_on='Item Attribute',
                    item_defaults=[dict(company=company,default_warehouse=warehouse)])
        template=insert('Item',**common,item_code=code,item_name=p['name'],has_variants=1,
            attributes=[dict(attribute='Size')],custom_qts_handle=handle,custom_qts_gender=p['gender'],
            custom_qts_benefits='\n'.join(p['benefits']),custom_qts_ingredients='\n'.join(p['ingredients']),
            custom_qts_usage=p['howToUse'],custom_qts_marketing=p['marketingDetails'],custom_qts_daraz=p['darazLink'])
        for i,v in enumerate(p['variants']):
            sku=v['sku']
            variant=insert('Item',**common,item_code=sku,item_name=p['name']+' - '+v['label'],variant_of=code,
                attributes=[dict(attribute='Size',attribute_value=v['label'])],custom_qts_daraz=v['link'])
            image=save_file(v['file'],(folder/v['file']).read_bytes(),'Item',sku,is_private=0,df='image')
            variant.db_set('image',image.file_url)
            if i==0:template.db_set('image',image.file_url)
            insert('Item Price',item_code=sku,price_list='RETAIL',price_list_rate=v['price'],uom='Nos',valid_from=today())
            assert variant.name==sku
    assert frappe.db.count('Item',{'has_variants':1})==20
    assert frappe.db.count('Item Price',{'price_list':'RETAIL'})==27
    assert frappe.db.count('Item',{'variant_of':['is','set']})==27
    print('20 templates, 27 variants, 27 RETAIL prices, 27 images validated')
if __name__=='__main__':
    frappe.init(site='srv2293778.hstgr.cloud')
    frappe.connect()
    try:
        seed()
        if os.getenv('APPLY')=='yes':
            frappe.db.commit()
            print('Committed')
        else:
            frappe.db.rollback()
            print('Dry run rolled back')
    except Exception:
        frappe.db.rollback()
        raise
    finally:
        frappe.destroy()
