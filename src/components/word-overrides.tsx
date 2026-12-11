"use client";

import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import {
  readEntries,
  toOverrides,
  UI_WORDS_COLLECTION,
} from "@/features/catalog/ui-words";
import { getFirebase } from "@/lib/firebase";
import { setWordOverrides, type WordOverride } from "@/lib/i18n/overrides";

const CACHE = "azyaa.panel-words";

function readCache(): Record<string, WordOverride> | null {
  try {
    const raw = window.localStorage.getItem(CACHE);
    return raw ? (JSON.parse(raw) as Record<string, WordOverride>) : null;
  } catch {
    return null;
  }
}

/**
 * Lays the words the office rewrote ("Panel words" on the Translations page) over the
 * built-in texts. The last copy is kept in the browser so the first screen already
 * uses them; the live record replaces it as soon as it arrives. A change shows on the
 * next screen that is drawn, without reloading the panel or losing what is typed.
 */
export function useWordOverrides() {
  const [, redraw] = useState(0);
  useEffect(() => {
    // After the first draw, so the page matches the built-in HTML it was loaded with.
    const cached = readCache();
    if (cached) {
      setWordOverrides(cached);
      redraw((n) => n + 1);
    }
    let stop = () => {};
    try {
      stop = onSnapshot(
        doc(getFirebase().db, UI_WORDS_COLLECTION, "admin"),
        (snap) => {
          const next = toOverrides(readEntries(snap.data()));
          setWordOverrides(next);
          redraw((n) => n + 1);
          try {
            window.localStorage.setItem(CACHE, JSON.stringify(next));
          } catch {
            // Private windows may refuse storage; the live copy still applies.
          }
        },
        () => {
          // Without the record the built-in texts are used.
        },
      );
    } catch {
      // Firebase not configured (design preview): built-in texts only.
    }
    return () => stop();
  }, []);
}
