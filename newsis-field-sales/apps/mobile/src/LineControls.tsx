import { useEffect, useRef, useState } from "react";
import { Minus, Plus, Tags, Trash2, X } from "lucide-react";
import type { Product, Line } from "../../../packages/contracts";
import { calculate } from "../../../packages/engine";
import { cents, money, useDesk } from "./desk";
import { stockLimit } from "../../../packages/sale-rules";

export function discountLabel(line: Line) {
	if (line.discountAmount) return `${money(line.discountAmount)} off per piece`;
	if (line.discountBps) return `${line.discountBps / 100}% off`;
	return "";
}

function DiscountDialog({
	item,
	line,
	save,
	close,
}: {
	item: Product;
	line: Line;
	save: (line: Line) => void;
	close: () => void;
}) {
	const ref = useRef<HTMLDialogElement>(null);
	const [fixed, setFixed] = useState(!!line.discountAmount);
	const [value, setValue] = useState(
		line.discountAmount || line.discountBps
			? String((line.discountAmount || line.discountBps) / 100)
			: "",
	);
	const amount = cents(value);
	const limit = item.maxDiscountBps ?? 0;
	const maxOff = Math.min(
		line.price - 1,
		Math.floor((line.price * limit) / 10000),
	);
	// After half-up rounding the net piece price must retain at least one cent.
	const maxBps = Math.min(
		limit,
		Math.floor((line.price * 10000 - 5001) / line.price),
	);
	const valid =
		amount !== null &&
		amount > 0 &&
		(fixed
			? amount < line.price
			: amount < 10000 && amount * line.price < line.price * 10000 - 5000) &&
		(fixed || amount * line.price >= 5000);
	const exception = valid && amount > (fixed ? maxOff : maxBps);
	const { discountAmount: _old, ...original } = line;
	const updated = fixed
		? { ...original, discountAmount: amount ?? 0, discountBps: 0 }
		: { ...original, discountBps: amount ?? 0 };
	useEffect(() => {
		const dialog = ref.current;
		dialog?.showModal();
		return () => dialog?.close();
	}, []);
	function commit(next: Line) {
		save(next);
		close();
	}
	return (
		<dialog
			ref={ref}
			className="nf-lens"
			onCancel={close}
			aria-label={`Discount for ${item.sku}`}
		>
			<form
				className="nf-stack"
				onSubmit={(e) => {
					e.preventDefault();
					if (valid) commit(updated);
				}}
			>
				<div className="nf-row">
					<h2>Item discount (DS)</h2>
					<button type="button" onClick={close} aria-label="Close discount">
						<X />
					</button>
				</div>
				<div>
					<strong>{item.name}</strong>
					<small>
						{line.qty} × {money(line.price)} before discount
					</small>
				</div>
				<div className="nf-segment">
					{["Percent", "LKR per piece"].map((label, i) => (
						<button
							key={label}
							type="button"
							aria-pressed={fixed === !!i}
							onClick={() => {
								if (fixed !== !!i) {
									setFixed(!!i);
									setValue("");
								}
							}}
						>
							{label}
						</button>
					))}
				</div>
				<label>
					{fixed ? "Discount per piece (LKR)" : "Discount (%)"}
					<input
						inputMode="decimal"
						required
						maxLength={12}
						value={value}
						onChange={(e) => setValue(e.target.value)}
						placeholder="0.00"
						aria-invalid={!!value && !valid}
					/>
				</label>
				<p>
					Approved up to {fixed ? money(maxOff) : `${maxBps / 100}%`} per piece.
				</p>
				{exception && (
					<small role="status" className="nf-warn">
						Request supervisor approval at review before invoicing.
					</small>
				)}
				{value && !valid && (
					<small role="alert">
						Use up to two decimal places and leave at least one cent per piece.
					</small>
				)}
				{valid && (
					<div className="nf-row">
						Line total<strong>{money(calculate([updated]).total)}</strong>
					</div>
				)}
				<button type="submit" className="nf-primary" disabled={!valid}>
					{exception ? "Save for approval" : "Apply discount"}
				</button>
				{discountLabel(line) && (
					<button
						type="button"
						className="nf-secondary"
						onClick={() => commit({ ...original, discountBps: 0 })}
					>
						Remove discount
					</button>
				)}
			</form>
		</dialog>
	);
}

