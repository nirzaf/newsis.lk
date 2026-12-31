import { Recycle } from "lucide-react";
import { useState } from "react";
import {
	bottleCredit,
	bottleState,
	type BottleType,
	hasOverride,
	MAX_BOTTLE_QTY,
	MAX_BOTTLE_VALUE,
	transferStatus,
} from "../../../packages/bottles";
import type { BottleReturn } from "../../../packages/contracts";
import { cents, Empty, money, Row, Submit, Title, useDesk, when } from "./desk";

export type BottleInput = Record<
	string,
	{ qty: string; value: string; reason: string }
>;

/** Turn the checkout inputs into payload rows. Errors are user messages for the submit guard. */
export function bottleRows(types: BottleType[], input: BottleInput) {
	const rows: BottleReturn[] = [];
	const errors: string[] = [];
	for (const type of types) {
		const entry = input[type.sku];
		if (!entry?.qty.trim()) continue;
		const qty = Number(entry.qty);
		if (!Number.isInteger(qty) || qty < 1 || qty > MAX_BOTTLE_QTY) {
			errors.push(`Enter whole bottles for ${type.name}`);
			continue;
		}
		const value = entry.value.trim() === "" ? type.baseValue : cents(entry.value);
		if (value == null || value > MAX_BOTTLE_VALUE) {
			errors.push(`Check the return value for ${type.name}`);
			continue;
		}
		const reason = entry.reason.trim().slice(0, 140);
		rows.push({
			sku: type.sku,
			qty,
			baseValue: type.baseValue,
			value,
			...(reason && value !== type.baseValue ? { reason } : {}),
		});
	}
	return { rows, errors };
}

const rupees = (value: number) => (value / 100).toFixed(2);

export function BottleReturnFields({
	types,
	input,
	change,
	gross,
}: {
	types: BottleType[];
	input: BottleInput;
	change: (next: BottleInput) => void;
	gross: number;
}) {
	const { rows } = bottleRows(types, input);
	const credit = bottleCredit(rows);
	const set = (sku: string, field: "qty" | "value" | "reason", value: string) => {
		const type = types.find((t) => t.sku === sku);
		const current = input[sku] ?? {
			qty: "",
			value: type ? rupees(type.baseValue) : "",
			reason: "",
		};
		change({ ...input, [sku]: { ...current, [field]: value } });
	};
	return (
		<details className="nf-card nf-stack" open={rows.length > 0}>
			<summary>
				Empty bottle returns
				{credit > 0 && ` · ${money(credit)}`}
			</summary>
			<p>
				Enter the empty bottles collected. The value is filled from the base
				value and can be changed for this customer on this invoice only.
			</p>
			{types.map((type) => {
				const entry = input[type.sku];
				const row = rows.find((r) => r.sku === type.sku);
				return (
					<fieldset key={type.sku} className="nf-stack">
						<legend>
							{type.name} · {type.sizeMl} ml
						</legend>
						<small>Base value {money(type.baseValue)} per bottle</small>
						<div className="nf-row">
							<label>
								Bottles
								<input
									type="number"
									inputMode="numeric"
									min={0}
									max={MAX_BOTTLE_QTY}
									step={1}
									aria-label={`${type.name} bottles`}
									value={entry?.qty ?? ""}
									onChange={(e) => set(type.sku, "qty", e.target.value)}
								/>
							</label>
							<label>
								Value each (LKR)
								<input
									inputMode="decimal"
									aria-label={`${type.name} return value`}
									value={entry?.value ?? rupees(type.baseValue)}
									onChange={(e) => set(type.sku, "value", e.target.value)}
								/>
							</label>
						</div>
						{row && hasOverride(row) && (
							<label>
								Reason for changed value (optional)
								<input
									maxLength={140}
									value={entry?.reason ?? ""}
									onChange={(e) => set(type.sku, "reason", e.target.value)}
								/>
							</label>
						)}
						{row && (
							<small>
								Credit {row.qty} × {money(row.value)} = {money(row.qty * row.value)}
								{hasOverride(row) &&
									` · ${row.value > row.baseValue ? "+" : "−"}${money(Math.abs(row.value - row.baseValue))} each vs base`}
							</small>
						)}
					</fieldset>
				);
			})}
			<div className="nf-row">
				Product gross total<strong>{money(gross)}</strong>
			</div>
			<div className="nf-row">
				Bottle return credit<strong>− {money(credit)}</strong>
			</div>
			<div className="nf-row">
				Net amount payable<strong>{money(gross - credit)}</strong>
			</div>
		</details>
	);
}

