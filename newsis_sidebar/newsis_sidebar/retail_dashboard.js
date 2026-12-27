;(() => {
    const desk = frappe.pages["website-retail"];
    const names = {
        product: __("Product"), district: __("District"), city: __("City"), email: __("Email"), phone: __("Phone"), orders: __("Orders"), customers: __("Customers"), delivery: __("Deliveries"),
        invoices: __("Invoices"), returns: __("Returns"), refunds: __("Refunds"),
        finance: __("Payments"), reports: __("Reports"), active: __("Active"),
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
    const icons = {
        orders: "shopping-cart", customers: "users", delivery: "truck", invoices: "file-text",
        returns: "rotate-ccw", refunds: "undo-2", finance: "wallet", reports: "chart-column",
        total: "receipt", collected: "circle-check", pending: "clock", active: "circle-check",
        settled: "wallet", refund_pending: "clock", refunded: "undo-2"
    };
    // The remaining permitted fields stay available in the row disclosure.
    const overview = {
        orders: ["display_id", "customer_name", "fulfillment_status", "payment_status", "total"],
        customers: ["customer_name", "phone", "email", "status", "date"],
        delivery: ["document", "display_id", "customer_name", "fulfillment_status", "status"],
        invoices: ["document", "display_id", "customer_name", "status", "invoice_total", "outstanding"],
        returns: ["return_id", "display_id", "customer_name", "status", "requested", "received"],
        refunds: ["refund_id", "display_id", "customer_name", "status", "refund_amount"],
        finance: ["display_id", "method", "payment_status", "settlement", "total", "pending"],
        reports: ["status", "fulfillment_status", "payment_status", "orders", "total", "collected"]
    };
    const filterKeys = ["product", "district", "city", "status", "fulfillment_status", "payment_status", "method", "settlement"];
    const statuses = ["status", "fulfillment_status", "payment_status", "settlement"];

    function add(parent, tag, text, cls) {
        const el = document.createElement(tag);
        if (text != null) el.textContent = text;
        if (cls) el.className = cls;
        parent.appendChild(el);
        return el;
    }

    function icon(parent, key) {
        // Only static icon names go into the Desk sprite.
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        const use = document.createElementNS(svg.namespaceURI, "use");
        svg.setAttribute("aria-hidden", "true");
        svg.setAttribute("class", "nr-icon");
        use.setAttribute("href", "#icon-" + key);
        svg.append(use);
        parent.prepend(svg);
    }

    function button(parent, title, action, symbol, cls = "nr-btn") {
        const el = add(parent, "button", title, cls);
        el.type = "button";
        el.onclick = action;
        if (symbol) icon(el, symbol);
        return el;
    }

    function stateText(value) {
        const label = String(value).replaceAll("_", " ");
        return label.charAt(0).toUpperCase() + label.slice(1);
    }

    function tone(value) {
        const label = stateText(value).toLowerCase();
        if (["active", "paid", "captured", "completed", "delivered", "fulfilled", "collected", "settled", "posted"].includes(label)) return "green";
        if (["cancelled", "canceled", "disabled", "failed", "overdue", "rejected", "review qts"].includes(label)) return "red";
        if (["pending", "not fulfilled", "unpaid", "not paid", "partially paid", "refund pending", "awaiting"].includes(label)) return "amber";
        if (["authorized", "shipped", "partially fulfilled", "partially shipped", "submitted", "in transit"].includes(label)) return "blue";
        return "neutral";
    }

    function format(key, value) {
        if (value == null || value === "") return "—";
        if (money.has(key)) return "LKR " + number.format(value);
        if (key === "display_id") return "#" + value;
        if (statuses.includes(key)) return stateText(value);
        if (["date", "event_date"].includes(key)) return frappe.datetime.str_to_user(value);
        return value;
    }

    function valueNode(parent, key, row, view, privileged) {
        const value = row[key];
        const dt = {sales_order: "Sales Order", customer: "Customer", document:
            view === "delivery" ? "Delivery Note" : "Sales Invoice"}[key];
        if (dt && value && privileged) {
            const link = add(parent, "a", value);
            link.href = frappe.utils.get_form_link(dt, value);
        } else if (statuses.includes(key) && value) {
            add(parent, "span", format(key, value), "nr-status nr-" + tone(value));
        } else {
            add(parent, "span", format(key, value), money.has(key) ? "nr-amount" : "");
        }
    }

    function summary(parent, metrics, view) {
        const keys = Object.keys(metrics);
        const first = [view, "orders", "total", "collected", "pending"];
        if (view === "refunds") first.splice(1, 0, "refunded", "refund_pending");
        if (view === "finance") first.splice(1, 0, "collected", "settled", "pending");
        const featured = [...new Set(first.filter(k => keys.includes(k)))].slice(0, 4);
        if (view === "customers" && keys.includes("active")) featured.push("active");
        const more = keys.filter(k => !featured.includes(k));
        const strip = add(parent, "div", null, "nr-summary");
        const lead = add(strip, "div", null, "nr-metrics");
        for (const key of featured) {
            const card = add(lead, "div", null, "nr-metric");
            const label = add(card, "span", names[key], "nr-caption");
            icon(label, icons[key] || "receipt");
            const value = add(card, "strong");
            if (money.has(key)) add(value, "small", "LKR ");
            value.append(money.has(key) ? number.format(metrics[key]) : String(metrics[key]));
        }
        if (!more.length) return;
        const toggle = button(strip, __("All totals"), () => {
            breakdown.hidden = !breakdown.hidden;
            toggle.setAttribute("aria-expanded", String(!breakdown.hidden));
        }, "chevron-down", "nr-btn nr-totals");
        toggle.setAttribute("aria-expanded", "false");
        toggle.setAttribute("aria-controls", "nr-breakdown");
        const breakdown = add(parent, "dl", null, "nr-fields nr-breakdown");
        breakdown.id = "nr-breakdown";
        breakdown.hidden = true;
        for (const key of more) {
            const item = add(breakdown, "div");
            add(item, "dt", names[key]);
            add(item, "dd", format(key, metrics[key]), "nr-amount");
        }
    }

    function records(parent, data, view, wrapper, refresh) {
        const privileged = ["admin", "accounts"].includes(data.level);
        const reconcile = privileged && ["orders", "finance", "refunds"].includes(view) &&
            window.newsis_retail_finance && data.rows.some(r => r.order_id && r.can_reconcile);
        const fields = columns[view].filter(key => data.rows.some(row => Object.hasOwn(row, key)));
        const main = overview[view].filter(key => fields.includes(key));
        // Leave out the secondary lines already shown below the main values.
        const extras = fields.filter(key => !main.includes(key) &&
            key !== "event_date" && key !== "date" &&
            !(key === "city" && main.includes("customer_name")) &&
            !(key === "sales_order" && privileged && main.includes("display_id")));
        const table = add(parent, "table", null, "nr-table");
        table.setAttribute("aria-label", names[view]);
        const head = add(add(table, "thead"), "tr");
        const heading = key => key === "display_id" ? __("Order") :
            key === "total" ? __("Order value") : names[key];
        if (extras.length) add(head, "th", __("Details"), "nr-toggle-col");
        for (const key of main) {
            const cell = add(head, "th", heading(key), money.has(key) ? "nr-number" : "");
            cell.scope = "col";
        }
        if (reconcile) add(head, "th", __("Action"), "nr-action");
        const body = add(table, "tbody");
        data.rows.forEach((row, index) => {
            const tr = add(body, "tr", null, "nr-row");
            if (extras.length) {
                const details = add(body, "tr", null, "nr-extra");
                details.id = "nr-details-" + index;
                details.hidden = true;
                const cell = add(details, "td");
                cell.colSpan = head.childElementCount;
                const ref = row.document || row.return_id || row.refund_id || row.sales_order ||
                    row.customer_name || String(index + 1);
                const open = button(add(tr, "td", null, "nr-toggle-col"), null, () => {
                    details.hidden = !details.hidden;
                    open.setAttribute("aria-expanded", String(!details.hidden));
                    tr.classList.toggle("nr-open", !details.hidden);
                    if (details.hidden || cell.childElementCount) return;
                    const grid = add(cell, "dl", null, "nr-fields");
                    for (const key of extras) {
                        const item = add(grid, "div");
                        add(item, "dt", names[key]);
                        valueNode(add(item, "dd"), key, row, view, privileged);
                    }
                }, "chevron-right", "nr-btn nr-toggle");
                open.setAttribute("aria-label", __("Details for {0}", [ref]));
                open.setAttribute("aria-controls", details.id);
                open.setAttribute("aria-expanded", "false");
                tr.onclick = event => {
                    if (!event.target.closest("a,button") && !window.getSelection()?.toString()) open.click();
                };
            }
            main.forEach((key, i) => {
                const cell = add(tr, "td", null, (money.has(key) ? "nr-number " : "") + (!i ? "nr-lead" : ""));
                cell.dataset.label = heading(key);
                const content = add(cell, "div");
                if (key === "display_id" && !row[key]) {
                    valueNode(content, "sales_order", row, view, privileged);
                } else {
                    valueNode(content, key, row, view, privileged);
                }
                if (i === 0 && (row.event_date || (row.date && !main.includes("date")))) {
                    add(content, "small", format("date", row.event_date || row.date), "nr-date");
                }
                if (key === "customer_name" && row.city) add(content, "small", row.city);
                if (key === "display_id" && row[key] && row.sales_order && privileged) {
                    valueNode(add(content, "small"), "sales_order", row, view, privileged);
                }
            });
            if (reconcile) {
                const cell = add(tr, "td", null, "nr-action");
                if (row.order_id && row.can_reconcile) {
                    button(cell, __("Reconcile"), () =>
                        window.newsis_retail_finance(wrapper, row.order_id, refresh), null, "nr-btn nr-reconcile");
                }
            }
        });
    }
    desk.on_page_load = function (wrapper) {
        const page = frappe.ui.make_app_page({parent: wrapper, title: __("Website Retail"), single_column: true});
        const root = add(page.main[0], "section", null, "newsis-retail");
        const nav = add(root, "div", null, "nr-nav");
        const viewport = add(nav, "div", null, "nr-viewport");
        function scrollEdges() {
            viewport.classList.toggle("nr-left", viewport.scrollLeft > 1);
            viewport.classList.toggle("nr-right", viewport.scrollLeft + viewport.clientWidth < viewport.scrollWidth - 1);
        }
        viewport.onscroll = scrollEdges;
        const tabs = add(viewport, "div", null, "nr-tabs");
        tabs.setAttribute("role", "tablist");
        tabs.setAttribute("aria-label", __("Website Retail"));
        const ink = add(tabs, "span", null, "nr-ink");
        const shortcuts = add(nav, "div", null, "nr-shortcuts");
        const jump = add(shortcuts, "label", __("All views"), "nr-jump");
        icon(jump, "chevron-down");
        const picker = add(jump, "select");
        picker.setAttribute("aria-label", __("Go to view"));
        picker.onchange = () => change(picker.value);
        const tools = add(shortcuts, "div", null, "nr-tools");
        const live = add(root, "span", null, "sr-only");
        live.setAttribute("role", "status");
        const panel = add(root, "div", null, "nr-panel");
        panel.id = "nr-panel";
        panel.setAttribute("role", "tabpanel");
        panel.tabIndex = 0;
        const buttons = new Map();
        let view = "orders", offset = 0, filters = {}, request = 0, expanded = false;

        function revealTab(animate = false) {
            const active = buttons.get(view);
            if (!active || !active.offsetWidth) return;
            ink.style.width = active.offsetWidth + "px";
            ink.style.transform = "translateX(" + active.offsetLeft + "px)";
            const center = active.offsetLeft + (active.offsetWidth - viewport.clientWidth) / 2;
            const smooth = animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            viewport.scrollTo({left: center, behavior: smooth ? "smooth" : "instant"});
            scrollEdges();
        }
        new ResizeObserver(() => {
            revealTab();
            shortcuts.classList.toggle("nr-overflow", viewport.scrollWidth > viewport.clientWidth);
        }).observe(viewport);

        function selectTab() {
            for (const [key, tab] of buttons) {
                tab.setAttribute("aria-selected", String(key === view));
                tab.tabIndex = key === view ? 0 : -1;
            }
            panel.setAttribute("aria-labelledby", "nr-tab-" + view);
            picker.value = view;
            revealTab(true);
        }

        function change(next) {
            if (view === next) return;
            const direction = [...buttons.keys()];
            panel.style.setProperty("--nr-shift", direction.indexOf(next) > direction.indexOf(view) ? "10px" : "-10px");
            filters = {start: filters.start || "", end: filters.end || ""};
            offset = 0;
            expanded = false;
            view = next;
            selectTab();
            refresh(true);
        }

        function navigation(data) {
            const keys = Object.keys(columns).filter(key => data.views.includes(key));
            if (keys.join() !== [...buttons.keys()].join()) {
                buttons.clear();
                tabs.replaceChildren(ink);
                picker.replaceChildren();
                for (const key of keys) {
                    add(picker, "option", names[key]).value = key;
                    const tab = button(tabs, names[key], () => change(key), icons[key], "nr-tab");
                    tab.id = "nr-tab-" + key;
                    tab.setAttribute("role", "tab");
                    tab.setAttribute("aria-controls", panel.id);
                    buttons.set(key, tab);
                }
            }
            tools.replaceChildren();
            if (["admin", "accounts"].includes(data.level) && window.newsis_retail_performance) {
                button(tools, __("Performance"), () => window.newsis_retail_performance(wrapper), "chart-no-axes-combined");
            }
            if (data.level === "admin" && window.newsis_retail_settings) {
                const settings = button(tools, null, () => window.newsis_retail_settings(wrapper), "settings");
                settings.title = __("Settings");
                settings.setAttribute("aria-label", __("Settings"));
            }
            shortcuts.classList.toggle("nr-overflow", viewport.scrollWidth > viewport.clientWidth);
            selectTab();
        }

        tabs.onkeydown = event => {
            const keys = [...buttons.keys()];
            const i = keys.indexOf(view);
            if (i < 0) return;
            const next = {ArrowRight: (i + 1) % keys.length, ArrowLeft: (i + keys.length - 1) % keys.length,
                Home: 0, End: keys.length - 1}[event.key];
            if (next == null || event.altKey || event.ctrlKey || event.metaKey) return;
            event.preventDefault();
            change(keys[next]);
            buttons.get(view).focus({preventScroll: true});
        };

        function reset() {
            filters = {};
            offset = 0;
            expanded = false;
            refresh();
        }

        function controls(parent, options) {
            const form = add(parent, "form", null, "nr-form");
            const bar = add(form, "div", null, "nr-toolbar");
            const search = add(bar, "label", null, "nr-search");
            icon(search, "search");
            const input = add(search, "input");
            input.name = "search";
            input.type = "search";
            input.maxLength = 140;
            input.placeholder = view === "customers" ? __("Search customers") : __("Customer or reference");
            input.setAttribute("aria-label", __("Customer or reference"));
            input.value = filters.search || "";
            const count = filterKeys.filter(k => filters[k]).length;
            const fields = filterKeys.filter(k => options[k]?.length || filters[k]);
            const extra = add(form, "div", null, "nr-filters");
            extra.id = "nr-filters";
            const dates = add(bar, "div", null, "nr-dates");
            const date = (key, title) => {
                const label = add(dates, "label", title);
                const el = add(label, "input");
                el.type = "date";
                el.name = key;
                el.value = filters[key] || "";
                return el;
            };
            const start = date("start", __("From"));
            const end = date("end", __("Through"));
            const actions = add(bar, "div", null, "nr-actions");
            const submit = document.createElement("div");
            submit.className = "nr-submit";
            function showFilters(open) {
                expanded = open;
                extra.hidden = !expanded;
                toggle.setAttribute("aria-expanded", String(expanded));
                (expanded ? form : actions).append(submit);
            }
            const toggle = button(actions, __("Filters"), () => showFilters(!expanded), "sliders-horizontal");
            if (!fields.length) toggle.classList.add("nr-date-only");
            if (count) add(toggle, "span", String(count), "nr-count");
            toggle.setAttribute("aria-controls", extra.id);
            for (const key of fields) {
                const label = add(extra, "label", names[key]);
                const el = add(label, "select", null, "form-control");
                el.name = key;
                add(el, "option", __("All")).value = "";
                for (const option of new Set([...(options[key] || []), filters[key]])) {
                    if (option) add(el, "option", statuses.includes(key) ? stateText(option) : option).value = option;
                }
                el.value = filters[key] || "";
            }
            add(submit, "button", __("Apply"), "nr-btn nr-apply").type = "submit";
            button(submit, __("Reset"), reset, null, "nr-btn nr-reset");
            if (count || filters.start || filters.end) {
                const chips = add(form, "div", null, "nr-chips");
                for (const key of ["start", "end", ...fields].filter(k => filters[k])) {
                    const title = key === "start" ? __("From") : key === "end" ? __("Through") : names[key];
                    const value = title + " · " + format(key, filters[key]);
                    const chip = button(chips, value, () => {
                        delete filters[key];
                        offset = 0;
                        refresh();
                    }, "x", "nr-btn nr-chip");
                    chip.setAttribute("aria-label", __("Remove {0}", [value]));
                    if (key === "start" || key === "end") chip.classList.add("nr-date-only");
                }
            }
            const hint = add(form, "small", view === "customers" ? __("Historical profiles only. Find new buyers and delivery addresses in Medusa Admin.") :
                __("Dates use the first order sync or ERP creation. Totals count each matching order once."), "nr-hint");
            const validate = () => end.setCustomValidity(start.value && end.value && start.value > end.value ?
                __("Choose an end date on or after the start date.") : "");
            end.oninvalid = () => showFilters(true);
            start.oninput = end.oninput = validate;
            hint.id = "nr-date-help";
            dates.setAttribute("role", "group");
            dates.setAttribute("aria-describedby", hint.id);
            showFilters(expanded);
            form.onsubmit = event => {
                event.preventDefault();
                filters = Object.fromEntries(new FormData(form));
                expanded = false;
                offset = 0;
                refresh();
            };
        }

        function render(data) {
            navigation(data);
            panel.replaceChildren();
            summary(panel, data.metrics, view);
            const section = add(panel, "section", null, "nr-list");
            const header = add(section, "div", null, "nr-list-head");
            add(header, "h3", view === "reports" ? __("Order groups") : names[view]);
            add(header, "span", String(data.count), "nr-count");
            controls(section, data.options);
            live.textContent = __("{0} loaded. {1} results.", [names[view], data.count]);
            if (!data.rows.length) {
                const filtered = Object.values(filters).some(Boolean);
                const empty = add(section, "div", null, "nr-message");
                icon(empty, filtered ? "search" : icons[view]);
                add(empty, "strong", filtered ? __("No matching records") : __("No records yet"));
                add(empty, "span", filtered ? __("Try a different search or clear your filters.") :
                    __("Website records will appear here when available."));
                if (filtered) button(empty, __("Clear filters"), reset);
                return;
            }
            records(section, data, view, wrapper, refresh);
            const footer = add(section, "div", null, "nr-footer");
            add(footer, "span", __("{0}–{1} of {2}", [offset + 1, offset + data.rows.length, data.count]));
            if (data.count > data.page_size) {
                button(footer, __("Previous"), () => {
                    offset = Math.max(0, offset - data.page_size);
                    refresh();
                }, "chevron-left").disabled = !offset;
                button(footer, __("Next"), () => {
                    offset += data.page_size;
                    refresh();
                }, "chevron-right", "nr-btn nr-next").disabled = offset + data.rows.length >= data.count;
            }
        }

        async function refresh(switching = false) {
            const id = ++request;
            const focus = panel.contains(document.activeElement) ? document.activeElement.name || "panel" : null;
            panel.setAttribute("aria-busy", "true");
            panel.classList.remove("nr-enter");
            const placeholder = () => {
                panel.replaceChildren();
                const loading = add(panel, "div", __("Loading {0}…", [names[view]]), "nr-loading");
                live.textContent = loading.textContent;
            };
            // Let a fast response replace the outgoing view directly. Never
            // leave a stale record actionable while the next tab is pending.
            let timer;
            if (!panel.childElementCount) placeholder();
            else if (switching) {
                panel.classList.add("nr-leave");
                timer = setTimeout(() => {
                    if (id !== request) return;
                    panel.classList.remove("nr-leave");
                    placeholder();
                }, 110);
            }
            panel.inert = true;
            try {
                const {message: data} = await frappe.call({
                    method: "newsis_sidebar.retail_dashboard.get_dashboard", type: "GET",
                    args: {view, offset, ...filters}
                });
                if (id !== request) return;
                if (!data || !data.views.includes(view)) throw new Error();
                if (offset && offset >= data.count) {
                    offset = 0;
                    return refresh(switching);
                }
                render(data);
                if (switching) panel.classList.add("nr-enter");
            } catch (error) {
                if (id !== request) return;
                panel.replaceChildren();
                tools.replaceChildren();
                if (error?.status === 403) {
                    buttons.clear();
                    tabs.replaceChildren(ink);
                    picker.replaceChildren();
                    ink.style.width = "0";
                    panel.removeAttribute("aria-labelledby");
                    filters = {};
                    offset = 0;
                }
                controls(panel, {});
                const msg = add(panel, "div", null, "nr-message");
                msg.setAttribute("role", "alert");
                add(msg, "strong", __("Unable to load Website Retail"));
                add(msg, "span", __("Check your access and connection, or try a shorter date range."));
                button(msg, __("Retry"), () => refresh());
                if (view !== "orders") button(msg, __("Back to orders"), () => { filters = {}; change("orders"); });
            } finally {
                clearTimeout(timer);
                if (id === request) {
                    panel.classList.remove("nr-leave");
                    panel.inert = false;
                    panel.setAttribute("aria-busy", "false");
                    if (focus && document.activeElement === document.body) {
                        const target = focus === "search" ? panel.querySelector("input[name=search]") : panel;
                        (target || panel).focus({preventScroll: true});
                    }
                }
            }
        }

        page.set_primary_action(__("Refresh"), () => refresh(), "refresh");
        wrapper.newsisRetailRefresh = () => refresh();
    };
    desk.on_page_show = wrapper => wrapper.newsisRetailRefresh();
})();
