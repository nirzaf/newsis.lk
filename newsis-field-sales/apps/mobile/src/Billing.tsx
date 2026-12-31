import { validAllocations } from "../../../packages/invoice-holds";
import { rowError } from "../../../packages/sync-status";
import { Native, isAndroid } from "../../../plugins/native";
import { production } from "../../../packages/environment";
import { useState } from "react";
import {
	Banknote,
	ChevronRight,
	MapPin,
	Package,
	Printer,
	ReceiptText,
	RotateCcw,
	Save,
} from "lucide-react";
import type { Line, Product, Invoice } from "../../../packages/contracts";
import {
	balance,
	calculate,
	lineKey,
	sellingPrice,
} from "../../../packages/engine";
import {
	Chips,
	invoiceStatus,
	CustomerSelect,
	day,
	Empty,
	Find,
	Lock,
	money,
	Row,
	shortRef,
	Submit,
	Title,
	useDesk,
	when,
} from "./desk";
import { Barcode, Photo } from "./Capture";
import { CheckoutPayment } from "./CheckoutPayment";
import {
	grant,
	needsDiscount,
	stockLimit,
	shortages,
} from "../../../packages/sale-rules";
import { ApprovalAction, StockWarnings } from "./SaleReview";

import { Stepper, Promotions, discountLabel } from "./LineControls";
function unavailable(p: Product, today: string) {
	if (p.catalogOnly) return "Not on vehicle";
	if (p.expiry && p.expiry < today) return "Expired";
	if (p.stock <= 0) return "Out of stock";
	if (p.price <= 0) return "No approved price";
	return "";
}
export function Catalog({ selling }: { selling: boolean }) {
	const { state, go, cart, update, busy, saveDraft, run, done } = useDesk();
	const [search, setSearch] = useState("");
	const [category, setCategory] = useState("");
	const [cartOnly, setCartOnly] = useState(false);
	const [message, setMessage] = useState("");
	const customer = state.customers.find((c) => c.id === cart.customerId);
	const selected = new Map(cart.lines.map((l) => [lineKey(l), l]));
	const skus = new Set(cart.lines.map((l) => l.sku));
	const groups = Array.from(
		new Set(state.products.map((p) => p.group).filter(Boolean)),
	).sort();
	const offers = state.products.map((p) =>
		selling && customer && p.customerPrices
			? { ...p, price: sellingPrice(p, customer.id) }
			: p,
	);
	const items = offers.filter(
		(p) =>
			(!cartOnly || skus.has(p.sku)) &&
			(!category || p.group === category) &&
			[p.sku, p.name, p.barcode, p.batch]
				.join(" ")
				.toLowerCase()
				.includes(search.trim().toLowerCase()),
	);
	const count = cart.lines.reduce((sum, line) => sum + line.qty, 0);
	const pricing = calculate(cart.lines);
	const today = day();
	function saveLine(line: Line) {
		const key = lineKey(line);
		const lines = selected.has(key)
			? cart.lines.map((current) => (lineKey(current) === key ? line : current))
			: [...cart.lines, line];
		update({ ...cart, lines: lines.filter((l) => l.qty > 0) });
	}
	function setQty(p: Product, qty: number, freeIssue = false) {
		const other =
			selected.get(lineKey({ sku: p.sku, freeIssue: !freeIssue }))?.qty ?? 0;
		const problem = unavailable(p, today);
		if (
			problem ||
			(freeIssue && !p.freeIssueAllowed) ||
			!Number.isSafeInteger(qty) ||
			qty > stockLimit(p, other, freeIssue) ||
			qty < 0
		) {
			setMessage(problem || "Check available vehicle stock.");
			return;
		}
		setMessage("");
		const old = selected.get(lineKey({ sku: p.sku, freeIssue }));
		saveLine(
			old
				? { ...old, qty }
				: {
						sku: p.sku,
						qty,
						price: p.price,
						...(p.caseSize ? { caseSize: p.caseSize } : {}),
						discountBps: 0,
						taxBps: p.taxBps ?? 0,
						...(freeIssue ? { freeIssue: true } : {}),
						...(p.batch ? { batch: p.batch } : {}),
					},
		);
	}
	function scan(value: string) {
		const found = offers.filter((p) => p.barcode === value || p.sku === value);
		setCategory("");
		setCartOnly(false);
		setSearch(value);
		if (!selling) return;
		if (found.length !== 1) {
			setMessage("No unique match. Find the product by name or SKU.");
			return;
		}
		const p = found[0];
		setQty(p, (selected.get(p.sku)?.qty ?? 0) + 1);
	}
	if (selling && !state.sessionId)
		return (
			<>
				<Title>New transaction</Title>
				<Lock />
			</>
		);
	if (selling && !customer)
		return (
			<>
				<Title sub="Choose a customer to begin">New transaction</Title>
				<CustomerSelect
					selected=""
					change={(id) => update({ customerId: id, lines: [] })}
				/>
			</>
		);
	return (
		<>
			<Title
				back={!selling && !state.readOnly}
				sub={selling ? undefined : state.warehouse}
				action={
					selling && count > 0 ? (
						<button
							type="button"
							className="nf-link"
							disabled={busy}
							onClick={() =>
								run(async () => {
									await saveDraft(cart);
									done("Draft saved on this device.", "Home");
								})
							}
						>
							<Save size={18} />
							Save draft
						</button>
					) : undefined
				}
			>
				{selling ? "New transaction" : state.readOnly ? "Products" : "Vehicle stock"}
			</Title>
			<div className="nf-stack">
				<small>
					{state.warehouse} ·{" "}
					{state.downloadedAt
						? "Stock and prices as of " + when(state.downloadedAt)
						: "Refresh for current stock"}
					. ERPNext rechecks availability.
				</small>
				{selling && (
					<CustomerSelect
						selected={cart.customerId}
						change={() => {
							if (
								!count ||
								window.confirm("Clear this cart and choose another customer?")
							)
								update({ customerId: "", lines: [] });
						}}
					/>
				)}
				<div className="nf-row nf-tools">
					<Find
						label="Search products or SKU"
						value={search}
						change={(v) => {
							setMessage("");
							setSearch(v);
						}}
					/>
					<Barcode onCode={scan} />
				</div>
				{(groups.length > 0 || selling) && (
					<Chips
						label="Product group"
						value={cartOnly ? "cart" : `group:${category}`}
						change={(choice) => {
							const inCart = choice === "cart";
							if (inCart) setSearch("");
							setCartOnly(inCart);
							setCategory(inCart ? "" : choice.slice("group:".length));
						}}
						options={[
							{ value: "group:", label: "All" },
							...(selling && (count > 0 || cartOnly)
								? [{ value: "cart", label: "In cart", count }]
								: []),
							...groups.map((g) => ({ value: `group:${g}`, label: g })),
						]}
					/>
				)}
				{message && <p role="alert">{message}</p>}
				<section className="nf-catalog">
					{items.map((p) => {
						const paid = selected.get(p.sku);
						const free = selected.get(lineKey({ sku: p.sku, freeIssue: true }));
						const problem = unavailable(p, today);
						const picked = (paid?.qty ?? 0) + (free?.qty ?? 0);
						return (
							<article
								className={`nf-product${paid || free ? " picked" : ""}`}
								key={p.sku}
							>
								<div className="nf-row">
									{p.image &&
									/^(data:image\/(?:jpeg|png|webp);base64,|\/[^/]|https:\/\/([a-z0-9-]+\.)?newsis\.lk\/)/i.test(
										p.image,
									) ? (
										<img
											loading="lazy"
											alt=""
											src={p.image}
											width="44"
											height="44"
											referrerPolicy="no-referrer"
										/>
									) : (
										<span className="nf-icon">
											<Package size={23} />
										</span>
									)}
									<div className="nf-grow">
										<strong>{p.name}</strong>
										<small>
											{p.sku} · {p.stock} {p.unit}
											{p.caseSize && ` · 1 CS = ${p.caseSize} PCS`}{" "}
											{p.batch && ` · ${p.batch}`}
											{p.expiry && ` · Exp ${p.expiry}`}
											{!problem &&
												!!p.maxDiscountBps &&
												!paid &&
												(p.maxDiscountBps >= 10000
													? " · Discount available"
													: ` · Up to ${p.maxDiscountBps / 100}% off`)}
										</small>
									</div>
								</div>
								{selling && picked > 0 && picked > p.stock && (
									<button type="button" className="nf-link" onClick={() =>
										update({ ...cart, lines: cart.lines.filter((line) => line.sku !== p.sku) })
									}>
										Remove {p.sku} · exceeds vehicle stock
									</button>
								)}
								<div className="nf-offer-line">
									<div className="nf-price">
										<strong>
											{p.price > 0 ? money(p.price) : "No retail price"}
										</strong>
										{!!p.taxBps && <small>{p.taxBps / 100}% tax</small>}
									</div>
									{problem ? (
										<small className="nf-warn">{problem}</small>
									) : (
										selling && (
											<Stepper
												item={p}
												qty={paid?.qty ?? 0}
												max={stockLimit(p, free?.qty ?? 0)}
												change={(n) => setQty(p, n)}
											/>
										)
									)}
									{selling && !problem && (
										<Promotions
											item={p}
											paid={paid}
											free={free}
											change={(qty) => setQty(p, qty, true)}
											save={saveLine}
										/>
									)}
								</div>
							</article>
						);
					})}
				</section>
				{!items.length && (
					<Empty>
						{state.products.length
							? "No products match your filters."
							: "No vehicle products available. Check your assignment and sync."}
						{(search || category || cartOnly) && (
							<button
								type="button"
								className="nf-link"
								onClick={() => {
									setSearch("");
									setCategory("");
									setCartOnly(false);
								}}
							>
								Clear filters
							</button>
						)}
					</Empty>
				)}
				{selling && count > 0 && (
					<div className="nf-sticky">
						<button
							className="nf-primary"
							type="button"
							disabled={busy}
							onClick={() => go("Checkout")}
						>
							<span>Review · {count}</span>
							<strong>{money(pricing.total)}</strong>
							<ChevronRight size={18} />
						</button>
					</div>
				)}
			</div>
		</>
	);
}

