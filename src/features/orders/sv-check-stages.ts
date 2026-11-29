import { txKey } from "@/lib/i18n/tx";
import type { Dict } from "./model";
import type { Evidence, SvEvent, TestDef, TestKey, TestRecord } from "./sv-check";

/**
 * The stages of each Store Valley test: what Store Valley does at each one,
 * the update it then sends, and the same update as the check page's own
 * simulation. The actions are written for a Store Valley developer and are
 * copied in English whatever the panel language.
 */

export type StageResource = "warehouse_intake_request" | "pickup_request" | "return_request" | "delivery_order";

export type Stage = {
  resource: StageResource;
  /** The status the update carries. */
  status: string;
  /** What Store Valley does to reach it. English; shown with `tx`. */
  action: string;
  otpVerified?: boolean;
  wrongAttempts?: number;
  photo?: boolean;
  signature?: boolean;
};

const DOOR = { otpVerified: true, photo: true, signature: true };

const PICKUP_STAGES: Stage[] = [
  { resource: "pickup_request", status: "pickup_scheduled", action: txKey("Assign a driver to the pickup.") },
  { resource: "pickup_request", status: "pickup_completed", action: txKey("In the driver app, collect the unit from the designer and take the designer's signature.") },
  { resource: "delivery_order", status: "delivered", action: txKey("At the customer's door, enter the correct code and record a photo and a signature."), ...DOOR },
];

const STAGES: Record<TestKey, Stage[]> = {
  t1_intake: [
    { resource: "warehouse_intake_request", status: "pickup_scheduled", action: txKey("Assign a driver to the intake.") },
    { resource: "warehouse_intake_request", status: "pickup_completed", action: txKey("In the driver app, enter a wrong code once, then the correct code, and complete the pickup of the 12 units."), otpVerified: true, wrongAttempts: 1 },
    { resource: "warehouse_intake_request", status: "verification_passed", action: txKey("In the warehouse app, check the 12 units and pass them.") },
    { resource: "warehouse_intake_request", status: "stored", action: txKey("Put the units on the shelf so the intake is fully placed.") },
  ],
  t2_delivery: [
    { resource: "delivery_order", status: "order_assigned", action: txKey("Assign a driver to the delivery.") },
    { resource: "delivery_order", status: "out_for_delivery", action: txKey("In the driver app, collect the parcel from the warehouse.") },
    { resource: "delivery_order", status: "delivered", action: txKey("At the customer's door, enter the correct code and record a photo and a signature."), ...DOOR },
  ],
  t3_designer: PICKUP_STAGES,
  t4_custom: PICKUP_STAGES,
  t5_return: [
    { resource: "return_request", status: "pickup_scheduled", action: txKey("Assign a driver to the return.") },
    { resource: "return_request", status: "pickup_completed", action: txKey("In the driver app, collect the unit from the customer: correct code, condition photo and signature."), ...DOOR },
    { resource: "return_request", status: "verification_passed", action: txKey("In the warehouse app, check the returned unit and pass it.") },
    { resource: "return_request", status: "return_completed", action: txKey("Put the unit back on the shelf so the return is completed.") },
  ],
};

export const stagesFor = (key: TestKey): Stage[] => STAGES[key] ?? [];

/** Either source (the stored record, a read, or an update) has shown this stage's status. */
export const stageSeen = (stage: Stage, evidence: Evidence) => evidence.statuses.has(stage.status);

/** The status a test starts on, used as "previous" for its first stage. */
export function firstStatus(key: TestKey) {
  return key === "t1_intake" ? "intake_created" : key === "t2_delivery" ? "pending" : key === "t5_return" ? "return_initiated" : "request_created";
}

const deliveryIdOf = (record: TestRecord) => record.deliveryOrderId || record.trackingId;

/**
 * The update Store Valley sends for a stage, in the format of its guide
 * (section 11), filled with this test's ids. Values Store Valley makes itself
 * stay as placeholders.
 */
export function expectedUpdate(stage: Stage, record: TestRecord, previous: string): Dict {
  const data: Dict = {};
  if (stage.photo || stage.signature) data.proof = { photo_url: stage.photo ? "<proof-url>" : null, signature_url: stage.signature ? "<signature-url>" : null, proof_id: "<proof-id>" };
  if (stage.otpVerified) data.otp_verification = { required: true, status: "verified", failed_attempts: stage.wrongAttempts ?? 0, verified_at: "<ISO-8601>" };
  const tail = { timestamp: "<ISO-8601>", ...(Object.keys(data).length ? { data } : {}) };
  const head = { event_id: "<your event id>", event_type: `storevalley.${stage.resource}.${stage.status}`, resource_type: stage.resource };
  if (stage.resource === "delivery_order") {
    return { ...head, resource_id: deliveryIdOf(record), client_order_id: record.reference, original_source_location_id: record.originalSource || "<source-location-id>", new_status: stage.status, previous_status: previous, ...tail };
  }
  return {
    ...head,
    resource_id: record.trackingId,
    external_request_id: record.reference,
    delivery_order_id: record.deliveryOrderId || "<delivery-order-id>",
    original_source_location_id: record.originalSource || "<source-location-id>",
    status: stage.status,
    previous_status: previous,
    ...tail,
  };
}

/** The expected update as text to hand to Store Valley's developer: where it goes, how it is signed, and the body. */
export function expectedText(stage: Stage, record: TestRecord, previous: string, webhookUrl: string) {
  return [
    `POST ${webhookUrl}`,
    "Content-Type: application/json",
    'X-StoreValley-Signature: <HMAC-SHA256 of "<timestamp>.<raw JSON body>" with the shared signing key>',
    "X-StoreValley-Signature-Timestamp: <timestamp>",
    "",
    JSON.stringify(expectedUpdate(stage, record, previous), null, 2),
  ].join("\n");
}

/** What the back office needs to send this stage to itself as a simulated update. */
export function simulationInput(stage: Stage, record: TestRecord): Dict {
  return {
    resource_type: stage.resource,
    status: stage.status,
    reference: record.reference,
    resource_id: stage.resource === "delivery_order" ? deliveryIdOf(record) : record.trackingId,
    delivery_order_id: record.deliveryOrderId,
    otp_status: stage.otpVerified ? "verified" : "",
    otp_failed_attempts: stage.wrongAttempts ?? 0,
    photo: stage.photo === true,
    signature: stage.signature === true,
  };
}

/** A test that took a simulated update is a rehearsal: it no longer counts as a result. */
export function isSimulated(record: TestRecord | undefined, events: SvEvent[] = []) {
  return Boolean(record?.simulated) || events.some((event) => event.simulated);
}

/** The whole test as plain English text for Store Valley: what to find, and what to do in order. */
export function stepsForStoreValley(def: TestDef, record: TestRecord, code: string) {
  const lines = [`Azyaa staging test ${def.number}: ${def.title}`, `Reference: ${record.reference}`, `Store Valley ID: ${record.trackingId || "-"}`];
  if (record.deliveryOrderId && record.deliveryOrderId !== record.trackingId) lines.push(`Linked delivery: ${record.deliveryOrderId}`);
  if (code) lines.push(`Code: ${code}`);
  lines.push("", "Please do these in order. After each one we expect a signed update with the status shown.");
  stagesFor(def.key).forEach((stage, index) => lines.push(`${index + 1}. ${stage.action} -> ${stage.status}`));
  return lines.join("\n");
}
