"""Keep the two public login hosts separate without changing ERPNext roles."""
from urllib.parse import urlsplit

import frappe


ADMIN = "erp.newsis.lk"
PORTAL = "portal.newsis.lk"


def login_host(user):
    return ADMIN if user == "Administrator" else PORTAL


def check_user(user):
    request = getattr(frappe.local, "request", None)
    if not request:
        return
    host = request.host.partition(":")[0].lower().rstrip(".")
    if host not in (ADMIN, PORTAL):
        # Private Docker service names are used by the catalog bridge and workers.
        return
    frappe.local.conf.host_name = "https://" + host
    if user and user != "Guest" and host != login_host(user):
        frappe.throw("Please sign in at https://" + login_host(user) + "/login", frappe.PermissionError)


def on_login(login_manager):
    # Frappe runs this after authentication and before issuing a session.
    check_user(login_manager.user)


def check_request():
    # Also cover resumed sessions, OAuth and API authentication.
    check_user(frappe.session.user)


class HostAwareUser:
    def _reset_password(self, send_email=False, password_expired=False):
        link = super()._reset_password(send_email=False, password_expired=password_expired)
        link = urlsplit(link)._replace(scheme="https", netloc=login_host(self.name)).geturl()
        if send_email:
            self.password_reset_mail(link)
        return link
