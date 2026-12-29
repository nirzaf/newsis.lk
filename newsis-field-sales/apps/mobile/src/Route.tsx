import { stopId, visits } from "../../../packages/visits";
import { salesDay } from "../../../packages/reporting";
import { operatingBalance } from "../../../packages/payments";
import { DashboardSummary } from "./Reports";
import { currentFix } from "../../../packages/location";
import { useState } from "react";
import { useForm } from "@tanstack/react-form";
import {
	Banknote,
	ChevronRight,
	ClipboardCheck,
	Mail,
	MapPin,
	Navigation,
	Package,
	Phone,
	Plus,
	ShoppingBag,
	Store,
	Truck,
	UserRound,
	UserRoundPlus,
} from "lucide-react";
import type { Customer, Payloads } from "../../../packages/contracts";
import { calculate } from "../../../packages/engine";
import {
	observations,
	OutletChoice,
	OutletLocation,
	OutletLookup,
	VisitObservations,
	VisitSummary,
} from "./Outlet";
import {
	Amount,
	Chips,
	invoiceStatus,
	cents,
	Empty,
	labels,
	Lock,
	money,
	Row,
	sessionTotals,
	shortRef,
	Submit,
	Title,
	useCustomerSearch,
	useDesk,
	when,
} from "./desk";
import { Barcode, Location, Photo, type Fix } from "./Capture";
import { attendanceQR } from "./attendanceQR";

function TourDetails() {
	const { state } = useDesk();
	const { driver, helper } = state.policy ?? {};
	const start =
		state.sessionId &&
		state.events.find(
			(e) => e.type === "checkin" && e.sessionId === state.sessionId,
		);
	return (
		<>
			<p>
				<Truck size={18} /> {state.warehouse || "No vehicle assigned"}
			</p>
			{driver && <p>Driver · {driver}</p>}
			{helper && <p>Helper · {helper}</p>}
			{start && <p>Tour started · {when(start.createdAt)}</p>}
		</>
	);
}

function stopDetail(stop: number | undefined, customer: Customer) {
	const location = customer.address || customer.phone;
	if (!stop) return location;
	return location ? `Stop ${stop} · ${location}` : `Stop ${stop}`;
}

export function Home() {
	const { state, go, cart } = useDesk();
	const totals = sessionTotals(state);
	const active = !!state.sessionId;
	const remaining = [];
	for (const [index, customer] of state.customers.entries()) {
		if (totals.visited.has(customer.id)) continue;
		remaining.push({ customer, stop: index + 1 });
		if (remaining.length === 5) break;
	}
	const reminders = new Map<string, string>();
	for (const e of visits(state.events)) {
		if (e.route && e.route !== state.route) continue;
		if (e.payload.followUp) reminders.set(e.payload.customerId, e.payload.followUp);
		else reminders.delete(e.payload.customerId);
	}
	const open = cart.lines.length
		? state.customers.find((c) => c.id === cart.customerId)
		: undefined;
	return (
		<>
			<Title
				sub={new Date().toLocaleDateString("en-GB", {
					weekday: "long",
					day: "numeric",
					month: "long",
					timeZone: "Asia/Colombo",
				})}
			>
				Hello, {state.salesperson.split(" ")[0]}
			</Title>
			{!state.readOnly && state.customers.map(c => {
				const day = reminders.get(c.id);
				return day && <button type="button" className="nf-card" key={c.id} onClick={() => go("Customer", c.id)}>
					{day <= salesDay() ? "Follow-up due" : "Follow-up"} · {day} · {c.name}
				</button>;
			})}
			{!!state.policy?.notices?.length && (
				<details className="nf-card">
					<summary>
						Approval updates ·{" "}
						{state.policy.notices.filter((n) => n.state === "Pending").length}{" "}
						pending
					</summary>
					{state.policy.notices.map((n) => (
						<div key={n.id} className="nf-stack">
							<strong>
								{n.kind.replaceAll("_", " ")} · {n.state}
							</strong>
							<small>
								{n.id} · {n.at}
							</small>
							{n.reason && <p>{n.reason}</p>}
						</div>
					))}
				</details>
			)}
			<div className="nf-columns">
				<div className="nf-stack">
					<section className="nf-route">
						<svg
							aria-hidden="true"
							className="nf-path"
							viewBox="0 0 180 158"
							fill="none"
						>
							<g stroke="currentColor" opacity=".18" strokeWidth="2">
								<path d="M39 0 0 94M95 0 29 158M154 0 88 158M20 11 180 79M10 101 160 158M33 42 180 104M115 127 179 26" />
								<path
									d="M65 0 19 112 59 129M131 0 90 99 145 119 180 132M0 29 180 105M92 9 180 48M141 65 164 6"
									strokeWidth="9"
								/>
							</g>
							<path
								stroke="currentColor"
								strokeWidth="3"
								strokeDasharray="4 7"
								strokeLinecap="round"
								d="M0 118 Q26 136 54 98 T100 89 Q127 108 134 63"
							/>
							<circle
								cx="54"
								cy="98"
								r="6"
								fill="currentColor"
								stroke="#114d44"
								strokeWidth="3"
							/>
							<path d="M135 65 Q103 33 135 26 Q167 33 135 65" fill="#f9ce70" />
							<circle cx="135" cy="40" r="5" fill="#114d44" />
						</svg>
						<div className="nf-kicker">Today's route</div>
						<h2>{state.route || "No route assigned"}</h2>
						<TourDetails />
						<div className="nf-row">
							<span>
								{totals.visited.size} of {state.customers.length} stops visited
							</span>
							<strong>{active ? "On duty" : "Off duty"}</strong>
						</div>
						<progress
							max={state.customers.length || 1}
							value={totals.visited.size}
							aria-label="Route completion"
						/>
						<button
							type="button"
							onClick={() => go(active ? "Customers" : "Attendance")}
						>
							{active ? "View route" : "Check in"}
							<ChevronRight size={20} />
						</button>
					</section>
					{active && open && (
						<div className="nf-list nf-resume">
							<Row
								icon={ShoppingBag}
								tone="amber"
								label={
									cart.order ? "Continue open order" : "Continue open sale"
								}
								detail={`${open.name} · ${money(calculate(cart.lines).total)}`}
								onClick={() => go("Sell")}
							/>
						</div>
					)}
					<div className="nf-card nf-summary">
						<div>
							<small>
								Sales · {totals.count}{" "}
								{totals.count === 1 ? "invoice" : "invoices"}
							</small>
							<strong>{money(totals.sales)}</strong>
						</div>
						<div>
							<small>Cash collected</small>
							<strong>{money(totals.cash)}</strong>
						</div>
					</div>
					<div className="nf-actions">
						<button type="button" onClick={() => go("Register")}>
							<UserRoundPlus />
							Add customer
						</button>
						<button type="button" onClick={() => go("Stock")}>
							<Package />
							Vehicle stock
						</button>
						<button type="button" onClick={() => go("History")}>
							<ClipboardCheck />
							Invoices
						</button>
					</div>
				</div>
				<div className="nf-stack">
					<DashboardSummary />
					<div className="nf-row">
						<h2>Next stops</h2>
						<button
							className="nf-link"
							type="button"
							onClick={() => go("Customers")}
						>
							View all
						</button>
					</div>
					<div className="nf-list">
						{remaining.map(({ customer: c, stop }) => (
							<Row
								key={c.id}
								icon={Store}
								label={c.name}
								detail={stopDetail(stop, c)}
								onClick={() => go("Customer", c.id)}
							/>
						))}
						{!remaining.length && (
							<Empty>
								{state.customers.length
									? "All stops have a visit outcome."
									: "No stops assigned to this route."}
							</Empty>
						)}
					</div>
					{active && (
						<button
							type="button"
							className="nf-secondary"
							onClick={() => go("Attendance")}
						>
							Reconcile & check out
						</button>
					)}
				</div>
			</div>
		</>
	);
}