function PackEntry({
	size,
	qty,
	max,
	change,
	sku,
}: {
	size: number;
	qty: number;
	max: number;
	change: (value: number) => void;
	sku: string;
}) {
	const [cases, setCases] = useState(String(Math.floor(qty / size)));
	const [pieces, setPieces] = useState(String(qty % size));
	const total = Number(cases) * size + Number(pieces);
	const valid =
		[cases, pieces].every((value) => /^\d+$/.test(value)) &&
		Number(pieces) < size &&
		Number.isSafeInteger(total) &&
		total <= max;
	return (
		<details className="nf-pack">
			<summary>
				Cases & pieces · {Math.floor(qty / size)} CS + {qty % size} PCS
			</summary>
			<div className="nf-stack">
				<div className="nf-pair">
					<label>
						Cases (CS)
						<input
							inputMode="numeric"
							aria-label={`Cases ${sku}`}
							maxLength={6}
							value={cases}
							onFocus={(e) => e.target.select()}
							onChange={(e) => setCases(e.target.value)}
						/>
					</label>
					<label>
						Loose (PCS)
						<input
							inputMode="numeric"
							aria-label={`Pieces ${sku}`}
							maxLength={6}
							value={pieces}
							onFocus={(e) => e.target.select()}
							onChange={(e) => setPieces(e.target.value)}
						/>
					</label>
				</div>
				{valid ? (
					<small>
						{cases} × {size} + {pieces} = {total} pieces
					</small>
				) : (
					<small role="alert">
						Use whole cases and 0–{size - 1} loose pieces, up to {max} pieces
						total.
					</small>
				)}
				<button
					type="button"
					className="nf-secondary"
					disabled={!valid || total === qty}
					onClick={() => change(total)}
				>
					Apply quantity
				</button>
			</div>
		</details>
	);
}

export function Stepper({
	item,
	qty,
	max,
	free = false,
	change,
}: {
	item: Product;
	qty: number;
	max: number;
	free?: boolean;
	change: (qty: number) => void;
}) {
	const [error, setError] = useState(false);
	const label = free ? `free ${item.name}` : item.name;
	if (!qty)
		return (
			<button
				type="button"
				className="nf-add"
				disabled={max <= 0}
				aria-label={`Add ${label}`}
				onClick={() => change(1)}
			>
				<Plus size={20} />
				Add
			</button>
		);
	return (
		<div>
			<div className="nf-stepper">
				<button
					type="button"
					aria-label={`Decrease ${label}`}
					onClick={() => {
						setError(false);
						change(qty - 1);
					}}
				>
					{qty === 1 ? <Trash2 size={18} /> : <Minus size={18} />}
				</button>
				<input
					aria-label={`${free ? "Free quantity" : "Quantity"} ${item.sku}`}
					inputMode="numeric"
					type="number"
					step={1}
					min={0}
					max={max}
					key={qty}
					defaultValue={qty}
					onFocus={(e) => e.target.select()}
					onKeyDown={(e) => {
						if (e.key === "Enter") e.currentTarget.blur();
					}}
					onBlur={(e) => {
						const n = e.target.valueAsNumber;
						const invalid = !Number.isSafeInteger(n) || n < 0 || n > max;
						setError(invalid);
						if (invalid) e.target.value = String(qty);
						else if (n !== qty) change(n);
					}}
				/>
				<button
					type="button"
					aria-label={`Increase ${label}`}
					disabled={qty >= max}
					onClick={() => {
						setError(false);
						change(qty + 1);
					}}
				>
					<Plus size={18} />
				</button>
			</div>
			{error && <small role="alert">Enter 0–{max} units.</small>}
		</div>
	);
}

export function Promotions({
	item,
	paid,
	free,
	change,
	save,
}: {
	item: Product;
	paid?: Line;
	free?: Line;
	change: (qty: number) => void;
	save: (line: Line) => void;
}) {
	const [open, toggle] = useState(false);
	const { state } = useDesk();
	const negative = state.policy?.negativeStock === true;
	const canDiscount = paid && paid.price > 1;
	const max = stockLimit(item, paid?.qty ?? 0, negative, true);
	if (!canDiscount && !item.freeIssueAllowed && !(paid && item.caseSize))
		return null;
	return (
		<div className={`nf-offers${paid || free ? " open" : ""}`}>
			{paid && item.caseSize && (
				<PackEntry
					key={paid.qty}
					sku={item.sku}
					qty={paid.qty}
					size={item.caseSize}
					max={stockLimit(item, free?.qty ?? 0, negative)}
					change={(qty) => save({ ...paid, qty, caseSize: item.caseSize })}
				/>
			)}
			{canDiscount && (
				<button
					className="nf-link"
					type="button"
					aria-label={`${item.maxDiscountBps ? "Edit" : "Request"} discount ${item.sku}`}
					onClick={() => toggle(true)}
				>
					<Tags size={18} />
					{discountLabel(paid) ||
						(item.maxDiscountBps ? "Add discount" : "Request discount")}
				</button>
			)}
			{open && canDiscount && (
				<DiscountDialog
					item={item}
					line={paid}
					save={save}
					close={() => toggle(false)}
				/>
			)}
			{item.freeIssueAllowed && (
				<div className="nf-row nf-free">
					<label className="nf-check">
						<input
							type="checkbox"
							aria-label={`Free issue ${item.sku}`}
							disabled={!free && max <= 0}
							checked={!!free}
							onChange={(e) => change(e.target.checked ? 1 : 0)}
						/>
						Free issue
					</label>
					{free && (
						<Stepper
							free
							item={item}
							qty={free.qty}
							max={max}
							change={change}
						/>
					)}
				</div>
			)}
			{free && (
				<small className="nf-left">
					{free.qty} free · {item.stock - (paid?.qty ?? 0) - free.qty} available
					after this sale
				</small>
			)}
		</div>
	);
}
