import { useState } from "react";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MobileProps } from "../../../packages/contracts";
import { sample } from "../../../packages/client";
import { apply, newEvent, setup } from "../../../packages/engine";
import Mobile from "./Mobile";
import { allocate } from "./Collections";
import { cents, day } from "./desk";

beforeEach(() => {
	vi.spyOn(window, "scrollTo").mockImplementation(() => {});
	vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});
const button = (name: RegExp) =>
	screen.getByRole<HTMLButtonElement>("button", { name });
const click = (name: RegExp) => fireEvent.click(button(name));

function mount(checkedIn = true) {
	const initial = setup(sample(), "test-only");
	initial.sessionId = checkedIn ? "shift" : null;
	initial.products[0].stock = 1;
	initial.products[1].expiry = "2000-01-01";
	initial.products[2].stock = 0;
	initial.customers[0].creditLimit = 10000;
	const calls = vi.fn();
	const print = vi.fn().mockRejectedValue(new Error("No printer connected"));
	const noop = async () => {};
	function Host() {
		const [state, setState] = useState(initial);
		const dispatch: MobileProps["dispatch"] = async (type, payload) => {
			calls(type, payload);
			const event = newEvent(state, type, payload);
			setState(apply(state, event));
			return event;
		};
		return (
			<Mobile
				state={state}
				queue={state.events.map((e) => ({ id: e.id, status: "Pending" }))}
				online={false}
				syncing={false}
				dispatch={dispatch}
				saveDraft={noop}
				demo
				logout={noop}
				print={print}
				sync={noop}
			/>
		);
	}
	render(<Host />);
	return { calls, print };
}

it("locks financial transactions until shift check-in and reports offline state", () => {
	mount(false);
	click(/^Sell$/);
	expect(screen.getByText("Check in first")).toBeTruthy();
	click(/^Collections$/);
	expect(button(/Start check-in/)).toBeTruthy();
	click(/Offline/);
	expect(button(/Waiting for connection/).disabled).toBe(true);
});

it("records a mixed sale once, reserves stock and retains the receipt on printer failure", async () => {
	const { calls, print } = mount();
	click(/^Sell$/);
	click(/Hilltop/);
	expect(screen.getByText("Expired")).toBeTruthy();
	expect(screen.getByText("Out of stock")).toBeTruthy();
	click(/Add Safe Hair Oil/);
	expect(button(/Increase Safe Hair Oil/).disabled).toBe(true);
	click(/Review sale/);
	click(/^Credit$/);
	expect(button(/Confirm sale/).disabled).toBe(true);
	click(/^Mixed$/);
	fireEvent.change(screen.getByLabelText(/Cash received/), {
		target: { value: "350" },
	});
	const submit = button(/Confirm sale/);
	fireEvent.click(submit);
	fireEvent.click(submit);
	await screen.findByRole("heading", { name: "Invoice" });
	expect(calls).toHaveBeenCalledTimes(1);
	expect(calls).toHaveBeenCalledWith(
		"sale",
		expect.objectContaining({ cash: 35000, total: 45000 }),
	);
	click(/^Print receipt$/);
	expect((await screen.findByRole("alert")).textContent).toContain(
		"No printer connected",
	);
	click(/^Reprint copy$/);
	await waitFor(() => expect(print).toHaveBeenCalledTimes(2));
	expect(print.mock.calls[1]).toEqual([print.mock.calls[0][0], true]);
	expect(calls).toHaveBeenCalledTimes(1);
	click(/Collect payment/);
	fireEvent.change(screen.getByLabelText(/Allocate to/), {
		target: { value: "100.01" },
	});
	expect(button(/Record payment/).disabled).toBe(true);
	click(/100.00 due/);
	click(/^Cheque$/);
	expect(button(/Record payment/).disabled).toBe(true);
	click(/^Cash$/);
	click(/Record payment/);
	await screen.findByRole("heading", { name: "Payment receipt" });
	expect(calls).toHaveBeenCalledWith(
		"payment",
		expect.objectContaining({ amount: 10000, method: "Cash" }),
	);
	expect(button(/^Print receipt$/)).toBeTruthy();
});

it("matches vehicle stock by barcode and filters the assigned route", () => {
	mount();
	click(/Vehicle stock/);
	fireEvent.change(screen.getByLabelText(/Search products/), {
		target: { value: "100066" },
	});
	expect(screen.getByText(/Styling Powder/)).toBeTruthy();
	expect(screen.queryByText(/Safe Hair/)).toBeNull();
	click(/^Customers$/);
	fireEvent.change(screen.getByLabelText("Filter customers"), {
		target: { value: "Outstanding" },
	});
	expect(screen.getByText(/No customers match/)).toBeTruthy();
});

it("allocates only the remaining balance after partial returns", () => {
	const invoices = [
		{
			id: "a",
			customerId: "x",
			createdAt: "",
			reference: "A",
			lines: [{ sku: "P", qty: 3, price: 101, discountBps: 0, taxBps: 0 }],
			returned: { P: 1 },
			total: 303,
			paid: 100,
		},
	];
	expect(allocate(invoices, { a: "1.02" })?.total).toBe(102);
	for (const a of ["0", "1.03", "-1", "0.003", "NaN", "1e2"])
		expect(allocate(invoices, { a })).toBeNull();
	expect(cents("100.2")).toBe(10020);
	expect(day("2026-03-31T18:30:00Z")).toBe("2026-04-01");
});
