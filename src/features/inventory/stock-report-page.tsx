"use client";

import Link from "next/link";
import { useMemo } from "react";
import { DataTable, type Column } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { tx } from "@/lib/i18n/tx";
import { attentionRows, stockReport, type DesignerStock } from "./stock-report";
import { useDesignerNames, useInventory, useProducts } from "./use-inventory-data";

type DesignerLine = DesignerStock & { id: string; name: string };
type AttentionLine = { id: string; name: string; sku: string; designer: string; stock: number; threshold: number; state: "low" | "out" };

const count = (value: number) => value.toLocaleString("en-US");

/**
 * Stock at a glance: totals, the same figures per designer, and what is low or
 * out. A designer sees only their own records that Azyaa manages, as on the
 * Stock screen. Read only.
 */
export function StockReportPage() {
  const { inventory, loading, error, scope, hasMore, loadMore } = useInventory();
  const { byInventory, byProductId } = useProducts();
  const designerNames = useDesignerNames();

  const views = useMemo(() => (scope.isDesigner ? inventory.filter((view) => view.isPreferredVendor) : inventory), [inventory, scope.isDesigner]);
  const report = useMemo(() => stockReport(views), [views]);
  const designerOf = useMemo(() => (uid: string) => (uid ? designerNames.get(uid) || uid : ""), [designerNames]);

  const designerLines = useMemo<DesignerLine[]>(
    () => report.byDesigner.map((line) => ({ ...line, id: line.designerUid || "none", name: designerOf(line.designerUid) })),
    [report, designerOf],
  );
  const attention = useMemo<AttentionLine[]>(
    () =>
      attentionRows(views).map(({ view, state }) => {
        const product = byInventory.get(view.id) ?? byProductId.get(view.productId);
        return { id: view.id, name: product?.name || view.productId || view.inventoryId, sku: view.sku, designer: designerOf(view.designerUid), stock: view.stock, threshold: view.threshold, state };
      }),
    [views, byInventory, byProductId, designerOf],
  );

  const more = hasMore ? "+" : "";
  const waiting = loading && views.length === 0;
  const total = report.total;
  const number = "text-end tabular-nums";

  const designerColumns: Column<DesignerLine>[] = [
    { key: "designer", header: tx("Designer"), cell: (line) => line.name || <span className="text-subtle">{tx("No designer")}</span>, sortable: true, sortValue: (line) => line.name, exportValue: (line) => line.name || "No designer" },
    { key: "items", header: tx("Stock records"), className: number, cell: (line) => count(line.items), sortable: true, sortValue: (line) => line.items, exportValue: (line) => line.items },
    { key: "units", header: tx("Units to sell"), className: number, cell: (line) => count(line.units), sortable: true, sortValue: (line) => line.units, exportValue: (line) => line.units },
    { key: "reserved", header: tx("Reserved"), className: number, cell: (line) => count(line.reserved), sortable: true, sortValue: (line) => line.reserved, exportValue: (line) => line.reserved },
    { key: "unavailable", header: tx("Unavailable"), className: number, cell: (line) => count(line.unavailable), sortable: true, sortValue: (line) => line.unavailable, exportValue: (line) => line.unavailable },
    { key: "low", header: tx("Low stock"), className: number, cell: (line) => count(line.low), sortable: true, sortValue: (line) => line.low, exportValue: (line) => line.low },
    { key: "out", header: tx("Out of stock"), className: number, cell: (line) => count(line.out), sortable: true, sortValue: (line) => line.out, exportValue: (line) => line.out },
  ];

  const attentionColumns: Column<AttentionLine>[] = [
    {
      key: "product",
      header: tx("Product"),
      cell: (line) => (
        <Link href={`/inventory-product-view?id=${encodeURIComponent(line.id)}`} className="font-medium underline-offset-2 hover:underline">
          {line.name}
        </Link>
      ),
      sortable: true,
      sortValue: (line) => line.name,
      exportValue: (line) => line.name,
    },
    { key: "sku", header: tx("SKU"), cell: (line) => (line.sku ? <span className="font-mono text-[12px]" dir="ltr">{line.sku}</span> : <span className="text-subtle">—</span>), exportValue: (line) => line.sku },
    ...(scope.isDesigner
      ? []
      : [{ key: "designer", header: tx("Designer"), cell: (line) => line.designer || <span className="text-subtle">—</span>, sortable: true, sortValue: (line) => line.designer, exportValue: (line) => line.designer } satisfies Column<AttentionLine>]),
    { key: "stock", header: tx("Units to sell"), className: number, cell: (line) => count(Math.max(0, line.stock)), sortable: true, sortValue: (line) => line.stock, exportValue: (line) => Math.max(0, line.stock) },
    { key: "threshold", header: tx("Stock alert level"), className: number, cell: (line) => count(line.threshold), sortable: true, sortValue: (line) => line.threshold, exportValue: (line) => line.threshold },
    { key: "state", header: tx("Status"), cell: (line) => <StatusBadge value={line.state === "out" ? "Out of stock" : "Low stock"} />, exportValue: (line) => (line.state === "out" ? "Out of stock" : "Low stock") },
  ];

  const loadError = error ? tx("Stock could not be loaded: {error}", { error }) : null;

  return (
    <div className="grid gap-3">
      <PageHeader
        description={
          hasMore
            ? tx("Stock of ready-made products at a glance. These figures cover the stock records loaded so far; load more at the bottom to cover the rest.")
            : tx("Stock of ready-made products at a glance. “Units to sell” is the number the app sells from.")
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label={tx("Stock records")} value={`${count(total.items)}${more}`} loading={waiting} />
        <StatCard label={tx("Units to sell")} value={`${count(total.units)}${more}`} loading={waiting} />
        <StatCard label={tx("Reserved")} value={`${count(total.reserved)}${more}`} hint={tx("Held for paid orders")} loading={waiting} />
        <StatCard label={tx("Low stock")} value={`${count(total.low)}${more}`} hint={tx("At or below the alert level")} loading={waiting} />
        <StatCard label={tx("Out of stock")} value={`${count(total.out)}${more}`} hint={tx("Active, nothing left to sell")} loading={waiting} />
      </div>

      <h2 className="px-1 pt-2 text-sm font-semibold">{tx("Needs attention")}</h2>
      <DataTable
        rows={attention}
        columns={attentionColumns}
        loading={loading}
        error={loadError}
        emptyMessage={tx("Nothing is low or out of stock.")}
        pageSize={25}
        hasMore={hasMore}
        onLoadMore={loadMore}
        exportName="stock-needs-attention"
        noun="product"
      />

      {scope.isDesigner ? null : (
        <>
          <h2 className="px-1 pt-2 text-sm font-semibold">{tx("By designer")}</h2>
          <DataTable
          rows={designerLines}
          columns={designerColumns}
          loading={loading}
          error={loadError}
          emptyMessage={tx("No stock records yet.")}
          pageSize={25}
          exportName="stock-by-designer"
          noun="designer"
          />
        </>
      )}
    </div>
  );
}
