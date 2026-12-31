import { displayError, rowError, syncStatus } from "../../../packages/sync-status";
import { useInstalledVersion } from "../../../src/AndroidRelease";
import { production } from "../../../packages/environment";
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { canRefreshRoute, projectedInvoices } from "../../../packages/confirmation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
	Banknote,
	CalendarCheck,
	CircleAlert,
	CircleCheck,
	CloudOff,
	Ellipsis,
	House,
	LogOut,
	Package,
	Printer,
	ReceiptText,
	RefreshCw,
	ShoppingBag,
	Users,
	X,
} from "lucide-react";
import type { Kind, MobileProps } from "../../../packages/contracts";
import {
	Context,
	day,
	type Cart,
	type Desk,
	type Page,
	Empty,
	Row,
	shortRef,
	Title,
	useDesk,
	when,
} from "./desk";
import {
	Attendance,
	CustomerPage,
	Directory,
	Home,
	Register,
	Visit,
} from "./Route";
import { VehicleLoad } from "./Capture";
import { Catalog, History, Receipt, ReturnPage } from "./Billing";
import { Review, Orders } from "./Orders";
import { Reports } from "./Reports";
import { Bottles, BottlesRow } from "./Bottles";
import { Collections } from "./Collections";
import { Expenses } from "./Expenses";
import { Native, isAndroid } from "../../../plugins/native";
import "./mobile.css";

const nav = [
	{ name: "Home", Icon: House },
	{ name: "Customers", Icon: Users },
	{ name: "Sell", Icon: ShoppingBag },
	{ name: "Collections", Icon: Banknote },
	{ name: "More", Icon: Ellipsis },
] as const;
const kinds: Record<Kind, string> = {
	checkin: "Check-in",
	checkout: "Check-out",
	customer: "New customer",
	visit: "Visit",
	sale: "Sales Invoice",
	order: "Pre Order",
	payment: "Collection",
	return: "Return",
	load: "Depot load",
	transfer: "Vehicle transfer",
	bottle_transfer: "Bottle transfer",
};
type View = { name: Page; id?: string; fresh?: boolean };

