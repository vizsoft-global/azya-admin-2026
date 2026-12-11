"use client";

import { useEffect, useMemo, useState } from "react";
import { deleteField, doc, serverTimestamp, setDoc } from "firebase/firestore";
import { Check, Minus } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/components/auth-provider";
import { useConfirm } from "@/components/shared/confirm-dialog";
import { DataTable, type Column } from "@/components/shared/data-table";
import { EmptyState } from "@/components/shared/empty-state";
import {
  SelectField,
  SwitchField,
  TextareaField,
} from "@/components/shared/fields";
import { FormSheet } from "@/components/shared/form-modal";
import { StatCard } from "@/components/shared/stat-card";
import { Button } from "@/components/ui/button";
import { getFirebase } from "@/lib/firebase";
import { useDocRow } from "@/lib/firestore-ui";
import { dictionaryParts } from "@/lib/i18n/dictionary";
import { tx } from "@/lib/i18n/tx";
import { useUnsavedChanges } from "@/lib/unsaved";
import panelPlaces from "./ui-words/panel-places.json";
import {
  appWordRows,
  filterWords,
  panelWordRows,
  placeholderList,
  placeholderProblem,
  readEntries,
  sameEnglish,
  UI_WORDS_COLLECTION,
  WORD_AREAS,
  WORD_FILTERS,
  WORD_TABS,
  wordCounts,
  wordState,
  wordWrite,
  type AppWordsFile,
  type WordArea,
  type WordEntry,
  type WordFilter,
  type WordRow,
  type WordTab,
} from "./ui-words";

function usePanelRows() {
  return useMemo(
    () =>
      panelWordRows(dictionaryParts, panelPlaces as Record<string, string[]>),
    [],
  );
}

function useAppRows() {
  const [file, setFile] = useState<AppWordsFile | null>(null);
  useEffect(() => {
    let live = true;
    void import("./ui-words/app-words.json").then(
      (loaded) => live && setFile(loaded.default as AppWordsFile),
    );
    return () => {
      live = false;
    };
  }, []);
  return useMemo(
    () => (file ? { rows: appWordRows(file), inline: file.inline } : null),
    [file],
  );
}

