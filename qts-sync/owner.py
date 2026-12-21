"""Install the ownership guard in the existing QTS virtual host. Run on the VPS."""
from pathlib import Path
import subprocess
p=Path('/opt/medusa/nginx.conf')
old=p.read_text()
backup=Path('backups/nginx-before-ownership.conf')
if '$erp_owns' not in old:
    assert '  server_name api.newsis.lk admin.newsis.lk;' in old
    if not backup.exists():backup.write_text(old)
    guard=Path('owner.conf').read_text()
    config=guard+'\n'+old.replace('  location / {','''  location / {
    if ($erp_owns) { return 403 "Edit products, RETAIL prices and stock in ERPNext."; }''')
    def reload():
        for arg in [['-t'],['-s','reload']]:
            subprocess.run(['docker','exec','medusa-proxy-1','nginx',*arg],check=True)
    try:
        p.write_text(config)
        reload()
    except Exception:
        p.write_text(old)
        reload()
        raise