export function Summary({ lines, total }: { lines: Line[]; total?: number }) {
	const { state } = useDesk();
	// Historical totals come from ERPNext, including its own rounding and unit precision.
	const pricing = lines.some(
		(line) => line.amount != null || !Number.isInteger(line.qty),
	)
		? null
		: calculate(lines);
	return (
		<section className="nf-card nf-stack">
			{lines.map((line, index) => {
				const p = state.products.find((p) => p.sku === line.sku);
				return (
					<div key={`${lineKey(line)}:${index}`} className="nf-row">
						<div className="nf-grow">
							<strong>{line.itemName || p?.name || line.sku}</strong>
							<small>
								{line.freeIssue ? "Free issue · " : ""}
								{line.qty} {line.unit || p?.unit || "Pcs"} ×{" "}
								{money(line.freeIssue ? 0 : line.price)}{" "}
								{line.batch && `· ${line.batch}`}
							</small>
							{!line.freeIssue && discountLabel(line) && (
								<small className="nf-saving">{discountLabel(line)}</small>
							)}
						</div>
						<strong>
							{line.amount != null
								? money(line.amount)
								: Number.isInteger(line.qty)
									? money(calculate([line]).total)
									: "—"}
						</strong>
					</div>
				);
			})}
			{pricing && (
				<>
					{(pricing.discount > 0 || pricing.tax > 0) && (
						<div className="nf-row">
							Subtotal<span>{money(pricing.subtotal)}</span>
						</div>
					)}
					{pricing.discount > 0 && (
						<div className="nf-row nf-saving">
							Discount<span>− {money(pricing.discount)}</span>
						</div>
					)}
					{pricing.tax > 0 && (
						<div className="nf-row">
							Tax<span>{money(pricing.tax)}</span>
						</div>
					)}
				</>
			)}
			<div className="nf-row nf-total">
				{total === undefined ? "Total" : "Invoice total"}
				<strong>{money(total ?? pricing?.total ?? 0)}</strong>
			</div>
		</section>
	);
}

