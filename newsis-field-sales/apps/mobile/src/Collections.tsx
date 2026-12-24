import { balance } from "../../../packages/engine";
import { useState } from "react";
import type { Invoice, Payloads } from "../../../packages/contracts";
import {
	Amount,
	cents,
	CustomerSelect,
	Empty,
	Lock,
	money,
	Row,
	shortRef,
	Submit,
	Title,
	useDesk,
	when,
} from "./desk";
import { usePayments } from "./PaymentFields";

export function allocate(
	invoices: Invoice[],
	selection: Record<string, string>,
) {
	const allocations: Payloads["payment"]["allocations"] = [];
	let total = 0;
	for (const invoice of invoices) {
		const raw = selection[invoice.id];
		if (!raw) continue;
		const amount = cents(raw);
		if (amount === null || amount <= 0 || amount > balance(invoice))
			return null;
		total += amount;
		if (!Number.isSafeInteger(total)) return null;
		allocations.push({ invoiceId: invoice.id, amount });
	}
	return { allocations, total };
}

export function Collections({ initial }: { initial?: string }) {
	const { state, run, dispatch, done, go, busy, queue } = useDesk();
	const [customerId, select] = useState(initial ?? "");
	const [selection, setSelection] = useState<Record<string, string>>({});
	const [advance, setAdvance] = useState("");
	const customer = state.customers.find((c) => c.id === customerId);
	const invoices = state.invoices.filter(
		(i) => i.customerId === customerId && balance(i) > 0,
	);
	const previous = state.events
		.filter((e) => e.type === "payment" && e.payload.customerId === customerId)
		.reverse();
	const allocated = allocate(invoices, selection);
	const extra = advance ? cents(advance) : 0;
	const amount = (allocated?.total ?? 0) + (extra ?? 0);
	const { fields, lines, needs, split, reset } = usePayments(amount, false);
	const method = split ? "Split" : lines[0].method;
	const canSubmit =
		customer &&
		allocated &&
		allocated.allocations.length <= 100 &&
		extra !== null &&
		(!split || !extra) &&
		Number.isSafeInteger(amount) &&
		amount > 0 &&
		!needs.length;
	return (
		<>
			<Title
				back={!!initial}
				sub={!customer ? "Choose a customer to collect a payment" : undefined}
			>
				Collections
			</Title>
			{!state.sessionId ? (
				<Lock />
			) : (
				<div className="nf-stack">
					<CustomerSelect
						owingFirst
						selected={customerId}
						change={(id) => {
							select(id);
							setSelection({});
							setAdvance("");
							reset();
						}}
					/>
					{customer && (
						<form
							className="nf-stack"
							onSubmit={(e) => {
								e.preventDefault();
								if (!canSubmit || !allocated || busy) return;
								if (
									!window.confirm(
										`Record ${money(amount)} for ${customer.name} by ${lines.map((l) => l.method + " " + money(l.amount)).join(" + ")}?`,
									)
								)
									return;
								run(async () => {
									const event = await dispatch("payment", {
										customerId,
										allocations: allocated.allocations,
										...(split
											? { method: "Split" as const, amount, payments: lines }
											: lines[0]),
									});
									done(
										method !== "Cash"
											? "Payment recorded for verification."
											: "Cash collection saved. Pending ERPNext confirmation.",
										"Receipt",
										event.id,
										true,
									);
								});
							}}
						>
							<div className="nf-card nf-stack">
								<h2>Allocate payment</h2>
								<div className="nf-row">
									ERP outstanding
									<strong>
										{customer.serverDue == null
											? "Unavailable"
											: money(customer.serverDue)}
									</strong>
								</div>
								{state.downloadedAt && customer.serverDue != null && (
									<small>As of {when(state.downloadedAt)}</small>
								)}
								<small>
									Amounts available to allocate reflect local entries. ERPNext
									confirms the final balance.
								</small>
								<p>
									Enter an amount for each invoice, or tap a balance to fill in
									the full amount.
								</p>
								{invoices.map((i) => (
									<div key={i.id} className="nf-row">
										<div className="nf-grow">
											<strong>{shortRef(i.reference)}</strong>
											<small>{when(i.createdAt)}</small>
											{i.serverDue != null && i.serverDue !== balance(i) && (
												<small>ERP due {money(i.serverDue)}</small>
											)}
											<button
												type="button"
												className="nf-fill"
												onClick={() =>
													setSelection({
														...selection,
														[i.id]: (balance(i) / 100).toFixed(2),
													})
												}
											>
												{money(balance(i))} due
											</button>
										</div>
										<input
											aria-label={`Allocate to ${i.reference}`}
											className="nf-allocation"
											inputMode="decimal"
											maxLength={15}
											placeholder="0.00"
											value={selection[i.id] || ""}
											onChange={(e) =>
												setSelection({ ...selection, [i.id]: e.target.value })
											}
										/>
									</div>
								))}
								{!invoices.length && (
									<Empty>No unpaid invoices on this device.</Empty>
								)}
								{!allocated && (
									<p role="alert">
										Enter a positive amount up to the balance due, or leave the
										field empty.
									</p>
								)}
								<Amount
									label="Unallocated customer advance"
									value={advance}
									change={setAdvance}
									required={false}
								/>
							</div>
							{fields}
							{split && !!extra && (
								<p role="alert">Remove the advance and record it separately.</p>
							)}
							{previous.length > 0 && (
								<div className="nf-list">
									{previous.map(
										(e) =>
											e.type === "payment" && (
												<Row
													key={e.id}
													label={`${e.payload.method} · ${money(e.payload.amount)}`}
													detail={
														when(e.createdAt) +
														" · " +
														(queue.find((q) => q.id === e.id)?.status ??
															"Saved") +
														(e.payload.method === "Cash"
															? ""
															: " · Check finance clearance")
													}
													onClick={() => go("Receipt", e.id)}
												/>
											),
									)}
								</div>
							)}
							<Submit
								disabled={!canSubmit}
								needs={[
									amount <= 0 && "an amount",
									...needs,
									allocated &&
										allocated.allocations.length > 100 &&
										"up to 100 invoices",
								]}
							>
								Record payment · {money(amount)}
							</Submit>
						</form>
					)}
				</div>
			)}
		</>
	);
}
