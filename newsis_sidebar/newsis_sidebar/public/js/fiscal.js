// Defaults for Desk reads only. Keep the date from ERPNext's boot response and
// let route filters, saved chart settings and subsequent user edits win.
;(() => {
  if (typeof frappe === "undefined") return
  const business = new Set(["Accounts", "Assets", "Buying", "Selling", "Stock", "Manufacturing",
    "HR", "Payroll", "HR Setup", "Projects", "CRM", "Quality Management", "Subcontracting",
    "Maintenance", "Support", "Regional"])
  const pairs = [["from_date", "to_date"], ["period_start_date", "period_end_date"]]
  const current = () => {
    const fy = frappe.boot?.current_fiscal_year
    const today = frappe.datetime?.get_today?.()
    if (Array.isArray(fy) && fy[0] && fy[1] <= today && today <= fy[2]) return fy
  }
  function defaults(fields, [name, start, end]) {
    const values = {}
    for (const key of ["fiscal_year", "from_fiscal_year", "to_fiscal_year"]) {
      if (fields[key]?.options === "Fiscal Year") values[key] = name
    }
    for (const [a, b] of pairs) {
      if (fields[a]?.fieldtype === "Date" && fields[b]?.fieldtype === "Date") {
        values[a] = start
        values[b] = end
      }
      if (fields[a]?.fieldtype === "Datetime" && fields[b]?.fieldtype === "Datetime") {
        values[a] = start + " 00:00:00"
        values[b] = end + " 23:59:59"
      }
    }
    return values
  }
  function businessWidget(doc) {
    return doc && Number(doc.is_standard) === 1 && business.has(doc.module)
  }
  function periodLabel(widget) {
    const title = widget.title || widget.label || widget.name
    if (typeof title === "string") widget.title = title
      .replace(/\s*\((this|last) (1 )?(month|quarter|year)\)/i, " (This FY)")
      .replace(/^Last Month /i, "This FY ")
  }
  function periodFilters(filters, fy) {
    if (!Array.isArray(filters)) return filters
    return filters.map(f => {
      if (!Array.isArray(f) || f[2] !== "Timespan" || !/^(this|last) (month|quarter|year)$/i.test(f[3])) return f
      return [f[0], f[1], "between", fy.slice(1, 3)]
    })
  }
  const installed = new WeakSet()
  function wrap(proto, method, apply) {
    const original = proto?.[method]
    if (typeof original !== "function" || installed.has(original)) return
    function wrapped(...args) {
      const fy = current()
      return fy ? apply.call(this, fy, original, args) : original.apply(this, args)
    }
    installed.add(wrapped)
    proto[method] = wrapped
  }
  function install() {
    wrap(frappe.views?.QueryReport?.prototype, "setup_filters", function(fy, original, args) {
      const fields = this.report_settings?.filters
      if (this.report_doc?.is_standard === "Yes" && business.has(this.report_doc.module) && Array.isArray(fields)) {
        const values = defaults(Object.fromEntries(fields.map(f => [f.fieldname, f])), fy)
        for (const f of fields) if (Object.hasOwn(values, f.fieldname)) f.default = values[f.fieldname]
      }
      return original.apply(this, args)
    })
    const factory = frappe.widget?.widget_factory
    const chart = factory?.chart?.prototype
    wrap(chart, "get_settings", async function(fy, original, args) {
      const result = await original.apply(this, args)
      const doc = this.chart_doc
      if (!this.island && businessWidget(doc) && !this.chart_settings?.filters && !this.chart_settings?.timespan) {
        if (doc.timeseries && doc.type !== "Heatmap" && !this.selected_timespan) {
          this.chart_settings = { ...this.chart_settings, timespan: "Select Date Range",
            from_date: fy[1], to_date: fy[2] }
        }
        if (doc.chart_type === "Report" || doc.filters_json?.includes("Timespan")) periodLabel(this)
      }
      return result
    })
    wrap(chart, "set_chart_filters", async function(fy, original, args) {
      const explicit = this.chart_settings?.filters || this.filters
      const result = await original.apply(this, args)
      if (!explicit && businessWidget(this.chart_doc)) {
        if (Array.isArray(this.filters)) this.filters = periodFilters(this.filters, fy)
        else if (this.filters) {
          this.filters = { ...this.filters }
          for (const [a,b] of pairs) if (a in this.filters && b in this.filters) {
            const time = String(this.filters[b]).length > 10
            this.filters[a] = fy[1] + (time ? " 00:00:00" : "")
            this.filters[b] = fy[2] + (time ? " 23:59:59" : "")
          }
          for (const k of ["from_fiscal_year","to_fiscal_year","fiscal_year"])
            if (k in this.filters) this.filters[k] = fy[0]
        }
      }
      return result
    })
    const card = factory?.number_card?.prototype
    wrap(card, "render_card", function(fy, original, args) {
      if (!this.island && businessWidget(this.card_doc) && this.card_doc.filters_json?.includes("Timespan"))
        periodLabel(this)
      return original.apply(this, args)
    })
    wrap(card, "get_filters", function(fy, original, args) {
      const filters = original.apply(this, args)
      return businessWidget(this.card_doc) ? periodFilters(filters, fy) : filters
    })
  }
  install()
  if (typeof $ === "function") $(document).on("app_ready.newsisFY page-change.newsisFY", install)
})()