export function Checkout() {
	const { cart, state } = useDesk();
	const customer = state.customers.find((c) => c.id === cart.customerId);
	if (!state.sessionId) return <Lock />;
	if (!customer || !cart.lines.length)
		return <Empty>Your cart is empty.</Empty>;
	const { total } = calculate(cart.lines);
	const aboveLimit =
		cart.lines.some((line) => {
			const item = state.products.find((p) => p.sku === line.sku);
			return item && needsDiscount(line, item);
		}) && !grant(customer, cart.lines, "discount");
	return (
		<>
			<Title back sub={customer.name}>
				Review invoice
			</Title>
			<StockWarnings />
			{shortages(state.products, cart.lines).length ? (
				<Summary lines={cart.lines} />
			) : aboveLimit ? (
				<>
					<Summary lines={cart.lines} />
					<p role="alert">An item discount exceeds its limit. Go back and edit the discount.</p>
				</>
			) : (
				<CheckoutPayment key={customer.id} customer={customer} total={total}>
					<Summary lines={cart.lines} />
				</CheckoutPayment>
			)}
		</>
	);
}

function ReturnHistory({
	invoice,
	query = "",
}: {
	invoice?: Invoice;
	query?: string;
}) {
	const { state, queue } = useDesk();
	const remote = state.policy?.returnHistory ?? [];
	const rows = remote.map((r) => ({
		...r,
		status:
			r.status === "Approved"
				? "Submitted"
				: r.status === "Pending"
					? "Pending approval"
					: "Rejected",
		error: "",
	}));
	for (const event of state.events) {
		if (event.type !== "return" || remote.some((r) => r.id === event.id))
			continue;
		const q = queue.find((r) => r.id === event.id);
		const p = event.payload;
		const source = state.invoices.find((i) => i.id === p.invoiceId);
		const customerId = source?.customerId ?? p.customerId;
		if (!customerId || !state.customers.some((c) => c.id === customerId))
			continue;
		rows.unshift({
			id: event.id,
			customerId,
			invoiceId: p.invoiceId,
			at: when(event.createdAt),
			status:
				q?.status === "Synced"
					? "Synced · awaiting decision update"
					: q?.status === "Conflict" || q?.status === "Failed"
						? "Failed sync"
						: "Local saved · pending sync",
			note: "",
			category: p.category ?? p.reason,
			warehouse: p.warehouse ?? "",
			error: (q && rowError(q)) ?? "",
			items: [p, ...(p.additionalItems ?? [])].map((i) => ({
				sku: i.sku,
				qty: i.qty,
				freeIssue: !!i.freeIssue,
			})),
		});
	}
	const visible = rows.filter((r) => {
		const customer = state.customers.find((c) => c.id === r.customerId)?.name;
		return (
			(!invoice ||
				[
					invoice.id,
					invoice.reference,
					queue.find((q) => q.id === invoice.id)?.reference,
				].includes(r.invoiceId)) &&
			[
				r.invoiceId,
				r.id,
				r.note,
				customer,
				r.category,
				...r.items.map((i) => i.sku),
			]
				.join(" ")
				.toLowerCase()
				.includes(query.trim().toLowerCase())
		);
	});
	if (!visible.length) return null;
	return (
		<section className="nf-card nf-stack">
			<strong>Market returns</strong>
			{visible.map((r) => (
				<div key={r.id} style={{ overflowWrap: "anywhere" }}>
					<strong>
						{r.status} · {r.note || r.id}
					</strong>
					<small>
						{r.at} · {r.invoiceId || "Without invoice"} · {r.category} ·{" "}
						{r.warehouse}
					</small>
					<small>
						{r.items
							.map(
								(i) => i.sku + (i.freeIssue ? " (free)" : "") + " × " + i.qty,
							)
							.join(", ")}
					</small>
					{r.error && <small role="alert">{r.error}</small>}
				</div>
			))}
		</section>
	);
}

