FROM newsis/erpnext:v16.64.0-hrms3-tiles1
COPY --chown=frappe:frappe newsis_field_sales /home/frappe/frappe-bench/apps/newsis_field_sales
RUN echo /home/frappe/frappe-bench/apps/newsis_field_sales > /home/frappe/frappe-bench/env/lib/python3.14/site-packages/newsis_field_sales.pth && env/bin/python -c 'import newsis_field_sales'
