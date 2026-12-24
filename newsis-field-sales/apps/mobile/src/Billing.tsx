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
	sessionTotals,
	shortRef,
	Submit,
	Title,
	useDesk,
	when,
} from "./desk";
import { Barcode, Photo } from "./Capture";
import { CheckoutPayment } from "./CheckoutPayment";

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
			qty + other > p.stock ||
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
				<Title>New sale</Title>
				<Lock />
			</>
		);
	if (selling && !customer)
		return (
			<>
				<Title sub="Choose a customer to begin">New sale</Title>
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
				{selling ? "New sale" : state.readOnly ? "Products" : "Vehicle stock"}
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
												max={p.stock - (free?.qty ?? 0)}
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
							<span>Review sale · {count}</span>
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
	return (
		<>
			<Title back sub={customer.name}>
				Review invoice
			</Title>
			<CheckoutPayment key={customer.id} customer={customer} total={total}>
				<Summary lines={cart.lines} />
			</CheckoutPayment>
		</>
	);
}

export function History() {
	const { state, go } = useDesk();
	const [query, setQuery] = useState("");
	const matches = state.invoices
		.map((i) => ({
			...i,
			customer: state.customers.find((c) => c.id === i.customerId)?.name,
		}))
		.filter((i) =>
			`${i.customer} ${i.reference}`
				.toLowerCase()
				.includes(query.toLowerCase().trim()),
		)
		.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
	return (
		<>
			<Title back>Invoices</Title>
			<div className="nf-stack">
				<Find
					label="Search invoice or customer"
					value={query}
					change={setQuery}
				/>
				<section className="nf-list">
					{matches.map((i) => (
						<Row
							key={i.id}
							label={i.customer || shortRef(i.reference)}
							detail={
								<>
									{shortRef(i.reference)} · {when(i.createdAt)}
									<small className={balance(i) > 0 ? "nf-due" : ""}>
										{invoiceStatus(i)}
									</small>
								</>
							}
							onClick={() => go("Receipt", i.id)}
							side={<strong>{money(i.total)}</strong>}
						/>
					))}
					{!matches.length && (
						<Empty>No matching invoices on this device.</Empty>
					)}
				</section>
			</div>
		</>
	);
}

function eligibleReturn(invoice: Invoice, l: Line, products: Product[]) {
	if (invoice.returnEligible === false) return 0;
	const item = products.find((p) => p.sku === l.sku);
	if (
		!item ||
		item.catalogOnly ||
		!Number.isSafeInteger(l.qty) ||
		(l.unit && l.unit !== item.unit) ||
		item.unit.toLowerCase() !== "pcs" ||
		(!l.freeIssue && l.price <= 0) ||
		invoice.lines.filter((x) => lineKey(x) === lineKey(l)).length !== 1
	)
		return 0;
	const available = l.qty - (invoice.returned?.[lineKey(l)] ?? 0);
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
	const payment = event?.type === "payment" ? event.payload : undefined;
	const customer = state.customers.find(
		(c) => c.id === (invoice?.customerId || payment?.customerId),
	);
	const row = queue.find((q) => q.id === source);
	const clearance = state.report?.receipts?.[source];
	if (!invoice && !payment)
		return <Empty>Record unavailable on this device.</Empty>;
	const duplicate = !fresh || attempted;
	const toVisit =
		!!state.sessionId &&
		!!customer &&
		!sessionTotals(state).visited.has(customer.id);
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
										await print(source, duplicate);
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
						Receipt · CX80B 80 mm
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
							Share invoice summary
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
						(l) => eligibleReturn(invoice, l, state.products) > 0,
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

export function ReturnPage({ id }: { id: string }) {
	const { state, run, dispatch, done } = useDesk();
	const invoice = state.invoices.find((i) => i.id === id);
	const [key, setKey] = useState("");
	const [qty, setQty] = useState("1");
	const [reason, setReason] = useState("");
	const [damaged, setDamaged] = useState(false);
	const [photo, setPhoto] = useState("");
	if (!invoice || !state.sessionId) return <Lock />;
	const remaining = (l: Line) => eligibleReturn(invoice, l, state.products);
	const line = invoice.lines.find((l) => lineKey(l) === key);
	const canSubmit =
		line &&
		Number.isSafeInteger(Number(qty)) &&
		Number(qty) > 0 &&
		Number(qty) <= remaining(line) &&
		reason.trim() &&
		(!damaged || photo);
	return (
		<>
			<Title back sub={shortRef(invoice.reference)}>
				Record return
			</Title>
			<form
				className="nf-stack"
				onSubmit={(e) => {
					e.preventDefault();
					if (!canSubmit) return;
					run(async () => {
						await dispatch("return", {
							invoiceId: id,
							sku: line.sku,
							...(line.freeIssue ? { freeIssue: true } : {}),
							qty: Number(qty),
							reason: reason.trim(),
							damaged,
							...(damaged ? { photo } : {}),
						});
						done("Return saved for reconciliation.", "Receipt", id);
					});
				}}
			>
				<div className="nf-card nf-stack">
					<label>
						Product
						<select
							value={key}
							onChange={(e) => {
								setKey(e.target.value);
								setQty("1");
							}}
							required
						>
							<option value="">Select a line</option>
							{invoice.lines.map((l) => (
								<option
									key={lineKey(l)}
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
										state.products.find((p) => p.sku === l.sku)?.name}{" "}
									· {remaining(l)} eligible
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
					<label>
						Reason
						<textarea
							required
							maxLength={500}
							value={reason}
							onChange={(e) => setReason(e.target.value)}
						/>
					</label>
					<label className="nf-check">
						<input
							type="checkbox"
							checked={damaged}
							onChange={(e) => setDamaged(e.target.checked)}
						/>
						Damaged · hold for inspection
					</label>
					{damaged && (
						<Photo
							label="Photograph damage"
							value={photo}
							onChange={setPhoto}
						/>
					)}
				</div>
				<Submit
					disabled={!canSubmit}
					needs={[
						!line && "product",
						line &&
							!(Number(qty) > 0 && Number(qty) <= remaining(line)) &&
							`a quantity from 1 to ${remaining(line)}`,
						!reason.trim() && "reason",
						damaged && !photo && "damage photo",
					]}
				>
					Confirm return
				</Submit>
			</form>
		</>
	);
}
