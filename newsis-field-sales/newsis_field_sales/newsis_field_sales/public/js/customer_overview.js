// ERPNext rebuilds overview_html when switching customers. Keep the card beside it.
;(() => {
  function render(card, { photo, location }) {
    const title = document.createElement("strong")
    title.textContent = __("Field Sales outlet")
    const details = document.createElement("div")
    details.className = "d-flex flex-column"
    details.style.gap = "4px"
    details.append(title)
    if (location) {
      const point = location.join(", ")
      const gps = document.createElement("span")
      gps.textContent = `${__("GPS")} · ${point}`
      const map = document.createElement("a")
      map.textContent = `${__("Open in Google Maps")} ↗`
      map.href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location.join(","))}`
      map.target = "_blank"
      map.rel = "noopener noreferrer"
      map.style.textDecoration = "underline"
      details.append(gps, map)
    }
    if (photo) {
      const image = document.createElement("img")
      image.src = photo
      image.alt = __("Outlet photograph")
      image.style.cssText = "width:100%;max-height:65vh;object-fit:contain;border-radius:var(--border-radius)"
      const button = document.createElement("button")
      button.type = "button"
      button.className = "btn p-0"
      button.style.width = "128px"
      button.setAttribute("aria-expanded", "false")
      button.setAttribute("aria-label", __("Outlet photograph"))
      button.title = __("Enlarge outlet photograph")
      button.append(image)
      button.onclick = () => {
        const expand = button.getAttribute("aria-expanded") !== "true"
        button.setAttribute("aria-expanded", String(expand))
        button.style.width = expand ? "100%" : "128px"
        button.title = expand ? __("Reduce outlet photograph") : __("Enlarge outlet photograph")
      }
      card.append(button)
    }
    card.append(details)
    card.className = "d-flex align-items-center flex-wrap border rounded p-3 mb-3"
    card.style.gap = "16px"
  }

  function show(frm) {
    const wrapper = frm.get_field("overview_html")?.wrapper
    if (!wrapper || frm.is_new() || frm.newsis_outlet || !frappe.model.can_read("Field Route Stop")) return
    if (frm.get_active_tab()?.df.fieldname !== "overview_tab") return

    const customer = frm.doc.name
    const card = document.createElement("section")
    frm.newsis_outlet = card
    wrapper.before(card)
    frappe.call({
      method: "newsis_field_sales.customer_overview.outlet",
      type: "POST",
      args: { customer },
      callback({ message }) {
        if (frm.newsis_outlet !== card || frm.doc.name !== customer) return
        if (message?.photo || message?.location) render(card, message)
        else card.remove()
      },
      error() {
        if (frm.newsis_outlet !== card || frm.doc.name !== customer) return
        card.className = "text-muted mb-3"
        card.textContent = __("Could not load the outlet photo and GPS. Refresh to retry.")
      },
    })
  }

  frappe.ui.form.on("Customer", {
    refresh(frm) {
      frm.newsis_outlet?.remove()
      frm.newsis_outlet = null
      show(frm)
    },
    on_tab_change: show,
  })
})()
