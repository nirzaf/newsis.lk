frappe.pages["wholesale-desk"].on_page_load = function (wrapper) {
  const page = frappe.ui.make_app_page({parent: wrapper, title: __("Wholesale & Distribution"), single_column: true});
  const tabs = $("<nav class='flex flex-wrap my-4'>").appendTo(page.main);
  const form = $("<form class='flex mb-4'>").appendTo(page.main);
  const search = $("<input type='search' class='form-control' maxlength='120'>")
    .attr({"aria-label":__("Search by customer or reference"), placeholder:__("Customer or reference")}).appendTo(form);
  $("<button class='btn btn-primary ml-2'>").text(__("Search")).appendTo(form);
  const output = $("<div aria-live='polite'>").appendTo(page.main);
  let view = "", offset = 0, sequence = 0;
  function action(el, title, fn, active=false) {
    return $("<button type='button' class='btn btn-sm mr-2 mb-2'>").addClass(active ? "btn-primary" : "btn-default")
      .text(__(title)).on("click",fn).appendTo(el);
  }
  async function refresh() {
    const run = ++sequence;
    output.text(__("Loading…"));
    try {
      const {message:data} = await frappe.call({method:"newsis_sidebar.retail_reports.wholesale",
        type:"GET",args:{view,search:search.val(),offset}});
      if (run !== sequence) return;
      tabs.empty();
      view = data.view;
      for (const name of data.views) action(tabs,name,()=>{view=name;offset=0;search.val("");refresh();},name===view)
        .attr("aria-pressed", String(name===view));
      output.empty();
      if (!data.rows.length) output.text(__("No matching records."));
      else {
        const table = $("<table class='table'>").appendTo($("<div class='table-responsive'>").appendTo(output));
        const head = $("<tr>").appendTo(table);
        for(const key of data.columns) $("<th>").text(__(frappe.model.unscrub(key))).appendTo(head);
        for(const row of data.rows) {
          const tr = $("<tr>").appendTo(table);
          const link = $("<a>").text(row.name).appendTo($("<td>").appendTo(tr));
          link.on("click", e => { e.preventDefault(); frappe.set_route("Form",data.doctype,row.name); }).attr("href",frappe.utils.get_form_link(data.doctype,row.name));
          for(const key of data.columns.slice(1)) $("<td>").text(row[key] ?? "—").appendTo(tr);
        }
      }
      action(output,"Previous",()=>{offset-=25; refresh();}).prop("disabled",offset===0);
      action(output,"Next",()=>{offset+=25; refresh();}).prop("disabled",!data.more);
    } catch {
      if (sequence===run) output.text(__("Unable to load the list. Check your access and retry."));
    }
  }
  form.on("submit",e=>{e.preventDefault();offset=0;refresh();});
  page.set_primary_action(__("Refresh"),refresh,"refresh");
  refresh();
};