function BiometricUnlock() {
	const { busy, run } = useDesk();
	const [enabled, setEnabled] = useState<boolean>();
	const [unavailable, report] = useState(false);
	useEffect(() => {
		let active = true;
		void Native.biometric({})
			.then((state) => {
				if (active) setEnabled(state.enabled);
			})
			.catch(() => {
				if (active) report(true);
			});
		return () => {
			active = false;
		};
	}, []);
	return (
		<section className="nf-card nf-unlock">
			<label className="nf-check">
				<input
					type="checkbox"
					checked={!!enabled}
					disabled={busy || enabled === undefined}
					onChange={() =>
						run(async () => {
							const result = await Native.biometric({ enabled: !enabled });
							setEnabled(result.enabled);
						})
					}
				/>
				Biometric unlock
			</label>
			<p>
				{unavailable
					? "Biometric settings are unavailable on this device."
					: "Require biometrics to resume your saved session after restarting the app. You can still sign in online with your password."}
			</p>
		</section>
	);
}
function More() {
	const installed = useInstalledVersion();
	const { state, go, run, logout, queue, busy, printerSettings, demo, expenses } =
		useDesk();
	return (
		<>
			<Title sub={`${state.salesperson} · ${state.warehouse}`}>More</Title>
			<section className="nf-list">
				<Row
					label={state.sessionId ? "Reconcile & check out" : "Morning check-in"}
					icon={CalendarCheck}
					onClick={() => go("Attendance")}
				/>
				<Row
					label="Summary & reports"
					icon={ReceiptText}
					tone="sky"
					onClick={() => go("Reports")}
				/>
				{(state.policy?.orders ||
					state.events.some((e) => e.type === "order")) && (
					<Row
						label="Pre Orders"
						icon={ShoppingBag}
						onClick={() => go("Orders")}
					/>
				)}
				<Row
					label="Vehicle stock"
					detail={`All products · ${state.products.length}`}
					icon={Package}
					tone="sky"
					onClick={() => go("Stock")}
				/>
				<BottlesRow />
				{expenses?.available && <Row label="Expenses" icon={ReceiptText} tone="sky" onClick={() => go("Expenses")} />}
				<Row
					label="Invoices & returns"
					icon={ReceiptText}
					tone="plum"
					onClick={() => go("History")}
				/>
				<Row
					label="Sync activity"
					detail={`${queue.filter((q) => q.status !== "Synced").length} pending`}
					icon={RefreshCw}
					onClick={() => go("Sync")}
				/>
				{isAndroid && production && (
					<Row label="Check for updates" icon={RefreshCw} detail={installed}
						onClick={() => run(() => Native.checkForUpdates())} />
				)}
				{printerSettings && (
					<Row
						label="Printer"
						detail="Print demo receipts and invoices"
						icon={Printer}
						tone="amber"
						onClick={() => go("Printer")}
					/>
				)}
			</section>
			{isAndroid && !demo && <BiometricUnlock />}
			<button
				type="button"
				className="nf-secondary nf-out"
				disabled={busy}
				onClick={() => {
					if (
						window.confirm(
							"Sign out? Saved transactions stay on this device. Unsaved forms will close.",
						)
					)
						run(logout);
				}}
			>
				<LogOut size={19} />
				Sign out
			</button>
		</>
	);
}
function Sync() {
	const {
		syncHealth,
		state,
		queue,
		sync,
		syncing,
		lastSync,
		busy,
		run,
		online,
		recoverDraft,
		cart,
		update,
		done,
	} = useDesk();
	const counts = syncStatus(queue, syncHealth);
	const limited = !!syncHealth?.serverLimit && syncHealth.retryAt > Date.now();
	const events = useMemo(() => new Map(state.events.map(e => [e.id, e])), [state.events]);
	const movement = state.policy?.returnStock;
	const transfers = movement?.sessionId === state.sessionId ? movement?.transfers : undefined;
	return (
		<>
			<Title
				back
				sub={
					lastSync
						? `Last successful sync · ${when(lastSync)}`
						: "No successful sync yet"
				}
			>
				Sync activity
			</Title>
			<div className="nf-stack">
				<button
					type="button"
					className="nf-primary"
					disabled={busy || syncing || !online || limited}
					onClick={() => run(sync)}
				>
					<RefreshCw size={19} />
					{syncing
						? "Syncing…"
						: online
							? "Sync & retry"
							: "Waiting for connection"}
				</button>
				<section className="nf-card nf-stack" aria-label="Queue summary">
					<dl className="nf-sync-counts">
						<div><dt>Total pending</dt><dd>{counts.pending}</dd></div>
						<div><dt>Synced</dt><dd>{counts.synced}</dd></div>
						<div className={counts.approval ? "needs-review" : ""}><dt>Awaiting approval</dt><dd>{counts.approval}</dd></div>
						<div className={counts.attention ? "needs-review" : ""}><dt>Needs attention</dt><dd>{counts.attention}</dd></div>
					</dl>
					{!!counts.last && <small>Last attempt · {when(counts.last)}</small>}
					{!!counts.next && <small>Next retry when online · {when(counts.next)}</small>}
					{!online && !!counts.pending && <small>Saved on this device. Sync resumes when connected.</small>}
					{state.readOnly && <small>Posting paused. Ask your manager to restore access.</small>}
				</section>
				<section className="nf-card nf-stack">
					<h2>Route data</h2>
					{state.policy?.version !== undefined && (
						<small>
							Policy {state.policy.version} · Offline access up to{" "}
							{state.policy.offlineHours ?? 12} hours
						</small>
					)}
					{state.policy?.recovery && (
						<small>
							Only pending records backed up while connected can be restored to
							an approved replacement device.
						</small>
					)}
					<small>
						{state.downloadedAt
							? "Last download · " + when(state.downloadedAt)
							: "No download time available"}
					</small>
					<p>
						{state.customers.length} customers · {state.products.length}{" "}
						products · {state.invoices.length} invoices
					</p>
					{state.draft || !canRefreshRoute(state, queue) ? (
						<small>
							Finish any draft and sync pending records before downloading new
							data.
						</small>
					) : (
						!state.readOnly && (!state.policy
							? <small>Connect to refresh route settings.</small>
							: state.sessionId && <small>While online with settled work, route data refreshes automatically during the shift.</small>)
					)}
					<button
						type="button"
						className="nf-secondary"
						disabled={
							limited || busy ||
							syncing ||
							!online ||
							!!state.draft ||
							!canRefreshRoute(state, queue)
						}
						onClick={() => run(sync)}
					>
						{syncing ? "Checking for updates…" : "Download route data"}
					</button>
				</section>
				{!!transfers?.length && (
					<details className="nf-card">
						<summary><strong>Vehicle transfers ({transfers.length})</strong></summary>
						<small>Latest transfer per item this shift · Before → After</small>
						{transfers.map(({ sku, before, after, at }) => (
							<div className="nf-row nf-transfer" key={sku}>
								<div>
									<strong>{state.products.find((p) => p.sku === sku)?.name ?? sku}</strong>
									<small>{sku} · {when(at)}</small>
								</div>
								<strong>{before} → {after}</strong>
							</div>
						))}
					</details>
				)}
				{recoverDraft && state.policy?.recovery && state.sessionId && (
					<section className="nf-card nf-stack">
						<h2>Support · Draft recovery</h2>
						<small>
							Encrypted on this device for this shift. Any new transaction
							expires the backup. Posted records and pending uploads stay
							unchanged.
						</small>
						{state.recovery && <p>Backup · {when(state.recovery.createdAt)}</p>}
						<button
							type="button"
							className="nf-secondary"
							disabled={!online || busy || !state.draft}
							onClick={() =>
								run(async () => {
									await recoverDraft(false);
									done("Draft backup saved.", "Sync");
								})
							}
						>
							Back up saved draft
						</button>
						{state.recovery && (
							<button
								type="button"
								className="nf-secondary"
								disabled={
									!online || busy || !!state.draft || !!cart.lines.length
								}
								onClick={() =>
									run(async () => {
										const draft = await recoverDraft(true);
										if (draft) {
											update(draft);
											done("Draft restored.", "Sell");
										}
									})
								}
							>
								Restore into empty cart
							</button>
						)}
					</section>
				)}
				{queue.some((q) => q.status === "Conflict") && (
					<div className="nf-card nf-stack" role="alert">
						<strong>Sync review needed</strong>
						<p>
							Keep the original record here. Sync retries automatically when online
							after supervisor approval. Other stops can sync while an invoice is under
							review. Linked records and shift closing wait for the invoice.
						</p>
					</div>
				)}
				<section className="nf-list">
					{[...queue].reverse().map((q) => {
						const e = events.get(q.id);
						const label = e?.type === "order" && e.payload.special
							? "Legacy Special Order"
							: e?.type === "order" && e.payload.review
								? "Approval request"
								: e ? kinds[e.type] : "Record";
						const customerId =
							e && "customerId" in e.payload ? e.payload.customerId : undefined;
						const customer = state.customers.find((c) => c.id === customerId);
						return (
							<Row
								key={q.id}
								icon={
									q.status === "Failed" || q.status === "Conflict"
										? CircleAlert
										: q.status === "Synced"
											? CircleCheck
											: RefreshCw
								}
								tone={
									q.status === "Failed" || q.status === "Conflict"
										? "red"
										: q.status === "Synced"
											? ""
											: "amber"
								}
								label={`${label} · ${q.status}`}
								detail={
									<>
										{customer && `${customer.name} · `}
										{e && `${when(e.createdAt)} · `}
										{shortRef(q.reference || q.id)}
										{q.error && <span role="alert" style={{ display: "block", marginTop: 4 }}>{rowError(q)}</span>}
									</>
								}
							/>
						);
					})}
					{!queue.length && (
						<Empty>There are no transactions in the queue.</Empty>
					)}
				</section>
			</div>
		</>
	);
}
function Browse({ view }: { view: View }) {
	const { state, online, chooseRoute, queue, busy, run, logout, go, printerSettings } =
		useDesk();
	const locked =
		!!state.sessionId ||
		!!state.draft ||
		queue.some((q) => q.status !== "Synced");
	const customer =
		view.name === "Customer" && state.customers.find((c) => c.id === view.id);
	return (
		<div className="nf-stack">
			<section className="nf-card nf-stack">
				<div className="nf-row">
					<strong>Browse only · Posting disabled</strong>
					<button
						type="button"
						className="nf-secondary"
						style={{ width: "auto", flexShrink: 0 }}
						disabled={busy}
						onClick={() => run(logout)}
					>
						Sign out
					</button>
				</div>
				{locked && (
					<small>Saved work stays on this device until posting resumes.</small>
				)}
				{!customer && (state.routes?.length ?? 0) > 1 && (
					<label>
						Assigned route
						<select
							value={state.route}
							disabled={busy || !online || locked}
							onChange={(e) => {
								const route = e.currentTarget.value;
								run(() => chooseRoute(route));
							}}
						>
							{state.routes?.map((name) => (
								<option key={name}>{name}</option>
							))}
						</select>
					</label>
				)}
				<div className="nf-pair">
					<button
						type="button"
						className={view.name === "Stock" ? "nf-secondary" : "nf-primary"}
						onClick={() => go("Customers")}
					>
						Customers
					</button>
					<button
						type="button"
						className={view.name === "Stock" ? "nf-primary" : "nf-secondary"}
						onClick={() => go("Stock")}
					>
						Products
					</button>
				</div>
			</section>
			{printerSettings && (
				<details className="nf-card">
					<summary>Printer · Test demo receipts</summary>
					{printerSettings}
				</details>
			)}
			{customer ? (
				<CustomerPage customer={customer} />
			) : view.name === "Stock" ? (
				<Catalog selling={false} />
			) : (
				<Directory key={state.route} />
			)}
		</div>
	);
}
function TransferRequest() {
	const { state, run, dispatch, busy, done } = useDesk();
	const options = state.policy?.vehicles?.filter((v) => v !== state.warehouse);
	if (!state.sessionId || !options?.length || state.readOnly) return null;
	return (
		<details className="nf-card">
			<summary>Request vehicle transfer</summary>
			<form
				className="nf-stack"
				onSubmit={(e) => {
					e.preventDefault();
					const fields = new FormData(e.currentTarget);
					run(async () => {
						await dispatch("transfer", {
							sku: String(fields.get("sku")),
							destination: String(fields.get("destination")),
							reason: String(fields.get("reason")).trim(),
							qty: Number(fields.get("qty")),
						});
						done(
							"Transfer requested. Management can approve when both vehicles are off duty.",
							"Home",
						);
					});
				}}
			>
				<label>
					Destination
					<select name="destination" required>
						{options.map((v) => (
							<option key={v}>{v}</option>
						))}
					</select>
				</label>
				<label>
					Product
					<select name="sku" required>
						{state.products
							.filter((p) => p.stock > 0 && !p.catalogOnly && !p.batch)
							.map((p) => (
								<option key={p.sku} value={p.sku}>
									{p.name} · {p.stock}
								</option>
							))}
					</select>
				</label>
				<label>
					Pieces
					<input name="qty" type="number" min={1} required />
				</label>
				<label>
					Reason
					<input name="reason" maxLength={400} required />
				</label>
				<button disabled={busy} className="nf-primary" type="submit">
					Send for approval
				</button>
			</form>
		</details>
	);
}
function Screen({ view }: { view: View }) {
	const { state, printerSettings } = useDesk();
	switch (view.name) {
		case "Home":
			return <Home />;
		case "Customers":
			return <Directory />;
		case "Sell":
			return <Catalog selling />;
		case "Collections":
			return <Collections initial={view.id} />;
		case "More":
			return <More />;
		case "Stock":
			return (
				<>
					<VehicleLoad />
					<TransferRequest />
					<Catalog selling={false} />
				</>
			);
		case "Attendance":
			return <Attendance />;
		case "Register":
			return <Register />;
		case "Customer":
		case "Visit": {
			const customer = state.customers.find((c) => c.id === view.id);
			if (!customer)
				return (
					<Empty>Customer unavailable. Refresh your assigned route.</Empty>
				);
			return view.name === "Customer" ? (
				<CustomerPage customer={customer} />
			) : (
				<Visit customer={customer} />
			);
		}
		case "Checkout":
			return <Review />;
		case "Orders":
			return <Orders />;
		case "Reports":
			return <Reports />;
		case "Receipt":
			return <Receipt id={view.id || ""} fresh={!!view.fresh} />;
		case "History":
			return <History />;
		case "Return":
			return <ReturnPage id={view.id || ""} />;
		case "Sync":
			return <Sync />;
		case "Bottles":
			return <Bottles />;
		case "Expenses":
			return <Expenses />;
		case "Printer":
			return (
				<>
					<Title back>Printer</Title>
					<section className="nf-card nf-stack">{printerSettings}</section>
				</>
			);
	}
}

