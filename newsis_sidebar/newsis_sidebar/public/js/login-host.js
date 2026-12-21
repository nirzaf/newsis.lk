(() => {
  function labelLogin() {
    const host = location.hostname
    if (!["erp.newsis.lk", "portal.newsis.lk"].includes(host)) return
    const admin = host === "erp.newsis.lk"
    const form = document.querySelector(".for-login .form-login")
    if (!admin) {
      const assets = "/assets/newsis_sidebar/"
      document.querySelectorAll('link[rel~="icon"]').forEach(icon => icon.href = assets+"images/newsis.png")
      const nav = document.querySelector(".navbar-brand")
      if (nav) {
        nav.href = "/newsis"
        nav.textContent = "Newsis Portal"
      }
      if (!form) return
      const css = document.createElement("link")
      css.rel = "stylesheet"
      css.href = assets+"css/portal.css?v=2"
      document.head.append(css)
      document.title = "Newsis Portal · Sign in"
      document.body.classList.add("newsis-login")
      document.querySelectorAll(".page-card-head img.app-logo").forEach(img => {
        img.src = assets+"images/wordmark.png"
        img.alt = "Newsis"
      })
      document.querySelector(".for-login h4").textContent = "Newsis Portal"
      document.querySelector(".for-login .page-card-subtitle").textContent = "Sign in with your Newsis account."
      const banner = document.createElement("aside")
      banner.className = "newsis-photo"
      banner.innerHTML = "<span>Newsis Ceylon Herbal</span><strong>Made in Sri Lanka</strong>"
      document.getElementById("page-login")?.prepend(banner)
      return
    }
    if (!form || document.getElementById("newsis-signin")) return
    document.title = "Newsis Administrator · Sign in"
    const note = document.createElement("div")
    note.id = "newsis-signin"
    note.className = "text-center text-base"
    note.textContent = "Administrator access only. "
    const link = document.createElement("a")
    link.href = "https://portal.newsis.lk/login"
    link.textContent = "All other users, sign in here"
    link.style.textDecoration = "underline"
    note.append(link)
    form.before(note)
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", labelLogin)
  else labelLogin()
})()
