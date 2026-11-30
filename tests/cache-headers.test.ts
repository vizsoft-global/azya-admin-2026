import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** The rules Cloudflare Pages reads from public/_headers: a path line, then its indented headers. */
function rules(text: string) {
  const out = new Map<string, Record<string, string>>();
  let path = "";
  for (const line of text.split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      path = line.trim();
      out.set(path, {});
    } else {
      const [name, ...rest] = line.trim().split(":");
      out.get(path)![name.trim().toLowerCase()] = rest.join(":").trim();
    }
  }
  return out;
}

describe("what browsers may keep (public/_headers)", () => {
  const found = rules(readFileSync("public/_headers", "utf8"));

  it("keeps the build's own files for a year: their names change with every release", () => {
    expect(found.get("/_next/static/*")?.["cache-control"]).toBe("public, max-age=31536000, immutable");
  });

  it("never keeps the version file, or the panel could not notice a new release", () => {
    expect(found.get("/version.json")?.["cache-control"]).toBe("no-store");
  });

  it("sets no rule for the pages themselves, which must be checked on every visit", () => {
    expect([...found.keys()].sort()).toEqual(["/_next/static/*", "/version.json"]);
  });
});
