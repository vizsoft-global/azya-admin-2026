import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  appWords,
  inlineTextCount,
  panelPlaces,
  textsInSource,
} from "../scripts/ui-words-lib.mjs";
import { setWordOverrides, wordOverride } from "@/lib/i18n/overrides";
import { englishFor, setTxLang, tx, txIn } from "@/lib/i18n/tx";
import {
  appWordRows,
  filterWords,
  panelArea,
  panelWordRows,
  placeholderProblem,
  readEntries,
  sameEnglish,
  wordCounts,
  wordState,
  wordWrite,
  type WordEntry,
} from "@/features/catalog/ui-words";
import panelPlacesFile from "@/features/catalog/ui-words/panel-places.json";
import appWordsFile from "@/features/catalog/ui-words/app-words.json";

afterEach(() => {
  setWordOverrides({});
  setTxLang("en");
});

const entry = (en: string, ar: string): WordEntry => ({
  en,
  ar,
  updatedAt: null,
  updatedBy: "",
});

describe("word collector", () => {
  it("reads every text passed to tx, txKey and txIn, with their contexts", () => {
    const src = `tx("Log out"); txKey('Profile'); tx(\`Sign in\`); txIn("status", "Pending"); tx("Hi {name}", { name });`;
    expect(textsInSource(src)).toEqual([
      "Log out",
      "Profile",
      "Sign in",
      "Hi {name}",
      "status:Pending",
    ]);
  });

  it("skips the dictionary itself and records where each text is used", () => {
    const places = panelPlaces([
      { path: "src/features/orders/orders-page.tsx", source: 'tx("Orders")' },
      { path: "src/components/shell.tsx", source: 'tx("Orders")' },
      { path: "src/lib/i18n/tx.ts", source: 'tx("Never")' },
    ]);
    expect(places).toEqual({
      Orders: ["components/shell", "orders/orders-page"],
    });
  });

  it("reads the app's keyed words with their screen, joined strings and escapes", () => {
    const dart = `final kTranslationsMap = <Map<String, Map<String, String>>>[
  // Login
  {
    'abc12345': {
      'en': 'Don\\'t go',
      'ar': 'لا تذهب',
    },
    'abc12346': {
      'en':
          'Two ' 'parts\\nhere',
      'ar': '',
    },
  },
  // Profile
  {
    'abc12347': {
      'en': 'Log out',
      'ar': 'تسجيل الخروج',
    },
  },
].reduce((a, b) => a..addAll(b));`;
    expect(appWords(dart)).toEqual([
      { key: "abc12345", screen: "Login", en: "Don't go", ar: "لا تذهب" },
      { key: "abc12346", screen: "Login", en: "Two parts\nhere", ar: "" },
      { key: "abc12347", screen: "Profile", en: "Log out", ar: "تسجيل الخروج" },
    ]);
    expect(
      inlineTextCount(["getVariableText(a, b) getVariableText(", "none"]),
    ).toBe(2);
  });

  it("panel-places.json is up to date (run `npm run words` after adding texts)", () => {
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory()
          ? files(path)
          : /\.tsx?$/.test(name)
            ? [path]
            : [];
      });
    const fresh = panelPlaces(
      files("src").map((path) => ({
        path,
        source: readFileSync(path, "utf8"),
      })),
    );
    expect(
      Object.keys(fresh).filter((text) => !(text in panelPlacesFile)),
    ).toEqual([]);
  });

  it("ships the app's word list", () => {
    expect(appWordsFile.words.length).toBeGreaterThan(2000);
    expect(
      appWordsFile.words.find((word) => word.key === "1lgpem6p"),
    ).toMatchObject({ en: "Cm", ar: "سم" });
  });
});

describe("words the office rewrote", () => {
  it("win over the built-in Arabic and English, and keep filling placeholders", () => {
    setWordOverrides({
      Logout: { en: "Sign out", ar: "خروج" },
      "Hello {name}": { ar: "أهلًا {name}" },
    });
    setTxLang("en");
    expect(tx("Logout")).toBe("Sign out");
    setTxLang("ar");
    expect(tx("Logout")).toBe("خروج");
    expect(tx("Hello {name}", { name: "Sara" })).toBe("أهلًا Sara");
  });

  it("are ignored when they drop or add a placeholder", () => {
    setWordOverrides({
      "Hello {name}": { ar: "أهلًا" },
      Plain: { ar: "عادي {x}" },
    });
    expect(wordOverride("Hello {name}", "ar")).toBeUndefined();
    expect(wordOverride("Plain", "ar")).toBeUndefined();
  });

  it("apply to context keys too", () => {
    setWordOverrides({ "status:Pending": { ar: "ينتظر" } });
    setTxLang("ar");
    expect(txIn("status", "Pending")).toBe("ينتظر");
  });

  it("can be read back to English for exports", () => {
    setWordOverrides({ "Some new label": { en: "Better label", ar: "تسمية جديدة" } });
    expect(englishFor("تسمية جديدة")).toBe("Some new label");
    expect(englishFor("Better label")).toBe("Some new label");
  });
});

