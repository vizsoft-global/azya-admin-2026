import { describe, expect, it } from "vitest";
import { scopeOf } from "@/lib/role-scope";
import { lineState, shipments, withLineReady, type Dict, type Job } from "@/features/orders/model";
import { PICKUP_OUTCOMES, canCancelPickup, canConfirmPickupCancel, canStopPickup, pickupBeingBooked, pickupStateAt, pickupStateOf, withPickupCancelled } from "@/features/orders/pickup-cancel";

const staff = scopeOf({ role_unique_key: "ops", user_role: "Admin" }, "s1");
const admin = scopeOf({ role_unique_key: "super_admin", user_role: "SuperAdmin" }, "a1");
const dana = scopeOf({ role_unique_key: "designer", user_role: "Designer" }, "d2");

const NOW = "now";
const BY = { uid: "a1", name: "Amal" };
const warehouseLine = (extra: Dict = {}): Dict => ({ cart_item_id: 1, product_id: "P1", product_main_type: "ready", quantity: 2, product_designer_id: "d1", product_stock_info: { is_preferred_vendor: true }, ...extra });
const customLine = (extra: Dict = {}): Dict => ({ cart_item_id: 2, product_id: "P2", product_main_type: "custom", quantity: 1, product_designer_id: "d2", product_stock_info: { is_preferred_vendor: false }, ...extra });
const booked = (tracking: string, extra: Dict = {}): Dict => customLine({ product_pickup_info: { status: "processing", delivery_id: tracking, delivery_tracking_id: tracking, pickup_address: { city: "Salmiya" } }, ...extra });
const ready = (extra: Dict = {}): Dict => customLine({ product_pickup_info: { status: "Ready to Pickup", pickup_address: { city: "Salmiya" } }, ...extra });
const entry = (tracking: string, extra: Dict = {}): Dict => ({ delivery_tracking_id: tracking, status: "REQUESTED", delivery_type: "custom", product_ids: ["P2"], has_code: true, ...extra });
const order = (lines: Dict[], extra: Dict = {}): Dict => ({ order_id: "ORDAZYA9", payment_status: "CAPTURED", order_items: { subtotal: 50, cart_items: lines }, ...extra });
const input = (outcome: "designer" | "dropped" = "designer") => ({ outcome, reason: " Wrong address ", by: BY, now: NOW });
const linesOf = (patch: Dict) => patch["order_items.cart_items"] as Dict[];
const pickupOf = (line: Dict) => line.product_pickup_info as Dict;

