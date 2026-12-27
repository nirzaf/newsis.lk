;(() => {
    const desk = frappe.pages["website-retail"];
    const names = {
        product: __("Product"), district: __("District"), city: __("City"), email: __("Email"), phone: __("Phone"), orders: __("Orders"), customers: __("Customers"), delivery: __("Delivery"),
        invoices: __("Invoices"), returns: __("Returns"), refunds: __("Refunds"),
        finance: __("Finance"), reports: __("Reports"), active: __("Active"),
        order_id: __("Medusa order ID"), display_id: __("Order #"), sales_order: __("Sales Order"),
        status: __("Status"), erp_status: __("ERP status"), customer: __("Customer ID"),
        customer_name: __("Customer"), identities: __("Medusa customer IDs"),
        date: __("Created"), event_date: __("Event date"), items: __("Items and warehouse"),
        fulfillment_status: __("Fulfillment"), payment_status: __("Payment"),
        total: __("Submitted order value"), invoice_total: __("Invoice total"),
        outstanding: __("Outstanding"), document: __("Document"), return_id: __("Return ID"),
        requested: __("Requested"), received: __("Received"), receipts: __("Return notes"),
        refund_id: __("Refund ID"), refund_amount: __("Refund amount"),
        method: __("Payment method"), settlement: __("Settlement status"),
        collected: __("Collected"), fee: __("Fees"), settled: __("Settled"),
        refund_pending: __("Refund pending"), courier_due: __("Courier due"), gateway_due: __("Gateway due"), pending: __("Uncollected"), refunded: __("Refunded")
    };
    const amounts = ["collected", "fee", "settled", "refund_pending", "courier_due", "gateway_due", "pending", "refunded"];
    const money = new Set(["total", "invoice_total", "outstanding", "refund_amount", ...amounts]);
    const number = new Intl.NumberFormat("en-LK", {minimumFractionDigits: 2, maximumFractionDigits: 2});
    const reference = ["display_id", "sales_order", "order_id"];
    const columns = {
        orders: [...reference, "date", "customer_name", "status", "erp_status", "fulfillment_status",
            "payment_status", "total", "method", "settlement", "city", "district", "items", "customer", "phone", "email"],
        customers: ["customer_name", "customer", "phone", "email", "status", "date", "identities"],
        delivery: ["document", "status", "event_date", "fulfillment_status", "city", "district", ...reference, "customer_name"],
        invoices: ["document", "status", "event_date", "invoice_total", "outstanding", ...reference, "customer_name"],
        returns: ["return_id", "status", "requested", "received", "receipts", "event_date", ...reference, "customer_name"],
        refunds: ["status", "event_date", "refund_amount", "refund_id", ...reference, "customer_name"],
        finance: [...reference, "method", "settlement", "payment_status", "total", ...amounts],
        reports: ["status", "fulfillment_status", "payment_status", "method", "settlement", "orders", "total", ...amounts]
    };
    const style = `
        .newsis-retail {padding:16px 0 32px;color:var(--text-color);min-width:0}
        .newsis-retail .nr-bar {display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:16px}
        .newsis-retail .nr-filters,.newsis-retail .nr-metrics {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(155px,100%),1fr));gap:10px;margin-bottom:16px;align-items:end}
        .newsis-retail label {display:block;margin:0;font-size:12px;color:var(--text-muted)}
        .newsis-retail .form-control {margin-top:5px;min-width:0;width:100%}
        .newsis-retail .nr-card {border:1px solid var(--border-color);border-radius:10px;padding:12px;background:var(--card-bg);align-self:stretch}
        .newsis-retail .nr-card strong {display:block;font-size:18px;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
        .newsis-retail .nr-scroll {overflow:auto;max-height:60vh;border:1px solid var(--border-color);border-radius:10px;margin:12px 0}
        .newsis-retail table {width:100%;border-collapse:separate;border-spacing:0;font-size:13px}
        .newsis-retail th,.newsis-retail td {padding:10px 12px;white-space:nowrap;border-bottom:1px solid var(--border-color)}
        .newsis-retail th {position:sticky;top:0;background:var(--subtle-fg,#eee);font-weight:500}
        .newsis-retail .nr-long {white-space:normal;min-width:220px;max-width:360px;overflow-wrap:anywhere}
        .newsis-retail .nr-number {text-align:right;font-variant-numeric:tabular-nums}
        .newsis-retail tbody tr:hover {background:var(--fg-hover-color)}
        .newsis-retail .nr-bar span {margin-right:auto}
    `;

    function add(parent, tag, text, cls) {
        const el = document.createElement(tag);
        if (text != null) el.textContent = text;
        if (cls) el.className = cls;
        parent.appendChild(el);
        return el;
    }
    function button(parent, title, action, primary = false) {
        const el = add(parent, "button", title, "btn btn-sm " + (primary ? "btn-primary" : "btn-default"));
        el.type = "button";
        el.onclick = action;
        return el;
    }
    function format(key, value) {
        if (value == null || value === "") return "—";
        return money.has(key) ? "LKR " + number.format(value) : value;
    }

    desk.on_page_load = function (wrapper) {
        const page = frappe.ui.make_app_page({parent: wrapper, title: __("Website Retail"), single_column: true});
        const root = add(page.main[0], "section", null, "newsis-retail");
        add(root, "style", style);
        const tabs = add(root, "nav", null, "nr-bar");
        const form = add(root, "form", null, "nr-filters");
        const output = add(root, "div");
        output.setAttribute("aria-live", "polite");
        let view = "orders", offset = 0, filters = {}, request = 0;

        function change(next) {
            filters = {start: filters.start || "", end: filters.end || ""};
            view = next;
            offset = 0;
            refresh();
        }

        function controls(data) {
            tabs.replaceChildren();
            for (const key of Object.keys(columns)) {
                if (!data.views.includes(key)) continue;
                const tab = button(tabs, names[key], () => change(key), key === view);
                tab.setAttribute("aria-pressed", String(key === view));
            }
            if (["admin", "accounts"].includes(data.level) && window.newsis_retail_performance) {
                button(tabs, __("Performance"), () => window.newsis_retail_performance(wrapper));
            }
            if (data.level === "admin" && window.newsis_retail_settings) {
                button(tabs, __("Settings"), () => window.newsis_retail_settings(wrapper));
            }
            form.replaceChildren();
            function field(key, title, type, values) {
                const label = add(form, "label", title);
                const el = add(label, values ? "select" : "input", null, "form-control");
                el.name = key;
                if (values) {
                    add(el, "option", __("All")).value = "";
                    for (const value of new Set([...values, filters[key]])) {
                        if (value) add(el, "option", value).value = value;
                    }
                } else {
                    el.type = type;
                    if (type === "search") el.maxLength = 140;
                }
                el.value = filters[key] || "";
            }
            field("search", __("Customer or reference"), "search");
            field("start", __("From"), "date");
            field("end", __("Through"), "date");
            for (const key of ["product", "district", "city", "status", "fulfillment_status", "payment_status", "method", "settlement"]) {
                if (data.options[key]?.length || filters[key]) field(key, names[key], null, data.options[key] || []);
            }
            const actions = add(form, "div");
            add(actions, "button", __("Apply"), "btn btn-primary btn-sm").type = "submit";
            button(actions, __("Reset"), () => { filters = {}; change(view); });
        }

        function render(data) {
            controls(data);
            output.replaceChildren();
            add(output, "p", view === "customers" ? __("Dates refer to customer creation or identity sync.") :
                __("Dates refer to the first order sync or ERP creation. Totals count each matching order once."), "text-muted");
            const metrics = add(output, "div", null, "nr-metrics");
            for (const [key, value] of Object.entries(data.metrics)) {
                const card = add(metrics, "div", null, "nr-card");
                add(card, "span", names[key], "text-muted");
                add(card, "strong", format(key, value));
            }
            if (!data.rows.length) {
                add(output, "p", __("No matching records. Try changing the filters."), "text-muted");
                return;
            }
            const scroll = add(output, "div", null, "nr-scroll");
            scroll.tabIndex = 0;
            const table = add(scroll, "table");
            table.setAttribute("aria-label", names[view]);
            const head = add(add(table, "thead"), "tr");
            const reconcile = ["admin", "accounts"].includes(data.level) &&
                ["orders", "finance", "refunds"].includes(view) && window.newsis_retail_finance;
            if (reconcile) add(head, "th", __("Action"));
            const keys = columns[view].filter(k => data.rows.some(row => Object.hasOwn(row, k)));
            for (const key of keys) add(head, "th", names[key], money.has(key) ? "nr-number" : "");
            const body = add(table, "tbody");
            for (const row of data.rows) {
                const tr = add(body, "tr");
                if (reconcile) {
                    const cell = add(tr, "td");
                    if (row.order_id && row.can_reconcile) button(cell, __("Reconcile"), () =>
                        window.newsis_retail_finance(wrapper, row.order_id, refresh));
                }
                for (const key of keys) {
                    const dt = {sales_order: "Sales Order", customer: "Customer", document:
                        view === "delivery" ? "Delivery Note" : "Sales Invoice"}[key];
                    if (dt && row[key] && ["admin", "accounts"].includes(data.level)) {
                        const link = add(add(tr, "td"), "a", row[key]);
                        link.href = frappe.utils.get_form_link(dt, row[key]);
                        continue;
                    }
                    add(tr, "td", format(key, row[key]), money.has(key) ? "nr-number" :
                        ["items", "identities", "receipts"].includes(key) ? "nr-long" : "");
                }
            }
            const bar = add(output, "div", null, "nr-bar");
            add(bar, "span", __("{0}–{1} of {2}", [offset + 1, offset + data.rows.length, data.count]));
            button(bar, __("Previous"), () => { offset -= data.page_size; refresh(); }).disabled = !offset;
            button(bar, __("Next"), () => { offset += data.page_size; refresh(); }).disabled = offset + data.rows.length >= data.count;
        }

        async function refresh() {
            const id = ++request;
            output.replaceChildren();
            add(output, "p", __("Loading website records…"), "text-muted");
            try {
                const response = await frappe.call({
                    method: "newsis_sidebar.retail_dashboard.get_dashboard", type: "GET",
                    args: {view, offset, ...filters}
                });
                if (id !== request) return;
                if (!response.message) throw new Error();
                if (offset && offset >= response.message.count) {
                    offset = 0;
                    return refresh();
                }
                render(response.message);
            } catch {
                if (id !== request) return;
                controls({views: [], options: {}});
                output.replaceChildren();
                add(output, "p", __("Unable to load Website Retail. Check access and the date range."));
                button(output, __("Retry"), refresh);
                button(output, __("Back to orders"), () => { filters = {}; change("orders"); });
            }
        }
        form.onsubmit = event => {
            event.preventDefault();
            filters = Object.fromEntries(new FormData(form));
            offset = 0;
            refresh();
        };
        page.set_primary_action(__("Refresh"), refresh, "refresh");
        wrapper.newsisRetailRefresh = refresh;
    };
    desk.on_page_show = wrapper => wrapper.newsisRetailRefresh();
})();
