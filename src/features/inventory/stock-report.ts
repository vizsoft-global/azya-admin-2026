import type { InventoryView } from "./model";
import { isLowStock } from "./stock";

/**
 * Stock report figures, worked out from the stock records already loaded for the
 * Stock screen. "Units to sell" is `stock`, the number the customer app sells
 * from, never counted below zero.
 */

export type StockState = "ok" | "low" | "out";

/**
 * Out: an active record with nothing left to sell. Low: at or below its alert
 * level with something left (the Stock screen's own low-stock test, which only
 * covers stock Azyaa manages). Everything else is fine.
 */
export function stockState(view: InventoryView): StockState {
  if (view.status === "active" && view.stock <= 0) return "out";
  if (isLowStock(view) && view.stock > 0) return "low";
  return "ok";
}

export type StockFigures = { items: number; units: number; reserved: number; unavailable: number; low: number; out: number };
export type DesignerStock = StockFigures & { designerUid: string };
export type StockReport = { total: StockFigures; byDesigner: DesignerStock[] };

const empty = (): StockFigures => ({ items: 0, units: 0, reserved: 0, unavailable: 0, low: 0, out: 0 });

function add(figures: StockFigures, view: InventoryView) {
  const state = stockState(view);
  figures.items += 1;
  figures.units += Math.max(0, view.stock);
  figures.reserved += Math.max(0, view.stockReserved);
  figures.unavailable += Math.max(0, view.stockUnavailable);
  if (state === "low") figures.low += 1;
  if (state === "out") figures.out += 1;
}

/** Totals for every record given, and the same figures per designer: most units first, records naming no designer last. */
export function stockReport(views: InventoryView[]): StockReport {
  const total = empty();
  const groups = new Map<string, StockFigures>();
  for (const view of views) {
    add(total, view);
    let group = groups.get(view.designerUid);
    if (!group) groups.set(view.designerUid, (group = empty()));
    add(group, view);
  }
  const byDesigner = [...groups.entries()]
    .map(([designerUid, figures]) => ({ designerUid, ...figures }))
    .sort((a, b) => (a.designerUid === "" ? 1 : 0) - (b.designerUid === "" ? 1 : 0) || b.units - a.units || a.designerUid.localeCompare(b.designerUid));
  return { total, byDesigner };
}

export type AttentionRow = { view: InventoryView; state: Exclude<StockState, "ok"> };

/** Records that are out of stock or low: out first, then the lowest stock. */
export function attentionRows(views: InventoryView[]): AttentionRow[] {
  const rows: AttentionRow[] = [];
  for (const view of views) {
    const state = stockState(view);
    if (state !== "ok") rows.push({ view, state });
  }
  return rows.sort((a, b) => (a.state === "out" ? 0 : 1) - (b.state === "out" ? 0 : 1) || a.view.stock - b.view.stock || a.view.id.localeCompare(b.view.id));
}
