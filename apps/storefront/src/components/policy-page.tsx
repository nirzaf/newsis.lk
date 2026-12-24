import { useParams } from "@tanstack/react-router"
import { businessAddress, policies } from "@/lib/constants/customer-care"
import type { ReactNode } from "react"

type PolicyProps = {
  page: keyof typeof policies
  summary: string
  children: ReactNode
}

export default function PolicyPage({ page, summary, children }: PolicyProps) {
  const { countryCode } = useParams({ from: "/$countryCode" })
  return (
    <article className="shop-width py-8 md:py-14">
      <header className="border-b border-(--line) pb-7">
        <p className="mb-3 text-sm font-medium text-(--berry)">
          Newsis Ceylon Herbal (Pvt) Ltd
        </p>
        <h1>{policies[page]}</h1>
        <p className="mt-4 max-w-2xl text-lg leading-7">{summary}</p>
        <p className="mt-3 text-sm">Last updated <time dateTime="2026-12-24">24 December 2026</time></p>
      </header>
      <div className="mt-8 grid items-start gap-9 lg:grid-cols-3 lg:gap-14">
        <div className="max-w-2xl space-y-7 leading-7 lg:col-span-2 [&_h2]:mb-2 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-(--plum) [&_a]:underline [&_a]:underline-offset-4">
          {children}
        </div>
        <aside className="space-y-6">
          <section className="rounded-xl bg-(--soft) p-5 text-(--plum)">
            <h2 className="text-xl font-semibold">Contact Newsis</h2>
            <address className="mt-2 leading-6 not-italic">
              Newsis Ceylon Herbal (Pvt) Ltd<br />
              {businessAddress}
              <a className="mt-2 block py-2.5 underline underline-offset-4" href="mailto:info@newsis.lk">info@newsis.lk</a>
              <a className="block py-2.5 underline underline-offset-4" href="tel:+94767929085">+94 76 792 9085</a>
            </address>
          </section>
          <nav aria-label="Store policies" className="divide-y divide-(--line) text-(--plum)">
            {Object.entries(policies).map(([path, label]) => (
              <a
                key={path}
                href={`/${countryCode}/${path}`}
                aria-current={page === path ? "page" : undefined}
                className="block py-3 underline-offset-4 hover:underline aria-[current=page]:font-semibold aria-[current=page]:underline"
              >
                {label}
              </a>
            ))}
          </nav>
          <a href={`/${countryCode}/store`} className="shop-link">Shop the range</a>
        </aside>
      </div>
    </article>
  )
}