export function History() {
	const { state, go, queue } = useDesk();
	const [query, setQuery] = useState("");
	const matches = state.invoices
		.map((i) => ({
			...i,
			customer: state.customers.find((c) => c.id === i.customerId)?.name,
		}))
		.filter((i) =>
			`${i.customer} ${i.reference} ${i.id} ${when(i.createdAt)} ${i.lines.map((l) => l.sku).join(" ")}`
				.toLowerCase()
				.includes(query.toLowerCase().trim()),
		)
		.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
	return (
		<>
			<Title back>Invoices</Title>
			<div className="nf-stack">
				{state.sessionId && state.policy?.allowUnlinkedReturns !== false && (
					<button
						type="button"
						className="nf-secondary"
						onClick={() => go("Return")}
					>
						Return without invoice
					</button>
				)}
				<Find
					label="Search invoice or customer"
					value={query}
					change={setQuery}
				/>
				<ReturnHistory query={query} />
				<section className="nf-list">
					{matches.map((i) => {
						const row = queue.find(
							(q) =>
								q.status === "Synced" &&
								(q.reference === i.id || q.id === i.id),
						);
						const customer = state.customers.find((c) => c.id === i.customerId);
						return (
							<div key={i.id}>
								<Row
									label={i.customer || shortRef(i.reference)}
									detail={
										<>
											{i.reference} · {when(i.createdAt)}
											<small className={balance(i) > 0 ? "nf-due" : ""}>
												{invoiceStatus(i)}
											</small>
										</>
									}
									onClick={() => go("Receipt", i.id)}
									side={<strong>{money(i.total)}</strong>}
								/>
								{customer && row && state.sessionId && (
									<ApprovalAction
										kind="cancel_invoice"
										customer={customer}
										targetId={row.id}
									/>
								)}
							</div>
						);
					})}
					{!matches.length && (
						<Empty>No matching invoices on this device.</Empty>
					)}
				</section>
			</div>
		</>
	);
}

function pendingReturns(
	state: ReturnType<typeof useDesk>["state"],
	invoiceId: string,
	customerId: string,
) {
	if (state.policy?.pendingReturns)
		return state.policy.pendingReturns.filter(
			(r) => r.invoiceId === invoiceId && r.customerId === customerId,
		);
	return state.events.flatMap((e) =>
		e.type === "return" &&
		e.sessionId === state.sessionId &&
		e.payload.invoiceId === invoiceId &&
		(invoiceId || e.payload.customerId === customerId)
			? [e.payload, ...(e.payload.additionalItems ?? [])].map((part) => ({
					id: e.id,
					sku: part.sku,
					freeIssue: !!part.freeIssue,
					qty: part.qty,
				}))
			: [],
	);
}

function eligibleReturn(
	invoice: Invoice,
	l: Line,
	products: Product[],
	reserved: ReturnType<typeof pendingReturns>,
) {
	if (invoice.returnEligible === false) return 0;
	const item = products.find((p) => p.sku === l.sku);
	if (
		!item ||
		item.catalogOnly ||
		!Number.isSafeInteger(l.qty) ||
		(l.unit && l.unit !== item.unit) ||
		!["pcs", "nos"].includes(item.unit.toLowerCase()) ||
		(!l.freeIssue && l.price <= 0) ||
		invoice.lines.filter((x) => lineKey(x) === lineKey(l)).length !== 1
	)
		return 0;
	const held = reserved.reduce(
		(n, r) => (lineKey(r) === lineKey(l) ? n + r.qty : n),
		0,
	);
	const available = l.qty - (invoice.returned?.[lineKey(l)] ?? 0) - held;
	return Number.isSafeInteger(available) ? Math.max(available, 0) : 0;
}

