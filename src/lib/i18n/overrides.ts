/**
 * Words the office has rewritten on the Translations page ("Panel words"), kept in
 * Firestore `ui_translations/admin` and laid over the built-in dictionary by `tx()`.
 *
 * Keys are the same as the dictionary's: the English text, or `"<context>:<text>"`.
 * A rewritten text is only used when it keeps exactly the same `{placeholders}` as
 * the English, so a slip on the Translations page can never break a sentence the
 * panel fills in.
 */

export type WordOverride = { en?: string; ar?: string };

let overrides: Record<string, WordOverride> = {};

export function setWordOverrides(next: Record<string, WordOverride>) {
  overrides = next;
}

export function currentWordOverrides(): Readonly<Record<string, WordOverride>> {
  return overrides;
}

const CONTEXT = /^[a-z-]+:/;

/** The English a key stands for: `"status:Pending"` → `"Pending"`. */
export function englishOfKey(key: string) {
  return CONTEXT.test(key) ? key.slice(key.indexOf(":") + 1) : key;
}

/** The `{name}` placeholders in a text, sorted and without repeats. */
export function placeholdersOf(text: string): string[] {
  return [
    ...new Set([...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1])),
  ].sort();
}

export function samePlaceholders(a: string, b: string) {
  return placeholdersOf(a).join("|") === placeholdersOf(b).join("|");
}

/** The office's text for a key in one language, or undefined when there is none (or it is unsafe to use). */
export function wordOverride(
  key: string,
  lang: "en" | "ar",
): string | undefined {
  const text = overrides[key]?.[lang];
  // Spaces are kept as typed: some texts are separators such as ", ".
  if (!text || !text.trim()) return undefined;
  return samePlaceholders(englishOfKey(key), text) ? text : undefined;
}
