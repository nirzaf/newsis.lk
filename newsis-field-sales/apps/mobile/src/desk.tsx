import { visits } from "../../../packages/visits";
import { operatingBalance } from "../../../packages/payments";
import type { Invoice } from "../../../packages/contracts";
import { paymentTotals } from "../../../packages/payments";
import { balance } from "../../../packages/engine";
import {
	createContext,
	useContext,
	useId,
	useMemo,
	useState,
	type ReactNode,
} from "react";
import { ArrowLeft, ChevronRight, Search, type LucideIcon } from "lucide-react";
import type {
	Customer,
	MobileProps,
	Payloads,
	State,
} from "../../../packages/contracts";

export type Page =
	| "Home"
	| "Customers"
	| "Sell"
	| "Collections"
	| "More"
	| "Attendance"
	| "Stock"
	| "Register"
	| "Customer"
	| "Visit"
	| "Checkout"
	| "Orders"
	| "Reports"
	| "History"
	| "Receipt"
	| "Return"
	| "Sync"
	| "Bottles"
	| "Printer" | "Expenses";
export type Cart = NonNullable<State["draft"]>;
export type Desk = MobileProps & {
	go: (page: Page, id?: string) => void;
	back: () => void;
	done: (message: string, page: Page, id?: string, fresh?: boolean) => void;
	cart: Cart;
	update: (draft: Cart) => void;
	busy: boolean;
	run: (fn: () => Promise<void>) => void;
};
export const Context = createContext<Desk | null>(null);
export function useDesk() {
	const desk = useContext(Context);
	if (!desk) throw new Error("Field sales is unavailable.");
	return desk;
}

const currency = new Intl.NumberFormat("en-LK", {
	minimumFractionDigits: 2,
	maximumFractionDigits: 2,
});
export const money = (cents: number) => `LKR ${currency.format(cents / 100)}`;
export function cents(value: string) {
	if (!/^\d+(\.\d{1,2})?$/.test(value.trim())) return null;
	const [rupees, fraction = ""] = value.trim().split(".");
	const n = Number(rupees) * 100 + Number(fraction.padEnd(2, "0"));
	return Number.isSafeInteger(n) ? n : null;
}
const timezone = "Asia/Colombo";
export const day = (d: string | number = Date.now()) =>
	new Date(d).toLocaleDateString("en-CA", { timeZone: timezone });
export const when = (d: string | number) =>
	new Date(d).toLocaleString("en-GB", {
		timeZone: timezone,
		day: "numeric",
		month: "short",
		hour: "numeric",
		minute: "2-digit",
		hour12: true,
	});