export function Receipt({ id, fresh }: { id: string; fresh: boolean }) {
	const { state, queue, busy, run, go, print } = useDesk();
	const [attempted, setAttempted] = useState(false);
	const [invoiceAttempt, setInvoiceAttempt] = useState(false);
	const [sent, setSent] = useState(false);
	const source = queue.find((q) => q.id === id || q.reference === id)?.id ?? id;
	const event = state.events.find((e) => e.id === source);
	const invoice = state.invoices.find((i) => i.id === id);
	const reserved = invoice
		? pendingReturns(state, invoice.id, invoice.customerId)
		: [];
	const payment = event?.type === "payment" ? event.payload : undefined;
	const customer = state.customers.find(
		(c) => c.id === (invoice?.customerId || payment?.customerId),
	);
	const row = queue.find((q) => q.id === source);
	const clearance = state.report?.receipts?.[source];
	if (row?.issue === "damaged" || (payment && !validAllocations(payment)))
		return <Empty>Keep this record. Contact support before printing.</Empty>;
	if (!invoice && !payment)
		return <Empty>Record unavailable on this device.</Empty>;
	const duplicate = !fresh || attempted;
	const toVisit = !!state.sessionId && !!customer;
	return (
		<>
			<Title back sub={customer?.name}>
				{invoice ? "Invoice" : "Payment receipt"}
			</Title>
			<div className="nf-stack">
				<section className="nf-card">
					<strong>{row?.reference || invoice?.reference || id}</strong>
					<small>
						{row && !row.reference ? "Provisional · " : ""}
						{row?.status || "ERPNext"} ·{" "}
						{when(invoice?.createdAt || event?.createdAt || Date.now())}
					</small>
					{row?.reference && invoice && (
						<small>
							Mobile ·{" "}
							{event?.type === "sale"
								? event.payload.reference
								: invoice.reference}
						</small>
					)}
				</section>
				{event && (
					<div className="nf-pair">
						{event && (
							<button
								type="button"
								className="nf-primary"
								disabled={busy}
								onClick={() => {
									if (
										duplicate &&
										!window.confirm("Print a copy marked as a duplicate?")
									)
										return;
									setAttempted(true);
									setSent(false);
									run(async () => {
										await print(source, duplicate, "receipt");
										setSent(true);
									});
								}}
							>
								<Printer size={20} />
								{duplicate ? "Reprint copy" : "Print receipt"}
							</button>
						)}
						{event?.type === "sale" && (
							<button
								type="button"
								className="nf-secondary"
								disabled={busy}
								onClick={() => {
									const copy = !fresh || invoiceAttempt;
									if (copy && !window.confirm("Print a duplicate invoice?"))
										return;
									setInvoiceAttempt(true);
									setSent(false);
									run(async () => {
										await print(source, copy, "invoice");
										setSent(true);
									});
								}}
							>
								<Printer size={20} />
								{!fresh || invoiceAttempt ? "Reprint invoice" : "Print invoice"}
							</button>
						)}
					</div>
				)}
				{event && (
					<small>
						Receipt ·{" "}
						{`CX80B ${localStorage.getItem("ns-paper") === "58" || (!localStorage.getItem("ns-paper") && state.policy?.paperWidth === 58) ? 58 : 80} mm`}
						{event.type === "sale" ? " · Invoice · Epson LQ-310" : ""}
					</small>
				)}
				{invoice && !event && invoice.serverDue != null && (
					<button
						type="button"
						className="nf-secondary"
						disabled={busy}
						onClick={() =>
							run(async () => {
								await print(invoice.id, true, "invoice");
								setSent(true);
							})
						}
					>
						<Printer size={20} />
						Print invoice copy
					</button>
				)}
				{invoice &&
					customer &&
					!state.readOnly &&
					state.policy?.share &&
					invoice.serverDue != null &&
					!invoice.projected &&
					(isAndroid || !!navigator.share) && (
						<button
							type="button"
							className="nf-secondary"
							disabled={busy}
							onClick={() => {
								const { reference, total } = invoice;
								if (
									!window.confirm(
										"Share only the invoice number and total with the intended recipient?",
									)
								)
									return;
								run(async () => {
									if (isAndroid)
										await Native.shareInvoice({ reference, total });
									else
										await navigator.share({
											text: `NEWSIS ${production ? "" : "TRAINING ONLY · "}Invoice ${reference} · ${money(total)}`,
										});
								});
							}}
						>
							Share invoice summary · WhatsApp or email
						</button>
					)}
				{payment &&
					customer &&
					!state.readOnly &&
					state.policy?.share &&
					row?.status === "Synced" &&
					row.reference &&
					(isAndroid || !!navigator.share) && (
						<button
							type="button"
							className="nf-secondary"
							disabled={busy}
							onClick={() => {
								if (
									!window.confirm(
										"Share the receipt reference and amount only with the intended recipient?",
									)
								)
									return;
								run(async () => {
									if (isAndroid) await Native.shareReceipt({ id: source });
									else
										await navigator.share({
											title: "NEWSIS receipt",
											text: `NEWSIS ${production ? "" : "TRAINING ONLY · "}Receipt ${row.reference} · ${money(payment.amount)}${payment.method === "Cash" ? "" : " · Subject to finance clearance"}`,
										});
								});
							}}
						>
							Share receipt · WhatsApp or email
						</button>
					)}
				{sent && <p role="status">Print request sent.</p>}
				{fresh && customer && toVisit && (
					<button
						type="button"
						className="nf-secondary"
						onClick={() => go("Visit", customer.id)}
					>
						<MapPin size={20} />
						Record visit outcome
					</button>
				)}
				{(event?.type === "sale" || event?.type === "payment") &&
					event.payload.payments?.map((part) => (
						<div key={part.method} className="nf-card nf-row">
							{part.method} ·{" "}
							{clearance?.[part.method] ??
								(part.method === "Cash"
									? row?.reference
										? "posted"
										: "pending"
									: "check finance clearance")}
							<strong>{money(part.amount)}</strong>
						</div>
					))}
				{invoice && (
					<>
						<Summary lines={invoice.lines} total={invoice.total} />
						<div className="nf-card nf-stack">
							<div className="nf-row">
								{invoice.projected ? "Recorded · pending" : "Paid"}
								<strong>{money(invoice.paid)}</strong>
							</div>
							{reserved.map((request) => (
								<small key={request.id + lineKey(request)}>
									Pending inspection · {request.sku}{" "}
									{request.freeIssue ? "(Free issue) " : ""}× {request.qty}
								</small>
							))}
							{invoice.lines.map((l) =>
								invoice.returned?.[lineKey(l)] &&
								Number.isFinite(invoice.returned[lineKey(l)]) ? (
									<div key={lineKey(l)} className="nf-row">
										<span>
											Returned · {l.sku} {l.freeIssue ? "(Free issue) " : ""}×{" "}
											{invoice.returned[lineKey(l)]}
										</span>
										{l.amount == null && (
											<strong>
												−{" "}
												{money(
													calculate([
														{ ...l, qty: invoice.returned[lineKey(l)] },
													]).total,
												)}
											</strong>
										)}
									</div>
								) : null,
							)}
							<div className="nf-row">
								{(invoice.outstanding ?? 0) < 0 ? (
									<>
										Credit balance
										<strong>{money(-(invoice.outstanding ?? 0))}</strong>
									</>
								) : (
									<>
										{invoice.projected ? "Projected balance" : "Outstanding"}
										<strong>{money(balance(invoice))}</strong>
									</>
								)}
							</div>
						</div>
					</>
				)}
				{payment && (
					<section className="nf-card nf-stack">
						<div className="nf-row">
							{payment.method}
							<strong>{money(payment.amount)}</strong>
						</div>
						{!row?.reference && (
							<p>
								Payment recorded on this device. Awaiting ERPNext confirmation.
							</p>
						)}
						{payment.allocations.map((a) => (
							<div key={a.invoiceId} className="nf-row">
								{state.invoices.find((i) => i.id === a.invoiceId)?.reference ||
									a.invoiceId}
								<strong>{money(a.amount)}</strong>
							</div>
						))}
						{clearance?.[payment.method] && (
							<p>Finance status · {clearance[payment.method]}</p>
						)}
						{payment.method !== "Cash" && !clearance && (
							<p>
								Subject to finance verification. Check the register for
								clearance.
							</p>
						)}
					</section>
				)}
				{invoice && <ReturnHistory invoice={invoice} />}
				{invoice && state.sessionId && balance(invoice) > 0 && (
					<button
						type="button"
						className="nf-secondary"
						onClick={() => go("Collections", invoice.customerId)}
					>
						<Banknote />
						Collect payment
					</button>
				)}
				{invoice &&
					state.sessionId &&
					(invoice.lines.some(
						(l) => eligibleReturn(invoice, l, state.products, reserved) > 0,
					) ? (
						<button
							type="button"
							className="nf-secondary"
							onClick={() => go("Return", invoice.id)}
						>
							<RotateCcw />
							Return products
						</button>
					) : (
						<p>
							No eligible vehicle items remain. Contact the office for other
							returns.
						</p>
					))}
				<button
					type="button"
					className="nf-secondary"
					onClick={() => go("History")}
				>
					<ReceiptText />
					All invoices
				</button>
			</div>
		</>
	);
}

