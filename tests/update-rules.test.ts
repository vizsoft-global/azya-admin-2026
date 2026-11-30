import { describe, expect, it } from "vitest";
import { isAuthPage, updateStep, watcherEnabled } from "@/lib/update-rules";

const calm = { unsaved: false, dialogOpen: false, typing: false, hidden: false, authPage: false, seconds: 5 };

describe("when a new version of the panel loads", () => {
  it("counts down and then loads when nothing is going on", () => {
    expect(updateStep(calm)).toBe("count");
    expect(updateStep({ ...calm, seconds: 1 })).toBe("apply");
  });

  it("loads at once on the sign-in pages: nothing can be lost there", () => {
    expect(updateStep({ ...calm, authPage: true })).toBe("apply");
    expect(updateStep({ ...calm, authPage: true, typing: true })).toBe("apply");
  });

  it("loads at once while the tab is in the background and idle", () => {
    expect(updateStep({ ...calm, hidden: true })).toBe("apply");
  });

  it("waits while there are unsaved changes, an open dialog, or typing", () => {
    expect(updateStep({ ...calm, unsaved: true })).toBe("wait");
    expect(updateStep({ ...calm, dialogOpen: true })).toBe("wait");
    expect(updateStep({ ...calm, typing: true })).toBe("wait");
    expect(updateStep({ ...calm, unsaved: true, hidden: true })).toBe("wait");
    expect(updateStep({ ...calm, dialogOpen: true, seconds: 1 })).toBe("wait");
  });

  it("knows the sign-in pages", () => {
    for (const path of ["/login", "/login/", "/register", "/forgot-password"]) expect(isAuthPage(path)).toBe(true);
    for (const path of ["/", "/products", "/product-add", "/login-history"]) expect(isAuthPage(path)).toBe(false);
  });

  it("runs only for a real build", () => {
    expect(watcherEnabled("a1b2c3d", "production")).toBe(true);
    expect(watcherEnabled("local-1796043801350", "production")).toBe(false);
    expect(watcherEnabled("", "production")).toBe(false);
    expect(watcherEnabled("a1b2c3d", "development")).toBe(false);
  });
});
