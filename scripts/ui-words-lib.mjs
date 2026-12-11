/**
 * Reads the interface words of the admin panel and the customer app, for the
 * "Panel words" and "App words" tabs of the Translations page.
 *
 *  - Panel: every English text passed to tx(), txKey() or txIn() as a plain
 *    literal, with the source files it appears in. The Arabic comes from the
 *    panel's dictionary at run time, so it is not copied here.
 *  - App: every keyed text of the Flutter app's word list
 *    (lib/flutter_flow/internationalization.dart), with the screen it belongs to.
 *
 * Pure functions: the script (ui-words.mjs) does the file reading, and the
 * tests call these directly.
 */

const CALL =
  /\b(?:tx|txKey)\(\s*(?:"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\$]|\\.)*)`)/g;
const CONTEXT_CALL = /\btxIn\(\s*"([a-z-]+)"\s*,\s*"((?:[^"\\\n]|\\.)*)"/g;

function unquote(raw) {
  return JSON.parse(
    `"${raw.replace(/\\'/g, "'").replace(/(?<!\\)"/g, '\\"')}"`,
  );
}

/** The English texts one source file passes to the translation helpers. */
export function textsInSource(source) {
  const found = [];
  for (const match of source.matchAll(CALL))
    found.push(unquote(match[1] ?? match[2] ?? match[3] ?? ""));
  // txIn("status", "Pending") is stored under "status:Pending".
  for (const match of source.matchAll(CONTEXT_CALL))
    found.push(`${match[1]}:${unquote(match[2])}`);
  return found.filter((text) => text.trim() !== "");
}

/** `src/features/orders/orders-page.tsx` → `orders/orders-page`. */
export function placeOf(path) {
  return path
    .replace(/\\/g, "/")
    .replace(/^.*?src\//, "")
    .replace(/^features\//, "")
    .replace(/\.tsx?$/, "");
}

/**
 * English text → the places it is used, sorted, from a list of `{ path, source }`.
 * Files under lib/i18n are the dictionary itself and are skipped.
 */
export function panelPlaces(files) {
  const places = {};
  for (const { path, source } of files) {
    if (/lib\/i18n\//.test(path.replace(/\\/g, "/"))) continue;
    const place = placeOf(path);
    for (const text of textsInSource(source))
      (places[text] ??= new Set()).add(place);
  }
  return Object.fromEntries(
    Object.keys(places)
      .sort()
      .map((text) => [text, [...places[text]].sort()]),
  );
}

function unescapeDart(body) {
  return body.replace(/\\(.)/g, (_, ch) =>
    ch === "n" ? "\n" : ch === "t" ? "\t" : ch,
  );
}

/** Adjacent Dart string literals ('a' 'b') joined into one text. */
function dartStrings(text) {
  let out = "";
  for (const match of text.matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g))
    out += unescapeDart(match[1] ?? match[2] ?? "");
  return out;
}

/**
 * The app's keyed words, in file order: `{ key, screen, en, ar }`. The screen is the
 * `// Name` comment the generated file puts above each group.
 */
export function appWords(dart) {
  const start = dart.indexOf("kTranslationsMap");
  if (start < 0) return [];
  const body = dart.slice(start);
  const screens = [...body.matchAll(/^ {2}\/\/ (.+)$/gm)].map((m) => ({
    at: m.index,
    name: m[1].trim(),
  }));
  const words = [];
  const block = /^ {4}'([A-Za-z0-9_]+)': \{\n([\s\S]*?)^ {4}\},/gm;
  for (const match of body.matchAll(block)) {
    const inside = match[2];
    const lang = (code) => {
      const found = inside.match(
        new RegExp(
          `'${code}':\\s*((?:(?:'(?:[^'\\\\]|\\\\.)*'|"(?:[^"\\\\]|\\\\.)*")\\s*)+),`,
        ),
      );
      return found ? dartStrings(found[1]) : "";
    };
    let screen = "";
    for (const s of screens) if (s.at < match.index) screen = s.name;
    words.push({ key: match[1], screen, en: lang("en"), ar: lang("ar") });
  }
  return words;
}

/** How many texts the app writes straight into its screens (getVariableText), outside the keyed list. */
export function inlineTextCount(sources) {
  return sources.reduce(
    (sum, source) => sum + (source.match(/getVariableText\(/g) ?? []).length,
    0,
  );
}
