# Operator build context contains git archive of frappe/insights
# 92b117a039cf0fbb075f3c39661140f4d83474dc under insights/.
FROM newsis/erpnext:ci-ac35a1386f39f715959482cf7d68b4ca8313db50
COPY --chown=frappe:frappe insights apps/insights
RUN uv pip install --python env/bin/python -e apps/insights && uv pip check --python env/bin/python
RUN cd apps/insights && yarn install --frozen-lockfile && NODE_OPTIONS=--max-old-space-size=3072 yarn build
RUN for part in frontend js maps; do ln -s "$PWD/apps/insights/insights/public/$part" "assets/insights/$part" || exit 1; done && test -s assets/insights/frontend/index.html