export function Attendance() {
	const { state } = useDesk();
	const [chosen, select] = useState("");
	if (state.readOnly)
		return <Empty>Attendance is unavailable in browse mode.</Empty>;
	// A background assignment refresh must also invalidate unsaved evidence.
	return (
		<TourForm
			key={JSON.stringify([state.route, state.warehouse, state.sessionId])}
			chosen={chosen}
			select={select}
		/>
	);
}

function TourForm({
	chosen,
	select,
}: {
	chosen: string;
	select: (route: string) => void;
}) {
	const { state, queue, dispatch, done, busy, run, chooseRoute, online, demo } =
		useDesk();
	const closing = !!state.sessionId;
	const multiple = !closing && (state.routes?.length ?? 0) > 1;
	const locked =
		!!state.draft || queue.some((q) => q.status !== "Synced") || !online;
	const [fix, setFix] = useState<Fix>();
	const [photo, setPhoto] = useState("");
	const [qrProof, setProof] = useState<Payloads["checkin"]["qrProof"]>();
	const routeReady = !multiple || chosen === state.route;
	const allowQR = routeReady && state.policy?.qr === true;
	const [stock, setStock] = useState<Record<string, string>>({});
	const [confirmed, setConfirmed] = useState(false);
	const [cash, setCash] = useState("");
	const [remark, setRemark] = useState("");
	const totals = sessionTotals(state);
	const products = state.products.filter(
		(p) =>
			p.stock !== 0 ||
			state.events.some(
				(e) =>
					e.type === "sale" &&
					e.sessionId === state.sessionId &&
					e.payload.lines.some((l) => l.sku === p.sku),
			),
	);
	const counted = products.filter(
		(p) =>
			stock[p.sku]?.trim() &&
			/^\d+$/.test(stock[p.sku]) &&
			Number.isSafeInteger(Number(stock[p.sku])),
	).length;
	const counting = Object.values(stock).some((v) => v.trim());
	const countOk = !closing || !counting || counted === products.length;
	const [locating, locatingNow] = useState(false);
	const [locationError, showLocationError] = useState("");
	async function evidenceAtCapture(value: string) {
		setPhoto(value);
		setFix(undefined);
		showLocationError("");
		if (!value) return;
		if (demo) {
			setFix({ latitude: 7.2906, longitude: 80.6337, accuracy: 10 });
			return;
		}
		locatingNow(true);
		try {
			setFix(await currentFix(false));
		} catch {
			showLocationError(
				"Location unavailable. Enable precise location and retake the selfie.",
			);
		} finally {
			locatingNow(false);
		}
	}
	const variance = products.some(
		(p) => stock[p.sku] && Number(stock[p.sku]) !== p.stock,
	);
	const handover = cents(cash);
	const difference = handover === null ? null : handover - totals.cash;
	const needRemark = closing && (variance || !!difference);
	const canSubmit =
		routeReady &&
		state.route &&
		state.warehouse &&
		confirmed &&
		!!photo &&
		fix &&
		(!closing ||
			(countOk && handover !== null && (!needRemark || remark.trim())));
	return (
		<>
			<Title back sub={state.route}>
				{closing ? "End tour & check out" : "Check in & start tour"}
			</Title>
			<form
				className="nf-stack"
				onSubmit={(e) => {
					e.preventDefault();
					if (!canSubmit || !fix || busy) return;
					run(async () => {
						const evidence = {
							...fix,
							...(photo ? { photo } : {}),
							...(allowQR && qrProof ? { qrProof } : {}),
						};
						if (closing && handover !== null) {
							const end = await dispatch("checkout", {
								...evidence,
								stock: counting
									? Object.fromEntries(
											state.products.map((p) => [
												p.sku,
												Number(stock[p.sku] || 0),
											]),
										)
									: {},
								cash: handover,
								remark: remark.trim(),
							});
							done(
								`Tour ended · ${when(end.createdAt)}. Check-out saved.`,
								"Home",
							);
						} else {
							await dispatch("checkin", {
								route: state.route,
								...evidence,
								stock: Object.fromEntries(
									state.products.map((p) => [
										p.sku,
										stock[p.sku]?.trim()
											? Number(stock[p.sku])
											: Math.max(0, p.stock),
									]),
								),
							});
							done("Check-in saved. Billing is open.", "Home");
						}
					});
				}}
			>
				{multiple && (
					<section className="nf-card nf-stack">
						<label>
							Today's route
							<select
								required
								disabled={busy}
								value={chosen === state.route ? chosen : ""}
								onChange={(e) => {
									const name = e.target.value;
									select("");
									setConfirmed(false);
									setProof(undefined);
									setPhoto("");
									setFix(undefined);
									if (name)
										run(async () => {
											await chooseRoute(name);
											select(name);
										});
								}}
							>
								<option value="">Choose a route</option>
								{state.routes?.map((name) => (
									<option key={name} disabled={locked && name !== state.route}>
										{name}
									</option>
								))}
							</select>
						</label>
						<p>
							{state.route} · {state.customers.length}{" "}
							{state.customers.length === 1 ? "customer" : "customers"} loaded
						</p>
						<small>
							{locked
								? "Connect, clear any draft and sync to switch routes."
								: "Your selection stays locked until checkout."}
						</small>
					</section>
				)}
				{routeReady && (
					<section className="nf-card nf-stack">
						<h2>Tour assignment</h2>
						<TourDetails />
						<small>
							{totals.visited.size} of {state.customers.length} stops visited
						</small>
					</section>
				)}
				{closing && (
					<div className="nf-card nf-stack">
						<h2>Session summary</h2>
						{queue.some((q) => q.status !== "Synced") && (
							<p role="status" className="nf-warn">
								Pending transactions will stay on this device and sync in order
								after checkout.
							</p>
						)}
						<div className="nf-row">
							Sales · {totals.count}{" "}
							{totals.count === 1 ? "invoice" : "invoices"}
							<strong>{money(totals.sales)}</strong>
						</div>
						<div className="nf-row">
							Cash collected<strong>{money(totals.cash)}</strong>
						</div>
						<div className="nf-row">
							Bank & cheque records<strong>{money(totals.other)}</strong>
						</div>
						<div className="nf-row">
							Items returned<strong>{totals.returns}</strong>
						</div>
						<div className="nf-row">
							Awaiting sync
							<strong>
								{queue.filter((q) => q.status !== "Synced").length}
							</strong>
						</div>
						<Amount label="Cash handed over" value={cash} change={setCash} />
						{difference !== null && difference !== 0 && (
							<p className="nf-warn">
								Cash {difference > 0 ? "excess" : "shortage"} of{" "}
								{money(Math.abs(difference))}
							</p>
						)}
					</div>
				)}
				<div className="nf-card nf-stack">
					<div className="nf-row">
						<h2>
							{closing ? "Count remaining stock (optional)" : "Opening stock"}
						</h2>
						<small>
							{closing
								? `${counted} of ${products.length} counted`
								: `${products.length} ${products.length === 1 ? "product" : "products"}`}
						</small>
					</div>
					<small>
						{closing
							? "Leave all counts blank to skip the closing count."
							: "Confirm the expected quantities or enter a different physical count for review."}
					</small>
					{!products.length && (
						<p>No products loaded. Check your vehicle assignment.</p>
					)}
					{products.map((p) => (
						<div key={p.sku} className="nf-row">
							<div className="nf-grow">
								<strong>{p.name}</strong>
								<small>
									{p.sku} · {p.stock} {p.unit}
									{closing ? " expected" : ""}
								</small>
								{closing &&
									stock[p.sku] &&
									Number(stock[p.sku]) !== p.stock && (
										<small className="nf-warn">
											Difference {Number(stock[p.sku]) - p.stock}
										</small>
									)}
							</div>
							{
								<input
									required={closing && counting}
									placeholder={closing ? "—" : String(Math.max(0, p.stock))}
									className="nf-count"
									aria-label={`Count ${p.sku}`}
									inputMode="numeric"
									pattern="[0-9]+"
									maxLength={7}
									value={stock[p.sku] ?? ""}
									onChange={(e) =>
										setStock({ ...stock, [p.sku]: e.target.value })
									}
								/>
							}
						</div>
					))}
					<label className="nf-check">
						<input
							type="checkbox"
							required
							checked={confirmed}
							onChange={(e) => setConfirmed(e.target.checked)}
						/>
						I confirm the {closing ? "cash handover" : "opening vehicle stock"}.
					</label>
					{closing && (
						<label>
							{needRemark
								? "Explain the difference for review"
								: "Closing notes (optional)"}
							<textarea
								maxLength={500}
								required={needRemark}
								value={remark}
								onChange={(e) => setRemark(e.target.value)}
							/>
						</label>
					)}
				</div>
				<fieldset
					disabled={!routeReady || locating}
					className="nf-card nf-stack"
				>
					<h2>Attendance</h2>
					<p>Take a selfie. Your location will be recorded at capture.</p>
					<Photo
						label="Take a selfie"
						value={photo}
						onChange={evidenceAtCapture}
						selfie
					/>
					{locating && <p role="status">Getting your location…</p>}
					{locationError && <p role="alert">{locationError}</p>}
					{fix && (
						<small role="status">
							GPS captured · ±{Math.ceil(fix.accuracy)} m
						</small>
					)}
					{allowQR && (
						<div className="nf-row">
							<div className="nf-grow">
								<strong>Attendance QR (optional)</strong>
								<small aria-live="polite">
									{qrProof
										? `Scanned · ${when(qrProof.scannedAt)}. A wrong code will block sync.`
										: "Scan only the QR for this route."}
								</small>
							</div>
							{qrProof ? (
								<button
									type="button"
									className="nf-link"
									onClick={() => setProof(undefined)}
								>
									Remove scan
								</button>
							) : (
								<Barcode
									onCode={(code) =>
										run(async () => {
											setProof(await attendanceQR(code, state));
										})
									}
								/>
							)}
						</div>
					)}
				</fieldset>
				<Submit
					disabled={!canSubmit}
					needs={[
						(!state.route || !state.warehouse) &&
							"an assigned route and vehicle",
						multiple && chosen !== state.route && "today's route",
						closing && handover === null && "cash handed over",
						closing && !countOk && "stock count",
						!confirmed && "stock confirmation",
						needRemark && !remark.trim() && "a reason for the difference",
						!photo && "selfie",
						!fix && "GPS location",
					]}
				>
					{closing ? "Confirm check-out" : "Confirm check-in"}
				</Submit>
			</form>
		</>
	);
}

