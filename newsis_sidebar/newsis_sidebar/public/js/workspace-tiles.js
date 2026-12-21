// Frappe 16 owns navigation, personal dock order and role filtering. Keep tiles outside EditorJS.
(() => {
  const root = document.createElement("nav")
  root.className = "newsis-tiles"
  let collapsed = false
  let frame
  let dockItems
  const observer = new MutationObserver(schedule)

  function button(label, action) {
    const el = document.createElement("button")
    el.type = "button"
    el.textContent = label
    el.addEventListener("click", action)
    return el
  }

  function icon(name) {
    const glyph = document.createElementNS("http://www.w3.org/2000/svg", "svg")
    const use = document.createElementNS(glyph.namespaceURI, "use")
    use.setAttribute("href", name.startsWith("#es-") ? name : "#icon-" + name)
    glyph.append(use)
    glyph.setAttribute("aria-hidden", "true")
    glyph.setAttribute("class", "icon")
    return glyph
  }

  // Use the actual rendered links, including the contents of collapsed sidebar sections.
  function shortcuts(container) {
    if (!container) return []
    const result = []
    for (const row of container.querySelectorAll(":scope > .sidebar-item-container:not(.hidden)")) {
      const link = row.querySelector(":scope > .standard-sidebar-item > .item-anchor")
      const label = link?.querySelector(".sidebar-item-label")?.textContent.trim()
      if (!label) continue
      const glyph = link.querySelector(".sidebar-item-icon use")?.getAttribute("href")?.replace(/^#icon-/, "")
      if (row.classList.contains("section-item")) {
        const children = shortcuts(row.querySelector(":scope > .sidebar-child-item"))
        if (children.length) result.push({ label, icon: glyph || "folder", children })
      } else if (link.matches("a[href]")) {
        result.push({ label, icon: glyph || "file-text", open: () => link.click() })
      }
    }
    return result
  }

  function render() {
    const sidebar = window.frappe?.app?.sidebar
    const editor = document.querySelector("#page-Workspaces .editor-js-container")
    const route = window.frappe?.get_route?.() || []
    const app = sidebar?.get_sidebar_app?.()
    if (!editor || route[0] !== "Workspaces" || route[1] === "private" || app?.app_name !== "erpnext") {
      root.remove()
      return
    }
    // Frappe also redraws the dock when a user reorders or hides a module in place.
    const dock = document.querySelector("#desk-dock .dock-items")
    if (dock !== dockItems) {
      observer.disconnect()
      if (dock) observer.observe(dock, { childList: true })
      dockItems = dock
    }
    const modules = sidebar.collect_dock_entries(app)
      .filter(entry => entry.label && sidebar.dock_entry_route(entry))
      .map(entry => ({
        label: entry.label, icon: entry.icon || "layout-grid",
        current: sidebar.is_active_entry(entry),
        open: () => sidebar.open_dock_entry(entry)
      }))
    if (!modules.length) {
      root.remove()
      return
    }
    const links = shortcuts(sidebar.$items_container?.[0])
    const title = sidebar.sidebar_data?.label || sidebar.current_module
    const bar = document.createElement("div")
    bar.className = "newsis-tiles-bar"
    const grid = document.createElement("div")
    grid.id = "newsis-tile-grid"
    const all = button(__("Modules"), () => show(modules))
    all.prepend(icon("layout-grid"))
    const local = button(title, () => show(links))
    local.setAttribute("aria-label", __("{0} shortcuts", [title]))
    const toggle = button("", () => expand(collapsed))
    toggle.append(icon("chevron-up"))
    toggle.setAttribute("aria-controls", grid.id)
    bar.append(all)
    if (links.length && title) bar.append(local)
    bar.append(toggle)

    function expand(visible) {
      collapsed = !visible
      grid.hidden = collapsed
      toggle.setAttribute("aria-expanded", String(visible))
      toggle.setAttribute("aria-label", visible ? __("Hide tiles") : __("Show tiles"))
    }

    function show(entries, group) {
      expand(true)
      all.setAttribute("aria-pressed", String(entries === modules))
      local.setAttribute("aria-pressed", String(entries !== modules))
      grid.replaceChildren()
      if (group) {
        const back = button(group.label, () => {
          show(links)
          grid.children[links.indexOf(group)]?.focus()
        })
        back.className = "newsis-tiles-back"
        back.prepend(icon("arrow-left"))
        grid.append(back)
      }
      for (const entry of entries) {
        const tile = button(entry.label, () => {
          if (entry.children) return show(entry.children, entry)
          if (entry.current && links.length) {
            show(links)
            local.focus()
            return
          }
          entry.open()
        })
        const box = document.createElement("span")
        box.className = "newsis-tile-icon"
        box.append(icon(entry.icon))
        tile.prepend(box)
        tile.className = "newsis-tile"
        if (entry.current) tile.setAttribute("aria-current", "page")
        if (entry.children) {
          tile.setAttribute("aria-label", __("Open {0} shortcuts", [entry.label]))
          box.append(icon("chevron-right"))
        }
        grid.append(tile)
      }
      if (group) grid.firstElementChild.focus()
    }

    const wasCollapsed = collapsed
    root.setAttribute("aria-label", __("Workspace tiles"))
    root.replaceChildren(bar, grid)
    editor.before(root)
    show(route[1] === "Home" || !links.length ? modules : links)
    expand(!wasCollapsed)
  }

  function schedule() {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(render)
  }
  // sidebar_setup fires just before the new sidebar is populated.
  $(document).on("app_ready.newsisTiles page-change.newsisTiles sidebar_setup.newsisTiles", schedule)
  schedule()
})()
