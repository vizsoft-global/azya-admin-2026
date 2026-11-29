import { toDate, toNumber } from "@/lib/format";
import { txKey } from "@/lib/i18n/tx";

/**
 * Who holds a membership. The customer app writes `user_memberships` on the
 * buyer's `users` record when a plan is paid for: `plan_id` (the plan's
 * `membership_plan_id`), `membership_id`, `start_date` and `end_date`. Nothing
 * renews or ends a membership, so "active" here is simply an end date still
 * ahead of now, the same test the customer page uses.
 */

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const map = (value: unknown) => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});
const DAY_MS = 86_400_000;

/** A membership with this many days left, or fewer, counts as ending soon. */
export const MEMBER_ENDING_SOON_DAYS = 7;

export type MemberState = "active" | "ended";

export type Member = {
  id: string;
  uid: string;
  name: string;
  email: string;
  phone: string;
  photo: string;
  planId: number | null;
  /** The plan's name, "Plan 3" when the plan record is gone, or empty when the membership names no plan. */
  planName: string;
  membershipId: number | null;
  start: Date | null;
  end: Date;
  state: MemberState;
  /** Whole days until the end date, counting a part day as one; 0 once it has ended. */
  daysLeft: number;
};

/** Plan names by plan number, from the `user_membership_plans` records. */
export function planNames(rows: { data: Record<string, unknown> }[]): Map<number, string> {
  const names = new Map<number, string>();
  for (const row of rows) {
    const id = toNumber(row.data.membership_plan_id);
    const name = text(map(row.data.plan_info).name);
    if (id != null && name) names.set(id, name);
  }
  return names;
}

/** The membership on one account, or null when the account never bought one. */
export function readMember(row: { id: string; data: Record<string, unknown> }, now: Date, plans: Map<number, string>): Member | null {
  const membership = map(row.data.user_memberships);
  const end = toDate(membership.end_date);
  if (!end) return null;
  const info = map(row.data.user_info);
  const planId = toNumber(membership.plan_id);
  const active = end.getTime() > now.getTime();
  return {
    id: row.id,
    uid: text(row.data.uid) || row.id,
    name: text(row.data.display_name) || [text(info.first_name), text(info.last_name)].filter(Boolean).join(" ") || text(row.data.user_name),
    email: text(row.data.email) || text(info.email),
    phone: text(row.data.phone_number) || text(info.phone_number),
    photo: typeof row.data.photo_url === "string" ? row.data.photo_url : "",
    planId,
    planName: planId == null ? "" : (plans.get(planId) ?? `Plan ${planId}`),
    membershipId: toNumber(membership.membership_id),
    start: toDate(membership.start_date),
    end,
    state: active ? "active" : "ended",
    daysLeft: active ? Math.ceil((end.getTime() - now.getTime()) / DAY_MS) : 0,
  };
}

const endingSoon = (member: Member) => member.state === "active" && member.daysLeft <= MEMBER_ENDING_SOON_DAYS;

export function memberTotals(members: Member[]): { active: number; endingSoon: number; ended: number } {
  return {
    active: members.filter((member) => member.state === "active").length,
    endingSoon: members.filter(endingSoon).length,
    ended: members.filter((member) => member.state === "ended").length,
  };
}

export const MEMBER_FILTERS = [
  { value: "active", label: txKey("Active members") },
  { value: "soon", label: txKey("Ending soon") },
  { value: "ended", label: txKey("Ended") },
  { value: "all", label: txKey("All members") },
] as const;
export type MemberFilter = (typeof MEMBER_FILTERS)[number]["value"];

export function matchesMemberFilter(member: Member, filter: MemberFilter): boolean {
  if (filter === "active") return member.state === "active";
  if (filter === "soon") return endingSoon(member);
  if (filter === "ended") return member.state === "ended";
  return true;
}

/** Active members first, the one ending soonest on top; then ended ones, the most recent first. */
export function sortMembers(members: Member[]): Member[] {
  return [...members].sort((a, b) => {
    if (a.state !== b.state) return a.state === "active" ? -1 : 1;
    return a.state === "active" ? a.end.getTime() - b.end.getTime() : b.end.getTime() - a.end.getTime();
  });
}