import { OutletActions } from "./Outlet";
import {
	duplicateOutlet,
	nextStop,
	unsuccessful,
	validBr,
	validNic,
	visitCode,
	visitOptions,
	type VisitOption,
} from "../../../packages/outlets";

function visitLabel(visit: Payloads["visit"]) {
	return visit.reasonCode
		? unsuccessful[visit.reasonCode]
		: visit.outcome === "stock_available" || visit.outcome === "non_usable"
			? unsuccessful[visit.outcome]
			: labels[visit.outcome];
}

export function Directory() {
	const { state, go } = useDesk();
	const { controls, found } = useCustomerSearch(
		"Search name, phone or address",
	);
	const [filter, setFilter] = useState<
		"Route order" | "Not visited" | "Outstanding" | "A–Z"
	>("Route order");
	const [outside, setOutside] = useState("");
	const stops = new Map(state.customers.map((c, i) => [c.id, i + 1]));
	const visited = new Map<
		string,
		{
			outcome: Payloads["visit"]["outcome"];
			label: string;
			arrival: string;
			departure: string;
			order: number;
		}
	>();
	let order = 0;
	if (state.sessionId && !state.readOnly) {
		for (const event of visits(state.events)) {
			if (event.type !== "visit" || event.sessionId !== state.sessionId)
				continue;
			const { customerId, outcome, arrival } = event.payload;
			visited.set(customerId, {
				outcome,
				label: visitLabel(event.payload),
				arrival,
				departure: event.createdAt,
				order: ++order,
			});
		}
	}
	const approved =
		state.policy?.approvedVisits?.filter(
			(id) => !visited.has(id) && !stops.has(id),
		) ?? [];
	if (state.sessionId && !state.readOnly && approved.includes(outside)) {
		return (
			<Visit
				customer={{
					id: outside,
					name: outside,
					phone: "",
					address: "",
					creditLimit: 0,
					outstanding: 0,
				}}
				outside
				onClose={() => setOutside("")}
			/>
		);
	}
	const matches = found.filter((c) =>
		filter === "Not visited"
			? !visited.has(c.id)
			: filter === "Outstanding"
				? operatingBalance(c) > 0
				: true,
	);
	if (filter === "A–Z") matches.sort((a, b) => a.name.localeCompare(b.name));
	return (
		<>
			<Title
				sub={`${state.route} · ${matches.length} ${matches.length === 1 ? "customer" : "customers"}`}
				action={
					!state.readOnly && (
						<button
							type="button"
							className="nf-primary"
							onClick={() => go("Register")}
						>
							<Plus size={18} />
							Add
						</button>
					)
				}
			>
				Customers
			</Title>
			<div className="nf-stack">
				{controls}
				<OutletActions />
				{!!state.sessionId &&
					!state.readOnly &&
					approved.map((id) => (
						<button
							type="button"
							key={id}
							className="nf-secondary"
							onClick={() => setOutside(id)}
						>
							Approved visit · {id}
						</button>
					))}
				{!state.readOnly && (
					<Chips
						label="Filter customers"
						value={filter}
						change={setFilter}
						options={[
							{ value: "Route order", label: "Route order" },
							{
								value: "Not visited",
								label: "Not visited",
								count: found.filter((c) => !visited.has(c.id)).length,
							},
							{
								value: "Outstanding",
								label: "Outstanding",
								count: found.filter((c) => operatingBalance(c) > 0).length,
							},
							{ value: "A–Z", label: "A–Z" },
						]}
					/>
				)}
				<section className="nf-list">
					{matches.map((c) => {
						const visit = visited.get(c.id);
						const outcome = visit?.outcome || "unvisited";
						return (
							<Row
								key={c.id}
								icon={Store}
								label={c.name}
								detail={
									<>
										{stopDetail(stops.get(c.id), c)}
										{!state.readOnly && (
											<span className={`nf-outcome ${outcome}`}>
												{visit?.label ?? labels[outcome]}
											</span>
										)}
										{visit && (
											<span>
												Visit {visit.order} · Arrived {when(visit.arrival)}
												{" · "}Left {when(visit.departure)}
											</span>
										)}
									</>
								}
								onClick={() => go("Customer", c.id)}
								side={
									!state.readOnly && operatingBalance(c) > 0 ? (
										<small className="nf-due">
											{money(operatingBalance(c))} due
										</small>
									) : undefined
								}
							/>
						);
					})}
					{!matches.length && <Empty>No customers match this view.</Empty>}
				</section>
			</div>
		</>
	);
}