/** "Panel words" and "App words": the fixed texts of the admin panel and the customer app. */
export function UiWordsTab({
  tab,
  term,
  openId,
  onOpen,
}: {
  tab: WordTab;
  term: string;
  openId: string | null;
  onOpen: (id: string | null) => void;
}) {
  const surface = WORD_TABS[tab];
  const panelRows = usePanelRows();
  const app = useAppRows();
  const rows = useMemo(() => (surface === "admin" ? panelRows : (app?.rows ?? [])), [surface, panelRows, app]);
  const record = useDocRow(UI_WORDS_COLLECTION, surface);
  const entries = useMemo(() => readEntries(record.row?.data), [record.row]);
  const [where, setWhere] = useState("");
  const [show, setShow] = useState<WordFilter>("all");

  const places = useMemo(() => {
    if (surface === "admin")
      return (Object.keys(WORD_AREAS) as WordArea[]).map((area) => ({
        value: area,
        label: tx(WORD_AREAS[area]),
      }));
    return [...new Set(rows.map((row) => row.where))]
      .filter(Boolean)
      .sort()
      .map((screen) => ({ value: screen, label: screen }));
  }, [surface, rows]);
  const shown = useMemo(
    () => filterWords(rows, entries, { term, where, show }),
    [rows, entries, term, where, show],
  );
  const counts = useMemo(() => wordCounts(rows, entries), [rows, entries]);
  const whereLabel = (row: WordRow) =>
    surface === "admin"
      ? tx(WORD_AREAS[row.where as WordArea] ?? WORD_AREAS.shared)
      : row.where;

  const mark = (on: boolean) =>
    on ? (
      <span className="inline-flex items-center gap-1 text-success">
        <Check className="size-3.5" aria-hidden /> {tx("Changed")}
      </span>
    ) : (
      <span className="inline-flex items-center gap-1 text-muted-foreground">
        <Minus className="size-3.5" aria-hidden /> {tx("Built-in")}
      </span>
    );

  const columns: Column<WordRow>[] = [
    {
      key: "where",
      header: surface === "admin" ? tx("Area") : tx("Screen"),
      className: "w-44",
      cell: (row) => (
        <span className="block max-w-44 truncate text-muted-foreground">
          {whereLabel(row)}
        </span>
      ),
      sortable: true,
      sortValue: (row) => row.where,
    },
    {
      key: "english",
      header: tx("English"),
      cell: (row) => (
        <span
          className="block max-w-96 truncate font-medium text-foreground"
          dir="ltr"
          lang="en"
        >
          {wordState(row, entries[row.id]).shownEn}
          {row.context ? (
            <span className="ms-2 rounded bg-muted px-1.5 py-0.5 text-[11px] font-normal text-muted-foreground">
              {row.context}
            </span>
          ) : null}
        </span>
      ),
      sortable: true,
      sortValue: (row) => row.english,
      exportValue: (row) => row.english,
    },
    {
      key: "arabic",
      header: tx("Arabic shown"),
      cell: (row) => {
        const state = wordState(row, entries[row.id]);
        return state.needsArabic ? (
          <span className="rounded bg-tint-warning px-1.5 py-0.5 text-[12px] text-foreground">
            {tx("Needs Arabic")}
          </span>
        ) : (
          <span className="block max-w-80 truncate" dir="rtl" lang="ar">
            {state.shownAr}
          </span>
        );
      },
      sortable: true,
      sortValue: (row) => wordState(row, entries[row.id]).shownAr,
      exportValue: (row) => wordState(row, entries[row.id]).shownAr,
    },
    {
      key: "written",
      header: tx("Source"),
      className: "w-28",
      cell: (row) => {
        const state = wordState(row, entries[row.id]);
        return mark(state.writtenEn || state.writtenAr);
      },
      sortable: true,
      sortValue: (row) => {
        const state = wordState(row, entries[row.id]);
        return state.writtenEn || state.writtenAr ? 1 : 0;
      },
    },
    {
      key: "id",
      header: tx("Key"),
      className: "hidden",
      cell: () => null,
      exportValue: (row) => row.id,
    },
    {
      key: "where-export",
      header: tx("Where"),
      className: "hidden",
      cell: () => null,
      exportValue: (row) =>
        surface === "admin"
          ? `${row.where} ${row.places.join(" ")}`.trim()
          : row.where,
    },
  ];

  const opened = openId
    ? (rows.find((row) => row.id === openId) ?? null)
    : null;

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard
          label={surface === "admin" ? tx("Panel words") : tx("App words")}
          value={counts.total.toLocaleString()}
          loading={surface === "app" && !app}
        />
        <StatCard
          label={tx("Changed here")}
          value={counts.written.toLocaleString()}
          loading={record.loading}
        />
        <StatCard
          label={tx("Needs Arabic")}
          value={counts.missing.toLocaleString()}
          loading={surface === "app" && !app}
          onClick={() => setShow("missing")}
        />
      </div>
      <p className="text-[13px] text-muted-foreground">
        {surface === "admin"
          ? tx(
              "Every fixed text of this panel. A change shows across the panel for everyone from the next screen they open. Leave a box empty to keep the built-in text.",
            )
          : tx(
              "Every fixed text of the customer app. Changes are saved for the app to read; the app does not read them yet, so customers keep seeing the built-in text until the app is updated to fetch them.",
            )}
        {surface === "app" && app
          ? " " +
            tx(
              "{count} more texts are written inside the app's screens and are not in this list yet.",
              { count: app.inline.toLocaleString() },
            )
          : null}
      </p>
      <div className="grid gap-3 sm:grid-cols-2 lg:max-w-2xl">
        <SelectField
          label={surface === "admin" ? tx("Area") : tx("Screen")}
          value={where}
          onChange={setWhere}
          options={places}
          placeholder={tx("Everywhere")}
          clearable
        />
        <SelectField
          label={tx("Show")}
          value={show}
          onChange={(value) => setShow((value || "all") as WordFilter)}
          options={WORD_FILTERS.map((item) => ({
            value: item.value,
            label: tx(item.label),
          }))}
        />
      </div>
      <DataTable
        rows={shown}
        columns={columns}
        loading={surface === "app" && !app}
        error={record.error || null}
        onRowClick={(row) => onOpen(row.id)}
        activeRowId={openId}
        pageSize={50}
        noun={tx("word")}
        nounPlural={tx("words")}
        exportName={surface === "admin" ? "panel-words" : "app-words"}
        emptyState={<EmptyState compact title={tx("No words match")} />}
      />
      {opened ? (
        <WordEditor
          key={`${tab}-${opened.id}`}
          surface={surface}
          row={opened}
          rows={rows}
          entry={entries[opened.id]}
          whereLabel={whereLabel(opened)}
          onClose={() => onOpen(null)}
        />
      ) : null}
    </div>
  );
}

