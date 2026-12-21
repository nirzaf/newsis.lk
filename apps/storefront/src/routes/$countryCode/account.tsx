import { createFileRoute, Outlet } from "@tanstack/react-router"

export const Route = createFileRoute("/$countryCode/account")({
  component: AccountLayout,
  ssr: false,
})

function AccountLayout() {
  return <Outlet />
}