/** Shorten the UUID in a provisional reference. The saved record keeps the full value. */
export const shortRef = (reference: string) =>
	reference.replace(
		/^((?:[a-z]+-)?[0-9a-f]{8})(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i,
		"$1",
	);
export const labels: Record<
	Payloads["visit"]["outcome"] | "unvisited",
	string
> = {
	sale: "Successful sale",
	no_sale: "No purchase",
	no_stock: "Stock unavailable",
	closed: "Shop closed",
	stock_available: "Stock available",
	non_usable: "Non-usable",
	collection: "Collection only",
	return: "Return only",
	unvisited: "Not visited",
};
export function sessionTotals(state: State) {
	const totals = {
		sales: 0,
		cash: 0,
		other: 0,
		count: 0,
		returns: 0,
		visited: new Map<string, Payloads["visit"]["outcome"]>(),
	};
	for (const e of state.events) {
		if (!state.sessionId || e.sessionId !== state.sessionId) continue;
		if (e.type === "sale") {
			if (state.cancelledSales?.includes(e.id)) continue;
			totals.sales += e.payload.total;
			totals.count++;
			totals.cash += e.payload.cash;
			totals.other += paymentTotals(e.payload).other;
		}
		if (e.type === "payment") {
			const amounts = paymentTotals(e.payload);
			totals.cash += amounts.cash;
			totals.other += amounts.other;
		}
		if (e.type === "return") {
			totals.returns += e.payload.qty;
			for (const item of e.payload.additionalItems ?? []) totals.returns += item.qty;
		}
	}
	for (const e of visits(state.events)) {
		if (state.sessionId && e.sessionId === state.sessionId)
			totals.visited.set(e.payload.customerId, e.payload.outcome);
	}
	return totals;
}

export function Title({
	children,
	sub,
	action,
	back = false,
}: {
	children: ReactNode;
	sub?: ReactNode;
	action?: ReactNode;
	back?: boolean;
}) {
	const { back: previous } = useDesk();
	return (
		<div className="nf-row nf-title">
			{back && (
				<button
					type="button"
					className="nf-square"
					onClick={previous}
					aria-label="Back"
				>
					<ArrowLeft />
				</button>
			)}
			<div className="nf-grow">
				<h1 tabIndex={-1}>{children}</h1>
				{sub && <p>{sub}</p>}
			</div>
			{action}
		</div>
	);
}
export function Row({
	icon: Icon,
	tone = "",
	label,
	detail,
	onClick,
	side,
}: {
	icon?: LucideIcon;
	tone?: string;
	label: string;
	detail?: ReactNode;
	side?: ReactNode;
	onClick?: () => void;
}) {
	const content = (
		<>
			{Icon && (
				<span className={`nf-icon ${tone}`}>
					<Icon size={21} />
				</span>
			)}
			<span className="nf-grow">
				<strong>{label}</strong>
				{detail && <small>{detail}</small>}
			</span>
			{side}
			{onClick && <ChevronRight size={17} />}
		</>
	);
	return onClick ? (
		<button type="button" className="nf-row nf-item" onClick={onClick}>
			{content}
		</button>
	) : (
		<div className="nf-row nf-item">{content}</div>
	);
}
export function Find({
	value,
	change,
	label,
}: {
	value: string;
	change: (v: string) => void;
	label: string;
}) {
	return (
		<label className="nf-search nf-grow">
			<Search size={18} />
			<input
				type="search"
				aria-label={label}
				value={value}
				placeholder={label}
				onChange={(e) => change(e.target.value)}
			/>
		</label>
	);
}
export function Chips<T extends string>({
	label,
	options,
	value,
	change,
}: {
	label: string;
	options: readonly { value: T; label: string; count?: number }[];
	value: T;
	change: (value: T) => void;
}) {
	return (
		<fieldset className="nf-chips" aria-label={label}>
			{options.map((option) => (
				<button
					type="button"
					key={option.value}
					aria-pressed={value === option.value}
					onClick={() => change(option.value)}
				>
					{option.label}
					{option.count !== undefined && <span>{option.count}</span>}
				</button>
			))}
		</fieldset>
	);
}
/** Sticky form action that names whatever still blocks it. */
export function Submit({
	children,
	disabled,
	needs = [],
}: {
	children: ReactNode;
	disabled: boolean;
	needs?: (string | false | null | undefined)[];
}) {
	const { busy } = useDesk();
	const hint = useId();
	const missing = needs.filter(Boolean);
	return (
		<div className="nf-sticky">
			{missing.length > 0 && (
				<p className="nf-needs" id={hint}>
					Still needed: {missing.join(", ")}
				</p>
			)}
			<button
				type="submit"
				className="nf-primary"
				disabled={disabled || busy}
				aria-describedby={missing.length ? hint : undefined}
			>
				{children}
			</button>
		</div>
	);
}
export function Empty({ children }: { children: ReactNode }) {
	return <p className="nf-empty">{children}</p>;
}
export function Lock() {
	const { go } = useDesk();
	return (
		<div className="nf-card nf-stack">
			<h2>Check in first</h2>
			<p>
				Confirm your vehicle stock and location to start recording transactions.
			</p>
			<button
				type="button"
				className="nf-primary"
				onClick={() => go("Attendance")}
			>
				Start check-in
			</button>
		</div>
	);
}
export function CustomerSelect({
	selected,
	change,
	owingFirst = false,
}: {
	selected: string;
	change: (v: string) => void;
	owingFirst?: boolean;
}) {
	const { state, go } = useDesk();
	const selectedCustomer = state.customers.find((c) => c.id === selected);
	const prior = selectedCustomer
		? state.invoices.filter((i) => i.customerId === selected).length
		: 0;
	if (selectedCustomer)
		return (
			<div className="nf-row nf-card">
				<div className="nf-grow">
					<strong>{selectedCustomer.name}</strong>
					<small>Outstanding {money(operatingBalance(selectedCustomer))}</small>
					{!!prior && (
						<button
							type="button"
							className="nf-link"
							onClick={() => go("Customer", selected)}
						>
							Previous invoices ({prior})
						</button>
					)}
				</div>
				<button className="nf-link" onClick={() => change("")} type="button">
					Change
				</button>
			</div>
		);
	return <CustomerPicker change={change} owingFirst={owingFirst} />;
}

function CustomerPicker({
	change,
	owingFirst,
}: {
	change: (id: string) => void;
	owingFirst: boolean;
}) {
	const { go } = useDesk();
	const { controls, found } = useCustomerSearch("Find a customer");
	if (owingFirst)
		found.sort((a, b) => operatingBalance(b) - operatingBalance(a));
	return (
		<div className="nf-stack">
			{controls}
			<section className="nf-list">
				{found.map((c) => (
					<Row
						key={c.id}
						label={c.name}
						detail={c.address || c.phone}
						onClick={() => change(c.id)}
						side={
							operatingBalance(c) > 0 ? (
								<small className="nf-due">
									{money(operatingBalance(c))} due
								</small>
							) : undefined
						}
					/>
				))}
				{!found.length && <Empty>No matching customers.</Empty>}
			</section>
			<button
				type="button"
				className="nf-secondary"
				onClick={() => go("Register")}
			>
				Register customer
			</button>
		</div>
	);
}
export function invoiceStatus(i: Invoice) {
	const due = balance(i);
	const free = i.lines.reduce(
		(sum, line) => sum + (line.freeIssue ? line.qty : 0),
		0,
	);
	const discounted = i.lines.some(
		(l) => !l.freeIssue && (l.discountAmount || l.discountBps),
	);
	return [
		i.projected
			? due
				? `${money(due)} due · projected`
				: "Pending confirmation"
			: due
				? `${money(due)} due`
				: i.total === 0
					? "No payment due"
					: i.paid >= i.total
						? "Paid in full"
						: "Settled",
		free && `${free} free`,
		discounted && "Discounted",
	]
		.filter(Boolean)
		.join(" · ");
}

function areaName(customer: Customer) {
	// Imported stops use "Shop name - Locality", including in older offline routes.
	const separator = customer.name.lastIndexOf(" - ");
	const locality = separator > 0 ? customer.name.slice(separator + 3) : "";
	return (customer.area?.trim() || locality.trim()).replace(/\s+/g, " ");
}

export function useCustomerSearch(label: string) {
	const { state } = useDesk();
	const [query, setQuery] = useState("");
	const [area, setArea] = useState("");
	const areas = useMemo(() => {
		const names = new Map<string, string>();
		for (const customer of state.customers) {
			const name = areaName(customer);
			const key = "city:" + name.toLowerCase();
			if (!names.has(key)) names.set(key, name);
		}
		return new Map([...names].sort(([, a], [, b]) => a.localeCompare(b)));
	}, [state.customers]);
	// A refresh can remove the last customer from the selected area.
	const selected = areas.has(area) ? area : "";
	const search = query.trim().toLowerCase();
	const found = state.customers.filter((c) => {
		if (selected && selected !== "city:" + areaName(c).toLowerCase())
			return false;
		return (
			!search ||
			[c.name, c.contactName, c.phone, c.mobile, c.email, c.address, c.id]
				.join(" ")
				.toLowerCase()
				.includes(search)
		);
	});
	const controls = (
		<>
			<Find label={label} value={query} change={setQuery} />
			<label className="nf-area">
				Area
				<select value={selected} onChange={(e) => setArea(e.target.value)}>
					<option value="">All areas</option>
					{[...areas].map(([key, name]) => (
						<option key={key} value={key}>
							{name || "Area not set"}
						</option>
					))}
				</select>
			</label>
		</>
	);
	return { controls, found };
}

export function Amount({
	label,
	value,
	change,
	required = true,
}: {
	label: string;
	value: string;
	change: (v: string) => void;
	required?: boolean;
}) {
	return (
		<label>
			{label} (LKR)
			<input
				required={required}
				inputMode="decimal"
				placeholder="0.00"
				value={value}
				onChange={(e) => change(e.target.value)}
				maxLength={15}
			/>
			{value && cents(value) === null && (
				<small role="alert">
					Use a positive amount with up to two decimals.
				</small>
			)}
		</label>
	);
}
