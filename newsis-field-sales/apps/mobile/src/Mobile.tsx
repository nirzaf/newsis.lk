import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { useEffect, useRef, useState } from "react";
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
import { Catalog, Checkout, History, Receipt, ReturnPage } from "./Billing";
import { Collections } from "./Collections";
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
	sale: "Sale",
	payment: "Collection",
	return: "Return",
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
	const { state, go, run, logout, queue, busy, printerSettings, demo } =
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
					label="Vehicle stock"
					detail={`${state.products.length} products`}
					icon={Package}
					tone="sky"
					onClick={() => go("Stock")}
				/>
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
				{printerSettings && (
					<Row
						label="Printer"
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
	const { state, queue, sync, syncing, lastSync, busy, run, online } =
		useDesk();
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
					disabled={busy || syncing || !online}
					onClick={() => run(sync)}
				>
					<RefreshCw size={19} />
					{syncing
						? "Syncing…"
						: online
							? "Sync & retry"
							: "Waiting for connection"}
				</button>
				<section className="nf-list">
					{[...queue].reverse().map((q) => {
						const e = state.events.find((row) => row.id === q.id);
						const customerId =
							e && "customerId" in e.payload ? e.payload.customerId : undefined;
						const customer = state.customers.find((c) => c.id === customerId);
						return (
							<Row
								key={q.id}
								icon={
									q.status === "Failed"
										? CircleAlert
										: q.status === "Synced"
											? CircleCheck
											: RefreshCw
								}
								tone={
									q.status === "Failed"
										? "red"
										: q.status === "Synced"
											? ""
											: "amber"
								}
								label={`${e ? kinds[e.type] : "Record"} · ${q.status}`}
								detail={
									<>
										{customer && `${customer.name} · `}
										{e && `${when(e.createdAt)} · `}
										{shortRef(q.reference || q.id)}
										{q.error && <span role="alert">{q.error}</span>}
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
	const { state, online, chooseRoute, queue, busy, run, logout, go } =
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
			return <Catalog selling={false} />;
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
			return <Checkout />;
		case "Receipt":
			return <Receipt id={view.id || ""} fresh={!!view.fresh} />;
		case "History":
			return <History />;
		case "Return":
			return <ReturnPage id={view.id || ""} />;
		case "Sync":
			return <Sync />;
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
	const [cart, update] = useState<Cart>(
		() => state.draft ?? { customerId: "", lines: [] },
	);
	const pending = queue.filter((q) => q.status !== "Synced").length;
	const failed = queue.filter((q) => q.status === "Failed").length;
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
				text:
					err instanceof Error
						? err.message
						: "Unable to save. Review your entries and try again.",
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
			value={{ ...props, go, back, done, busy, run, cart, update }}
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
