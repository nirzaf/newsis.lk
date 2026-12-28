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
import { cents, day, shortRef } from "./desk";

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

function mount(
	checkedIn = true,
	configure?: (state: MobileProps["state"]) => void,
) {
	const initial = setup(sample(), "test-only");
	initial.sessionId = checkedIn ? "shift" : null;
	initial.products[0].stock = 1;
	initial.products[1].expiry = "2000-01-01";
	initial.products[2].stock = 0;
	initial.customers[0].creditLimit = 10000;
	configure?.(initial);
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
				chooseRoute={noop}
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
	const { calls, print } = mount(true, (s) => {
		if (s.policy) s.policy.negativeStock = false;
	});
	click(/^Sell$/);
	click(/Hilltop/);
	expect(screen.getByText("Expired")).toBeTruthy();
	expect(screen.getByText("Out of stock")).toBeTruthy();
	click(/Add Safe Hair Oil/);
	expect(button(/Increase Safe Hair Oil/).disabled).toBe(true);
	click(/Review ·/);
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
	expect(print.mock.calls[1]).toEqual([print.mock.calls[0][0], true, "receipt"]);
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
	click(/^Outstanding/);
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

it("uses one shared stock pool and supports free-only invoices without a payment", async () => {
	const { calls } = mount(true, (s) => {
		if (s.policy) s.policy.negativeStock = false;
	});
	click(/^Sell$/);
	click(/Hilltop Salon/);
	const free = screen.getByLabelText<HTMLInputElement>("Free issue N045");
	fireEvent.click(free);
	expect(button(/Add Safe Hair Oil/).disabled).toBe(true);
	expect(button(/Increase free Safe Hair/).disabled).toBe(true);
	click(/Review ·/);
	expect(screen.getByText(/No payment is due/)).toBeTruthy();
	expect(screen.queryByRole("button", { name: "Credit" })).toBeNull();
	click(/Confirm sale/);
	await screen.findByRole("heading", { name: "Invoice" });
	expect(calls).toHaveBeenCalledWith(
		"sale",
		expect.objectContaining({
			cash: 0,
			total: 0,
			lines: [
				expect.objectContaining({
					sku: "N045",
					price: 45000,
					qty: 1,
					freeIssue: true,
					discountBps: 0,
				}),
			],
		}),
	);
});

it("keeps catalog-only items searchable and blocks unauthorized offers", () => {
	mount(true, (state) => {
		state.products[0].freeIssueAllowed = false;
		state.products[0].maxDiscountBps = 0;
		state.products[0].discountBps = 900;
		state.products[2].catalogOnly = true;
		state.products[2].stock = 10;
	});
	click(/^Sell$/);
	click(/Hilltop Salon/);
	click(/Add Safe Hair Oil/);
	expect(screen.queryByLabelText("Free issue N045")).toBeNull();
	expect(screen.queryByLabelText("Edit discount N045")).toBeNull();
	expect(screen.queryByLabelText("Request discount N045")).toBeNull();
	expect(button(/Review ·/).textContent).toContain("450.00");
	fireEvent.change(screen.getByLabelText(/Search products/), {
		target: { value: "N061" },
	});
	expect(screen.getByText("Not on vehicle")).toBeTruthy();
	expect(screen.queryByRole("button", { name: /Add After Shave/ })).toBeNull();
});

it("shows exact ERP invoice amounts for fractional history without allowing piece returns", () => {
	mount(true, (state) => {
		state.invoices = [
			{
				id: "ERP-HIST",
				customerId: state.customers[0].id,
				reference: "INV-HISTORY",
				createdAt: "2026-04-12T10:00:00Z",
				total: 27500,
				paid: 20000,
				outstanding: 6000,
				lines: [
					{
						sku: "N045",
						itemName: "Historical test item",
						qty: 1.25,
						unit: "Kg",
						price: 19000,
						amount: 23750,
						discountBps: 0,
						taxBps: 0,
					},
				],
			},
		];
	});
	click(/Hilltop Salon/);
	click(/INV-HISTORY/);
	expect(screen.getByText("Historical test item")).toBeTruthy();
	expect(screen.getByText("LKR 237.50")).toBeTruthy();
	expect(screen.getByText("LKR 275.00")).toBeTruthy();
	expect(screen.getByText("LKR 60.00")).toBeTruthy();
	expect(screen.queryByRole("button", { name: "Return products" })).toBeNull();
});

it("names what still blocks check-in and shortens only provisional references", () => {
	mount(false);
	click(/^Check in$/);
	expect(button(/Confirm check-in/).disabled).toBe(true);
	expect(screen.getByText(/Still needed/).textContent).toBe(
		"Still needed: stock confirmation, selfie, GPS location",
	);
	fireEvent.click(screen.getByRole("checkbox"));
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => ({fillRect:vi.fn(),fillText:vi.fn()}) as unknown as CanvasRenderingContext2D);
vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,YWJj");
click(/Take a selfie/);
	expect(screen.queryByText(/Still needed/)).toBeNull();
	expect(button(/Confirm check-in/).disabled).toBe(false);
	expect(shortRef("NS-96DA57B5-94F8-4FDB-B01A-FCDC3ADE5BA4")).toBe(
		"NS-96DA57B5",
	);
	expect(shortRef("ACC-SINV-2026-00042")).toBe("ACC-SINV-2026-00042");
});

