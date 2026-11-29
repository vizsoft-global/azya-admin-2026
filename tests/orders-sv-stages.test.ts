import { describe, expect, it } from "vitest";
import type { Dict } from "@/features/orders/model";
import { TESTS, evidenceOf, readEvents, readRecord, testDef } from "@/features/orders/sv-check";
import { expectedText, expectedUpdate, isSimulated, simulationInput, stagesFor, stepsForStoreValley, stageSeen } from "@/features/orders/sv-check-stages";

const record = (fields: Dict) => readRecord({ id: "doc1", data: { selftest: true, test_run: "1129A", ...fields } });
const intake = record({ test_key: "t1_intake", reference: "AZT-1129A-INT", swftTrackID: "REQ1", delivery_order_id: "DEL1", original_source_location_id: "WH-KWT-MAIN", status: "intake_created" });
const delivery = record({ test_key: "t2_delivery", reference: "AZT-1129A-DLV", swftTrackID: "ORD1", status: "pending" });
const pickup = record({ test_key: "t3_designer", reference: "AZT-1129A-DSG", swftTrackID: "DEL3", request_id: "REQ3", delivery_order_id: "DEL3", status: "request_created" });
const URL = "https://example.test/storeValleyWebhook";

describe("stages of each Store Valley test", () => {
  it("ends every test on the status that finishes it", () => {
    for (const def of TESTS) expect(stagesFor(def.key).at(-1)?.status, def.key).toBe(def.doneStatus);
  });
  it("walks an intake through schedule, pickup, check and shelf", () => {
    expect(stagesFor("t1_intake").map((stage) => stage.status)).toEqual(["pickup_scheduled", "pickup_completed", "verification_passed", "stored"]);
    expect(stagesFor("t1_intake")[1]).toMatchObject({ otpVerified: true, wrongAttempts: 1 });
  });
  it("asks a warehouse delivery for code, photo and signature at the door", () => {
    expect(stagesFor("t2_delivery").map((stage) => [stage.resource, stage.status])).toEqual([["delivery_order", "order_assigned"], ["delivery_order", "out_for_delivery"], ["delivery_order", "delivered"]]);
    expect(stagesFor("t2_delivery")[2]).toMatchObject({ otpVerified: true, photo: true, signature: true });
  });
  it("finishes a designer pickup with the linked delivery", () => {
    expect(stagesFor("t3_designer").map((stage) => [stage.resource, stage.status])).toEqual([["pickup_request", "pickup_scheduled"], ["pickup_request", "pickup_completed"], ["delivery_order", "delivered"]]);
    expect(stagesFor("t4_custom")).toEqual(stagesFor("t3_designer"));
  });
  it("walks a return through pickup, check and completion", () => {
    expect(stagesFor("t5_return").map((stage) => stage.status)).toEqual(["pickup_scheduled", "pickup_completed", "verification_passed", "return_completed"]);
  });
  it("knows which stages have been seen", () => {
    const seen = evidenceOf(record({ test_key: "t1_intake", status: "pickup_completed", polled_status: "pickup_scheduled" }));
    expect(stagesFor("t1_intake").map((stage) => stageSeen(stage, seen))).toEqual([true, true, false, false]);
  });
});

describe("the update expected at a stage", () => {
  it("is a request update in Store Valley's own format, filled with the test's ids", () => {
    const stages = stagesFor("t1_intake");
    expect(expectedUpdate(stages[1], intake, stages[0].status)).toEqual({
      event_id: "<your event id>",
      event_type: "storevalley.warehouse_intake_request.pickup_completed",
      resource_type: "warehouse_intake_request",
      resource_id: "REQ1",
      external_request_id: "AZT-1129A-INT",
      delivery_order_id: "DEL1",
      original_source_location_id: "WH-KWT-MAIN",
      status: "pickup_completed",
      previous_status: "pickup_scheduled",
      timestamp: "<ISO-8601>",
      data: { otp_verification: { required: true, status: "verified", failed_attempts: 1, verified_at: "<ISO-8601>" } },
    });
  });
  it("is a delivery update for a delivery stage, under the delivery's own id", () => {
    const stages = stagesFor("t2_delivery");
    const body = expectedUpdate(stages[2], delivery, stages[1].status);
    expect(body).toMatchObject({ event_type: "storevalley.delivery_order.delivered", resource_type: "delivery_order", resource_id: "ORD1", client_order_id: "AZT-1129A-DLV", new_status: "delivered", previous_status: "out_for_delivery" });
    expect(body.data).toEqual({ proof: { photo_url: "<proof-url>", signature_url: "<signature-url>", proof_id: "<proof-id>" }, otp_verification: { required: true, status: "verified", failed_attempts: 0, verified_at: "<ISO-8601>" } });
    expect("status" in body).toBe(false);
    expect(expectedUpdate(stagesFor("t3_designer")[2], pickup, "pickup_completed").resource_id).toBe("DEL3");
  });
  it("copies as an address, the two signature headers and the body, never a secret", () => {
    const text = expectedText(stagesFor("t1_intake")[0], intake, "intake_created", URL);
    expect(text).toContain(`POST ${URL}`);
    expect(text).toContain("X-StoreValley-Signature: ");
    expect(text).toContain("X-StoreValley-Signature-Timestamp: ");
    expect(text).toContain('"status": "pickup_scheduled"');
    expect(text).not.toMatch(/secret\s*[:=]\s*\S/i);
  });
});

describe("simulating a stage", () => {
  it("sends the kind, status, reference and ids, with the proof the stage needs", () => {
    expect(simulationInput(stagesFor("t1_intake")[1], intake)).toEqual({ resource_type: "warehouse_intake_request", status: "pickup_completed", reference: "AZT-1129A-INT", resource_id: "REQ1", delivery_order_id: "DEL1", otp_status: "verified", otp_failed_attempts: 1, photo: false, signature: false });
    expect(simulationInput(stagesFor("t2_delivery")[2], delivery)).toMatchObject({ resource_type: "delivery_order", status: "delivered", reference: "AZT-1129A-DLV", otp_status: "verified", photo: true, signature: true });
  });
  it("marks a test simulated from its record or any of its updates", () => {
    expect(isSimulated(intake, [])).toBe(false);
    expect(isSimulated(record({ simulated_update: true }), [])).toBe(true);
    expect(isSimulated(intake, readEvents([{ event_id: "e1", simulated: true }]))).toBe(true);
    expect(isSimulated(undefined, [])).toBe(false);
  });
});

describe("the steps to send Store Valley", () => {
  it("lists the reference, id, code and every action with its status, in English", () => {
    const text = stepsForStoreValley(testDef("t1_intake")!, intake, "702036");
    expect(text).toContain("AZT-1129A-INT");
    expect(text).toContain("REQ1");
    expect(text).toContain("702036");
    expect(text.match(/^\d\. /gm)?.length).toBe(4);
    expect(text).toContain("pickup_scheduled");
    expect(text).toContain("stored");
  });
  it("leaves the code line out when there is none", () => {
    expect(stepsForStoreValley(testDef("t1_intake")!, intake, "")).not.toContain("Code:");
  });
});