export function BottlesRow() {
	const { state, go } = useDesk();
	const { types, stock } = bottleState(state);
	if (!types.length) return null;
	const held = Object.values(stock).reduce((sum, qty) => sum + Math.max(0, qty), 0);
	return (
		<Row
			label="Empty bottles"
			detail={`${held} in vehicle`}
			icon={Recycle}
			tone="sky"
			onClick={() => go("Bottles")}
		/>
	);
}

export function Bottles() {
	const { state, queue, run, dispatch, busy, done } = useDesk();
	const { types, stock, transfers } = bottleState(state);
	const [send, setSend] = useState<Record<string, string>>({});
	const [remark, setRemark] = useState("");
	const lines = types
		.map((t) => ({ sku: t.sku, qty: Number(send[t.sku] || 0) }))
		.filter((l) => l.qty);
	const invalid = types.filter((t) => {
		const qty = Number(send[t.sku] || 0);
		return !Number.isInteger(qty) || qty < 0 || qty > (stock[t.sku] ?? 0);
	});
	const needs = [
		!state.sessionId && "Check in before sending bottles",
		state.readOnly && "Posting is disabled",
		!lines.length && "Enter the bottles to send",
		invalid.length > 0 && "Send no more than the bottles in the vehicle",
	];
	return (
		<>
			<Title back sub={state.warehouse}>
				Empty bottles
			</Title>
			{!types.length ? (
				<Empty>Bottle returns are not enabled for this vehicle.</Empty>
			) : (
				<>
					<section className="nf-card nf-stack">
						<h2>In this vehicle</h2>
						{types.map((t) => (
							<div className="nf-row" key={t.sku}>
								{t.name} · {t.sizeMl} ml<strong>{stock[t.sku] ?? 0}</strong>
							</div>
						))}
						<small>
							Includes returns saved on this device that are still waiting to
							sync.
						</small>
					</section>
					<form
						className="nf-card nf-stack"
						onSubmit={(e) => {
							e.preventDefault();
							if (needs.some(Boolean) || busy) return;
							run(async () => {
								await dispatch("bottle_transfer", {
									lines,
									...(remark.trim() ? { remark: remark.trim().slice(0, 500) } : {}),
								});
								setSend({});
								setRemark("");
								done(
									"Bottle transfer saved. The storekeeper will check the bottles before they are received.",
									"Bottles",
								);
							});
						}}
					>
						<h2>Send to the Bottle Store</h2>
						{types.map((t) => (
							<label key={t.sku}>
								{t.name} · {t.sizeMl} ml
								<input
									type="number"
									inputMode="numeric"
									min={0}
									max={stock[t.sku] ?? 0}
									step={1}
									value={send[t.sku] ?? ""}
									onChange={(e) => setSend({ ...send, [t.sku]: e.target.value })}
								/>
							</label>
						))}
						<label>
							Remark (optional)
							<input maxLength={500} value={remark} onChange={(e) => setRemark(e.target.value)} />
						</label>
						<Submit disabled={needs.some(Boolean)} needs={needs}>
							Send bottles
						</Submit>
					</form>
					<section className="nf-card nf-stack">
						<h2>Transfers</h2>
						{!transfers.length && <p>No bottle transfers yet.</p>}
						{transfers.map((t) => (
							<article key={t.id} className="nf-stack">
								<div className="nf-row">
									{when(t.at)}
									<strong>{transferStatus(t, queue)}</strong>
								</div>
								{t.lines.map((l) => (
									<small key={l.sku}>
										{types.find((x) => x.sku === l.sku)?.name ?? l.sku} · sent {l.sent}
										{(t.status === "Accepted" || t.status === "Rejected") &&
											` · received ${l.received}`}
										{l.shortage > 0 && ` · short ${l.shortage}`}
										{l.excess > 0 && ` · excess ${l.excess}`}
									</small>
								))}
								{t.note && <small>Storekeeper: {t.note}</small>}
							</article>
						))}
					</section>
				</>
			)}
		</>
	);
}
