import { series } from "@/lib/utils/catalog"

const icons = {
  tonics: "M10 2h8v4h-8zM11 6v4l-4 4v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V14l-4-4V6M7 15h14M7 22h14M11 9h6",
  gels: "M6 3h16l-3 19H9L6 3ZM7 6h14M10 22v4h8v-4M14 10q-5 6 0 7 5-1 0-7Z",
  oils: "M14 2C12 7 5 13 5 18a9 9 0 0 0 18 0c0-5-7-11-9-16ZM9 18q0 4 4 5",
  face: "M4 11h20v4H4zM5 15v8q0 2 2 2h14q2 0 2-2v-8M9 21h10M7 11c0-6 10-3 11-9 4 4 3 6 1 9",
  styling: "M4 7h17a3 3 0 0 1 0 6H4ZM4 13v9m3-9v9m3-9v9m3-9v9m3-9v9m3-9v9m3-9v9",
  wellness: "M14 25C7 21 6 12 14 2c8 10 7 19 0 23ZM9 14l-7-4c0 9 4 15 12 15 8 0 12-6 12-15l-7 4M14 25V13",
}

export function SignatureSeries({ root, active }: { root: string; active?: string }) {
  return <nav aria-label="Signature series" className="series">
    {series.map(({ key, name, short }) => <a aria-label={name} key={key} href={root + "/store?type=" + key}
      aria-current={active === key ? "page" : undefined}>
      <svg width="26" height="26" viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="1.5"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={icons[key]}/>
      </svg><span>{name}</span><span className="compact">{short}</span>
    </a>)}
  </nav>
}
