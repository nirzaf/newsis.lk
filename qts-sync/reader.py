import frappe,json,sys
from frappe.permissions import add_permission
from frappe.core.doctype.user.user import generate_keys
frappe.init(site='srv2293778.hstgr.cloud')
frappe.connect()
role='QTS Catalog Reader'
email='qts-sync@newsis.lk'
try:
    assert not frappe.db.exists('User',email)
    if not frappe.db.exists('Role',role):
        frappe.get_doc(dict(doctype='Role',role_name=role,desk_access=1)).insert()
    for dt in ['Item','Item Price','Bin','Warehouse','Item Group','Price List']:
        add_permission(dt,role,ptype='read')
        frappe.clear_cache(doctype=dt)
    frappe.get_doc(dict(doctype='User',email=email,first_name='QTS Catalog Sync',
        user_type='System User',send_welcome_email=0,roles=[dict(role=role)])).insert()
    keys=generate_keys(email)
    frappe.set_user(email)
    for dt in ['Item','Item Price','Bin','Warehouse','Item Group','Price List']:
        assert frappe.has_permission(dt,'read'), dt
        assert not any(frappe.has_permission(dt,p) for p in ['write','create','delete']),dt
    frappe.db.commit()
    print(json.dumps(keys))
except Exception:
    frappe.db.rollback()
    raise
finally:
    frappe.destroy()