describe("who may cancel a pickup from a designer", () => {
  const held = order([booked("T1")], { delivery_info_list: [entry("T1")] });
  const pickup = shipments(held)[0];
  it("lets only a super admin cancel a booked pickup that is still open", () => {
    expect(canCancelPickup(admin, held, pickup)).toBe(true);
    expect(canCancelPickup(staff, held, pickup)).toBe(false);
    expect(canCancelPickup(dana, held, pickup)).toBe(false);
    expect(canCancelPickup(admin, held, { ...pickup, type: "ready" })).toBe(false);
    expect(canCancelPickup(admin, held, { ...pickup, trackingId: "" })).toBe(false);
    expect(canCancelPickup(admin, held, { ...pickup, delivered: true })).toBe(false);
  });
  it("still offers it when Store Valley cancelled first and an item is left holding the pickup", () => {
    expect(canCancelPickup(admin, held, { ...pickup, cancelled: true })).toBe(true);
    expect(canCancelPickup(admin, order([customLine()], { delivery_info_list: [entry("T1", { status: "cancelled" })] }), { ...pickup, cancelled: true })).toBe(false);
  });
  it("refuses once the driver has collected the items", () => {
    for (const status of ["pickup_completed", "out_for_delivery", "outForDelivery", "verification_passed", "completed", "returned"]) expect(canCancelPickup(admin, held, { ...pickup, status })).toBe(false);
    for (const status of ["REQUESTED", "request_created", "pickup_scheduled", "order_assigned"]) expect(canCancelPickup(admin, held, { ...pickup, status })).toBe(true);
  });
  it("lets the dialog confirm only with an answer, a choice, a reason and, for an open pickup, Store Valley's agreement", () => {
    const base = { booked: true, found: { state: "open" as const, status: "assigned" }, outcome: "designer", reason: "x", agreed: true, cancelledHere: false };
    expect(canConfirmPickupCancel(base)).toBe(true);
    expect(canConfirmPickupCancel({ ...base, found: null })).toBe(false);
    expect(canConfirmPickupCancel({ ...base, found: { state: "collected", status: "delivered" } })).toBe(false);
    expect(canConfirmPickupCancel({ ...base, outcome: "" })).toBe(false);
    expect(canConfirmPickupCancel({ ...base, reason: "  " })).toBe(false);
    expect(canConfirmPickupCancel({ ...base, agreed: false })).toBe(false);
    expect(canConfirmPickupCancel({ ...base, agreed: false, found: { state: "unknown", status: "" } })).toBe(false);
    expect(canConfirmPickupCancel({ ...base, agreed: false, found: { state: "cancelled", status: "cancelled" } })).toBe(true);
    expect(canConfirmPickupCancel({ ...base, agreed: false, cancelledHere: true })).toBe(true);
    expect(canConfirmPickupCancel({ ...base, agreed: false, booked: false })).toBe(true);
  });
  it("lets a super admin stop a pickup that is marked ready but not booked", () => {
    const waiting = order([ready()]);
    expect(canStopPickup(admin, waiting, ready())).toBe(true);
    expect(canStopPickup(admin, { ...waiting, custom_shipping_request_status: "FAILED" }, ready())).toBe(true);
    expect(canStopPickup(staff, waiting, ready())).toBe(false);
    expect(canStopPickup(dana, waiting, ready())).toBe(false);
  });
  it("offers no stop while the server is booking, once booked, before it is ready, or for a warehouse item", () => {
    expect(canStopPickup(admin, order([ready()], { custom_shipping_request_status: "QUEUED" }), ready())).toBe(false);
    expect(canStopPickup(admin, order([booked("T1")], { delivery_info_list: [entry("T1")] }), booked("T1"))).toBe(false);
    expect(canStopPickup(admin, order([customLine()]), customLine())).toBe(false);
    expect(canStopPickup(admin, order([warehouseLine()]), warehouseLine())).toBe(false);
    expect(canStopPickup(admin, order([ready()], { payment_status: "PENDING" }), ready())).toBe(false);
  });
  it("sees the server's job for that designer still booking", () => {
    const job = (extra: Partial<Job> = {}): Job => ({ id: "ORDAZYA9-CM-d2", kind: "custom_pickup", status: "queued", designerUid: "d2", attempts: 0, lastError: "", ...extra });
    expect(pickupBeingBooked([job()], "d2")).toBe(true);
    expect(pickupBeingBooked([job({ status: "processing" })], "d2")).toBe(true);
    expect(pickupBeingBooked([job({ status: "failed" })], "d2")).toBe(false);
    expect(pickupBeingBooked([job({ status: "requested" })], "d2")).toBe(false);
    expect(pickupBeingBooked([job()], "d9")).toBe(false);
    expect(pickupBeingBooked([job({ kind: "warehouse_delivery", designerUid: "" })], "d2")).toBe(false);
  });
});

