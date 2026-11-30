import { describe, expect, it } from "vitest";
import { stockRequestProblem } from "@/features/inventory/requests";
import type { Row } from "@/features/inventory/model";
import { scopeOf } from "@/lib/role-scope";

const managed = { is_preferred_vendor: true, product_type: "ready" };
const staff = scopeOf({ role_unique_key: "super_admin" }, "admin-1");
const owner = scopeOf({ role_unique_key: "designer" }, "designer-1");
const stranger = scopeOf({ role_unique_key: "designer" }, "designer-2");

const product = (change: Record<string, unknown> = {}, stock: Record<string, unknown> = {}): Row => ({
  id: "doc-1",
  data: {
    product_id: "AZYPRD5",
    product_authorizer: { product_designer_id: "designer-1" },
    product: { product_type: "ready", inventory_ref: { id: "inv-1" }, ...stock },
    ...change,
  },
});

describe("raising a stock request from a product", () => {
  it("allows a ready-made product whose stock Azyaa manages", () => {
    expect(stockRequestProblem(staff, product(), managed)).toBeNull();
    expect(stockRequestProblem(owner, product(), managed)).toBeNull();
  });

  it("refuses a product that is gone", () => {
    expect(stockRequestProblem(staff, null)).toMatch(/no longer exists/);
  });

  it("refuses a made-to-order product: it keeps no stock", () => {
    expect(stockRequestProblem(staff, product({}, { product_type: "custom" }))).toMatch(/made to order/);
  });

  it("refuses a product whose stock the designer manages", () => {
    expect(stockRequestProblem(staff, product(), { is_preferred_vendor: false })).toMatch(/managed by the designer/);
    expect(stockRequestProblem(staff, product(), {})).toMatch(/managed by the designer/);
  });

  it("reads who manages the stock from the stock record, not the product", () => {
    // Most live products carry no flag of their own; a stale one on the product is ignored.
    expect(stockRequestProblem(staff, product({}, { is_preferred_vendor: false }), managed)).toBeNull();
    expect(stockRequestProblem(staff, product({}, { is_preferred_vendor: true }), { is_preferred_vendor: false })).toMatch(/managed by the designer/);
  });

  it("leaves that question open until the stock record is read", () => {
    expect(stockRequestProblem(staff, product())).toBeNull();
    expect(stockRequestProblem(staff, product(), null)).toMatch(/no stock record/);
  });

  it("refuses a made-to-order stock record even when the product says ready", () => {
    expect(stockRequestProblem(staff, product(), { is_preferred_vendor: true, product_type: "custom" })).toMatch(/made to order/);
  });

  it("refuses a product with no stock record or no product ID", () => {
    expect(stockRequestProblem(staff, product({}, { inventory_ref: null }))).toMatch(/no stock record/);
    expect(stockRequestProblem(staff, product({ product_id: "" }))).toMatch(/no product ID/);
  });

  it("refuses another designer's product", () => {
    expect(stockRequestProblem(stranger, product())).toMatch(/another designer/);
  });
});
