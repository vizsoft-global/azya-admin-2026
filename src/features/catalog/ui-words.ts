/**
 * Interface words: the fixed texts of the admin panel and the customer app
 * (buttons, menus, messages, "Log in", "Profile" ...), for the "Panel words" and
 * "App words" tabs of the Translations page.
 *
 * Built-in texts come from the code: the panel's dictionary plus the places each
 * text is used (panel-places.json), and the app's keyed word list (app-words.json).
 * Both are produced by `npm run words`.
 *
 * What the office rewrites is stored in Firestore, one record per surface:
 *   ui_translations/admin  →  read by the panel at start (src/lib/i18n/overrides.ts)
 *   ui_translations/app    →  for the app to read at start (the app does not read it yet)
 * Each record: `{ entries: { <key>: { en, ar } }, updated_at, updated_by }` (an account id).
 * Keys are the panel's English text (or "<context>:<text>"), and the app's word id.
 * An empty text means "show the built-in one".
 */

import { txKey } from "@/lib/i18n/tx";
import {
  englishOfKey,
  placeholdersOf,
  samePlaceholders,
  type WordOverride,
} from "@/lib/i18n/overrides";

export const UI_WORDS_COLLECTION = "ui_translations";
export type WordSurface = "admin" | "app";
export const WORD_TABS = {
  "panel-words": "admin",
  "app-words": "app",
} as const satisfies Record<string, WordSurface>;
export type WordTab = keyof typeof WORD_TABS;

export function isWordTab(value: string | null | undefined): value is WordTab {
  return (
    Boolean(value) &&
    Object.prototype.hasOwnProperty.call(WORD_TABS, value as string)
  );
}

export type WordRow = {
  /** The stored key: the panel's English text or "<context>:<text>", or the app's word id. */
  id: string;
  english: string;
  /** For panel texts that mean different things in different places ("status" for "Pending"). */
  context: string;
  /** Panel: an area key from WORD_AREAS. App: the screen name. */
  where: string;
  /** Panel only: the source files that use the text. */
  places: string[];
  builtInAr: string;
};

export type WordEntry = {
  en: string;
  ar: string;
  updatedAt: Date | null;
  updatedBy: string;
};

/** Panel areas, from the first folder of the places a text is used in. */
export const WORD_AREAS = {
  signin: txKey("Sign-in and account"),
  catalog: txKey("Products and catalogue"),
  orders: txKey("Orders and shipping"),
  inventory: txKey("Stock and warehouse"),
  people: txKey("Customers and partners"),
  marketing: txKey("Marketing"),
  finance: txKey("Finance and reports"),
  shared: txKey("Shared across the panel"),
} as const;
export type WordArea = keyof typeof WORD_AREAS;

const FEATURES = [
  "catalog",
  "orders",
  "inventory",
  "people",
  "marketing",
  "finance",
] as const;

function areaOfPlace(place: string): WordArea {
  if (/^components\/(auth|login)/.test(place)) return "signin";
  const first = place.split("/")[0];
  return (FEATURES as readonly string[]).includes(first)
    ? (first as WordArea)
    : "shared";
}

/** The area of a panel text: its one area when every use is in one, else shared; by its dictionary file when no use was found. */
export function panelArea(places: string[], dictionaryPart: string): WordArea {
  const areas = new Set(places.map(areaOfPlace));
  if (areas.size === 1) return [...areas][0];
  if (areas.size > 1) return "shared";
  return (FEATURES as readonly string[]).includes(dictionaryPart)
    ? (dictionaryPart as WordArea)
    : "shared";
}

const CONTEXT = /^([a-z-]+):/;

/** Every panel text: the dictionary's and every text the code passes to tx(), even when it has no Arabic yet. */
export function panelWordRows(
  parts: Record<string, Record<string, string>>,
  places: Record<string, string[]>,
): WordRow[] {
  const partOf = new Map<string, string>();
  const arabic = new Map<string, string>();
  for (const [part, words] of Object.entries(parts)) {
    for (const [english, ar] of Object.entries(words)) {
      if (!partOf.has(english) || part === "shared") partOf.set(english, part);
      if (!arabic.has(english) || part === "shared") arabic.set(english, ar);
    }
  }
  const keys = new Set([...partOf.keys(), ...Object.keys(places)]);
  return [...keys]
    .sort(
      (a, b) =>
        englishOfKey(a).localeCompare(englishOfKey(b)) || a.localeCompare(b),
    )
    .map((id) => ({
      id,
      english: englishOfKey(id),
      context: id.match(CONTEXT)?.[1] ?? "",
      where: panelArea(places[id] ?? [], partOf.get(id) ?? "shared"),
      places: places[id] ?? [],
      builtInAr: arabic.get(id) ?? "",
    }));
}

export type AppWordsFile = {
  inline: number;
  words: { key: string; screen: string; en: string; ar: string }[];
};

/** Every keyed app text. Ids with no English (unused slots in the app's list) are left out. */
export function appWordRows(file: AppWordsFile): WordRow[] {
  return file.words
    .filter((word) => word.en.trim() !== "")
    .map((word) => ({
      id: word.key,
      english: word.en,
      context: "",
      where: word.screen,
      places: [],
      builtInAr: word.ar,
    }));
}