export default function Mobile(props: MobileProps) {
	const { state, queue, lastSync, online, demo, syncing } = props;
	const [trail, navigate] = useState<View[]>([{ name: "Home" }]);
	const view = trail[trail.length - 1];
	const [notice, inform] = useState<{ text: string; error?: boolean }>();
	const [busy, setBusy] = useState(false);
	const task = useRef(false);
	const [cart, setCart] = useState<Cart>(
		() => state.draft ?? { customerId: "", lines: [] },
	);
	// Persist edits in the same serial store as the outbox. Dispatch clears the
	// draft atomically, so an empty cart after a save must not restore stale work.
	const update = (next: Cart) => {
		// Apply the current default only at customer selection, never on recovery
		// or when editing an existing basket with an explicit invoice selection.
		if (next.customerId && !next.lines.length && !next.order &&
			next.customerId !== cart.customerId && state.policy?.orders &&
			state.policy.defaultTransaction === "order") {
			next = { ...next, order: { special: false, delivery: day(), reason: "" } };
		}
		setCart(next);
		if (!next.lines.length && !cart.lines.length) return;
		void props.saveDraft(next.lines.length ? next : undefined).catch(() =>
			inform({
				error: true,
				text: "Draft could not be saved. Check storage and other open tabs before leaving.",
			}),
		);
	};
	const pending = queue.filter((q) => q.status !== "Synced").length;
	const failed = queue.filter(
		(q) => q.status === "Failed" || q.status === "Conflict",
	).length;
	const viewState = useMemo(() => {
		const ids = projectedInvoices(state, queue);
		if (!ids.size) return state;
		return {
			...state,
			invoices: state.invoices.map((i) =>
				ids.has(i.id) ? { ...i, projected: true } : i,
			),
		};
	}, [state, queue]);
	const main = useRef<HTMLElement>(null);
	const go: Desk["go"] = (name, id) => {
		if (task.current) return;
		inform(undefined);
		const next = { name, id };
		if (state.readOnly && !id) navigate([next]);
		else if (nav.some((n) => n.name === name) && !id) navigate([next]);
		else
			navigate((t) => [...t.map((page) => ({ ...page, fresh: false })), next]);
	};
	const back = () => {
		if (task.current) return;
		inform(undefined);
		navigate((t) => (t.length > 1 ? t.slice(0, -1) : [{ name: "Home" }]));
	};
	const done: Desk["done"] = (text, name, id, fresh = false) => {
		inform({ text });
		navigate(
			name === "Home" ? [{ name }] : [{ name: "Home" }, { name, id, fresh }],
		);
	};
	const run: Desk["run"] = async (fn) => {
		if (task.current) return;
		task.current = true;
		setBusy(true);
		inform(undefined);
		try {
			await fn();
		} catch (err) {
			inform({
				error: true,
				text: displayError(err, "Unable to confirm this action. Check Sync activity before retrying."),
			});
		} finally {
			task.current = false;
			setBusy(false);
		}
	};
	useEffect(() => {
		window.scrollTo(0, 0);
		main.current?.querySelector("h1")?.focus({ preventScroll: true });
	}, [view]);
	useEffect(() => {
		if (!Capacitor.isNativePlatform()) return;
		const handle = App.addListener("backButton", () => {
			const lens = document.querySelector<HTMLDialogElement>(
				"dialog.nf-lens[open]",
			);
			if (lens) lens.dispatchEvent(new Event("cancel"));
			else if (view.name === "Home") void App.minimizeApp();
			else back();
		});
		return () => {
			void handle.then((listener) => listener.remove());
		};
	}, [view.name]);
	return (
		<Context.Provider
			value={{
				...props,
				state: viewState,
				go,
				back,
				done,
				busy,
				run,
				cart,
				update,
			}}
		>
			<div className="nf">
				<header className="nf-top">
					<div className="nf-width nf-row">
						<div className="nf-brand">
							<img src="/newsis.png" width="34" height="34" alt="" />
							<div>
								<strong>NEWSIS</strong>
								<small>{demo ? "Demo · Field sales" : "Field sales"}</small>
							</div>
						</div>
						<button
							type="button"
							className={`nf-status${failed ? " failed" : !online || pending ? " waiting" : ""}`}
							onClick={() => (state.readOnly ? run(props.sync) : go("Sync"))}
						>
							{failed ? (
								<CircleAlert size={18} />
							) : online ? (
								<RefreshCw size={18} className={syncing ? "nf-spin" : ""} />
							) : (
								<CloudOff size={18} />
							)}
							<span>
								{[
									syncing ? "Syncing" : online ? "Online" : "Offline",
									failed && `${failed} failed`,
									(pending > failed || !failed) &&
										`${pending - failed} pending`,
								]
									.filter(Boolean)
									.join(" · ")}
								<small>
									{lastSync ? `Synced ${when(lastSync)}` : "No sync yet"}
								</small>
							</span>
						</button>
					</div>
					{notice && (
						<div
							className={`nf-width nf-row nf-notice${notice.error ? " error" : ""}`}
							role={notice.error ? "alert" : "status"}
						>
							{notice.text}
							<button
								type="button"
								aria-label="Dismiss"
								onClick={() => inform(undefined)}
							>
								<X size={18} />
							</button>
						</div>
					)}
				</header>
				<main className="nf-width" ref={main} aria-busy={busy}>
					{state.readOnly ? (
						<Browse view={view} />
					) : (
						<Screen view={view} key={`${view.name}:${view.id}`} />
					)}
				</main>
				{!state.readOnly && (
					<nav className="nf-nav" aria-label="Field sales">
						<div className="nf-width">
							{nav.map(({ name, Icon }) => (
								<button
									type="button"
									key={name}
									onClick={() => go(name)}
									aria-current={trail[0].name === name ? "page" : undefined}
									disabled={busy}
								>
									<span>
										<Icon size={22} />
										{name === "Sell" && cart.lines.length > 0 && (
											<b>{cart.lines.length}</b>
										)}
									</span>
									{name}
								</button>
							))}
						</div>
					</nav>
				)}
			</div>
		</Context.Provider>
	);
}
