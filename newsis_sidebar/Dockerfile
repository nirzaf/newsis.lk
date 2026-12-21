ARG ERP_VERSION=v16.64.0
FROM frappe/erpnext:${ERP_VERSION}
ARG HRMS_VERSION=v16.61.0
ARG HRMS_COMMIT=89e50d1d9ab6c6e9cc843f38d47b910baf6e88ba
RUN git clone -q --depth 1 --branch "$HRMS_VERSION" https://github.com/frappe/hrms.git apps/hrms \
 && test "$(git -C apps/hrms rev-parse HEAD)" = "$HRMS_COMMIT" \
 && uv pip install --python env/bin/python -e apps/hrms \
 && printf 'frappe\nerpnext\nhrms\n' > sites/apps.txt \
 && ln -s "$PWD/assets" sites/assets \
 && yarn --cwd apps/hrms install --frozen-lockfile --network-timeout 180000
RUN NODE_OPTIONS=--max-old-space-size=4096 bench build --apps hrms --production --force \
 && test -s apps/hrms/hrms/www/hrms.html \
 && test -s apps/hrms/hrms/www/roster.html
COPY --chown=frappe:frappe newsis_sidebar apps/newsis_sidebar/newsis_sidebar
COPY --chown=frappe:frappe pyproject.toml apps/newsis_sidebar/
RUN env/bin/python -c 'from pathlib import Path; import site; Path(site.getsitepackages()[0], "newsis_sidebar.pth").write_text(str(Path("apps/newsis_sidebar").resolve())+"\n")' \
 && ln -s "$PWD/apps/newsis_sidebar/newsis_sidebar/public" assets/newsis_sidebar \
 && env/bin/python -c 'import newsis_sidebar.hooks' \
 && test -s assets/newsis_sidebar/css/sidebar.css
