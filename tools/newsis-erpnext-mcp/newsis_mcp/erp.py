"""Narrow transport for the ERPNext backend sharing the container network namespace."""

import json
from http.client import HTTPConnection
from urllib.parse import urlencode


class Denied(Exception):
    """Only constant messages from this module and the policy may cross the wire."""


def require(ok, message="permission_denied"):
    if not ok:
        raise Denied(message)


class ERP:
    def __init__(
        self, identity, *, port=8000, site="srv2293778.hstgr.cloud", host="portal.newsis.lk"
    ):
        self.actor = identity["actor"]
        self.approver = identity["approver"]
        require(self.actor != self.approver and self.actor not in {"Administrator", "Guest"})
        self._port = port
        self._headers = {
            "Host": host,
            "X-Frappe-Site-Name": site,
            "Authorization": "token " + identity["api_key"] + ":" + identity["api_secret"],
            "Accept": "application/json",
            "Content-Type": "application/json",
        }

    def _call(self, method, *, doc=None, **params):
        path = "/api/method/frappe." + method
        conn = HTTPConnection("127.0.0.1", self._port, timeout=8)
        try:
            if doc is None:
                query = urlencode(
                    {
                        k: json.dumps(v) if isinstance(v, (list, dict)) else v
                        for k, v in params.items()
                    }
                )
                conn.request("GET", path + ("?" + query if query else ""), headers=self._headers)
            else:
                conn.request("POST", path, json.dumps({"doc": doc}).encode(), self._headers)
            response = conn.getresponse()
            require(response.status not in (401, 403), "erp_access_denied")
            require(response.status == 200, "erp_rejected_request")
            body = response.read(1_048_577)
            require(len(body) <= 1_048_576, "response_too_large")
            return json.loads(body)["message"]
        finally:
            conn.close()

    def roles(self, *, reviewer=False):
        if not reviewer:
            require(self._call("auth.get_logged_user") == self.actor, "unexpected_identity")
        user = self.get("User", self.approver if reviewer else self.actor)
        require(user.get("enabled") == 1 and user.get("user_type") == "System User")
        if not reviewer:
            require(user.get("restrict_ip") == "127.0.0.1", "service_account_policy_changed")
        return {entry["role"] for entry in user["roles"]}

    def get(self, doctype, name):
        doc = self._call("client.get", doctype=doctype, name=name)
        require(doc["name"] == name and doc["doctype"] == doctype, "unexpected_document")
        return doc

    def rows(self, doctype, fields, filters, limit=20, offset=0):
        cols = fields.split()
        result = self._call(
            "client.get_list",
            doctype=doctype,
            fields=cols,
            filters=filters,
            order_by="name asc",
            limit_page_length=limit,
            limit_start=offset,
        )
        require(isinstance(result, list) and len(result) <= limit, "unexpected_result")
        return [{k: row.get(k) for k in cols} for row in result]

    def insert(self, doc):
        require(doc["doctype"] in {"ToDo", "Stock Reconciliation"} and doc.get("docstatus", 0) == 0)
        return self._call("client.insert", doc=doc)

    def save_price(self, doc):
        require(doc["doctype"] == "Item Price" and doc["docstatus"] == 0)
        return self._call("client.save", doc=doc)
