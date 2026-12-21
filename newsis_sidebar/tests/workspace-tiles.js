// Playwright CLI run-code test for an isolated Desk Home with Setup, Stock and an Organization group.
async page => {
  const check = (ok, reason) => { if (!ok) throw new Error(reason) }
  const nav = page.getByRole("navigation", {name: "Workspace tiles"})
  const grid = nav.locator("#newsis-tile-grid")
  const button = (label, scope = nav) => scope.getByRole("button", {name: label, exact: true})
  const metrics = async () => {
    const errors = await nav.evaluate(panel => {
      const bad = []
      if (panel.scrollWidth > panel.clientWidth + 1) bad.push("Overflow")
      for (const b of panel.querySelectorAll("button")) {
        if (b.offsetWidth < 44 || b.offsetHeight < 44) bad.push(b.textContent)
      }
      for (const box of panel.querySelectorAll(".newsis-tile-icon")) {
        if (box.offsetWidth !== box.offsetHeight || box.offsetWidth < 56 ||
            !box.querySelector("use").getBBox().width) bad.push("Icon " + box.parentNode.textContent)
      }
      return bad
    })
    check(!errors.length, errors.join(", "))
  }
  await button("Stock",grid).waitFor()
  for (const [width,height] of [[1440,900],[820,1180],[1180,820],[375,812],[812,375],[430,932]]) {
    await page.setViewportSize({width,height})
    await metrics()
  }
  await button("Hide tiles").click()
  check(await grid.isHidden(),"Collapse failed")
  await button("Show tiles").click()
  await button("Setup",grid).focus()
  await page.keyboard.press("Enter")
  await button("Open Organization shortcuts").waitFor()
  await metrics()
  await button("Open Organization shortcuts").click()
  await button("Branch").waitFor()
  check(await button("Organization").evaluate(b=>b===document.activeElement),"Group focus")
  await page.keyboard.press("Enter")
  check(await button("Open Organization shortcuts").evaluate(b=>b===document.activeElement),"Return focus")
  await button("Modules").click()
  await button("Stock",grid).click()
  await button("Stock shortcuts").waitFor()
  await button("Item",grid).waitFor()
  await metrics()
  check(await nav.count() === 1,"Duplicate tiles")
  return "Layout, tap targets, icons, collapse, group keyboard flow and Stock navigation passed"
}
