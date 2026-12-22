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
import { Photo } from "./Capture";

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
	const { state, run, dispatch, done, go } = useDesk();
	const [customerId, select] = useState(initial ?? "");
	const [method, methodChange] =
		useState<Payloads["payment"]["method"]>("Cash");
	const [selection, setSelection] = useState<Record<string, string>>({});
	const [advance, setAdvance] = useState("");
	const [bank, setBank] = useState("");
	const [branch, setBranch] = useState("");
	const [chequeNo, setChequeNo] = useState("");
	const [chequeDate, setChequeDate] = useState("");
	const [photo, setPhoto] = useState("");
	const [backPhoto, setBackPhoto] = useState("");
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
	const noncash = method !== "Cash";
	const cheque = method === "Cheque";
	const canSubmit =
		customer &&
		allocated &&
		extra !== null &&
		Number.isSafeInteger(amount) &&
		amount > 0 &&
		(!noncash || (photo && bank.trim())) &&
		(!cheque || (branch.trim() && chequeNo.trim() && chequeDate && backPhoto));
	function resetEvidence() {
		setBank("");
		setBranch("");
		setChequeNo("");
		setChequeDate("");
		setPhoto("");
		setBackPhoto("");
	}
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
							resetEvidence();
						}}
					/>
					{customer && (
						<form
							className="nf-stack"
							onSubmit={(e) => {
								e.preventDefault();
								if (!canSubmit || !allocated) return;
								if (
									!window.confirm(
										`Record ${money(amount)} for ${customer.name} by ${method.toLowerCase()}?`,
									)
								)
									return;
								run(async () => {
									const event = await dispatch("payment", {
										customerId,
										method,
										allocations: allocated.allocations,
										amount,
										...(noncash ? { bank: bank.trim(), photo } : {}),
										...(cheque
											? {
													branch: branch.trim(),
													chequeNo: chequeNo.trim(),
													chequeDate,
													backPhoto,
												}
											: {}),
									});
									done(
										noncash
											? "Payment recorded for verification."
											: "Cash collection saved.",
										"Receipt",
										event.id,
										true,
									);
								});
							}}
						>
							<div className="nf-card nf-stack">
								<h2>Allocate payment</h2>
								<p>
									Enter an amount for each invoice, or tap a balance to fill in
									the full amount.
								</p>
								{invoices.map((i) => (
									<div key={i.id} className="nf-row">
										<div className="nf-grow">
											<strong>{shortRef(i.reference)}</strong>
											<small>{when(i.createdAt)}</small>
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
							<div className="nf-card nf-stack">
								<h2>Method</h2>
								<div className="nf-segment">
									{(["Cash", "Bank", "Cheque"] as const).map((key) => (
										<button
											type="button"
											aria-pressed={method === key}
											key={key}
											onClick={() => {
												if (key !== method) resetEvidence();
												methodChange(key);
											}}
										>
											{key}
										</button>
									))}
								</div>
								{noncash && (
									<>
										<p>
											Finance must verify this payment before it reduces the
											outstanding balance.
										</p>
										<label>
											Bank
											<input
												required
												maxLength={100}
												value={bank}
												onChange={(e) => setBank(e.target.value)}
											/>
										</label>
										{cheque && (
											<>
												<label>
													Branch
													<input
														required
														maxLength={100}
														value={branch}
														onChange={(e) => setBranch(e.target.value)}
													/>
												</label>
												<label>
													Cheque number
													<input
														required
														maxLength={40}
														value={chequeNo}
														onChange={(e) => setChequeNo(e.target.value)}
													/>
												</label>
												<label>
													Cheque date
													<input
														required
														type="date"
														value={chequeDate}
														onChange={(e) => setChequeDate(e.target.value)}
													/>
												</label>
											</>
										)}
										<Photo
											label={
												cheque
													? "Photograph front"
													: "Photograph transfer receipt"
											}
											value={photo}
											onChange={setPhoto}
										/>
										{cheque && (
											<Photo
												label="Photograph back"
												value={backPhoto}
												onChange={setBackPhoto}
											/>
										)}
									</>
								)}
							</div>
							{previous.length > 0 && (
								<div className="nf-list">
									{previous.map(
										(e) =>
											e.type === "payment" && (
												<Row
													key={e.id}
													label={`${e.payload.method} · ${money(e.payload.amount)}`}
													detail={when(e.createdAt)}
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
									noncash && !bank.trim() && "bank",
									cheque && !branch.trim() && "branch",
									cheque && !chequeNo.trim() && "cheque number",
									cheque && !chequeDate && "cheque date",
									noncash &&
										!photo &&
										(cheque ? "front photo" : "receipt photo"),
									cheque && !backPhoto && "back photo",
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
