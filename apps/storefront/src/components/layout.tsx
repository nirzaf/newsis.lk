import ErrorBoundary from "@/components/error-boundary"
import Footer from "@/components/footer"
import { Navbar } from "@/components/navbar"
import { CartProvider } from "@/lib/context/cart"
import { useFestive } from "@/lib/hooks/use-festive"
import { ToastProvider } from "@/lib/context/toast-context"
import { Outlet } from "@tanstack/react-router"

const Layout = () => {
  const festive = useFestive()
  return (
    <ToastProvider>
      <CartProvider>
        <div className="min-h-screen flex flex-col" data-festive={festive ?? undefined}>
          <Navbar />

          <main id="shop-main" tabIndex={-1} className="relative flex-1 z-0">
            <ErrorBoundary>
              <Outlet />
            </ErrorBoundary>
          </main>

          <Footer />
        </div>
      </CartProvider>
    </ToastProvider>
  )
}

export default Layout