export function Register() {
	const { dispatch, run, done, state } = useDesk();
	const [photo, setPhoto] = useState("");
	const [fix, setFix] = useState<Fix>();
	const [duplicate, setDuplicate] = useState(false);
	const [reason, setReason] = useState("");
	const [location, setLocation] = useState({ district: "", town: "" });
	const form = useForm({
		defaultValues: {
			name: "",
			address: "",
			address2: "",
			category: "",
			channel: "",
			phone: "",
			contactName: "",
			mobile: "",
			email: "",
			nic: "",
			brNumber: "",
		},
		onSubmit: ({ value }) => {
			if (!fix || !photo) return;
			run(async () => {
				const {
					name,
					address,
					address2,
					category,
					channel,
					phone,
					contactName,
					mobile,
					email,
				} = value;
				const nic = value.nic.trim().toUpperCase();
				const brNumber = value.brNumber.trim().toUpperCase();
				if (nic && !validNic(nic))
					throw new Error(
						"Check the NIC. Enter 12 digits or 9 digits followed by V or X.",
					);
				if (brNumber && !validBr(brNumber))
					throw new Error(
						"Check the BR number. Include a digit and use 4 to 40 letters, digits, spaces, slashes or hyphens.",
					);
				const match = duplicateOutlet(state, { ...value, nic, brNumber });
				setDuplicate(match);
				if (
					match &&
					(!reason.trim() || state.policy?.duplicateApproval === false)
				)
					throw new Error(
						"An outlet with matching details already exists. Check the customer list or request approval.",
					);
				const event = await dispatch("customer", {
					...(nic ? { nic } : {}),
					...(brNumber ? { brNumber } : {}),
					...(match ? { duplicateReason: reason.trim() } : {}),
					name: name.trim(),
					phone: phone.trim(),
					...(mobile.trim() ? { mobile: mobile.trim() } : {}),
					...(email.trim() ? { email: email.trim() } : {}),
					contactName: contactName.trim(),
					address: address.trim(),
					...(address2.trim() ? { address2: address2.trim() } : {}),
					...location,
					...(category ? { category } : {}),
					...(channel ? { channel } : {}),
					...fix,
					photo,
					id: "",
					creditLimit: 0,
					outstanding: 0,
				});
				if (match || state.policy?.outletApproval)
					done(
						"Outlet request saved. Sync and wait for office approval.",
						"Customers",
					);
				else
					done(
						"Customer saved. Sync to check for duplicates and refresh credit details.",
						"Customer",
						event.payload.id || event.id,
					);
			});
		},
	});
	if (!state.sessionId)
		return (
			<>
				<Title back>Add customer</Title>
				<Lock />
			</>
		);
	return (
		<>
			<Title back sub={state.route}>
				Add customer
			</Title>
			<OutletLookup />
			<form
				className="nf-stack"
				onSubmit={(e) => {
					e.preventDefault();
					void form.handleSubmit();
				}}
			>
				<div className="nf-card nf-stack">
					<h2>Outlet details</h2>
					<small>
						Cash purchases can start immediately. Matching registrations need
						approval.
					</small>
					{(
						[
							"name",
							"contactName",
							"phone",
							"mobile",
							"email",
							"address",
							"address2",
						] as const
					).map((name) => (
						<form.Field key={name} name={name}>
							{(f) => (
								<label>
									{
										{
											name: "Business name",
											contactName: "Contact name / owner (required)",
											mobile: "Mobile number (optional)",
											email: "Email (optional)",
											phone: "Contact phone",
											address: "Street address · line 1",
											address2: "Address line 2 (optional)",
										}[name]
									}
									<input
										required={
											name === "name" ||
											name === "contactName" ||
											name === "address" ||
											name === "phone"
										}
										type={
											name === "email"
												? "email"
												: name === "mobile" || name === "phone"
													? "tel"
													: "text"
										}
										autoCapitalize={name === "email" ? "none" : "words"}
										pattern={
											name === "phone" || name === "mobile"
												? "[+0-9 \\-]{10,18}"
												: undefined
										}
										maxLength={name === "phone" || name === "mobile" ? 18 : 140}
										value={f.state.value}
										onChange={(e) => f.handleChange(e.target.value)}
									/>
								</label>
							)}
						</form.Field>
					))}
					<OutletLocation onChange={setLocation} />
					{(
						[
							["category", "Category", state.policy?.categories],
							["channel", "Channel", state.policy?.channels],
						] as const
					).map(([key, label, options]) => (
						<form.Field key={key} name={key}>
							{(f) => (
								<OutletChoice
									label={label}
									options={options}
									value={f.state.value}
									change={f.handleChange}
								/>
							)}
						</form.Field>
					))}
					{state.policy?.identification !== false && (
						<details>
							<summary className="nf-link">
								NIC or business registration (optional)
							</summary>
							<small>
								With permission, enter numbers only. Do not photograph identity
								documents.
							</small>
							{(["nic", "brNumber"] as const).map((key) => (
								<form.Field key={key} name={key}>
									{(f) => (
										<label>
											{key === "nic"
												? "Owner NIC (optional)"
												: "Business registration number (optional)"}
											<input
												type="password"
												autoComplete="off"
												maxLength={key === "nic" ? 12 : 40}
												value={f.state.value}
												onChange={(e) => f.handleChange(e.target.value)}
											/>
										</label>
									)}
								</form.Field>
							))}
						</details>
					)}
				</div>
				<div className="nf-card nf-stack">
					<p>
						Take a shop photo with permission. Capture the required GPS pin at
						the shop entrance.
					</p>
					<Photo label="Take shop photo" onChange={setPhoto} value={photo} />
					<Location value={fix} onChange={setFix} />
					{fix && (
						<a
							className="shop-pin"
							href={`https://www.google.com/maps/search/?api=1&query=${fix.latitude},${fix.longitude}`}
							target="_blank"
							rel="noreferrer"
						>
							View shop pin in Google Maps ↗ · {fix.latitude.toFixed(5)},{" "}
							{fix.longitude.toFixed(5)}
						</a>
					)}
				</div>
				{duplicate && state.policy?.duplicateApproval !== false && (
					<label className="nf-card">
						Why register this possible duplicate?
						<textarea
							maxLength={500}
							value={reason}
							onChange={(e) => setReason(e.target.value)}
						/>
						<small>
							Leave out ID numbers. A manager must approve this registration
							before sale.
						</small>
					</label>
				)}
				<Submit
					disabled={!fix || !photo || !location.town}
					needs={[!location.town && "district and city", !photo && "shop photo", !fix && "GPS location"]}
				>
					{state.policy?.outletApproval || (duplicate && reason.trim())
						? "Request outlet approval"
						: "Save customer"}
				</Submit>
			</form>
		</>
	);
}

