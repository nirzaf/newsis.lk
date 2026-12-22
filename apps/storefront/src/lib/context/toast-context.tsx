import { ReactNode, useState } from "react"
import { ToastContext } from "@/lib/hooks/use-toast"

export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<string | null>(null)

  const showToast = (msg: string) => {
    setMessage(msg)
    setTimeout(() => {
      setMessage(null)
    }, 3000)
  }

  const hideToast = () => {
    setMessage(null)
  }

  return (
    <ToastContext.Provider value={{ message, showToast, hideToast }}>
      {children}
      <div role="status" className="shop-toast fixed right-6 top-20 z-50">
        {message && <p>{message}</p>}
      </div>
    </ToastContext.Provider>
  )
}