describe("word lists", () => {
  const parts = {
    shared: { Save: "حفظ", "status:Pending": "قيد الانتظار" },
    orders: { Ship: "شحن" },
  };
  const places = {
    Save: ["components/shell", "orders/x"],
    Ship: ["orders/orders-page"],
    "New text": ["finance/reports-page"],
  };

  it("lists dictionary texts and texts that have no Arabic yet, by area", () => {
    const rows = panelWordRows(parts, places);
    expect(rows.map((row) => [row.id, row.where, row.builtInAr])).toEqual([
      ["New text", "finance", ""],
      ["status:Pending", "shared", "قيد الانتظار"],
      ["Save", "shared", "حفظ"],
      ["Ship", "orders", "شحن"],
    ]);
    expect(rows[1]).toMatchObject({ english: "Pending", context: "status" });
  });

  it("puts sign-in screens in their own area", () => {
    expect(panelArea(["components/auth-screens"], "shared")).toBe("signin");
    expect(panelArea([], "marketing")).toBe("marketing");
  });

  it("filters by missing Arabic, changed words and search", () => {
    const rows = panelWordRows(parts, places);
    const entries = { Ship: entry("", "اشحن") };
    expect(
      filterWords(rows, entries, { term: "", where: "", show: "missing" }).map(
        (r) => r.id,
      ),
    ).toEqual(["New text"]);
    expect(
      filterWords(rows, entries, { term: "", where: "", show: "written" }).map(
        (r) => r.id,
      ),
    ).toEqual(["Ship"]);
    expect(
      filterWords(rows, entries, { term: "اشحن", where: "", show: "all" }).map(
        (r) => r.id,
      ),
    ).toEqual(["Ship"]);
    expect(wordCounts(rows, entries)).toEqual({
      total: 4,
      written: 1,
      missing: 1,
    });
    expect(wordState(rows[3], entries.Ship)).toMatchObject({
      shownEn: "Ship",
      shownAr: "اشحن",
      writtenAr: true,
    });
  });

  it("drops empty app slots and finds app words with the same English", () => {
    const rows = appWordRows({
      inline: 0,
      words: [
        { key: "a", screen: "Login", en: "Email *", ar: "" },
        { key: "b", screen: "Register", en: "Email * ", ar: "" },
        { key: "c", screen: "Register", en: "", ar: "" },
      ],
    });
    expect(rows.map((row) => row.id)).toEqual(["a", "b"]);
    expect(sameEnglish(rows, rows[0]).map((row) => row.id)).toEqual(["b"]);
  });
});

describe("saving a word", () => {
  it("writes the opened word whole, or removes it when both boxes are empty", () => {
    expect(wordWrite("a.b", [], { en: "Hi", ar: "" }, { en: true, ar: false }, "uid1", "NOW", "DEL")).toEqual({
      entries: { "a.b": { en: "Hi", ar: "" } },
      updated_at: "NOW",
      updated_by: "uid1",
    });
    expect(wordWrite("a", [], { en: "", ar: " " }, { en: true, ar: true }, "uid1", "NOW", "DEL").entries).toEqual({ a: "DEL" });
  });

  it("changes only the edited language in the other places, keeping what is written there", () => {
    const write = wordWrite("a", ["b", "c"], { en: "Sign out", ar: "" }, { en: true, ar: false }, "uid1", "NOW", "DEL");
    expect(write.entries).toEqual({ a: { en: "Sign out", ar: "" }, b: { en: "Sign out" }, c: { en: "Sign out" } });
    const cleared = wordWrite("a", ["b"], { en: "", ar: "" }, { en: false, ar: true }, "uid1", "NOW", "DEL");
    expect(cleared.entries).toEqual({ a: "DEL", b: { ar: "DEL" } });
  });

  it("keeps spaces in separators such as a comma and space", () => {
    expect(wordWrite(", ", [], { en: "", ar: "، " }, { en: false, ar: true }, "u", "N", "D").entries).toEqual({ ", ": { en: "", ar: "، " } });
    setWordOverrides({ ", ": { ar: "، " } });
    setTxLang("ar");
    expect(tx(", ")).toBe("، ");
  });

  it("reads stored entries and skips empty or broken ones", () => {
    const read = readEntries({
      entries: { a: { en: "", ar: "س" }, b: { en: "", ar: "" }, c: "junk" },
    });
    expect(Object.keys(read)).toEqual(["a"]);
    expect(readEntries(undefined)).toEqual({});
  });

  it("refuses a text that changes the placeholders", () => {
    expect(placeholderProblem("Hi {name}", "مرحبا")).not.toBe("");
    expect(placeholderProblem("Hi {name}", "مرحبا {name}")).toBe("");
    expect(placeholderProblem("Hi", "")).toBe("");
  });
});
