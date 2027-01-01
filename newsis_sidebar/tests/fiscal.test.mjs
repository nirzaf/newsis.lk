import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { runInNewContext } from "node:vm"

const source = readFileSync(new URL("../newsis_sidebar/public/js/fiscal.js", import.meta.url), "utf8")
const period = ["2026-2027", "2026-04-01", "2027-03-31"]

function desk(today = "2027-01-01") {
  class Report {
    report_doc = { module: "Accounts", is_standard: "Yes" }
    report_settings = { filters: [
      { fieldname: "from_date", fieldtype: "Date", default: "last month" },
      { fieldname: "to_date", fieldtype: "Date" },
      { fieldname: "fiscal_year", options: "Fiscal Year" },
      { fieldname: "report_date", fieldtype: "Date", default: today },
    ] }
    setup_filters() { return this.report_settings.filters.map(f => f.default) }
  }
  class Chart {
    chart_doc = { module: "Accounts", is_standard: 1, timeseries: 1 }
    async get_settings() {}
    async set_chart_filters() { this.filters = this.chart_settings.filters || {from_date:"2020-01-01",to_date:"2020-01-31"} }
  }
  class Card {
    card_doc = { is_standard: 1, module: "Selling" }
    get_filters() { return [["Sales Invoice","posting_date","Timespan","this year"],["Sales Invoice","docstatus","=",1]] }
  }
  const frappe = { boot:{ current_fiscal_year:period }, datetime:{get_today:()=>today},
    views:{}, widget:{widget_factory:{chart:Chart,number_card:Card}} }
  let install
  runInNewContext(source, { frappe, document:{}, $:()=>({ on:(_,f)=>{ install=f } }) })
  frappe.views.QueryReport = Report
  install()
  install()
  return {Report,Chart,Card}
}

test("standard reports use the full year at both boundaries, leaving as-of and custom reports alone", () => {
  for (const today of period.slice(1)) {
    const {Report} = desk(today)
    assert.deepEqual(new Report().setup_filters(), [period[1],period[2],period[0],today])
    const custom = new Report()
    custom.report_doc.is_standard = "No"
    assert.equal(custom.setup_filters()[0], "last month")
  }
  const {Report} = desk("2027-04-01")
  assert.equal(new Report().setup_filters()[0], "last month")
  runInNewContext(source, {})
})

test("classic charts and cards respect explicit periods, non-date filters and module scope", async () => {
  const {Chart,Card} = desk()
  const chart = new Chart()
  await chart.get_settings()
  await chart.set_chart_filters()
  assert.equal(chart.chart_settings.timespan, "Select Date Range")
  assert.equal(chart.filters.from_date, period[1])
  assert.equal(chart.filters.to_date, period[2])
  chart.chart_settings = { timespan:"Last Month",filters:{from_date:"2026-12-01",to_date:"2026-12-31"} }
  await chart.get_settings()
  await chart.set_chart_filters()
  assert.equal(chart.filters.to_date, "2026-12-31")
  assert.equal(chart.chart_settings.timespan, "Last Month")
  const card = new Card()
  const [date, status] = card.get_filters()
  assert.equal(date[2], "between")
  assert.deepEqual(date[3],period.slice(1))
  assert.equal(status[3], 1)
  card.card_doc.module = "Custom"
  assert.equal(card.get_filters()[0][2], "Timespan")
})
