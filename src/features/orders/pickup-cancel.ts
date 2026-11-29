import type { RoleScope } from "@/lib/role-scope";
import { tx, txKey } from "@/lib/i18n/tx";
import { JOB_PICKUP, dict, dicts, isCancelledStatus, isDeliveredStatus, isWarehouseLine, lineKey, linePickup, lineState, orderLines, text, type Dict, type Job, type Shipment } from "./model";

/**
 * Cancelling a pickup from a designer.
 *
 * Store Valley's service has no cancel for a pickup (only a warehouse delivery
 * can be cancelled through it), so the panel never tells Store Valley anything
 * here. Before a pickup is booked, taking the "ready" mark off the item is the
 * whole cancellation. Once it is booked, a person asks Store Valley to cancel
 * it, and the panel then records that and frees the items.
 *
 * The item's own record must lose "Ready to Pickup" in the same write: the
 * server books a pickup for every ready item that has no tracking number.
 */

const lower = (value: unknown) => text(value).toLowerCase();
/** "pickup_completed", "outForDelivery" and "Out for delivery" all compare equal. */
const plain = (value: unknown) => lower(value).replace(/[^a-z]/g, "");

/** The driver already holds the items: there is nothing left to cancel. */
const COLLECTED = ["pickupcompleted", "verificationpassed", "verificationfailed", "outfordelivery", "delivered", "completed", "returned"];
/** Requested, perhaps with a driver assigned, but not collected. */
const OPEN = ["requested", "requestcreated", "pickupscheduled", "pending", "confirmed", "ready", "assigned", "orderassigned"];

export const isCollectedStatus = (status: unknown) => COLLECTED.includes(plain(status));

/** What becomes of the items once their pickup is cancelled. */
export const PICKUP_OUTCOMES = [
  { value: "designer", label: txKey("The items stay with the designer"), effect: txKey("They go back to “With designer” and the designer can mark them ready again for a new pickup. If an earlier request for them failed, a super admin then presses “Retry delivery requests”.") },
  { value: "dropped", label: txKey("The items will not be shipped"), effect: txKey("They are marked cancelled and no pickup is booked for them again. Use this when the order itself is being cancelled.") },
] as const;
export type PickupOutcome = (typeof PICKUP_OUTCOMES)[number]["value"];

/** An item still records this pickup as its own. */
const holdsPickup = (order: Dict, trackingId: string) => orderLines(order).some((line) => !isWarehouseLine(line) && text(linePickup(line).delivery_tracking_id) === trackingId);

/**
 * A super admin may cancel a booked pickup until the driver has collected it.
 * A pickup Store Valley has already cancelled still qualifies while an item
 * holds it: Store Valley's update never frees the item, so this does.
 */
export function canCancelPickup(scope: RoleScope, order: Dict, shipment: Shipment) {
  if (!scope.isSuperAdmin || shipment.type !== "custom" || !shipment.trackingId || shipment.delivered || isCollectedStatus(shipment.status)) return false;
  return !shipment.cancelled || holdsPickup(order, shipment.trackingId);
}

/**
 * May the dialog's confirm button be pressed? It needs Store Valley's answer
 * (not "collected"), a choice, a reason and, for a booked pickup that neither
 * side shows as cancelled, the person's word that Store Valley agreed.
 */
export function canConfirmPickupCancel(input: { booked: boolean; found: { state: PickupStateAt; status: string } | null; outcome: string; reason: string; agreed: boolean; cancelledHere: boolean }) {
  if (!input.outcome || !input.reason.trim()) return false;
  if (!input.booked) return true;
  if (!input.found || input.found.state === "collected") return false;
  return input.cancelledHere || input.found.state === "cancelled" || input.agreed;
}

/** A super admin may stop a pickup that is marked ready but not booked. While the server is booking it, there is nothing safe to stop. */
export function canStopPickup(scope: RoleScope, order: Dict, line: Dict) {
  if (!scope.isSuperAdmin || isWarehouseLine(line)) return false;
  const state = lineState(order, line).state;
  return state === "ready_for_pickup" || state === "request_failed";
}

/** The server's job for this designer's pickup is waiting or running, so a booking may land any second. */
export function pickupBeingBooked(jobs: Job[], designerUid: string) {
  return jobs.some((job) => job.kind === JOB_PICKUP && job.designerUid === designerUid && (job.status === "queued" || job.status === "processing"));
}

export type PickupStateAt = "open" | "collected" | "cancelled" | "unknown";

/**
 * Where a pickup stands at Store Valley, from its answer to a lookup. A missing
 * record, a refusal or a status this panel does not know is "unknown": the
 * person is told so rather than shown a guess.
 */
export function pickupStateAt(response: { status: number; body: Dict } | null): { state: PickupStateAt; status: string } {
  const body = dict(response?.body);
  const found = Boolean(response) && response!.status >= 200 && response!.status < 300 && Boolean(text(body.request_id) || text(body.delivery_order_id) || text(body.order_id) || text(body.client_order_id));
  if (!found) return { state: "unknown", status: "" };
  const status = text(body.status);
  if (isCancelledStatus(status)) return { state: "cancelled", status };
  if (COLLECTED.includes(plain(status))) return { state: "collected", status };
  if (OPEN.includes(plain(status))) return { state: "open", status };
  return { state: "unknown", status };
}