describe("what Store Valley says about a pickup", () => {
  const found = (status: string, extra: Dict = {}) => ({ status: 200, body: { request_id: "R1", status, ...extra } });
  it("reads a pickup that has not been collected as open", () => {
    for (const status of ["request_created", "pickup_scheduled", "pending", "confirmed", "ready", "assigned", "order_assigned"]) expect(pickupStateAt(found(status))).toEqual({ state: "open", status });
  });
  it("reads a collected pickup as collected, in either spelling", () => {
    for (const status of ["pickup_completed", "verification_passed", "verification_failed", "outForDelivery", "out_for_delivery", "delivered"]) expect(pickupStateAt(found(status)).state).toBe("collected");
  });
  it("reads a cancelled one as cancelled", () => {
    expect(pickupStateAt(found("cancelled")).state).toBe("cancelled");
    expect(pickupStateAt(found("CANCELED")).state).toBe("cancelled");
  });
  it("does not guess: a missing record, a refusal or a status it does not know is unknown", () => {
    expect(pickupStateAt({ status: 404, body: { message: "not found" } })).toEqual({ state: "unknown", status: "" });
    expect(pickupStateAt({ status: 200, body: {} })).toEqual({ state: "unknown", status: "" });
    expect(pickupStateAt(null)).toEqual({ state: "unknown", status: "" });
    expect(pickupStateAt(found("returned")).state).toBe("collected");
    expect(pickupStateAt(found("failed"))).toEqual({ state: "unknown", status: "failed" });
  });
  it("takes the furthest state when the request and its linked delivery disagree", () => {
    const request = found("pickup_scheduled");
    expect(pickupStateOf([request, { status: 200, body: { order_id: "D1", status: "outForDelivery" } }])).toEqual({ state: "collected", status: "outForDelivery" });
    expect(pickupStateOf([request, { status: 200, body: { order_id: "D1", status: "cancelled" } }])).toEqual({ state: "cancelled", status: "cancelled" });
    expect(pickupStateOf([{ status: 404, body: {} }, { status: 200, body: { order_id: "D1", status: "assigned" } }])).toEqual({ state: "open", status: "assigned" });
    expect(pickupStateOf([request, null])).toEqual({ state: "open", status: "pickup_scheduled" });
    expect(pickupStateOf([found("failed"), { status: 404, body: {} }])).toEqual({ state: "unknown", status: "failed" });
    expect(pickupStateOf([null, null])).toEqual({ state: "unknown", status: "" });
    expect(pickupStateOf([])).toEqual({ state: "unknown", status: "" });
  });
  it("finds the record under any of the ids Store Valley returns", () => {
    expect(pickupStateAt({ status: 200, body: { delivery_order_id: "D1", status: "assigned" } }).state).toBe("open");
    expect(pickupStateAt({ status: 200, body: { order_id: "D1", status: "delivered" } }).state).toBe("collected");
  });
});

