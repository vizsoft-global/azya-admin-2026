"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, RotateCcw, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { useConfirm } from "@/components/shared/confirm-dialog";
import { DataTable, type Column } from "@/components/shared/data-table";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterSelect } from "@/components/shared/filter-select";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { tx } from "@/lib/i18n/tx";
import { useRoleScope } from "@/lib/use-role-scope";
import { REQUEST_KINDS, REQUEST_STATUSES, callErrorText, creditsText, durationText, errorText, kindKey, statusKey, statusTone, type Request } from "./tryon-config";
import { getRequest, listRequests, retryRequest } from "./tryon-config-data";

const ALL = "all";
const PAGE = 50;

/** Try-on requests: every picture customers, saved-product previews and tests asked for, newest first. */
export function TryOnRequestsPage() {
  const confirm = useConfirm();
  const scope = useRoleScope();
  const [status, setStatus] = useState(ALL);
  const [kind, setKind] = useState(ALL);
  const [rows, setRows] = useState<Request[]>([]);
  const [nextBefore, setNextBefore] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [retrying, setRetrying] = useState("");
  // A slow answer for filters that were changed meanwhile is dropped.
  const turn = useRef(0);

  const load = useCallback(
    async (before: number | null) => {
      const mine = ++turn.current;
      if (before == null) setLoading(true);
      else setLoadingMore(true);
      setError("");
      try {
        const page = await listRequests({ status: status === ALL ? undefined : status, kind: kind === ALL ? undefined : kind, limit: PAGE, before });
        if (mine !== turn.current) return;
        setRows((current) => (before == null ? page.requests : [...current, ...page.requests.filter((request) => !current.some((row) => row.id === request.id))]));
        setNextBefore(page.next_before);
        setLoaded(true);
      } catch (err) {
        if (mine !== turn.current) return;
        setError(callErrorText(err));
      } finally {
        if (mine === turn.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [status, kind],
  );

  useEffect(() => {
    void load(null);
  }, [load]);

  /** Rows of the old filter are not shown under the new one while it loads. */
  function changeFilter(change: () => void) {
    setRows([]);
    setNextBefore(null);
    change();
  }

  async function retry(request: Request) {
    const ok = await confirm({
      title: tx("Try this request again?"),
      description: request.is_test || request.kind === "test" ? tx("The test runs again. It costs no credits.") : tx("The customer's credits are taken again, and given back if it fails again."),
      confirmLabel: tx("Try again"),
    });
    if (!ok) return;
    setRetrying(request.id);
    try {
      await retryRequest(request.id);
      toast.success(tx("The request is waiting to run again."));
      try {
        const latest = await getRequest(request.id);
        if (latest.id) setRows((current) => current.map((row) => (row.id === latest.id ? latest : row)));
      } catch {
        // The retry itself worked; Refresh shows the row's new state.
      }
    } catch (err) {
      toast.error(tx("The request was not started again: {error}", { error: callErrorText(err) }));
    } finally {
      setRetrying("");
    }
  }

  const columns: Column<Request>[] = [
    { key: "created_at", header: tx("Created"), className: "whitespace-nowrap", cell: (row) => formatDate(row.created_at, true) || "—", exportValue: (row) => formatDate(row.created_at, true) },
    { key: "kind", header: tx("Kind"), cell: (row) => tx(kindKey(row.kind)) || "—", exportValue: (row) => kindKey(row.kind) },
    { key: "status", header: tx("Status"), cell: (row) => <StatusBadge value={row.status} label={tx(statusKey(row.status))} tone={statusTone(row.status)} />, exportValue: (row) => statusKey(row.status) },
    { key: "model", header: tx("Model"), cell: (row) => (row.model ? <span dir="ltr" lang="en" className="font-mono text-[12px]">{row.model}</span> : "—"), exportValue: (row) => row.model },
    { key: "duration", header: tx("Took"), className: "text-end whitespace-nowrap tabular-nums", cell: (row) => durationText(row.duration_ms) || "—", exportValue: (row) => row.duration_ms },
    { key: "credits", header: tx("Credits"), className: "whitespace-nowrap", cell: (row) => creditsText(row), exportValue: (row) => row.credits_charged - row.credits_refunded },
    { key: "error", header: tx("Problem"), className: "max-w-[260px]", cell: (row) => (row.error_code || row.status === "failed" ? <span title={row.error || undefined}>{errorText(row.error_code) || tx("Failed without a reason.")}</span> : "—"), exportValue: (row) => row.error_code },
    {
      key: "result",
      header: tx("Picture"),
      cell: (row) =>
        row.result ? (
          <a href={row.result} target="_blank" rel="noreferrer" aria-label={tx("Open the picture in a new tab")} className="inline-block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={row.result} alt="" loading="lazy" className="size-10 rounded-lg border border-border bg-muted object-cover" />
          </a>
        ) : (
          "—"
        ),
    },
    ...(scope.isSuperAdmin
      ? [
          {
            key: "__actions",
            header: "",
            className: "text-end whitespace-nowrap",
            cell: (row: Request) =>
              row.status === "failed" ? (
                <Button variant="outline" size="sm" disabled={retrying === row.id} onClick={() => void retry(row)}>
                  <RotateCcw /> {tx("Try again")}
                </Button>
              ) : null,
          } satisfies Column<Request>,
        ]
      : []),
  ];

  const statusOptions = [{ value: ALL, label: tx("All statuses") }, ...REQUEST_STATUSES.map((value) => ({ value, label: tx(statusKey(value)) }))];
  const kindOptions = [{ value: ALL, label: tx("All kinds") }, ...REQUEST_KINDS.map((value) => ({ value, label: tx(kindKey(value)) }))];
  const refresh = (
    <Button variant="outline" disabled={loading} onClick={() => void load(null)}>
      <RefreshCw /> {tx("Refresh")}
    </Button>
  );

  if (!loaded && error) {
    return (
      <EmptyState
        icon={TriangleAlert}
        title={tx("The try-on requests could not be loaded")}
        description={error}
        action={
          <Button variant="outline" onClick={() => void load(null)}>
            <RefreshCw /> {tx("Retry")}
          </Button>
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader actions={refresh} />
      <DataTable
        rows={rows}
        columns={columns}
        loading={loading && !rows.length}
        error={error ? tx("The requests could not be loaded: {error}", { error }) : null}
        emptyMessage={status === ALL && kind === ALL ? tx("No try-on requests yet.") : tx("No requests match these filters.")}
        hideSearch
        toolbar={
          <>
            <FilterSelect value={status} onChange={(value) => changeFilter(() => setStatus(value))} options={statusOptions} ariaLabel={tx("Show status")} />
            <FilterSelect value={kind} onChange={(value) => changeFilter(() => setKind(value))} options={kindOptions} ariaLabel={tx("Show kind")} />
          </>
        }
        hasMore={nextBefore != null}
        onLoadMore={() => void load(nextBefore)}
        loadingMore={loadingMore}
        exportName="try-on-requests"
        noun={tx("request")}
        nounPlural={tx("requests")}
      />
    </div>
  );
}
