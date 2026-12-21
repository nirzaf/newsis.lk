ARG ERP_VERSION=v16.64.0
FROM frappe/erpnext:${ERP_VERSION}
COPY --chown=frappe:frappe newsis_sidebar apps/newsis_sidebar/newsis_sidebar
COPY --chown=frappe:frappe pyproject.toml apps/newsis_sidebar/
RUN env/bin/python -c 'from pathlib import Path; import site; Path(site.getsitepackages()[0], "newsis_sidebar.pth").write_text(str(Path("apps/newsis_sidebar").resolve())+"\n")' \
 && ln -s "$PWD/apps/newsis_sidebar/newsis_sidebar/public" assets/newsis_sidebar \
 && env/bin/python -c 'import newsis_sidebar.hooks' \
 && test -s assets/newsis_sidebar/css/sidebar.css
