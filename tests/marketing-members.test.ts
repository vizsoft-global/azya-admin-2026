import { describe, expect, it } from "vitest";
import { MEMBER_ENDING_SOON_DAYS, matchesMemberFilter, memberTotals, planNames, readMember, sortMembers } from "@/features/marketing/member-rules";

const NOW = new Date("2026-11-29T10:00:00Z");
const day = (offset: number) => new Date(NOW.getTime() + offset * 86_400_000);
const row = (id: string, data: Record<string, unknown>) => ({ id, data });
const member = (id: string, membership: Record<string, unknown> | undefined, extra: Record<string, unknown> = {}) =>
  readMember(row(id, { uid: `uid-${id}`, display_name: `Name ${id}`, email: `${id}@example.test`, user_memberships: membership, ...extra }), NOW, new Map([[2, "Gold"]]));

describe("membership members", () => {
  it("reads an active membership with its plan name and days left", () => {
    const got = member("a", { plan_id: 2, membership_id: 14, start_date: day(-20), end_date: day(10) });
    expect(got).toMatchObject({ id: "a", uid: "uid-a", name: "Name a", email: "a@example.test", planId: 2, planName: "Gold", membershipId: 14, state: "active", daysLeft: 10 });
    expect(got?.start?.getTime()).toBe(day(-20).getTime());
    expect(got?.end?.getTime()).toBe(day(10).getTime());
  });

  it("marks a membership whose end date has passed as ended, with no days left", () => {
    expect(member("b", { plan_id: 2, end_date: day(-1) })).toMatchObject({ state: "ended", daysLeft: 0 });
  });

  it("counts part of a day as a whole day left, so the last day never reads zero", () => {
    expect(member("c", { plan_id: 2, end_date: new Date(NOW.getTime() + 3_600_000) })).toMatchObject({ state: "active", daysLeft: 1 });
  });

  it("skips an account that never bought a membership", () => {
    expect(member("d", undefined)).toBeNull();
    expect(member("e", {})).toBeNull();
    expect(member("f", { plan_id: 2, end_date: "not a date" })).toBeNull();
  });

  it("falls back to the plan number when the plan is gone, and to nothing when there is no number", () => {
    expect(member("g", { plan_id: 9, end_date: day(3) })?.planName).toBe("Plan 9");
    expect(member("h", { end_date: day(3) })?.planName).toBe("");
  });

  it("accepts a plan number stored as text", () => {
    expect(member("i", { plan_id: "2", end_date: day(3) })).toMatchObject({ planId: 2, planName: "Gold" });
  });

  it("builds plan names by plan number", () => {
    const names = planNames([row("p1", { membership_plan_id: 2, plan_info: { name: " Gold " } }), row("p2", { membership_plan_id: 3, plan_info: {} }), row("p3", { plan_info: { name: "No number" } })]);
    expect([...names.entries()]).toEqual([[2, "Gold"]]);
  });

  it("totals active, ending soon and ended", () => {
    const list = [member("a", { end_date: day(30) }), member("b", { end_date: day(MEMBER_ENDING_SOON_DAYS) }), member("c", { end_date: day(1) }), member("d", { end_date: day(-5) })].filter((m) => m !== null);
    expect(memberTotals(list)).toEqual({ active: 3, endingSoon: 2, ended: 1 });
  });

  it("filters by state", () => {
    const active = member("a", { end_date: day(30) })!;
    const soon = member("b", { end_date: day(2) })!;
    const ended = member("c", { end_date: day(-2) })!;
    expect([active, soon, ended].filter((m) => matchesMemberFilter(m, "all")).length).toBe(3);
    expect([active, soon, ended].filter((m) => matchesMemberFilter(m, "active")).map((m) => m.id)).toEqual(["a", "b"]);
    expect([active, soon, ended].filter((m) => matchesMemberFilter(m, "soon")).map((m) => m.id)).toEqual(["b"]);
    expect([active, soon, ended].filter((m) => matchesMemberFilter(m, "ended")).map((m) => m.id)).toEqual(["c"]);
  });

  it("lists active members first, soonest to end first, then the most recently ended", () => {
    const list = [member("ended-old", { end_date: day(-30) })!, member("late", { end_date: day(40) })!, member("ended-new", { end_date: day(-1) })!, member("soon", { end_date: day(2) })!];
    expect(sortMembers(list).map((m) => m.id)).toEqual(["soon", "late", "ended-new", "ended-old"]);
  });
});
