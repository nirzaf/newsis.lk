from types import SimpleNamespace as Obj
from unittest.mock import patch
from newsis_sidebar import access


class Denied(Exception):
    pass


def reject(message, exception):
    raise exception(message)


def test_policy():
    fake = Obj(local=Obj(conf=Obj(), response={}), PermissionError=Denied, throw=reject)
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


if __name__ == "__main__":
    test_policy()
    print("Login, session and reset hostname tests passed")
