import { useState } from "react";
import {
	Banknote,
	ChevronRight,
	Minus,
	Package,
	Plus,
	Printer,
	ReceiptText,
	RotateCcw,
	Save,
	ShoppingBag,
	Trash2,
} from "lucide-react";
import type { Line, Product } from "../../../packages/contracts";
import { balance, calculate } from "../../../packages/engine";
import {
	Amount,
	cents,
	CustomerSelect,
	day,
	Empty,
	Find,
	Lock,
	money,
	Row,
	Title,
	useDesk,
	when,
} from "./desk";
import { Barcode, Photo } from "./Capture";

function Stepper({
	item,
	qty,
	change,
}: {
	item: Product;
	qty: number;
	change: (num: number) => void;
}) {
	if (!qty)
		return (
			<button
				type="button"
				className="nf-add"
				disabled={item.stock <= 0}
				aria-label={`Add ${item.name}`}
				onClick={() => change(1)}
			>
				<Plus size={20} />
				Add
			</button>
		);
	return (
		<div className="nf-stepper">
			<button
				type="button"
				aria-label={`Decrease ${item.name}`}
				onClick={() => change(qty - 1)}
			>
				{qty === 1 ? <Trash2 size={18} /> : <Minus size={18} />}
			</button>
			<input
				aria-label={`Quantity ${item.sku}`}
				inputMode="numeric"
				type="number"
				step={1}
				min={0}
				max={item.stock}
				key={qty}
				defaultValue={qty}
				onFocus={(e) => e.target.select()}
				onKeyDown={(e) => {
					if (e.key === "Enter") e.currentTarget.blur();
				}}
				onBlur={(e) => {
					const n = e.target.valueAsNumber;
					if (Number.isSafeInteger(n) && n >= 0 && n <= item.stock) change(n);
					else e.target.value = String(qty);
				}}
			/>
			<button
				type="button"
				aria-label={`Increase ${item.name}`}
				disabled={qty >= item.stock}
				onClick={() => change(qty + 1)}
			>
				<Plus size={18} />
			</button>
		</div>
	);
}