describe("cancelling a booked pickup", () => {
  const sent = order([warehouseLine(), booked("T1")], { custom_shipping_request_status: "REQUESTED", delivery_info_list: [entry("T1"), { delivery_tracking_id: "W1", status: "REQUESTED", delivery_type: "ready", product_ids: ["P1"] }] });
  const run = (source: Dict, outcome: "designer" | "dropped" = "designer", tracking = "T1") => withPickupCancelled(source, { trackingId: tracking }, input(outcome));
  const patchOf = (result: ReturnType<typeof run>) => {
    if ("error" in result) throw new Error(result.error);
    return result.patch;
  };

  it("offers two outcomes: back with the designer, or not shipped at all", () => {
    expect(PICKUP_OUTCOMES.map((item) => item.value)).toEqual(["designer", "dropped"]);
  });
  it("marks the entry cancelled, keeps it, and moves it behind the others", () => {
    const patch = patchOf(run(sent));
    expect((patch.delivery_info_list as Dict[]).map((item) => [item.delivery_tracking_id, item.status])).toEqual([["W1", "REQUESTED"], ["T1", "cancelled"]]);
  });
  it("never touches order_status, payment or the warehouse request", () => {
    expect(Object.keys(patchOf(run(sent))).sort()).toEqual(["custom_shipping_request_status", "delivery_info_list", "order_items.cart_items"]);
  });
  it("sets the pickup request status to cancelled when no other pickup is open", () => {
    expect(patchOf(run(sent)).custom_shipping_request_status).toBe("cancelled");
  });
  it("leaves the pickup request status alone while another designer's pickup is still open", () => {
    const other = customLine({ cart_item_id: 3, product_id: "P3", product_designer_id: "d3", product_pickup_info: { status: "processing", delivery_tracking_id: "T2" } });
    const two = order([booked("T1"), other], { custom_shipping_request_status: "REQUESTED", delivery_info_list: [entry("T1"), entry("T2", { product_ids: ["P3"] })] });
    const patch = patchOf(run(two));
    expect("custom_shipping_request_status" in patch).toBe(false);
    expect(pickupOf(linesOf(patch)[1])).toEqual({ status: "processing", delivery_tracking_id: "T2" });
  });
  it("puts the items back with the designer, free to be marked ready again", () => {
    const patch = patchOf(run(sent, "designer"));
    const [first, second] = linesOf(patch);
    expect(first).toEqual(warehouseLine());
    expect(pickupOf(second)).toEqual({ status: "", delivery_id: "", delivery_tracking_id: "", pickup_address: { city: "Salmiya" }, cancelled_tracking_id: "T1", cancelled_at: NOW, cancelled_by: "a1", cancelled_by_name: "Amal", cancel_reason: "Wrong address" });
    const after = { ...sent, ...patch, order_items: { cart_items: linesOf(patch) } };
    expect(lineState(after, second).state).toBe("with_designer");
  });
  it("marks the items cancelled when they will not be shipped", () => {
    const patch = patchOf(run(sent, "dropped"));
    const second = linesOf(patch)[1];
    expect(pickupOf(second).status).toBe("cancelled");
    expect(pickupOf(second).delivery_tracking_id).toBe("");
    const after = { ...sent, ...patch, order_items: { cart_items: linesOf(patch) } };
    expect(lineState(after, second).state).toBe("cancelled");
  });
  it("frees every item the pickup carried, also one still in process whose record lost the tracking number", () => {
    const second = customLine({ cart_item_id: 4, product_id: "P4", product_pickup_info: { status: "processing" } });
    const both = order([booked("T1"), second], { delivery_info_list: [entry("T1", { product_ids: ["P2", "P4"] })] });
    const lines = linesOf(patchOf(run(both)));
    expect(lines.map((line) => pickupOf(line).status)).toEqual(["", ""]);
    expect(lines.map((line) => pickupOf(line).cancelled_tracking_id)).toEqual(["T1", "T1"]);
  });
  it("leaves an item alone that is already on another pickup", () => {
    const moved = booked("T9");
    const patch = patchOf(run(order([moved], { delivery_info_list: [entry("T1"), entry("T9")] })));
    expect(linesOf(patch)[0]).toEqual(moved);
  });
  it("frees the items of a pickup Store Valley already cancelled", () => {
    const patch = patchOf(run({ ...sent, delivery_info_list: [entry("T1", { status: "cancelled" })] }));
    expect(pickupOf(linesOf(patch)[1]).delivery_tracking_id).toBe("");
    expect((patch.delivery_info_list as Dict[]).map((item) => item.status)).toEqual(["cancelled"]);
  });
  it("names the delivery records of the pickup, so every one is marked", () => {
    const result = run({ ...sent, delivery_info_list: [entry("T1", { delivery_ref: { id: "D1" } }), entry("T1", { delivery_ref: { id: "D2" } }), entry("T9", { delivery_ref: { id: "D9" } })] });
    if ("error" in result) throw new Error(result.error);
    expect(result.deliveryIds).toEqual(["D1", "D2"]);
  });
  it("does not strip an item that was marked ready again, or never was on the pickup", () => {
    const again = ready({ cart_item_id: 5 });
    const never = customLine({ cart_item_id: 6 });
    const patch = patchOf(run(order([booked("T1"), again, never], { delivery_info_list: [entry("T1")] })));
    expect(linesOf(patch).slice(1)).toEqual([again, never]);
  });
  it("leaves a warehouse item alone even if it shares the pickup's product", () => {
    const shared = warehouseLine({ product_id: "P2", product_pickup_info: { status: "processing" } });
    const patch = patchOf(run(order([shared, booked("T1")], { delivery_info_list: [entry("T1")] })));
    expect(linesOf(patch)[0]).toEqual(shared);
  });
  it("keeps a failed or queued pickup status while another item still waits for its pickup", () => {
    const waiting = ready({ cart_item_id: 7, product_id: "P7", product_designer_id: "d7" });
    const patch = patchOf(run(order([booked("T1"), waiting], { custom_shipping_request_status: "FAILED", delivery_info_list: [entry("T1")] })));
    expect("custom_shipping_request_status" in patch).toBe(false);
  });
  it("counts a delivered pickup as closed when setting the pickup status", () => {
    const patch = patchOf(run(order([booked("T1")], { delivery_info_list: [entry("T1"), entry("T0", { status: "delivered", product_ids: ["P0"] })] })));
    expect(patch.custom_shipping_request_status).toBe("cancelled");
  });
  it("refuses a pickup that is gone, already cancelled with nothing left on it, delivered, collected, or not a pickup", () => {
    expect(run(sent, "designer", "nope")).toHaveProperty("error");
    expect(run(order([customLine()], { delivery_info_list: [entry("T1", { status: "cancelled" })] }))).toHaveProperty("error");
    expect(run({ ...sent, delivery_info_list: [entry("T1", { status: "completed" })] })).toHaveProperty("error");
    expect(run({ ...sent, delivery_info_list: [entry("T1", { status: "returned" })] })).toHaveProperty("error");
    expect(run({ ...sent, delivery_info_list: [entry("T1", { status: "delivered" })] })).toHaveProperty("error");
    expect(run({ ...sent, delivery_info_list: [entry("T1", { status: "pickup_completed" })] })).toHaveProperty("error");
    expect(run(sent, "designer", "W1")).toHaveProperty("error");
  });
  it("needs a reason", () => {
    expect(withPickupCancelled(sent, { trackingId: "T1" }, { ...input(), reason: "   " })).toHaveProperty("error");
  });
});

