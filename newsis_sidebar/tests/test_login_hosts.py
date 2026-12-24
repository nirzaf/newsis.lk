from types import SimpleNamespace as Obj
from unittest.mock import patch
from newsis_sidebar import access


class Denied(Exception):
    pass


def reject(message, exception):
    raise exception(message)


def test_policy():
    fake = Obj(local=Obj(conf=Obj(), response={}), PermissionError=Denied, throw=reject, _=str)
    with patch.object(access,"frappe",fake):
        for host, admin, staff in (
            ("erp.newsis.lk",True,False),
            ("portal.newsis.lk",False,True),
            ("erpnext-frontend-1:8080",True,True),
        ):
            fake.local.request=Obj(host=host)
            for user, allowed in (("Administrator",admin),("staff@example.invalid",staff),("Guest",True)):
                fake.session=Obj(user=user)
                for check in (access.check_request, lambda: access.on_login(fake.session)):
                    try:
                        check()
                    except Denied:
                        assert not allowed, (host,user)
                    else:
                        assert allowed, (host,user)

    class Parent:
        def _reset_password(self,send_email,password_expired):
            assert not send_email
            return "https://erp.newsis.lk/update-password?key=sample"

    class User(access.HostAwareUser,Parent):
        def password_reset_mail(self,link):
            self.sent=link

    for user, host in (("Administrator","erp.newsis.lk"),("staff@example.invalid","portal.newsis.lk")):
        doc=User()
        doc.name=user
        link=doc._reset_password(send_email=True)
        assert doc.sent == link == "https://"+host+"/update-password?key=sample"


def test_named_administrator():
    named = "primary@example.invalid"
    other = "another@example.invalid"
    roles = {named: ["System Manager", "Desk User"], other: ["System Manager", "Desk User"]}
    enabled = {named: 1, other: 1}
    conf = Obj()
    fake = Obj(
        local=Obj(conf=conf, response={}),
        PermissionError=Denied,
        throw=reject,
        _=str,
        get_roles=roles.__getitem__,
        get_cached_value=lambda doctype, user, key: enabled[user],
    )

    class Parent:
        def _reset_password(self, send_email, password_expired):
            assert not send_email
            return "https://portal.newsis.lk/update-password?key=sample"

    class User(access.HostAwareUser, Parent):
        def password_reset_mail(self, link):
            self.sent = link

    with patch.object(access, "frappe", fake):
        assert access.login_host(named) == access.PORTAL
        conf.newsis_erp_admin_user = named
        for user, expected in (
            ("Administrator", access.ADMIN), (named, access.ADMIN), (other, access.PORTAL)
        ):
            fake.session = Obj(user=user)
            for host in (access.ADMIN, access.PORTAL):
                fake.local.request = Obj(host=host.upper() + ":443")
                for check in (access.check_request, lambda: access.on_login(fake.session)):
                    try:
                        check()
                    except Denied as error:
                        assert host != expected
                        assert f"https://{expected}/login" in str(error)
                    else:
                        assert host == expected
            doc = User()
            doc.name = user
            link = doc._reset_password(send_email=True)
            assert doc.sent == link == f"https://{expected}/update-password?key=sample"

        fake.local.request = Obj(host=access.ADMIN)
        fake.session = Obj(user=named)
        fake.local.response = {"message": "Logged In", "home_page": "/desk"}
        access.check_request()
        assert fake.local.response["home_page"] == "/desk"
        enabled[named] = 0
        assert access.login_host(named) == access.PORTAL
        enabled[named] = 1
        for current in (["Field Sales Manager"], ["System Manager"], ["Desk User"]):
            roles[named] = current
            assert access.login_host(named) == access.PORTAL
            try:
                access.check_request()
            except Denied:
                pass
            else:
                raise AssertionError("A resumed admin session survived loss of its role")
        roles[named] = ["System Manager", "Desk User"]
        conf.newsis_erp_admin_user = other
        assert access.login_host(named) == access.PORTAL
        assert access.login_host(other) == access.ADMIN
        conf.newsis_erp_admin_user = "*"
        assert access.login_host(named) == access.PORTAL
        assert access.login_host(other) == access.PORTAL
        assert access.login_host("Administrator") == access.ADMIN


if __name__ == "__main__":
    test_policy()
    test_named_administrator()
    print("Login, session and reset hostname tests passed")
