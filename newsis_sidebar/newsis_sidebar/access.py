"""Keep the two public login hosts separate without changing ERPNext roles."""
from urllib.parse import urlsplit

import frappe


ADMIN = "erp.newsis.lk"
PORTAL = "portal.newsis.lk"


def login_host(user):
    if user == "Administrator":
        return ADMIN

    # The site may designate one existing Desk manager. This setting only
    # selects a login host. It never assigns a role or substitutes a user.
    conf = getattr(frappe.local, "conf", None)
    designated = getattr(conf, "newsis_erp_admin_user", None)
    if user and user != "Guest" and user == designated:
        if {"System Manager", "Desk User"}.issubset(frappe.get_roles(user)):
            if frappe.get_cached_value("User", user, "enabled"):
                return ADMIN
    return PORTAL


def check_user(user):
    request = getattr(frappe.local, "request", None)
    if not request:
        return
    host = request.host.partition(":")[0].lower().rstrip(".")
    if host not in (ADMIN, PORTAL):
        # Private Docker service names are used by the catalog bridge and workers.
        return
    frappe.local.conf.host_name = "https://" + host
    if user and user != "Guest":
        expected = login_host(user)
        if host != expected:
            message = frappe._("Please sign in at {0}").format(f"https://{expected}/login")
            frappe.throw(message, frappe.PermissionError)


def on_login(login_manager):
    # Frappe runs this after authentication and before issuing a session.
    check_user(login_manager.user)


def check_request():
    # Also cover resumed sessions, OAuth and API authentication.
    check_user(frappe.session.user)
    if (is_portal() and frappe.session.user != "Guest"
            and frappe.local.response.get("message") in ("Logged In", "No App")):
        frappe.local.response["home_page"] = "/newsis"


def is_portal():
    request = getattr(frappe.local, "request", None)
    return bool(request and request.host.partition(":")[0].lower().rstrip(".") == PORTAL)


def after_request(request, response):
    if not is_portal():
        return
    if request.path.rstrip("/") == "/newsis":
        response.headers["Cache-Control"] = "private, no-store"
        return
    if request.method != "GET" or frappe.session.user in (None, "", "Guest", "Administrator"):
        return
    home = request.path in ("/", "/login") and not request.query_string
    # Email-link authentication uses a redirect instead of the password login JSON.
    email_login = (
        request.path == "/api/method/frappe.www.login.login_via_key"
        and response.status_code in (301, 302, 303)
        and urlsplit(response.headers.get("Location", "")).path in ("", "/", "/desk", "/apps", "/me", "/portal")
    )
    if (home and response.status_code in (200, 301, 302)) or email_login:
        response.status_code = 302
        response.headers["Location"] = "/newsis"
        response.headers["Cache-Control"] = "private, no-store"


class HostAwareUser:
    def _reset_password(self, send_email=False, password_expired=False):
        link = super()._reset_password(send_email=False, password_expired=password_expired)
        link = urlsplit(link)._replace(scheme="https", netloc=login_host(self.name)).geturl()
        if send_email:
            self.password_reset_mail(link)
        return link
