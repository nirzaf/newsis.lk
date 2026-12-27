import { useId, type ReactNode } from "react"
import { IconButton, Input, Label, Select, Switch, Text, Textarea, Tooltip } from "@medusajs/ui"
import { ArrowUturnLeft, InformationCircle } from "@medusajs/icons"
import { fromColombo, hex, toColombo } from "./model"

export function Hint({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return <Text size="small" leading="compact" className={error ? "text-ui-fg-error" : "text-ui-fg-subtle"}>{children}</Text>
}

export function Block({ title, help, children, open }: { title: string; help?: string; children: ReactNode; open?: boolean }) {
  return <details className="nc-block" open={open}>
    <summary>{title}</summary>
    <div className="nc-stack">
      {help && <Hint>{help}</Hint>}
      {children}
    </div>
  </details>
}

function Caption({ id, label, tip }: { id: string; label: string; tip?: string }) {
  return <div className="nc-row">
    <Label htmlFor={id} size="small">{label}</Label>
    {tip && <Tooltip content={tip}><button type="button" aria-label={tip}><InformationCircle /></button></Tooltip>}
  </div>
}

type Props<T> = { label: string; value?: T; change: (v: T) => void; tip?: string }
export function Field({ label, value, change, tip, long, placeholder, maxLength }: Props<string> & {
  long?: boolean; placeholder?: string; maxLength?: number
}) {
  const id = useId()
  const props = { id, value: value ?? "", placeholder, maxLength }
  return <div className="nc-field">
    <Caption id={id} label={label} tip={tip} />
    {long ? <Textarea rows={3} {...props} onChange={e => change(e.target.value)} />
      : <Input {...props} onChange={e => change(e.target.value)} />}
  </div>
}

export function DateField({ label, value, change }: Props<string | undefined>) {
  const id = useId()
  return <div className="nc-field">
    <Caption id={id} label={label} />
    <Input type="datetime-local" id={id} value={toColombo(value)} onChange={e => change(fromColombo(e.target.value))} />
  </div>
}

export function Numeric({ label, value, change, tip, min = 0, max, fallback }: Props<number | undefined> & {
  min?: number; max?: number; fallback?: number
}) {
  const id = useId()
  const invalid = value != null && (value < min || (max != null && value > max) || !Number.isInteger(value))
  return <div className="nc-field">
    <Caption id={id} label={label} tip={tip} />
    <Input type="number" min={min} max={max} step={1} id={id} value={value ?? ""}
      aria-invalid={invalid} placeholder={fallback?.toString()}
      onChange={e => change(e.target.value === "" ? undefined : e.target.valueAsNumber)} />
    {invalid && <Hint error>Use a whole number from {min}{max != null ? " to " + max : " upwards"}.</Hint>}
  </div>
}

export function Toggle({ label, value, change, tip, disabled }: Props<boolean> & { disabled?: boolean }) {
  const id = useId()
  return <div className="nc-row nc-toggle">
    <Switch size="small" id={id} checked={!!value} disabled={disabled} onCheckedChange={change} />
    <Caption id={id} label={label} tip={tip} />
  </div>
}

export function Pick<T extends string>({ label, value, change, options, tip }: Props<T> & { options: Record<T, string> }) {
  const id = useId()
  return <div className="nc-field">
    <Caption id={id} label={label} tip={tip} />
    <Select value={value || "__none"} onValueChange={v => { if (v) change((v === "__none" ? "" : v) as T) }}>
      <Select.Trigger id={id}><Select.Value placeholder="Select…" /></Select.Trigger>
      <Select.Content>{(Object.keys(options) as T[]).map(k =>
        <Select.Item key={k} value={k || "__none"}>{options[k]}</Select.Item>)}</Select.Content>
    </Select>
  </div>
}

export function Colour({ label, value, change, fallback }: Props<string | undefined> & { fallback?: string }) {
  const id = useId()
  const invalid = !!value && !hex.test(value)
  return <div className="nc-field">
    <Caption label={label} id={id} />
    <div className="nc-colour">
      <input type="color" aria-label={label + " picker"} value={value && !invalid ? value : fallback || "#ffffff"}
        onChange={e => change(e.target.value)} />
      <Input id={id} aria-invalid={invalid} placeholder={fallback || "Inherit"} maxLength={7} value={value ?? ""}
        onChange={e => change(e.target.value || undefined)} />
      <IconButton size="small" variant="transparent" type="button" title={"Reset " + label} aria-label={"Reset " + label}
        onClick={() => change(fallback)} disabled={value === fallback}><ArrowUturnLeft /></IconButton>
    </div>
    {invalid && <Hint error>Enter a colour such as #522044.</Hint>}
  </div>
}
