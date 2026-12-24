import { createFileRoute, Outlet } from "@tanstack/react-router"
import { privateHead } from "@/lib/seo/head"

export const Route = createFileRoute("/$countryCode/account")({
  head: () => privateHead("My account"),
  component: AccountLayout,
  ssr: false,
})

function AccountLayout() {
  return <Outlet />
}