function text(value: unknown) {
  return typeof value === "string" ? value : "";
}

/** The written texts in a `ui_translations` record. */
export function readEntries(
  data: Record<string, unknown> | null | undefined,
): Record<string, WordEntry> {
  const entries = data?.entries;
  if (!entries || typeof entries !== "object") return {};
  const out: Record<string, WordEntry> = {};
  for (const [key, raw] of Object.entries(entries as Record<string, unknown>)) {
    if (!raw || typeof raw !== "object") continue;
    const value = raw as Record<string, unknown>;
    const stamp = value.updated_at as { toDate?: () => Date } | undefined;
    const entry = {
      en: text(value.en),
      ar: text(value.ar),
      updatedAt: stamp?.toDate ? stamp.toDate() : null,
      updatedBy: text(value.updated_by),
    };
    if (entry.en.trim() || entry.ar.trim()) out[key] = entry;
  }
  return out;
}

/** The written texts in the shape `tx()` uses. */
export function toOverrides(
  entries: Record<string, WordEntry>,
): Record<string, WordOverride> {
  return Object.fromEntries(
    Object.entries(entries).map(([key, entry]) => [
      key,
      { en: entry.en, ar: entry.ar },
    ]),
  );
}

/** What a row shows now and why. */
export function wordState(row: WordRow, entry: WordEntry | undefined) {
  const writtenEn = entry?.en.trim() ?? "";
  const writtenAr = entry?.ar.trim() ?? "";
  const shownAr = writtenAr || row.builtInAr.trim();
  return {
    shownEn: writtenEn || row.english,
    shownAr,
    writtenEn: writtenEn !== "",
    writtenAr: writtenAr !== "",
    needsArabic: shownAr === "",
  };
}

export type WordFilter = "all" | "missing" | "written";
export const WORD_FILTERS: { value: WordFilter; label: string }[] = [
  { value: "all", label: txKey("All words") },
  { value: "missing", label: txKey("Needs Arabic") },
  { value: "written", label: txKey("Changed here") },
];

export function filterWords(
  rows: WordRow[],
  entries: Record<string, WordEntry>,
  opts: { term: string; where: string; show: WordFilter },
): WordRow[] {
  const needle = opts.term.trim().toLowerCase();
  return rows.filter((row) => {
    if (opts.where && row.where !== opts.where) return false;
    const state = wordState(row, entries[row.id]);
    if (opts.show === "missing" && !state.needsArabic) return false;
    if (opts.show === "written" && !(state.writtenEn || state.writtenAr))
      return false;
    if (!needle) return true;
    return `${row.id} ${row.english} ${state.shownEn} ${state.shownAr} ${row.where}`
      .toLowerCase()
      .includes(needle);
  });
}

export function wordCounts(
  rows: WordRow[],
  entries: Record<string, WordEntry>,
) {
  let written = 0;
  let missing = 0;
  for (const row of rows) {
    const state = wordState(row, entries[row.id]);
    if (state.writtenEn || state.writtenAr) written += 1;
    if (state.needsArabic) missing += 1;
  }
  return { total: rows.length, written, missing };
}

/** Why a written text cannot be saved, as an English sentence for `tx()`, or "" when it can. */
export function placeholderProblem(english: string, typed: string): string {
  if (!typed.trim() || samePlaceholders(english, typed)) return "";
  const wanted = placeholdersOf(english);
  return wanted.length
    ? txKey("Keep exactly these parts in curly brackets: {list}.")
    : txKey("Remove the parts in curly brackets; this text has none.");
}

export function placeholderList(english: string) {
  return placeholdersOf(english)
    .map((name) => `{${name}}`)
    .join(" ");
}

/** The other app words with exactly the same English, which a save can change together. */
export function sameEnglish(rows: WordRow[], row: WordRow): WordRow[] {
  const english = row.english.trim();
  return rows.filter(
    (other) => other.id !== row.id && other.english.trim() === english,
  );
}

/**
 * The write for `setDoc(..., { merge: true })`. The opened word gets both typed texts (or is
 * removed when both are empty: back to the built-in text). Other places with the same English
 * get only the language(s) the person changed, so a text already written there for the other
 * language is kept. Entries hold only `{ en, ar }`; who saved last and when is kept once per
 * record, as an account id (the record is public, so no email).
 */
export function wordWrite(
  main: string,
  twins: string[],
  typed: { en: string; ar: string },
  changed: { en: boolean; ar: boolean },
  who: string,
  now: unknown,
  remove: unknown,
) {
  const kept = (value: string) => (value.trim() ? value : "");
  const en = kept(typed.en);
  const ar = kept(typed.ar);
  const entries: Record<string, unknown> = { [main]: en || ar ? { en, ar } : remove };
  for (const twin of twins) {
    const part: Record<string, unknown> = {};
    if (changed.en) part.en = en || remove;
    if (changed.ar) part.ar = ar || remove;
    if (Object.keys(part).length) entries[twin] = part;
  }
  return { entries, updated_at: now, updated_by: who };
}