export function Catalog({ selling }: { selling: boolean }) {
	const { state, go, cart, update, busy, saveDraft, run, done } = useDesk();
	const [search, setSearch] = useState("");
	const [category, setCategory] = useState("");
	const [cartOnly, setCartOnly] = useState(false);
	const [message, setMessage] = useState("");
	const customer = state.customers.find((c) => c.id === cart.customerId);
	const quantities = new Map(cart.lines.map((l) => [l.sku, l.qty]));
	const groups = Array.from(
		new Set(state.products.map((p) => p.group).filter(Boolean)),
	).sort();
	const items = state.products.filter(
		(p) =>
			(!cartOnly || quantities.has(p.sku)) &&
			(!category || p.group === category) &&
			[p.sku, p.name, p.barcode, p.batch]
				.join(" ")
				.toLowerCase()
				.includes(search.trim().toLowerCase()),
	);
	const count = cart.lines.reduce((sum, line) => sum + line.qty, 0);
	const pricing = calculate(cart.lines);
	const today = day();
	function setQty(p: Product, qty: number) {
		setMessage("");
		if (!Number.isSafeInteger(qty) || qty > p.stock || qty < 0) {
			setMessage("Check available vehicle stock.");
			return;
		}
		const lines = cart.lines.filter((line) => line.sku !== p.sku);
		if (qty > 0)
			lines.push({
				sku: p.sku,
				qty,
				price: p.price,
				discountBps: p.discountBps ?? 0,
				taxBps: p.taxBps ?? 0,
				...(p.batch ? { batch: p.batch } : {}),
			});
		update({ ...cart, lines });
	}
	function scan(value: string) {
		const found = state.products.filter(
			(p) => p.barcode === value || p.sku === value,
		);
		setCategory("");
		setCartOnly(false);
		setSearch(value);
		if (!selling) return;
		if (found.length !== 1) {
			setMessage("No unique match. Find the product by name or SKU.");
			return;
		}
		const p = found[0];
		if (p.expiry && p.expiry < today) {
			setMessage("This batch has expired.");
			return;
		}
		if (p.price <= 0) {
			setMessage("No approved price.");
			return;
		}
		setQty(p, (quantities.get(p.sku) || 0) + 1);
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
				back={!selling}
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
				{selling ? "New sale" : "Vehicle stock"}
			</Title>
			<div className="nf-stack">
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
				<div className="nf-row">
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
				<div className="nf-row">
					{groups.length > 0 && (
						<select
							value={category}
							aria-label="Product group"
							onChange={(e) => setCategory(e.target.value)}
						>
							<option value="">All groups</option>
							{groups.map((g) => (
								<option key={g}>{g}</option>
							))}
						</select>
					)}
					{selling && (
						<button
							type="button"
							className="nf-link"
							aria-pressed={cartOnly}
							onClick={() => {
								setCartOnly(!cartOnly);
								setSearch("");
								setCategory("");
							}}
						>
							<ShoppingBag size={18} />
							{cartOnly ? "All products" : `Cart (${count})`}
						</button>
					)}
				</div>
				{message && <p role="alert">{message}</p>}
				<section className="nf-catalog">
					{items.map((p) => {
						const qty = quantities.get(p.sku) || 0;
						const problem =
							p.expiry && p.expiry < today
								? "Expired"
								: p.stock <= 0
									? "Out of stock"
									: selling && p.price <= 0
										? "No approved price"
										: "";
						return (
							<article className="nf-product" key={p.sku}>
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
											{p.sku} · {p.stock} {p.unit} {p.batch && ` · ${p.batch}`}
											{p.expiry && ` · Exp ${p.expiry}`}
										</small>
									</div>
								</div>
								<div className="nf-row">
									<div className="nf-grow">
										<strong>{money(p.price)}</strong>
										{!!p.discountBps && (
											<small>{p.discountBps / 100}% off</small>
										)}
										{!!p.taxBps && <small>{p.taxBps / 100}% tax</small>}
									</div>
									{problem ? (
										<small className="nf-warn">{problem}</small>
									) : (
										selling && (
											<Stepper
												item={p}
												qty={qty}
												change={(n) => setQty(p, n)}
											/>
										)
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
					</Empty>
				)}
				{selling && (
					<div className="nf-sticky">
						<button
							className="nf-primary"
							type="button"
							disabled={!count || busy}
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

function Summary({ lines }: { lines: Line[] }) {
	const { state } = useDesk();
	const pricing = calculate(lines);
	return (
		<section className="nf-card nf-stack">
			{lines.map((line) => {
				const p = state.products.find((p) => p.sku === line.sku);
				return (
					<div key={line.sku} className="nf-row">
						<div className="nf-grow">
							<strong>{p?.name || line.sku}</strong>
							<small>
								{line.qty} × {money(line.price)}{" "}
								{line.batch && `· ${line.batch}`}
							</small>
						</div>
						<strong>{money(calculate([line]).total)}</strong>
					</div>
				);
			})}
			<hr />
			<div className="nf-row">
				Subtotal<span>{money(pricing.subtotal)}</span>
			</div>
			<div className="nf-row">
				Discount<span>− {money(pricing.discount)}</span>
			</div>
			<div className="nf-row">
				Tax<span>{money(pricing.tax)}</span>
			</div>
			<div className="nf-row nf-total">
				Total<strong>{money(pricing.total)}</strong>
			</div>
		</section>
	);
}

export function Checkout() {
	const { cart, update, state, dispatch, done, run, busy } = useDesk();
	const [method, setMethod] = useState("Cash");
	const [input, setInput] = useState("");
	const customer = state.customers.find((c) => c.id === cart.customerId);
	const { total } = calculate(cart.lines);
	const cash =
		method === "Cash" ? total : method === "Credit" ? 0 : cents(input);
	if (!state.sessionId) return <Lock />;
	if (!customer || !cart.lines.length)
		return <Empty>Your cart is empty.</Empty>;
	const valid =
		cash !== null &&
		cash >= 0 &&
		cash <= total &&
		(method !== "Mixed" || (cash > 0 && cash < total));
	const owing = total - (cash ?? 0);
	const remaining = Math.max(0, customer.creditLimit - customer.outstanding);
	const exceeds = owing > remaining;
	return (
		<>
			<Title back sub={customer.name}>
				Review invoice
			</Title>
			<form
				className="nf-stack"
				onSubmit={(e) => {
					e.preventDefault();
					if (!valid || exceeds || cash === null || busy) return;
					run(async () => {
						const event = await dispatch("sale", {
							...cart,
							cash,
							total,
							reference: "",
						});
						update({ customerId: "", lines: [] });
						done(
							"Invoice saved. You can print now.",
							"Receipt",
							event.id,
							true,
						);
					});
				}}
			>
				<Summary lines={cart.lines} />
				<section className="nf-card nf-stack">
					<h2>Payment</h2>
					<div className="nf-segment">
						{["Cash", "Credit", "Mixed"].map((key) => (
							<button
								type="button"
								key={key}
								aria-pressed={method === key}
								onClick={() => setMethod(key)}
							>
								{key}
							</button>
						))}
					</div>
					{method === "Mixed" && (
						<Amount label="Cash received" value={input} change={setInput} />
					)}
					{method === "Mixed" && !valid && (
						<small role="alert">
							Enter a cash amount between zero and the total.
						</small>
					)}
					{valid && (
						<div className="nf-row">
							On credit<strong>{money(owing)}</strong>
						</div>
					)}
					{method !== "Cash" && (
						<p className={exceeds ? "nf-warn" : ""}>
							Available credit · {money(remaining)}
						</p>
					)}
					{exceeds && valid && (
						<p role="alert">
							Over the customer's credit limit. Increase the cash payment.
						</p>
					)}
				</section>
				<div className="nf-sticky">
					<button
						type="submit"
						className="nf-primary"
						disabled={!valid || exceeds || busy}
					>
						Confirm sale · {money(total)}
					</button>
				</div>
			</form>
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
							label={i.customer || i.reference}
							detail={`${i.reference} · ${when(i.createdAt)}`}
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

export function Receipt({ id, fresh }: { id: string; fresh: boolean }) {
	const { state, queue, busy, run, go, print } = useDesk();
	const [attempted, setAttempted] = useState(false);
	const [sent, setSent] = useState(false);
	const source = queue.find((q) => q.id === id || q.reference === id)?.id ?? id;
	const event = state.events.find((e) => e.id === source);
	const invoice = state.invoices.find((i) => i.id === id);
	const payment = event?.type === "payment" ? event.payload : undefined;
	const customer = state.customers.find(
		(c) => c.id === (invoice?.customerId || payment?.customerId),
	);
	const row = queue.find((q) => q.id === source);
	if (!invoice && !payment)
		return <Empty>Record unavailable on this device.</Empty>;
	const duplicate = !fresh || attempted;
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
						<small>Mobile · {event?.type === "sale" ? event.payload.reference : invoice.reference}</small>
					)}
				</section>
				{invoice && (
					<>
						<Summary lines={invoice.lines} />
						<div className="nf-card nf-stack">
							<div className="nf-row">
								Paid<strong>{money(invoice.paid)}</strong>
							</div>
							{invoice.lines.map((l) =>
								invoice.returned?.[l.sku] ? (
									<div key={l.sku} className="nf-row">
										<span>
											Returned · {l.sku} × {invoice.returned[l.sku]}
										</span>
										<strong>
											−{" "}
											{money(
												calculate([{ ...l, qty: invoice.returned[l.sku] }])
													.total,
											)}
										</strong>
									</div>
								) : null,
							)}
							<div className="nf-row">
								Outstanding<strong>{money(balance(invoice))}</strong>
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
						{payment.allocations.map((a) => (
							<div key={a.invoiceId} className="nf-row">
								{state.invoices.find((i) => i.id === a.invoiceId)?.reference ||
									a.invoiceId}
								<strong>{money(a.amount)}</strong>
							</div>
						))}
						{payment.method !== "Cash" && (
							<p>
								Subject to finance verification. Check the register for
								clearance.
							</p>
						)}
					</section>
				)}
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
				{sent && <p role="status">Print request sent.</p>}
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
				{invoice && state.sessionId && (
					<button
						type="button"
						className="nf-secondary"
						onClick={() => go("Return", invoice.id)}
					>
						<RotateCcw />
						Return products
					</button>
				)}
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
	const { state, run, busy, dispatch, done } = useDesk();
	const invoice = state.invoices.find((i) => i.id === id);
	const [sku, setSku] = useState("");
	const [qty, setQty] = useState("1");
	const [reason, setReason] = useState("");
	const [damaged, setDamaged] = useState(false);
	const [photo, setPhoto] = useState("");
	if (!invoice || !state.sessionId) return <Lock />;
	const remaining = (l: Line) => l.qty - (invoice.returned?.[l.sku] ?? 0);
	const line = invoice.lines.find((l) => l.sku === sku);
	const canSubmit =
		line &&
		Number.isSafeInteger(Number(qty)) &&
		Number(qty) > 0 &&
		Number(qty) <= remaining(line) &&
		reason.trim() &&
		(!damaged || photo);
	return (
		<>
			<Title back sub={invoice.reference}>
				Record return
			</Title>
			<form
				className="nf-card nf-stack"
				onSubmit={(e) => {
					e.preventDefault();
					if (!canSubmit) return;
					run(async () => {
						await dispatch("return", {
							invoiceId: id,
							sku,
							qty: Number(qty),
							reason: reason.trim(),
							damaged,
							...(damaged ? { photo } : {}),
						});
						done("Return saved for reconciliation.", "Receipt", id);
					});
				}}
			>
				<label>
					Product
					<select
						value={sku}
						onChange={(e) => {
							setSku(e.target.value);
							setQty("1");
						}}
						required
					>
						<option value="">Select a line</option>
						{invoice.lines.map((l) => (
							<option key={l.sku} value={l.sku} disabled={remaining(l) <= 0}>
								{l.sku} · {state.products.find((p) => p.sku === l.sku)?.name} ·{" "}
								{remaining(l)} eligible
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
					<Photo label="Photograph damage" value={photo} onChange={setPhoto} />
				)}
				<button
					type="submit"
					className="nf-primary"
					disabled={busy || !canSubmit}
				>
					Confirm return
				</button>
			</form>
		</>
	);
}
