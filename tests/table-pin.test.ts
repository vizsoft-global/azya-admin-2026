import { describe, expect, it } from "vitest";
import { pinnedColumnKey } from "@/components/shared/table-pin";

const col = (key: string, header: string, pin?: "end" | false) => ({ key, header, pin });

describe("which column stays in view while a wide table scrolls sideways", () => {
  it("is the last column when it holds the row's buttons (no heading)", () => {
    expect(pinnedColumnKey([col("name", "Name"), col("status", "Status"), col("review", "")], false)).toBe("review");
  });

  it("is none when the last column is ordinary data", () => {
    expect(pinnedColumnKey([col("name", "Name"), col("added", "Added")], false)).toBeNull();
  });

  it("only ever the last one: buttons in the middle scroll with the rest", () => {
    expect(pinnedColumnKey([col("pick", ""), col("name", "Name")], false)).toBeNull();
  });

  it("can be asked for, or refused, by the column itself", () => {
    expect(pinnedColumnKey([col("name", "Name"), col("total", "Total", "end")], false)).toBe("total");
    expect(pinnedColumnKey([col("name", "Name"), col("act", "", false)], false)).toBeNull();
  });

  it("is none in a table that fits its columns to the width: nothing scrolls there", () => {
    expect(pinnedColumnKey([col("name", "Name"), col("review", "")], true)).toBeNull();
    expect(pinnedColumnKey([], false)).toBeNull();
  });
});