type ReturnInput = import("../../../packages/contracts").Payloads["return"];
const returnReasons = [
	"Damage",
	"Expiry",
	"Incorrect item",
	"Leaking / packaging defect",
	"Near expiry",
	"Customer complaint / quality issue",
	"Unsold stock",
	"Manufacturing defect",
	"Other",
] as const;

export function ReturnPage({ id }: { id: string }) {
	const { state, run, dispatch, done } = useDesk();
	const invoice = state.invoices.find((i) => i.id === id);
	const [customerId, setCustomer] = useState("");
	const [key, setKey] = useState("");
	const [inspection, setInspection] = useState(false);
	const [extras, setExtras] = useState<Record<string, string>>({});
	const [qty, setQty] = useState("1");
	const [reason, setReason] = useState("");
	const [category, setCategory] =
		useState<NonNullable<ReturnInput["category"]>>("Other");
	const [condition, setCondition] =
		useState<NonNullable<ReturnInput["condition"]>>("Good");
	const [resolution, setResolution] =
		useState<NonNullable<ReturnInput["resolution"]>>("credit");
	const [photo, setPhoto] = useState("");
	if (!state.sessionId) return <Lock />;
	if (id && !invoice)
		return <Empty>Invoice unavailable. Refresh your invoices.</Empty>;
	if (!invoice && state.policy?.allowUnlinkedReturns === false)
		return <Empty>Open the original invoice to request a return.</Empty>;
	const customer = invoice?.customerId || customerId;
	const lines: Line[] =
		invoice?.lines ??
		state.products
			.filter(
				(p) =>
					!p.catalogOnly &&
					["pcs", "nos"].includes(p.unit.toLowerCase()) &&
					sellingPrice(p, customer) > 0,
			)
			.map((p) => ({
				sku: p.sku,
				itemName: p.name,
				qty: 0,
				price: sellingPrice(p, customer),
				discountBps: 0,
				taxBps: 0,
			}));
	const reserved = pendingReturns(state, id, customer);
	const remaining = (line: Line) =>
		invoice
			? eligibleReturn(invoice, line, state.products, reserved)
			: reserved.some((r) => r.sku === line.sku)
				? 0
				: Math.min(100000, Math.floor(1_000_000_000 / line.price));
	const line = lines.find((l) => lineKey(l) === key);
	const others =
		invoice && line && state.policy?.returnWarehouses
			? lines.filter((l) => lineKey(l) !== key && remaining(l) > 0)
			: [];
	const additionalItems = others
		.filter((l) => extras[lineKey(l)])
		.map((l) => ({
			sku: l.sku,
			qty: Number(extras[lineKey(l)]),
			freeIssue: !!l.freeIssue,
		}));
	const destinations = state.policy?.returnWarehouses;
	const warehouse =
		destinations?.[condition === "Good" && inspection ? "Damaged" : condition];
	const canRefund =
		!additionalItems.length &&
		state.policy?.allowReturnRefunds !== false &&
		!line?.freeIssue &&
		(!invoice || (invoice.outstanding ?? balance(invoice)) === 0);
	const validQty =
		!!line &&
		Number.isSafeInteger(Number(qty)) &&
		Number(qty) > 0 &&
		Number(qty) <= remaining(line);
	const notes = reason.trim() || (category !== "Other" ? category : "");
	const canSubmit =
		(!state.policy?.returnWarehouses || !!warehouse) &&
		additionalItems.length <= 19 &&
		(!additionalItems.length || resolution === "credit") &&
		others.every(
			(l) =>
				!extras[lineKey(l)] ||
				(Number.isSafeInteger(Number(extras[lineKey(l)])) &&
					Number(extras[lineKey(l)]) > 0 &&
					Number(extras[lineKey(l)]) <= remaining(l)),
		) &&
		(category !== "Other" || notes.toLowerCase() !== "other") &&
		customer &&
		line &&
		validQty &&
		notes &&
		(resolution !== "refund" || canRefund);
	function resetProduct(value: string) {
		setKey(value);
		setExtras({});
		setQty("1");
		setPhoto("");
		setResolution("credit");
	}
	return (
		<>
			<Title
				back
				sub={invoice ? invoice.reference : "Management approval required"}
			>
				{invoice ? "Record return" : "Return without invoice"}
			</Title>
			{invoice && (
				<p>
					Draft · {state.customers.find((c) => c.id === customer)?.name} ·{" "}
					{when(invoice.createdAt)}
				</p>
			)}
			{!invoice && (
				<CustomerSelect
					selected={customerId}
					change={(value) => {
						setCustomer(value);
						resetProduct("");
						setCategory("Other");
						setCondition("Good");
						setReason("");
					}}
				/>
			)}
			{customer && (
				<form
					className="nf-stack"
					onSubmit={(e) => {
						e.preventDefault();
						if (!canSubmit || !line) return;
						run(async () => {
							await dispatch("return", {
								invoiceId: id,
								customerId: customer,
								...(warehouse ? { warehouse } : {}),
								...(additionalItems.length ? { additionalItems } : {}),
								sku: line.sku,
								...(line.freeIssue ? { freeIssue: true } : {}),
								qty: Number(qty),
								reason: notes,
								category,
								condition,
								resolution,
								damaged: condition !== "Good",
								...(photo ? { photo } : {}),
							});
							done(
								"Return saved for inspection. Stock and balances are unchanged.",
								invoice ? "Receipt" : "History",
								id,
							);
						});
					}}
				>
					<div className="nf-card nf-stack">
						<label>
							Product
							<select
								value={key}
								onChange={(e) => resetProduct(e.target.value)}
								required
							>
								<option value="">Select a product</option>
								{lines.map((l, i) => (
									<option
										key={`${lineKey(l)}:${i}`}
										value={lineKey(l)}
										disabled={remaining(l) <= 0}
									>
										{l.sku} ·{" "}
										{l.freeIssue
											? "Free issue · "
											: discountLabel(l)
												? `${discountLabel(l)} · `
												: ""}
										{l.itemName ||
											state.products.find((p) => p.sku === l.sku)?.name}
										{invoice
											? ` · ${remaining(l)} eligible`
											: !remaining(l)
												? " · Pending inspection"
												: ""}
									</option>
								))}
							</select>
						</label>
						<label>
							Quantity
							<input
								type="number"
								inputMode="numeric"
								required
								min="1"
								step="1"
								max={line ? remaining(line) : undefined}
								value={qty}
								onChange={(e) => setQty(e.target.value)}
							/>
						</label>
						{others.length > 0 && (
							<fieldset className="nf-stack">
								<legend>Additional items · same reason and condition</legend>
								{others.map((l) => (
									<label key={lineKey(l)}>
										{l.sku} {l.itemName} {l.freeIssue ? "(free)" : ""} ·{" "}
										{remaining(l)} eligible
										<input
											type="number"
											inputMode="numeric"
											min="1"
											max={remaining(l)}
											step="1"
											placeholder="Leave blank to skip"
											value={extras[lineKey(l)] ?? ""}
											onChange={(e) => {
												setExtras({ ...extras, [lineKey(l)]: e.target.value });
												setResolution("credit");
											}}
										/>
									</label>
								))}
							</fieldset>
						)}
						<label>
							Return reason
							<select
								value={category}
								onChange={(e) => {
									const value =
										returnReasons.find((x) => x === e.target.value) ?? "Other";
									setCategory(value);
									setInspection(false);
									setCondition(
										value === "Expiry"
											? "Expired"
											: [
														"Damage",
														"Manufacturing defect",
														"Near expiry",
														"Leaking / packaging defect",
														"Customer complaint / quality issue",
													].includes(value)
												? "Damaged"
												: "Good",
									);
								}}
							>
								{returnReasons
									.filter(
										(v) =>
											v !== "Unsold stock" || state.policy?.allowUnsoldReturns,
									)
									.map((value) => (
										<option key={value}>{value}</option>
									))}
							</select>
						</label>
						{![
							"Damage",
							"Expiry",
							"Manufacturing defect",
							"Near expiry",
							"Leaking / packaging defect",
							"Customer complaint / quality issue",
						].includes(category) && (
							<>
								<strong>Condition</strong>
								<Chips
									label="Product condition"
									options={[
										{ value: "Good", label: "Good" },
										{ value: "Damaged", label: "Damaged" },
										{ value: "Expired", label: "Expired" },
									]}
									value={condition}
									change={(v) => {
										setInspection(false);
										setCondition(v);
									}}
								/>
							</>
						)}
						<label>
							{category === "Other" ? "Reason" : "Notes (optional)"}
							<textarea
								required={category === "Other"}
								maxLength={500}
								value={reason}
								onChange={(e) => setReason(e.target.value)}
							/>
						</label>
						{condition !== "Good" && (
							<small>Keep these items separate from saleable stock.</small>
						)}
						<label>
							Authorized destination
							<select
								required
								value={warehouse ?? condition}
								onChange={(e) =>
									setInspection(e.target.value === destinations?.Damaged)
								}
							>
								<option value={destinations?.[condition] ?? condition}>
									{destinations?.[condition] ??
										(condition === "Good"
											? "Assigned vehicle after inspection"
											: "Configured non-sellable warehouse")}
								</option>
								{condition === "Good" && destinations?.Damaged && (
									<option value={destinations.Damaged}>
										{destinations.Damaged} · Inspection only
									</option>
								)}
							</select>
						</label>
						{warehouse === "" && (
							<p role="alert">
								Ask the office to configure a return warehouse.
							</p>
						)}
						<Photo
							label="Photograph return (optional)"
							value={photo}
							onChange={setPhoto}
						/>
						{photo && (
							<button
								type="button"
								className="nf-link"
								onClick={() => setPhoto("")}
							>
								Remove photo
							</button>
						)}
					</div>
					<div className="nf-card nf-stack">
						<label>
							Settlement after inspection
							<select
								value={resolution}
								onChange={(e) =>
									setResolution(
										e.target.value as NonNullable<ReturnInput["resolution"]>,
									)
								}
							>
								<option value="credit">
									{line?.freeIssue
										? "Return free item · no credit"
										: "Credit note"}
								</option>
								{canRefund && <option value="refund">Cash refund</option>}
								{!additionalItems.length &&
									state.policy?.allowReplacements !== false && (
										<option value="replacement">
											Replace with the same product
										</option>
									)}
							</select>
						</label>
						{!canRefund && !additionalItems.length &&
							!line?.freeIssue &&
							state.policy?.allowReturnRefunds !== false && (
								<small>Cash refunds require a paid invoice.</small>
							)}
						<small>
							{additionalItems.length > 0 && "Multiple items require one credit note. "}
							Wait for approval before issuing cash or a replacement. Only
							inspected and approved items can return to stock.
						</small>
					</div>
					<Submit
						disabled={!canSubmit}
						needs={[
							!line && "product",
							line && !validQty && `a quantity from 1 to ${remaining(line)}`,
							!notes && "reason",
						]}
					>
						Confirm return
					</Submit>
				</form>
			)}
		</>
	);
}
