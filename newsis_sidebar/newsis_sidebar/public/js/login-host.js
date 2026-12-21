(() => {
  function labelLogin() {
    const host = location.hostname
    if (!["erp.newsis.lk", "portal.newsis.lk"].includes(host)) return
    const form = document.querySelector(".for-login .form-login")
    if (!form || document.getElementById("newsis-signin")) return
    const admin = host === "erp.newsis.lk"
    const title = admin ? "Newsis Administrator" : "Newsis Portal"
    document.title = title + " · Sign in"
    const note = document.createElement("div")
    note.id = "newsis-signin"
    note.className = "text-center text-base"
    note.textContent = admin ? "Administrator access only. " : "Sign in with your Newsis ERPNext account."
    if (admin) {
      const link = document.createElement("a")
      link.href = "https://portal.newsis.lk/login"
      link.textContent = "All other users, sign in here"
      link.style.textDecoration = "underline"
      note.append(link)
    }
    form.before(note)
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", labelLogin)
  else labelLogin()
})()
