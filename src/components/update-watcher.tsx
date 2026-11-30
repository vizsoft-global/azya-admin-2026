"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { clearIndexedDbPersistence, terminate } from "firebase/firestore";
import { getFirebase } from "@/lib/firebase";
import { tx } from "@/lib/i18n/tx";
import { hasUnsavedChanges } from "@/lib/unsaved";
import { isAuthPage, updateStep, watcherEnabled } from "@/lib/update-rules";
import { usePathname } from "next/navigation";

const CURRENT = process.env.NEXT_PUBLIC_BUILD_ID ?? "";
const POLL_MS = 60_000;
const COUNTDOWN_S = 5;
const RELOADED_KEY = "azya.reloadedFor";

async function fetchLatest() {
  const res = await fetch("/version.json", { cache: "no-store" });
  if (!res.ok) return null;
  const body = (await res.json()) as { buildId?: string };
  return body.buildId || null;
}

async function clearCaches() {
  try {
    const { db } = getFirebase();
    await terminate(db);
    await clearIndexedDbPersistence(db);
  } catch {
    /* another tab still holds the cache; the reload re-syncs it anyway */
  }
  if ("caches" in window) {
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => caches.delete(key)));
  }
  if ("serviceWorker" in navigator) {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map((reg) => reg.unregister()));
  }
  sessionStorage.clear();
}

/** What the person is in the middle of right now, read from the page. */
function momentNow(seconds: number) {
  const focused = document.activeElement as HTMLElement | null;
  const typing = Boolean(focused && (focused.tagName === "INPUT" || focused.tagName === "TEXTAREA" || focused.isContentEditable));
  return {
    unsaved: hasUnsavedChanges(),
    dialogOpen: document.querySelector('[role="dialog"], [role="alertdialog"]') !== null,
    typing,
    hidden: document.visibilityState === "hidden",
    authPage: isAuthPage(window.location.pathname),
    seconds,
  };
}

/**
 * Checks for a newer release and loads it, clearing caches first. It waits
 * while someone has unsaved changes, an open dialog or is typing, and loads at
 * once on the sign-in pages (see `update-rules.ts`).
 */
export function UpdateWatcher() {
  const [latest, setLatest] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(COUNTDOWN_S);
  const [blocked, setBlocked] = useState(false);
  const applying = useRef(false);
  const pathname = usePathname();
  const checkNow = useRef<() => void>(() => undefined);

  const apply = useCallback(async (target: string) => {
    if (applying.current) return;
    applying.current = true;
    localStorage.setItem(RELOADED_KEY, target);
    await clearCaches();
    window.location.reload();
  }, []);

  useEffect(() => {
    if (!watcherEnabled(CURRENT, process.env.NODE_ENV)) return;
    let stopped = false;
    async function check() {
      try {
        const next = await fetchLatest();
        // A CDN edge can briefly serve the old build after reload; don't loop on the same id.
        if (!stopped && next && next !== CURRENT && localStorage.getItem(RELOADED_KEY) !== next) setLatest(next);
      } catch {
        /* offline; try again later */
      }
    }
    const onVisible = () => document.visibilityState === "visible" && void check();
    checkNow.current = () => void check();
    void check();
    const timer = window.setInterval(check, POLL_MS);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    window.addEventListener("online", onVisible);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("online", onVisible);
    };
  }, []);

  // Opening another page (signing in included) is a natural moment to look for a new release.
  useEffect(() => {
    checkNow.current();
  }, [pathname]);

  const left = useRef(COUNTDOWN_S);
  useEffect(() => {
    if (!latest) return;
    left.current = COUNTDOWN_S;
    const step = () => {
      const next = updateStep(momentNow(left.current));
      if (next === "apply") {
        void apply(latest);
        return;
      }
      if (next === "wait") {
        setBlocked(true);
        left.current = COUNTDOWN_S;
        setSeconds(COUNTDOWN_S);
        return;
      }
      setBlocked(false);
      left.current -= 1;
      setSeconds(left.current);
    };
    // On a sign-in page the first look already loads it, with no countdown.
    if (isAuthPage(window.location.pathname)) step();
    const tick = window.setInterval(step, 1000);
    return () => window.clearInterval(tick);
  }, [latest, apply]);

  if (!latest) return null;

  return (
    <div className="fixed inset-x-0 bottom-4 z-[100] flex justify-center px-4">
      <div role="status" className="flex items-center gap-3 rounded-full bg-foreground py-2 ps-4 pe-2 text-[13px] text-background shadow-lg">
        <span>
          {blocked
            ? tx("A new version is ready. It will load when you finish what you are doing.")
            : tx("New version available. Updating in {seconds}s…", { seconds })}
        </span>
        <button
          type="button"
          onClick={() => void apply(latest)}
          className="rounded-full bg-background px-3 py-1 font-medium text-foreground hover:bg-muted"
        >
          {blocked ? tx("Update anyway") : tx("Update now")}
        </button>
      </div>
    </div>
  );
}