it("resumes an open sale from Home and offers the visit after a new invoice", async () => {
	mount();
	expect(screen.queryByText("Continue open sale")).toBeNull();
	click(/^Sell$/);
	click(/Hilltop Salon/);
	expect(screen.queryByRole("button", { name: /Review ·/ })).toBeNull();
	click(/Add Safe Hair Oil/);
	click(/^In cart/);
	expect(screen.queryByText(/Styling Powder/)).toBeNull();
	click(/^Home$/);
	click(/Continue open sale/);
	click(/Review ·/);
	click(/Confirm sale/);
	await screen.findByRole("heading", { name: "Invoice" });
	click(/Record visit outcome/);
	expect(screen.getByRole("heading", { name: "Record visit" })).toBeTruthy();
	click(/^Home$/);
	click(/^Invoices$/);
	click(/Hilltop Salon/);
	expect(screen.queryByText("Record visit outcome")).toBeNull();
});

it("uses imported locality suffixes offline and prefers a recorded city", () => {
	mount(true, ({ customers }) => {
		customers[0].name = "Shop - Branch - New Town";
		delete customers[0].area;
		customers[1].name = "Store - NEW TOWN";
		customers[1].area = " ";
		customers[2].name = "Pharmacy - New Town";
		customers[2].area = "Kandy";
		customers[3].name = "Rose-Studio";
		delete customers[3].area;
	});
	click(/^Sell$/);
	const area = screen.getByRole("combobox", { name: "Area" });
	fireEvent.change(area, { target: { value: "city:new town" } });
	expect(button(/Shop - Branch/)).toBeTruthy();
	expect(button(/Store - NEW TOWN/)).toBeTruthy();
	expect(screen.queryByText("Pharmacy - New Town")).toBeNull();
	fireEvent.change(area, { target: { value: "city:kandy" } });
	expect(button(/Pharmacy - New Town/)).toBeTruthy();
	fireEvent.change(area, { target: { value: "city:" } });
	expect(button(/Rose-Studio/)).toBeTruthy();
});

it("groups city variants, keeps old records accessible and filters counts by area", () => {
	mount(true, ({ customers }) => {
		customers[0].area = "  New   Town ";
		customers[1].area = "NEW town";
		customers[1].outstanding = 100;
		delete customers[2].area;
		customers[2].address = "New Town Road";
		customers[2].outstanding = 200;
		customers[3].area = " ";
	});
	click(/^Customers$/);
	const area = screen.getByRole("combobox", { name: "Area" });
	expect(Array.from((area as HTMLSelectElement).options, (o) => o.textContent)).toEqual([
		"All areas",
		"Area not set",
		"New Town",
	]);
	fireEvent.change(area, { target: { value: "city:new town" } });
	expect(button(/^Not visited\s*2$/)).toBeTruthy();
	click(/^Outstanding\s*1$/);
	expect(button(/Lakeview/)).toBeTruthy();
	expect(screen.queryByText("Hilltop Salon")).toBeNull();
	expect(screen.queryByText("Greenleaf Pharmacy")).toBeNull();
	fireEvent.change(area, { target: { value: "city:" } });
	expect(button(/Greenleaf Pharmacy/)).toBeTruthy();
	expect(screen.queryByText("Lakeview Stores")).toBeNull();
});

it("uses the Pre Order default for new baskets without overriding an invoice selection", () => {
	mount(true, (s) => {
		if (s.policy) s.policy.defaultTransaction = "order";
	});
	click(/^Sell$/);
	click(/Hilltop/);
	click(/Add Safe Hair Oil/);
	click(/Review ·/);
	expect(button(/^Pre Order$/).getAttribute("aria-pressed")).toBe("true");
	click(/^Sales Invoice$/);
	click(/^Back$/);
	click(/Review ·/);
	expect(button(/^Sales Invoice$/).getAttribute("aria-pressed")).toBe("true");
});