describe("stopping a pickup that is not booked yet", () => {
  const waiting = order([warehouseLine(), ready()], { custom_shipping_request_status: "FAILED", delivery_info_list: [{ delivery_tracking_id: "W1", status: "REQUESTED", delivery_type: "ready", product_ids: ["P1"] }] });
  const run = (source: Dict, outcome: "designer" | "dropped" = "designer", key = "2|P2") => withPickupCancelled(source, { lineKey: key }, input(outcome));

  it("takes the ready mark off one item and writes nothing else", () => {
    const result = run(waiting);
    if ("error" in result) throw new Error(result.error);
    expect(Object.keys(result.patch)).toEqual(["order_items.cart_items"]);
    const [first, second] = linesOf(result.patch);
    expect(first).toEqual(warehouseLine());
    expect(pickupOf(second)).toEqual({ status: "", pickup_address: { city: "Salmiya" }, delivery_id: "", delivery_tracking_id: "", cancelled_at: NOW, cancelled_by: "a1", cancelled_by_name: "Amal", cancel_reason: "Wrong address" });
  });
  it("marks it cancelled when it will not be shipped", () => {
    const result = run(waiting, "dropped");
    if ("error" in result) throw new Error(result.error);
    expect(pickupOf(linesOf(result.patch)[1]).status).toBe("cancelled");
  });
  it("also stops an item waiting for a retry", () => {
    expect(run(order([customLine({ product_pickup_info: { status: "Retry" } })]))).toHaveProperty("patch");
  });
  it("lets the designer mark the item ready again afterwards", () => {
    const result = run(waiting);
    if ("error" in result) throw new Error(result.error);
    const again = withLineReady(linesOf(result.patch), "2|P2", { address_line_1: "Street 4", city: "Salmiya", shipping_name: "Dana", shipping_phone: "+96550000002" }, NOW);
    expect(again).toHaveProperty("items");
  });
  it("refuses an item that is gone, from the warehouse, not marked ready, or already booked", () => {
    expect(run(waiting, "designer", "9|P9")).toHaveProperty("error");
    expect(run(waiting, "designer", "1|P1")).toHaveProperty("error");
    expect(run(order([customLine()]))).toHaveProperty("error");
    expect(run(order([booked("T1")], { delivery_info_list: [entry("T1")] }))).toHaveProperty("error");
  });
});