const FURTHEST: PickupStateAt[] = ["collected", "cancelled", "open", "unknown"];

/**
 * One state from several answers about the same pickup (its request and the
 * delivery linked to it): collected wins over cancelled, cancelled over open,
 * and anything over an answer that says nothing.
 */
export function pickupStateOf(responses: ({ status: number; body: Dict } | null)[]): { state: PickupStateAt; status: string } {
  const read = responses.map(pickupStateAt);
  for (const state of FURTHEST) {
    const hit = read.find((item) => item.state === state && (state !== "unknown" || item.status));
    if (hit) return hit;
  }
  return { state: "unknown", status: "" };
}

export type PickupCancelInput ={ outcome: PickupOutcome; reason: string; by: { uid: string; name: string }; now: unknown };
export type PickupTarget = { trackingId: string } | { lineKey: string };

/** The item's pickup record after a cancellation: no ready mark and no tracking number, with who cancelled it and why. */
function cancelledPickup(line: Dict, input: PickupCancelInput, trackingId: string): Dict {
  return {
    ...line,
    product_pickup_info: {
      ...linePickup(line),
      status: input.outcome === "dropped" ? "cancelled" : "",
      delivery_id: "",
      delivery_tracking_id: "",
      ...(trackingId ? { cancelled_tracking_id: trackingId } : {}),
      cancelled_at: input.now,
      cancelled_by: input.by.uid,
      cancelled_by_name: input.by.name,
      cancel_reason: input.reason.trim(),
    },
  };
}

/**
 * The order fields to write when a pickup is cancelled. With a tracking number
 * it is a booked pickup: its entry is kept but marked cancelled and moved to
 * the end (the customer app shows the first entry that holds a product, and the
 * next request's number counts the cancelled one), and every item it carried is
 * freed. With a line key it is one item that is marked ready but not booked.
 * `order_status` is never touched.
 */
export function withPickupCancelled(order: Dict, target: PickupTarget, input: PickupCancelInput): { patch: Dict; deliveryIds: string[] } | { error: string } {
  if (!input.reason.trim()) return { error: tx("Write why the pickup is cancelled.") };
  const lines = orderLines(order);

  if ("lineKey" in target) {
    const index = lines.findIndex((line) => lineKey(line) === target.lineKey);
    if (index < 0) return { error: tx("That item is no longer on the order. Reload and try again.") };
    const line = lines[index];
    if (isWarehouseLine(line)) return { error: tx("This item ships from the warehouse, so there is no pickup to cancel.") };
    const pickup = linePickup(line);
    if (text(pickup.delivery_tracking_id)) return { error: tx("A pickup is already booked for this item. Cancel it under Deliveries.") };
    if (!["ready to pickup", "retry"].includes(lower(pickup.status))) return { error: tx("This item is not marked ready, so there is no pickup to cancel.") };
    const items = lines.slice();
    items[index] = cancelledPickup(line, input, "");
    return { patch: { "order_items.cart_items": items }, deliveryIds: [] };
  }

  const trackingId = target.trackingId;
  const entries = dicts(order.delivery_info_list);
  const hit = entries.filter((entry) => text(entry.delivery_tracking_id) === trackingId);
  if (!trackingId || !hit.length) return { error: tx("That pickup is no longer on the order. Reload and try again.") };
  if (hit.some((entry) => text(entry.delivery_type) !== "custom")) return { error: tx("That request is a warehouse delivery, not a pickup from a designer.") };
  if (hit.every((entry) => isCancelledStatus(entry.status)) && !holdsPickup(order, trackingId)) return { error: tx("This pickup is already cancelled.") };
  if (hit.some((entry) => isDeliveredStatus(entry.status) || isCollectedStatus(entry.status))) return { error: tx("The driver has already collected these items, so the pickup can no longer be cancelled.") };

  const carried = new Set(hit.flatMap((entry) => (Array.isArray(entry.product_ids) ? entry.product_ids.map(text) : [])));
  const items = lines.map((line) => {
    if (isWarehouseLine(line)) return line;
    const pickup = linePickup(line);
    const own = text(pickup.delivery_tracking_id);
    // An item still in process whose record lost its number is taken by product; one marked ready again, or never on a pickup, is not.
    const onThisPickup = own === trackingId || (!own && lower(pickup.status) === "processing" && carried.has(text(line.product_id)));
    return onThisPickup ? cancelledPickup(line, input, trackingId) : line;
  });
  const others = entries.filter((entry) => !hit.includes(entry));
  const otherPickupOpen = others.some((entry) => text(entry.delivery_type) === "custom" && !isCancelledStatus(entry.status) && !isDeliveredStatus(entry.status));
  // Another item still marked ready has its own queued or failed request, which this status reports.
  const otherWaiting = items.some((line) => !isWarehouseLine(line) && ["ready to pickup", "retry"].includes(lower(linePickup(line).status)));
  return {
    deliveryIds: [...new Set(hit.map((entry) => text(dict(entry.delivery_ref).id)).filter(Boolean))],
    patch: {
      delivery_info_list: [...others, ...hit.map((entry) => ({ ...entry, status: "cancelled" }))],
      "order_items.cart_items": items,
      ...(otherPickupOpen || otherWaiting ? {} : { custom_shipping_request_status: "cancelled" }),
    },
  };
}