function Contact({ customer: c }: { customer: Customer }) {
	const coords =
		c.latitude != null && c.longitude != null
			? [c.latitude, c.longitude].join(",")
			: c.address;
	return (
		<div className="nf-list nf-contact">
			{c.contactName && (
				<div className="nf-row nf-item">
					<UserRound size={19} />
					<span className="nf-grow">
						<small>Contact person</small>
						<strong>{c.contactName}</strong>
					</span>
				</div>
			)}
			{[c.phone, c.mobile].map((number, i) =>
				number && (i === 0 || number !== c.phone) ? (
					<a
						key={number}
						className="nf-row nf-item"
						href={`tel:${number.replace(/[^+0-9]/g, "")}`}
					>
						<Phone size={19} />
						<span className="nf-grow">
							<small>{i === 0 ? "Phone" : "Mobile"}</small>
							<strong>{number}</strong>
						</span>
						<span className="nf-go">Call</span>
					</a>
				) : null,
			)}
			{c.email && (
				<a
					className="nf-row nf-item"
					href={`mailto:${encodeURIComponent(c.email).replace("%40", "@")}`}
				>
					<Mail size={19} />
					<span className="nf-grow">
						<small>Email</small>
						<strong>{c.email}</strong>
					</span>
					<span className="nf-go">Write</span>
				</a>
			)}
			{coords && (
				<a
					className="nf-row nf-item"
					href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(coords)}`}
					target="_blank"
					rel="noreferrer"
				>
					<Navigation size={19} />
					<span className="nf-grow">
						<small>Address</small>
						<strong>{c.address || "Saved GPS pin"}</strong>
					</span>
					<span className="nf-go">Directions</span>
				</a>
			)}
		</div>
	);
}

export function CustomerPage({ customer: c }: { customer: Customer }) {
	const { go, state, cart, update, queue } = useDesk();
	if (state.readOnly)
		return (
			<>
				<Title back sub={c.address}>
					{c.name}
				</Title>
				<Contact customer={c} />
			</>
		);
	const registration = queue.find(
		(row) =>
			row.id === c.id ||
			(row.reference === c.id &&
				state.events.some(
					(event) => event.id === row.id && event.type === "customer",
				)),
	);
	const invoices = state.invoices
		.filter((i) => i.customerId === c.id)
		.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
	const history = [...visits(state.events), ...state.events.filter(e => e.type === "payment")]
		.sort((a,b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
		.filter(
			(e) =>
				(e.type === "visit" || e.type === "payment") &&
				e.payload.customerId === c.id,
		)
		.reverse();
	return (
		<>
			<Title back sub={c.address}>
				{c.name}
			</Title>
			{registration && (
				<p>
					Registration · {registration.status}
					{registration.status === "Synced" &&
						registration.reference &&
						` · ${registration.reference}`}
				</p>
			)}
			<div className="nf-columns">
				<div className="nf-stack">
					<div className="nf-card nf-stack">
						<div className="nf-summary">
							<div>
								<small>Outstanding</small>
								<strong className={operatingBalance(c) > 0 ? "nf-due" : ""}>
									{money(operatingBalance(c))}
								</strong>
								{!!c.pendingCheque && (
									<small>
										ERP {money(c.outstanding)} · Cheques pending{" "}
										{money(c.pendingCheque)}
									</small>
								)}
								{!!c.pendingBank && (
									<small>Bank pending {money(c.pendingBank)}</small>
								)}
								{!!c.advanceBalance && (
									<small>Advance {money(c.advanceBalance)}</small>
								)}
								{c.bouncedCheque && (
									<small className="nf-warn">
										Credit on hold · ask Finance
									</small>
								)}
							</div>
							<div>
								<small>Credit limit</small>
								<strong>{money(c.creditLimit)}</strong>
							</div>
						</div>
						<button
							className="nf-primary"
							type="button"
							onClick={() => {
								if (
									cart.lines.length &&
									cart.customerId !== c.id &&
									!window.confirm(
										"Discard the current cart and start a sale for this customer?",
									)
								)
									return;
								if (cart.customerId !== c.id)
									update({ customerId: c.id, lines: [] });
								go("Sell");
							}}
						>
							<ShoppingBag size={20} />
							New transaction
						</button>
						<div className="nf-pair">
							<button
								className="nf-secondary"
								type="button"
								onClick={() => go("Visit", c.id)}
							>
								<MapPin size={19} />
								Record visit
							</button>
							<button
								className="nf-secondary"
								type="button"
								onClick={() => go("Collections", c.id)}
							>
								<Banknote size={19} />
								Collect payment
							</button>
						</div>
					</div>
					<Contact customer={c} />
					<OutletActions customer={c} />
				</div>
				<div className="nf-stack">
					<h2>Previous invoices ({invoices.length})</h2>
					<div className="nf-list">
						{invoices.map((i) => (
							<Row
								key={i.id}
								label={shortRef(i.reference)}
								detail={
									<>
										{when(i.createdAt)}
										<small>{invoiceStatus(i)}</small>
									</>
								}
								side={money(i.total)}
								onClick={() => go("Receipt", i.id)}
							/>
						))}
						{!invoices.length && <Empty>No invoices on this device.</Empty>}
					</div>
					<h2>Visits & collections</h2>
					<div className="nf-list">
						{history.map((e) =>
							e.type === "visit" ? (
								<Row
									key={e.id}
									label={visitLabel(e.payload)}
									detail={
										<>
											{when(e.createdAt)} {e.payload.remark}
											{e.payload.followUp && <small>Follow-up · {e.payload.followUp}</small>}
											{e.links.map(link => {
												const row = queue.find(q => q.id === link.id);
												const status = row?.status === "Synced" ? "Synced" :
													row?.status === "Failed" || row?.status === "Conflict" ? row.status : "Pending Sync";
												const detail = link.type === "payment" ? link.payload.method + " · " + money(link.payload.amount)
													: link.type === "sale" || link.type === "order" ? link.type + " · " + money(link.payload.total) : "";
												return <small key={link.id}> {detail} · {row?.reference || shortRef(link.id)} · {status}</small>;
											})}
											<VisitSummary visit={e.payload} />
										</>
									}
								/>
							) : e.type === "payment" ? (
								<Row
									key={e.id}
									label={`${e.payload.method} · ${money(e.payload.amount)}`}
									detail={when(e.createdAt)}
									onClick={() => go("Receipt", e.id)}
								/>
							) : null,
						)}
						{!history.length && (
							<Empty>No recent activity on this device.</Empty>
						)}
					</div>
				</div>
			</div>
		</>
	);
}

export function distance(c: Customer, f: Fix) {
	if (c.latitude == null || c.longitude == null) return null;
	const rad = Math.PI / 180;
	const h =
		Math.sin(((f.latitude - c.latitude) * rad) / 2) ** 2 +
		Math.cos(c.latitude * rad) *
			Math.cos(f.latitude * rad) *
			Math.sin(((f.longitude - c.longitude) * rad) / 2) ** 2;
	return Math.round(12742000 * Math.asin(Math.sqrt(Math.min(1, h))));
}
export function Visit({
	customer,
	outside = false,
	onClose,
}: {
	customer: Customer;
	outside?: boolean;
	onClose?: () => void;
}) {
	const { state, dispatch, run, done } = useDesk();
	const [arrival] = useState(() => new Date().toISOString());
	const [outcome, setOutcome] = useState<VisitOption>();
	const [sequenceReason, setSequenceReason] = useState("");
	const [observe, setObserve] = useState(false);
	const expected = nextStop(state);
	const continuing = outcome && stopId(state, "visit", {
		...visitCode(outcome), arrival, customerId: customer.id, remark: "",
	}, "", new Date().toISOString());
	const changed = !continuing && !outside && !!expected && expected.id !== customer.id;
	const missingSequence = changed && !sequenceReason.trim();
	const [followUp, setFollowUp] = useState("");
	const [remark, setRemark] = useState("");
	const [photo, setPhoto] = useState("");
	const [fix, setFix] = useState<Fix>();
	const meters = fix ? distance(customer, fix) : null;
	const needsNote = observe || outcome === "debt" || outcome === "no_demand";
	const missingNote = needsNote && !remark.trim();
	return (
		<>
			<Title sub={customer.name} back={!outside}>
				Record visit
			</Title>
			{outside && (
				<button className="nf-link" type="button" onClick={onClose}>
					Back to customers
				</button>
			)}
			{!state.sessionId ? (
				<Lock />
			) : (
				<form
					className="nf-stack"
					onSubmit={(e) => {
						e.preventDefault();
						if (
							!outcome ||
							(observe && !photo) ||
							missingNote ||
							missingSequence
						)
							return;
						const data = new FormData(e.currentTarget);
						run(async () => {
							await dispatch("visit", {
								customerId: customer.id,
								arrival,
								...visitCode(outcome),
								...(followUp ? { followUp } : {}),
								remark: remark.trim(),
								...(changed ? { sequenceReason: sequenceReason.trim() } : {}),
								...(photo ? { photo } : {}),
								...fix,
								...observations(data, state.policy),
							});
							onClose?.();
							done(
								"Visit saved.",
								outside ? "Customers" : "Customer",
								outside ? undefined : customer.id,
							);
						});
					}}
				>
					<div className="nf-card nf-stack">
						<p>Arrival · {when(arrival)}. Saving records your departure.</p>
						{changed && (
							<label>
								Reason for changing the visit sequence
								<small>Next planned stop · {expected?.name}</small>
								<input
									required
									maxLength={500}
									value={sequenceReason}
									onChange={(e) => setSequenceReason(e.target.value)}
								/>
							</label>
						)}
						<fieldset className="nf-choices">
							<legend>Visit outcome</legend>
							{(Object.keys(visitOptions) as VisitOption[]).map(
								(key) =>
									((key !== "stock_available" && key !== "non_usable") ||
										state.policy?.outcomes.includes(key)) && (
										<label className="nf-check" key={key}>
											<input
												type="radio"
												name="outcome"
												required
												checked={outcome === key}
												onChange={() => setOutcome(key)}
											/>
											<span className={`nf-outcome ${key}`}>
												{visitOptions[key]}
											</span>
										</label>
									),
							)}
						</fieldset>
						<label>
							{needsNote ? "Reason (required)" : "Remarks"}
							<textarea
								required={needsNote}
								maxLength={500}
								value={remark}
								onChange={(e) => setRemark(e.target.value)}
							/>
						</label>
						<label>Follow-up date (optional)
							<input type="date" min={salesDay()} value={followUp} onChange={e => setFollowUp(e.target.value)} />
						</label>
						<small>Recording a visit creates no invoice or payment.</small>
					</div>
					<VisitObservations
						policy={state.policy}
						observe={observe}
						setObserve={setObserve}
					/>
					<div className="nf-card nf-stack">
						<p>
							{observe
								? "Photograph the competitor product with permission."
								: "Visit photo is optional. Ask permission first."}{" "}
							Keep people and personal documents out of view.
						</p>
						<Photo label="Take visit photo" value={photo} onChange={setPhoto} />
						<small>GPS is optional for visits.</small>
						<Location value={fix} onChange={setFix} />
						{meters !== null && <p>{meters} m from the registered location</p>}
					</div>
					<Submit
						disabled={
							!outcome ||
							missingNote ||
							missingSequence ||
							(observe && !photo)
						}
						needs={[
							!outcome && "visit outcome",
							missingNote && "a reason",
							missingSequence && "a sequence reason",
							observe && !photo && "competitor photo",
						]}
					>
						Complete visit
					</Submit>
				</form>
			)}
		</>
	);
}
