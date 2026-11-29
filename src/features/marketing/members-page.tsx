"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { DataTable, type Column } from "@/components/shared/data-table";
import { FilterSelect } from "@/components/shared/filter-select";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { UserCell } from "@/components/shared/user-cell";
import { useQueryRows } from "@/lib/firestore-ui";
import { formatDate } from "@/lib/format";
import { tx } from "@/lib/i18n/tx";
import { MEMBER_ENDING_SOON_DAYS, MEMBER_FILTERS, matchesMemberFilter, memberTotals, planNames, readMember, sortMembers, type Member, type MemberFilter } from "./member-rules";
import { txOptions } from "./parts";

/**
 * Everyone who has bought a membership, read only. Accounts come back ordered by
 * the membership's end date, so an account with no membership is never loaded.
 */
export function MembersPage() {
  const router = useRouter();
  const accounts = useQueryRows("users", { orderBy: ["user_memberships.end_date", "desc"], limit: 200 });
  const plans = useQueryRows("user_membership_plans", { limit: 200 });
  const [filter, setFilter] = useState<MemberFilter>("active");
  const [term, setTerm] = useState("");
  // One "now" for the whole visit, so a member does not flip state between two renders.
  const [now] = useState(() => new Date());

  const names = useMemo(() => planNames(plans.rows), [plans.rows]);
  const members = useMemo(
    () => sortMembers(accounts.rows.map((row) => readMember(row, now, names)).filter((member): member is Member => member !== null)),
    [accounts.rows, now, names],
  );
  const totals = useMemo(() => memberTotals(members), [members]);
  const shown = useMemo(() => members.filter((member) => matchesMemberFilter(member, filter)), [members, filter]);
  const more = accounts.hasMore ? "+" : "";
  const waiting = accounts.loading && members.length === 0;

  const columns: Column<Member>[] = [
    {
      key: "member",
      header: tx("Member"),
      cell: (member) => <UserCell name={member.name} email={member.email} photo={member.photo} fallbackId={member.id} />,
      sortable: true,
      sortValue: (member) => member.name || member.email,
      exportValue: (member) => member.name,
    },
    { key: "email", header: tx("Email"), cell: (member) => (member.email ? <span dir="ltr" lang="en">{member.email}</span> : <span className="text-subtle">—</span>), exportValue: (member) => member.email },
    { key: "phone", header: tx("Phone"), className: "whitespace-nowrap", cell: (member) => (member.phone ? <span dir="ltr" lang="en">{member.phone}</span> : <span className="text-subtle">—</span>), exportValue: (member) => member.phone },
    { key: "plan", header: tx("Plan"), cell: (member) => member.planName || <span className="text-subtle">—</span>, sortable: true, sortValue: (member) => member.planName, exportValue: (member) => member.planName },
    { key: "start", header: tx("Started"), className: "whitespace-nowrap", cell: (member) => formatDate(member.start) || "—", sortable: true, sortValue: (member) => member.start?.getTime() ?? null, exportValue: (member) => formatDate(member.start) },
    { key: "end", header: tx("Ends"), className: "whitespace-nowrap", cell: (member) => formatDate(member.end), sortable: true, sortValue: (member) => member.end.getTime(), exportValue: (member) => formatDate(member.end) },
    {
      key: "left",
      header: tx("Days left"),
      className: "text-end tabular-nums",
      cell: (member) => (member.state === "active" ? member.daysLeft : <span className="text-subtle">—</span>),
      sortable: true,
      sortValue: (member) => member.daysLeft,
      exportValue: (member) => member.daysLeft,
    },
    { key: "state", header: tx("Status"), cell: (member) => <StatusBadge value={member.state === "active" ? "Active" : "Ended"} />, exportValue: (member) => (member.state === "active" ? "Active" : "Ended") },
  ];

  return (
    <div className="space-y-3">
      <PageHeader description={tx("People who bought a membership in the app. A membership is active until its end date; nothing renews it.")} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatCard label={tx("Active members")} value={`${totals.active}${more}`} loading={waiting} />
        <StatCard label={tx("Ending soon")} value={`${totals.endingSoon}${more}`} hint={tx("Within {days} days", { days: MEMBER_ENDING_SOON_DAYS })} loading={waiting} />
        <StatCard label={tx("Ended")} value={`${totals.ended}${more}`} loading={waiting} />
      </div>
      <DataTable
        rows={shown}
        columns={columns}
        loading={accounts.loading}
        error={accounts.error ? tx("Members could not be loaded: {error}", { error: accounts.error }) : null}
        emptyMessage={members.length === 0 ? tx("Nobody has bought a membership yet.") : tx("No member matches this filter.")}
        search={term}
        onSearch={setTerm}
        searchText={(member) => [member.name, member.email, member.phone, member.planName].join(" ")}
        searchPlaceholder={tx("Search name, email, phone or plan")}
        toolbar={<FilterSelect ariaLabel={tx("Membership status")} value={filter} onChange={(value) => setFilter(value as MemberFilter)} options={txOptions(MEMBER_FILTERS)} />}
        onRowClick={(member) => router.push(`/customer-details?id=${encodeURIComponent(member.id)}`)}
        rowChevron
        pageSize={50}
        hasMore={accounts.hasMore}
        onLoadMore={accounts.loadMore}
        exportName="members"
        noun="member"
      />
    </div>
  );
}
