import frappe
from pathlib import Path
from frappe.integrations.doctype.webhook.webhook import enqueue_webhook
frappe.init(site='srv2293778.hstgr.cloud')
frappe.connect()
try:
    key=Path('/tmp/qts-hook-key').read_text().strip()
    assert len(key)==64
    events={dt:['on_update','on_trash'] for dt in ['Item','Item Price','Item Group','Price List','Warehouse']}
    events['Bin']=['on_change']
    for dt in ['Stock Entry','Stock Reconciliation','Sales Order','Delivery Note','Sales Invoice','Purchase Receipt','Purchase Invoice','Stock Reservation Entry']:
        events[dt]=['on_submit','on_cancel']
    for dt,kinds in events.items():
        for event in kinds:
            name='QTS Sync - '+dt+' - '+event
            if frappe.db.exists('Webhook',name):continue
            doc=frappe.get_doc(dict(doctype='Webhook',webhook_doctype=dt,webhook_docevent=event,
                request_method='POST',request_url='http://qts-sync:3100/events',request_structure='JSON',
                webhook_json='{"type":"{{ doc.doctype }}","updated":"{{ doc.modified }}"}',
                enable_security=1,webhook_secret=key,enabled=1,timeout=5))
            doc.insert(set_name=name)
    frappe.db.commit()
    print('Installed',frappe.db.count('Webhook',{'name':['like','QTS Sync%']}))
    item=frappe.get_doc('Item','NEWSIS-BAYRUM')
    enqueue_webhook(item,frappe.get_doc('Webhook','QTS Sync - Item - on_update'))
    frappe.db.commit()
except Exception:
    frappe.db.rollback()
    raise
finally:
    frappe.destroy()
