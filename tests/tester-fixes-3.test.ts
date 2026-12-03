import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { piecesOf } from "@/features/finance/finance";
import { failureText } from "@/features/marketing/push-rules";
import { countedNoun } from "@/lib/i18n/nouns";
import { setTxLang } from "@/lib/i18n/tx";
import { KNOWN_STATUSES, statusLabel } from "@/lib/status";

const ARABIC = /[؀-ۿ]/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx$/.test(name) ? [path] : [];
  });
}

afterEach(() => setTxLang("en"));

describe("the count under a table", () => {
  it("has Arabic for every noun a table is given", () => {
    const nouns = new Set<string>();
    for (const file of sourceFiles("src")) for (const match of readFileSync(file, "utf8").matchAll(/\bnoun="([^"]+)"/g)) nouns.add(match[1]);
    expect(nouns.size).toBeGreaterThan(5);
    setTxLang("ar");
    const english = [...nouns].filter((noun) => !ARABIC.test(countedNoun(1, noun)) || !ARABIC.test(countedNoun(5, noun)));
    expect(english).toEqual([]);
  });
});

describe("items on the dashboard", () => {
  it("counts pieces, like the orders list, a line without a quantity counting as one", () => {
    expect(piecesOf([{ quantity: 3 }, { quantity: 2 }, { quantity: 2 }, { quantity: 1 }])).toBe(8);
    expect(piecesOf([{ quantity: 0 }, { quantity: 2 }])).toBe(3);
    expect(piecesOf([])).toBe(0);
  });
});

describe("an order that has only been started", () => {
  it("is a known status with Arabic text", () => {
    expect(KNOWN_STATUSES).toContain("initialization");
    expect(statusLabel("Initialization")).toBe("Initialization");
    setTxLang("ar");
    expect(statusLabel("Initialization")).toMatch(ARABIC);
  });
});

describe("a notification Apple refused", () => {
  it("is explained in plain words, in Arabic too", () => {
    expect(failureText("Invalid APNs request")).toBe("Apple's notification service refused the request");
    expect(failureText("Auth error from APNS or Web Push Service")).toBe("Apple's notification service refused the request");
    setTxLang("ar");
    expect(failureText("Invalid APNs request")).toMatch(ARABIC);
  });
});
