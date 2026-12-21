(() => {
  if (location.hostname !== "portal.newsis.lk") return
  function mount() {
    const dock = document.querySelector("#desk-dock .dock-logo a")
    if (!dock) return
    dock.href = "/newsis"
    dock.title = "Newsis dashboard"
    dock.setAttribute("aria-label","Newsis dashboard")
    const logo = dock.querySelector(".header-logo")
    if (logo) {
      logo.style.background = "center / contain no-repeat url('/assets/newsis_sidebar/images/newsis.png')"
      logo.querySelectorAll("svg,img").forEach(el => el.style.visibility = "hidden")
    }
  }
  document.addEventListener("DOMContentLoaded",mount)
  if (window.jQuery) $(document).on("app_ready page-change",mount)
})()
