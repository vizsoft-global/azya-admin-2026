import { describe, expect, it } from "vitest";
import { readInventory } from "@/features/inventory/model";
import { attentionRows, stockReport, stockState } from "@/features/inventory/stock-report";

const item = (id: string, data: Record<string, unknown>) =>
  readInventory({ id, data: { inventory_id: id, product_type: "ready", status: "active", is_preferred_vendor: true, threshold_stock: 2, stock: 10, stock_on_hand: 10, ...data } });

describe("stock report", () => {
  it("names the state of one stock record", () => {
    expect(stockState(item("a", { stock: 10 }))).toBe("ok");
    expect(stockState(item("b", { stock: 2 }))).toBe("low");
    expect(stockState(item("c", { stock: 0 }))).toBe("out");
    expect(stockState(item("d", { stock: -3 }))).toBe("out");
  });

  it("does not flag a record that is switched off or not managed by Azyaa", () => {
    expect(stockState(item("a", { stock: 0, status: "inactive" }))).toBe("ok");
    expect(stockState(item("b", { stock: 1, is_preferred_vendor: false }))).toBe("ok");
  });

  it("totals units, reserved, low and out, and never counts negative stock as units", () => {
    const report = stockReport([
      item("a", { designer_uid: "d1", stock: 10, stock_reserved: 3 }),
      item("b", { designer_uid: "d1", stock: 2, stock_reserved: 1, stock_unavailable: 4 }),
      item("c", { designer_uid: "d2", stock: 0 }),
      item("d", { designer_uid: "d2", stock: -5 }),
    ]);
    expect(report.total).toEqual({ items: 4, units: 12, reserved: 4, unavailable: 4, low: 1, out: 2 });
  });

  it("breaks the totals down by designer, most units first, with records that name no designer last", () => {
    const report = stockReport([
      item("a", { designer_uid: "d1", stock: 1 }),
      item("b", { designer_uid: "d2", stock: 20 }),
      item("c", { designer_uid: "d2", stock: 5, stock_reserved: 2 }),
      item("d", { stock: 50 }),
    ]);
    expect(report.byDesigner).toEqual([
      { designerUid: "d2", items: 2, units: 25, reserved: 2, unavailable: 0, low: 0, out: 0 },
      { designerUid: "d1", items: 1, units: 1, reserved: 0, unavailable: 0, low: 1, out: 0 },
      { designerUid: "", items: 1, units: 50, reserved: 0, unavailable: 0, low: 0, out: 0 },
    ]);
  });

  it("gives an empty report for no records", () => {
    expect(stockReport([])).toEqual({ total: { items: 0, units: 0, reserved: 0, unavailable: 0, low: 0, out: 0 }, byDesigner: [] });
  });

  it("lists what needs attention: out of stock first, then the lowest stock", () => {
    const views = [item("ok", { stock: 9 }), item("low2", { stock: 2 }), item("out", { stock: 0 }), item("low1", { stock: 1 })];
    expect(attentionRows(views).map((row) => [row.view.id, row.state])).toEqual([
      ["out", "out"],
      ["low1", "low"],
      ["low2", "low"],
    ]);
  });
});
