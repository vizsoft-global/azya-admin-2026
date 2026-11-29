import { describe, expect, it } from "vitest";
import { ACTS, KIND_COLOR, LANES, LANE_LINES } from "@/features/orders/sv-timeline-data";

describe("Store Valley timeline data", () => {
  it("names every lane once, with a label for the 3D view", () => {
    expect(LANE_LINES.length).toBe(LANES.length);
    expect(new Set(LANES).size).toBe(LANES.length);
  });
  it("has five activities with unique ids", () => {
    expect(ACTS.map((act) => act.id)).toEqual(["warehouse", "pickup", "restock", "return", "cancel"]);
  });
  it("gives every step two real lanes, a known kind and text", () => {
    for (const act of ACTS) {
      expect(act.steps.length).toBeGreaterThan(3);
      for (const step of act.steps) {
        expect(LANES[step.a], `${act.id}: ${step.t}`).toBeTruthy();
        expect(LANES[step.b], `${act.id}: ${step.t}`).toBeTruthy();
        expect(step.a).not.toBe(step.b);
        expect(KIND_COLOR[step.k]).toBeTruthy();
        expect(step.t.trim() && step.d.trim()).toBeTruthy();
      }
    }
  });
  it("closes every code mark and carries no markup", () => {
    for (const act of ACTS) {
      for (const text of [act.about, act.fail, ...act.steps.map((step) => step.d)]) {
        expect(text.split("`").length % 2, text).toBe(1);
        expect(/<\/?code>|&lt;|&gt;/.test(text), text).toBe(false);
      }
    }
  });
});
