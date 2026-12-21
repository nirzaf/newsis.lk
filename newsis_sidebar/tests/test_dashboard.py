from types import SimpleNamespace as Obj
from unittest.mock import patch
from newsis_sidebar.www import newsis as page
from newsis_sidebar import access


def test_areas():
    with patch.object(page,"get_url_to_list",lambda dt: "/desk/"+dt.lower().replace(" ","-")):
        for key, title, roles, documents in page.AREAS:
            areas = page.build_areas(set(roles.split("|")), True, [], lambda dt: True)
            assert key in {a["key"] for a in areas}
        areas = page.build_areas({"Sales User","Accounts Manager"},True,[],lambda dt: dt in {"Sales Order","Payment Entry"})
        assert [a["key"] for a in areas] == ["sales","accounts"]
        assert len(areas[0]["links"]) == 1
        assert page.build_areas({"System Manager"},True,[],lambda dt: False)[0]["key"] == "account"
        staff = page.build_areas({"Employee","Desk User"}, True, [], lambda dt: True, employee=True)
        assert [a["key"] for a in staff] == ["employee", "work"]
        assert all(link["url"].startswith("/hrms") for link in staff[0]["links"])
        assert page.build_areas({"Employee"}, False, [], lambda dt: True)[0]["key"] == "account"
        assert page.build_areas({"Employee Self Service"}, False, [], lambda dt: False, employee=True)[0]["key"] == "employee"
        mixed = page.build_areas({"Employee", "Accounts User"}, True, [], lambda dt: True, employee=True)
        assert "payroll" not in [a["key"] for a in mixed]
        hr = page.build_areas({"HR Manager"}, True, [], lambda dt: True)
        assert [a["key"] for a in hr] == ["hr", "leave", "attendance", "payroll"]
        approvals = page.build_areas({"Leave Approver"}, True, [], lambda dt: dt == "Leave Application")
        assert [a["key"] for a in approvals] == ["leave"]
        assert [a["key"] for a in page.build_areas({"Accounts User"},True,[],lambda dt: dt=="Sales Invoice")] == ["accounts"]
        menu = [Obj(role="Customer",enabled=True,title="Orders",route="/orders"),
                Obj(role="Customer",enabled=False,title="Issues",route="/issues"),
                Obj(role="Supplier",enabled=True,title="Purchase Orders",route="/purchase-orders")]
        for role in ("Customer","Supplier"):
            areas = page.build_areas({role,"Sales User"},False,menu,lambda dt: True)
            assert len(areas) == len(areas[0]["links"]) == 1
            assert areas[0]["key"] == role.lower()


def test_landing():
    fake = Obj(local=Obj(conf=Obj()), session=Obj(user="staff@example.invalid"))
    with patch.object(access,"frappe",fake):
        fake.local.request=Obj(host="portal.newsis.lk")
        for message in ["No App","Logged In"]:
            fake.local.response={"message":message}
            access.check_request()
            assert fake.local.response["home_page"] == "/newsis"
        req = Obj(method="GET",path="/api/method/frappe.www.login.login_via_key",query_string=b"key=mock")
        for path in ("/desk","/orders"):
            response = Obj(status_code=302,headers={"Location":path})
            access.after_request(req,response)
            assert response.headers["Location"] == ("/newsis" if path == "/desk" else path)
        fake.local.request=Obj(host="erp.newsis.lk")
        fake.session.user="Administrator"
        fake.local.response={"message":"Logged In","home_page":"/desk"}
        access.check_request()
        assert fake.local.response["home_page"] == "/desk"


if __name__=="__main__":
    test_areas()
    test_landing()
    print("Role, permissions, portal menus and landing checks passed")