function WordEditor({
  surface,
  row,
  rows,
  entry,
  whereLabel,
  onClose,
}: {
  surface: "admin" | "app";
  row: WordRow;
  rows: WordRow[];
  entry: WordEntry | undefined;
  whereLabel: string;
  onClose: () => void;
}) {
  const { user } = useAuth();
  const confirm = useConfirm();
  const [en, setEn] = useState(entry?.en ?? "");
  const [ar, setAr] = useState(entry?.ar ?? "");
  const twins = useMemo(
    () => (surface === "app" ? sameEnglish(rows, row) : []),
    [surface, rows, row],
  );
  const [together, setTogether] = useState(true);
  const [saving, setSaving] = useState(false);
  const changed =
    en.trim() !== (entry?.en ?? "").trim() ||
    ar.trim() !== (entry?.ar ?? "").trim();
  useUnsavedChanges(changed);
  const enProblem = placeholderProblem(row.english, en);
  const arProblem = placeholderProblem(row.english, ar);
  const list = placeholderList(row.english);

  async function write(typed: { en: string; ar: string }, reset = false) {
    // "Go back to built-in" clears only this word; the other places keep what was written there.
    const others = reset || !together ? [] : twins.map((twin) => twin.id);
    const keys = [row.id, ...others];
    const fields = {
      en: typed.en.trim() !== (entry?.en ?? "").trim(),
      ar: typed.ar.trim() !== (entry?.ar ?? "").trim(),
    };
    setSaving(true);
    try {
      await setDoc(
        doc(getFirebase().db, UI_WORDS_COLLECTION, surface),
        // The record is public: store the account id, never the email.
        wordWrite(row.id, others, typed, fields, user?.uid ?? "", serverTimestamp(), deleteField()),
        { merge: true },
      );
      toast.success(
        surface === "admin"
          ? tx(
              "Saved. It shows across the panel from the next screen you open.",
            )
          : keys.length > 1
            ? tx("Saved for {count} places in the app.", { count: keys.length })
            : tx("Saved for the app."),
      );
      onClose();
    } catch (err) {
      toast.error(
        tx("Not saved; nothing was changed. {error}", {
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    } finally {
      setSaving(false);
    }
  }

  async function close() {
    if (saving) return;
    if (
      changed &&
      !(await confirm({
        title: tx("Discard your changes?"),
        description: tx("The translations you typed have not been saved."),
        confirmLabel: tx("Discard"),
        destructive: true,
      }))
    )
      return;
    onClose();
  }

  async function reset() {
    if (
      !(await confirm({
        title: tx("Go back to the built-in text?"),
        description: tx(
          "The text written here is removed and the built-in English and Arabic are shown again.",
        ),
        confirmLabel: tx("Go back"),
      }))
    )
      return;
    await write({ en: "", ar: "" }, true);
  }

  return (
    <FormSheet
      open
      wide
      onOpenChange={(next) => !next && void close()}
      title={tx("Change a word")}
      description={
        surface === "app"
          ? tx("{where}, key {key}", { where: whereLabel, key: row.id })
          : whereLabel
      }
      onSubmit={() => write({ en, ar })}
      submitting={saving}
      submitDisabled={!changed || Boolean(enProblem || arProblem)}
      footerStart={
        entry ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => void reset()}
            disabled={saving}
          >
            {tx("Go back to built-in")}
          </Button>
        ) : null
      }
    >
      <div className="grid gap-1 rounded-md bg-muted p-2.5 text-[12px]">
        <p>
          <span className="text-muted-foreground">
            {tx("Built-in English:")}{" "}
          </span>
          <span
            className="whitespace-pre-wrap text-foreground"
            dir="ltr"
            lang="en"
          >
            {row.english}
          </span>
          {row.context ? (
            <span className="ms-2 text-muted-foreground">({row.context})</span>
          ) : null}
        </p>
        <p>
          <span className="text-muted-foreground">
            {tx("Built-in Arabic:")}{" "}
          </span>
          <span
            className="whitespace-pre-wrap text-foreground"
            dir="rtl"
            lang="ar"
          >
            {row.builtInAr || tx("None yet")}
          </span>
        </p>
        {row.places.length ? (
          <p>
            <span className="text-muted-foreground">{tx("Used in:")} </span>
            <span className="font-mono text-[11px] text-foreground" dir="ltr">
              {row.places.slice(0, 6).join(", ")}
              {row.places.length > 6 ? ` +${row.places.length - 6}` : ""}
            </span>
          </p>
        ) : null}
        {list ? (
          <p className="text-muted-foreground">
            {tx("Keep these parts exactly as they are:")}{" "}
            <span className="font-mono text-foreground" dir="ltr">
              {list}
            </span>
          </p>
        ) : null}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextareaField
          label={tx("English shown")}
          value={en}
          onChange={setEn}
          placeholder={row.english}
          dir="ltr"
          rows={3}
          disabled={saving}
          error={enProblem ? tx(enProblem, { list }) : undefined}
        />
        <TextareaField
          label={tx("Arabic shown")}
          value={ar}
          onChange={setAr}
          placeholder={row.builtInAr}
          dir="rtl"
          rows={3}
          disabled={saving}
          error={arProblem ? tx(arProblem, { list }) : undefined}
        />
      </div>
      {twins.length ? (
        <SwitchField
          label={tx(
            "Also change the {count} other places with the same English",
            { count: twins.length },
          )}
          hint={[...new Set(twins.map((twin) => twin.where))]
            .slice(0, 5)
            .join(", ")}
          checked={together}
          onChange={setTogether}
          disabled={saving}
        />
      ) : null}
    </FormSheet>
  );
}
