"use client";

import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { Eye, EyeOff, FlaskConical, KeyRound, Pencil, Plus, RefreshCw, Sparkles, Trash2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { useConfirm } from "@/components/shared/confirm-dialog";
import { DataTable, type Column } from "@/components/shared/data-table";
import { EmptyState } from "@/components/shared/empty-state";
import { Field, NumberField, SelectField, SwitchField, TextField, TextareaField } from "@/components/shared/fields";
import { FormModal } from "@/components/shared/form-modal";
import { PageHeader } from "@/components/shared/page-header";
import { PageLoading } from "@/components/shared/page-loading";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { tx } from "@/lib/i18n/tx";
import { useUnsavedChanges } from "@/lib/unsaved";
import { Section } from "./parts";
import {
  ATTEMPTS_MAX,
  ATTEMPTS_MIN,
  DAILY_CAP_MAX,
  POLL_EVERY_MS,
  POLL_FOR_MS,
  STYLES_BY_KIND,
  STYLE_LABEL,
  TIMEOUT_MAX,
  TIMEOUT_MIN,
  callErrorText,
  draftFromModel,
  durationText,
  errorText,
  isFinished,
  keyStateText,
  modelFromDraft,
  modelProblems,
  newModelDraft,
  settingsPatch,
  settingsProblems,
  testProblems,
  withProvider,
  type Config,
  type Model,
  type ModelDraft,
  type ModelErrors,
  type Provider,
  type Request,
  type SettingsDraft,
  type SettingsErrors,
  type TestErrors,
} from "./tryon-config";
import { clearProviderKey, deleteModel, getConfig, getRequest, saveModel, saveProvider, saveSettings, seedDefaults, testModel } from "./tryon-config-data";

type Apply = (config: Config) => void;

/** Try-on settings: the providers' keys, the models, and how try-on behaves in the app. */
export function TryOnSettingsPage() {
  const [config, setConfig] = useState<Config | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setConfig(await getConfig());
    } catch (err) {
      setError(callErrorText(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!config) {
    if (loading) return <PageLoading />;
    return (
      <EmptyState
        icon={TriangleAlert}
        title={tx("The try-on settings could not be loaded")}
        description={error}
        action={
          <Button variant="outline" onClick={() => void load()}>
            <RefreshCw /> {tx("Retry")}
          </Button>
        }
      />
    );
  }

  const canEdit = config.can_edit;
  return (
    <div className="space-y-4">
      <PageHeader
        actions={
          <Button variant="outline" disabled={loading} onClick={() => void load()}>
            <RefreshCw /> {tx("Refresh")}
          </Button>
        }
      />
      {error ? <p role="alert" className="rounded-[14px] bg-tint-danger px-4 py-3 text-[13px] text-destructive">{tx("The latest settings could not be loaded: {error}", { error })}</p> : null}
      {canEdit ? null : <p className="rounded-[14px] bg-tint-info px-4 py-3 text-[13px] text-foreground">{tx("Only a super admin can change these.")}</p>}
      {config.seeded ? null : <SetUp canEdit={canEdit} apply={setConfig} />}
      <Section title={tx("API keys")} description={tx("The accounts try-on pictures are made with. Each one needs its own key from the provider.")}>
        {config.providers.length ? (
          <div className="grid gap-3 md:grid-cols-2">
            {config.providers.map((provider) => (
              <ProviderCard key={provider.provider_id} provider={provider} canEdit={canEdit} apply={setConfig} />
            ))}
          </div>
        ) : (
          <p className="text-[13px] text-muted-foreground">{tx("No providers yet.")}</p>
        )}
      </Section>
      <ModelsSection config={config} apply={setConfig} />
      <SettingsSection key={JSON.stringify(config.settings)} config={config} apply={setConfig} />
    </div>
  );
}

/* ---------- first set-up ---------- */

function SetUp({ canEdit, apply }: { canEdit: boolean; apply: Apply }) {
  const [busy, setBusy] = useState(false);

  async function seed() {
    setBusy(true);
    try {
      apply(await seedDefaults());
      toast.success(tx("Gemini and ChatGPT are set up. Add their keys to start."));
    } catch (err) {
      toast.error(tx("Try-on was not set up: {error}", { error: callErrorText(err) }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <EmptyState
      icon={Sparkles}
      title={tx("Try-on is not set up yet")}
      description={canEdit ? tx("This adds Google Gemini and OpenAI ChatGPT without keys, their models and the usual settings. Nothing that already exists is changed.") : tx("Ask a super admin to set it up.")}
      action={
        canEdit ? (
          <Button disabled={busy} onClick={() => void seed()}>
            {busy ? <Spinner size="sm" className="text-current" /> : null}
            {tx("Set up Gemini and ChatGPT")}
          </Button>
        ) : undefined
      }
    />
  );
}

/* ---------- API keys ---------- */

function ProviderCard({ provider, canEdit, apply }: { provider: Provider; canEdit: boolean; apply: Apply }) {
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const [keyOpen, setKeyOpen] = useState(false);
  const name = provider.label || provider.provider_id;

  async function setEnabled(enabled: boolean) {
    setBusy(true);
    try {
      apply(await saveProvider({ provider_id: provider.provider_id, enabled }));
      toast.success(enabled ? tx("{name} is switched on.", { name }) : tx("{name} is switched off.", { name }));
    } catch (err) {
      toast.error(tx("{name} was not changed: {error}", { name, error: callErrorText(err) }));
    } finally {
      setBusy(false);
    }
  }

  async function removeKey() {
    const ok = await confirm({
      title: tx("Remove the key of {name}?", { name }),
      description: tx("Try-on stops working with {name} until a new key is saved. The key cannot be brought back.", { name }),
      confirmLabel: tx("Remove key"),
      destructive: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      apply(await clearProviderKey(provider.provider_id));
      toast.success(tx("The key of {name} was removed.", { name }));
    } catch (err) {
      toast.error(tx("The key of {name} was not removed: {error}", { name, error: callErrorText(err) }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-3 rounded-xl border border-border p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-foreground">{name}</p>
          <p className="mt-0.5 text-[12px] text-muted-foreground">{keyStateText(provider)}</p>
        </div>
        <StatusBadge value={provider.has_key ? "key" : "no key"} label={provider.has_key ? tx("Key saved") : tx("No key yet")} tone={provider.has_key ? "success" : "warning"} />
      </div>
      <SwitchField label={tx("Use {name}", { name })} checked={provider.enabled} disabled={!canEdit || busy} onChange={(next) => void setEnabled(next)} />
      {canEdit ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={busy} onClick={() => setKeyOpen(true)}>
            <KeyRound /> {provider.has_key ? tx("Replace key") : tx("Set key")}
          </Button>
          {provider.has_key ? (
            <Button variant="ghost" size="sm" className="text-destructive" disabled={busy} onClick={() => void removeKey()}>
              <Trash2 /> {tx("Remove key")}
            </Button>
          ) : null}
        </div>
      ) : null}
      {keyOpen ? <KeyModal provider={provider} name={name} apply={apply} onClose={() => setKeyOpen(false)} /> : null}
    </div>
  );
}

/**
 * The only place a key is typed. It lives in this dialog's own state, is sent
 * once, and is wiped the moment the back office has it; nothing else on the
 * page ever holds it, and it is never written to a toast, a log or an address.
 */
function KeyModal({ provider, name, apply, onClose }: { provider: Provider; name: string; apply: Apply; onClose: () => void }) {
  const id = useId();
  const [key, setKey] = useState("");
  const [shown, setShown] = useState(false);
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);

  function close() {
    setKey("");
    onClose();
  }

  async function save() {
    const value = key.trim();
    if (!value) {
      setProblem(tx("Paste the key first."));
      return;
    }
    setSaving(true);
    try {
      const config = await saveProvider({ provider_id: provider.provider_id }, value);
      setKey("");
      apply(config);
      toast.success(tx("The key of {name} was saved.", { name }));
      onClose();
    } catch (err) {
      toast.error(tx("The key of {name} was not saved: {error}", { name, error: callErrorText(err) }));
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormModal
      open
      size="sm"
      onOpenChange={(open) => !open && close()}
      title={provider.has_key ? tx("Replace the key of {name}", { name }) : tx("Set the key of {name}", { name })}
      onSubmit={save}
      submitting={saving}
      submitLabel={tx("Save key")}
    >
      <Field label={tx("API key")} htmlFor={id} required error={problem || undefined} hint={tx("The key is stored in the back office and is never shown again.")}>
        <div className="flex gap-2">
          <Input
            id={id}
            dir="ltr"
            lang="en"
            type={shown ? "text" : "password"}
            value={key}
            autoComplete="off"
            spellCheck={false}
            data-1p-ignore
            data-lpignore="true"
            aria-invalid={Boolean(problem) || undefined}
            aria-describedby={`${id}-note`}
            onChange={(event) => {
              setKey(event.target.value);
              setProblem("");
            }}
          />
          <Button type="button" variant="outline" size="icon" aria-label={shown ? tx("Hide the key") : tx("Show the key")} aria-pressed={shown} onClick={() => setShown((current) => !current)}>
            {shown ? <EyeOff /> : <Eye />}
          </Button>
        </div>
      </Field>
    </FormModal>
  );
}

/* ---------- models ---------- */

type ModelRow = Model & { id: string };

function ModelsSection({ config, apply }: { config: Config; apply: Apply }) {
  const confirm = useConfirm();
  const canEdit = config.can_edit;
  const [editing, setEditing] = useState<{ model: Model | null } | null>(null);
  const [testing, setTesting] = useState<Model | null>(null);
  const rows = useMemo<ModelRow[]>(() => config.models.map((model) => ({ ...model, id: model.model_id })), [config.models]);
  const providerName = (id: string) => config.providers.find((provider) => provider.provider_id === id)?.label || id;

  async function remove(model: Model) {
    const inUse = model.model_id === config.settings.default_model_id || model.model_id === config.settings.fallback_model_id;
    const ok = await confirm({
      title: tx("Delete the model “{name}”?", { name: model.label }),
      description: inUse ? tx("Try-on is using this model now. Choose another one under Settings afterwards. This cannot be undone.") : tx("This cannot be undone. Earlier requests keep their pictures."),
      confirmLabel: tx("Delete"),
      destructive: true,
    });
    if (!ok) return;
    try {
      apply(await deleteModel(model.model_id));
      toast.success(tx("Model “{name}” deleted.", { name: model.label }));
    } catch (err) {
      toast.error(tx("Model “{name}” was not deleted: {error}", { name: model.label, error: callErrorText(err) }));
    }
  }

  const columns: Column<ModelRow>[] = [
    { key: "label", header: tx("Name"), cell: (row) => <span className="font-medium text-foreground">{row.label}</span> },
    { key: "provider", header: tx("Provider"), cell: (row) => providerName(row.provider_id) },
    { key: "model", header: tx("Model name"), cell: (row) => <span dir="ltr" lang="en" className="font-mono text-[12px]">{row.model}</span> },
    { key: "api_style", header: tx("Called through"), cell: (row) => tx(STYLE_LABEL[row.api_style]) },
    { key: "credit_cost", header: tx("Credits"), className: "text-end tabular-nums", cell: (row) => row.credit_cost.toLocaleString("en-US") },
    {
      key: "role",
      header: tx("Used as"),
      cell: (row) => (
        <span className="inline-flex flex-wrap gap-1">
          {row.model_id === config.settings.default_model_id ? <StatusBadge value="main" label={tx("Main model")} tone="info" /> : null}
          {row.model_id === config.settings.fallback_model_id ? <StatusBadge value="alternative" label={tx("Alternative")} tone="neutral" /> : null}
          {row.is_default ? <StatusBadge value="default" label={tx("Default")} tone="success" /> : null}
          {row.model_id !== config.settings.default_model_id && row.model_id !== config.settings.fallback_model_id && !row.is_default ? "—" : null}
        </span>
      ),
    },
    { key: "enabled", header: tx("Status"), cell: (row) => <StatusBadge value={row.enabled ? "on" : "off"} label={row.enabled ? tx("On") : tx("Off")} tone={row.enabled ? "success" : "neutral"} /> },
    ...(canEdit
      ? [
          {
            key: "__actions",
            header: "",
            className: "text-end whitespace-nowrap",
            cell: (row: ModelRow) => (
              <span className="inline-flex gap-1">
                <Button variant="outline" size="sm" onClick={() => setTesting(row)}>
                  <FlaskConical /> {tx("Test")}
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label={tx("Edit {name}", { name: row.label })} onClick={() => setEditing({ model: row })}>
                  <Pencil />
                </Button>
                <Button variant="ghost" size="icon-sm" className="text-destructive" aria-label={tx("Delete {name}", { name: row.label })} onClick={() => void remove(row)}>
                  <Trash2 />
                </Button>
              </span>
            ),
          } satisfies Column<ModelRow>,
        ]
      : []),
  ];

  return (
    <Section
      title={tx("Models")}
      description={tx("The picture models try-on can use. A provider can rename a model at any time; change the model name here and no release is needed.")}
      actions={
        canEdit ? (
          <Button size="sm" disabled={!config.providers.length} onClick={() => setEditing({ model: null })}>
            <Plus /> {tx("Add model")}
          </Button>
        ) : undefined
      }
    >
      <DataTable rows={rows} columns={columns} hideSearch emptyMessage={tx("No models yet.")} noun={tx("model")} nounPlural={tx("models")} />
      {editing ? <ModelModal key={editing.model?.model_id ?? "new"} model={editing.model} config={config} apply={apply} onClose={() => setEditing(null)} /> : null}
      {testing ? <TestModal key={testing.model_id} model={testing} onClose={() => setTesting(null)} /> : null}
    </Section>
  );
}

function ModelModal({ model, config, apply, onClose }: { model: Model | null; config: Config; apply: Apply; onClose: () => void }) {
  const before = useMemo(() => {
    if (model) return draftFromModel(model);
    const next = Math.max(0, ...config.models.map((item) => item.sort_order)) + 1;
    return newModelDraft(config.providers[0] ?? { provider_id: "", kind: "gemini" }, next);
  }, [model, config]);
  const [form, setForm] = useState<ModelDraft>(before);
  const [errors, setErrors] = useState<ModelErrors>({});
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(form) !== JSON.stringify(before);
  useUnsavedChanges(dirty);

  const provider = config.providers.find((item) => item.provider_id === form.provider_id);
  const styles = provider ? STYLES_BY_KIND[provider.kind] : [form.api_style];

  const set = <K extends keyof ModelDraft>(key: K, value: ModelDraft[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  function changeProvider(id: string) {
    const next = config.providers.find((item) => item.provider_id === id);
    if (!next) return;
    setForm((current) => withProvider(current, next));
    setErrors({});
  }

  async function save() {
    const found = modelProblems(form, config.providers);
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    const name = form.label.trim();
    try {
      apply(await saveModel(modelFromDraft(form, config.models.map((item) => item.model_id))));
      toast.success(tx("Model “{name}” saved.", { name }));
      onClose();
    } catch (err) {
      toast.error(tx("The model was not saved: {error}. Nothing was changed.", { error: callErrorText(err) }));
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormModal
      open
      size="lg"
      onOpenChange={(open) => !open && onClose()}
      title={model ? tx("Edit model") : tx("Add model")}
      onSubmit={save}
      submitting={saving}
      submitLabel={model ? tx("Save model") : tx("Add model")}
      submitDisabled={Boolean(model) && !dirty}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label={tx("Provider")}
          required
          value={form.provider_id}
          onChange={changeProvider}
          options={config.providers.map((item) => ({ value: item.provider_id, label: item.label || item.provider_id }))}
          error={errors.provider_id}
        />
        <TextField label={tx("Name")} required value={form.label} onChange={(value) => set("label", value)} maxLength={60} dir="auto" hint={tx("How the model is called in this panel.")} error={errors.label} />
        <TextField label={tx("Model name")} required value={form.model} onChange={(value) => set("model", value)} dir="ltr" hint={tx("Exactly as the provider writes it.")} error={errors.model} />
        <SelectField
          label={tx("Called through")}
          required
          value={form.api_style}
          onChange={(value) => set("api_style", value as ModelDraft["api_style"])}
          options={styles.map((style) => ({ value: style, label: tx(STYLE_LABEL[style]) }))}
          error={errors.api_style}
        />
        <TextField label={tx("Picture sizes")} required value={form.resolutions} onChange={(value) => set("resolutions", value)} dir="ltr" hint={tx("Separated by commas.")} error={errors.resolutions} />
        <TextField label={tx("Usual size")} required value={form.default_resolution} onChange={(value) => set("default_resolution", value)} dir="ltr" error={errors.default_resolution} />
        <NumberField label={tx("Credits per try-on")} required integer min={0} value={form.credit_cost} onChange={(value) => set("credit_cost", value)} error={errors.credit_cost} />
        <NumberField
          label={tx("Time limit")}
          required
          integer
          min={TIMEOUT_MIN}
          max={TIMEOUT_MAX}
          suffix={tx("sec")}
          value={form.timeout_seconds}
          onChange={(value) => set("timeout_seconds", value)}
          hint={tx("Between {min} and {max} seconds.", { min: TIMEOUT_MIN, max: TIMEOUT_MAX })}
          error={errors.timeout_seconds}
        />
      </div>
      <TextareaField
        label={tx("Its own instruction")}
        value={form.prompt_override}
        onChange={(value) => set("prompt_override", value)}
        rows={3}
        dir="auto"
        hint={tx("Optional. Used instead of the instruction under Settings, for this model only.")}
        error={errors.prompt_override}
      />
      <TextareaField
        label={tx("Extra options")}
        value={form.extra}
        onChange={(value) => set("extra", value)}
        rows={3}
        dir="ltr"
        hint={tx("Optional, for a developer: a JSON object sent to the provider with every request.")}
        error={errors.extra}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <SwitchField label={tx("Model is on")} checked={form.enabled} onChange={(value) => set("enabled", value)} />
        <SwitchField label={tx("Default model")} checked={form.is_default} onChange={(value) => set("is_default", value)} />
        <NumberField label={tx("Order in the list")} integer value={form.sort_order} onChange={(value) => set("sort_order", value)} error={errors.sort_order} />
      </div>
    </FormModal>
  );
}

/* ---------- test run ---------- */

type TestRun = { id: string; started: number };

function TestModal({ model, onClose }: { model: Model; onClose: () => void }) {
  const [person, setPerson] = useState("");
  const [outfit, setOutfit] = useState("");
  const [errors, setErrors] = useState<TestErrors>({});
  const [starting, setStarting] = useState(false);
  const [run, setRun] = useState<TestRun | null>(null);
  const [request, setRequest] = useState<Request | null>(null);
  const [state, setState] = useState<"idle" | "waiting" | "done" | "gave-up">("idle");
  const [problem, setProblem] = useState("");

  useEffect(() => {
    if (!run) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      try {
        const latest = await getRequest(run.id);
        if (stopped) return;
        setRequest(latest);
        setProblem("");
        if (isFinished(latest.status)) {
          setState("done");
          return;
        }
      } catch (err) {
        if (stopped) return;
        setProblem(callErrorText(err));
      }
      if (Date.now() - run.started >= POLL_FOR_MS) {
        setState("gave-up");
        return;
      }
      timer = setTimeout(() => void check(), POLL_EVERY_MS);
    };
    timer = setTimeout(() => void check(), POLL_EVERY_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [run]);

  async function start() {
    const found = testProblems(person, outfit);
    setErrors(found);
    if (Object.keys(found).length) return;
    setStarting(true);
    setRequest(null);
    setProblem("");
    try {
      const id = await testModel({ model_id: model.model_id, person_image: person, outfit_image: outfit });
      if (!id) throw new Error(tx("The back office did not start the test."));
      setState("waiting");
      setRun({ id, started: Date.now() });
    } catch (err) {
      setState("idle");
      toast.error(tx("The test did not start: {error}", { error: callErrorText(err) }));
    } finally {
      setStarting(false);
    }
  }

  const waiting = state === "waiting";
  const failed = state === "done" && request?.status !== "completed";
  return (
    <FormModal
      open
      onOpenChange={(open) => !open && onClose()}
      title={tx("Test “{name}”", { name: model.label })}
      description={tx("Makes one real picture with this model. It costs no credits, and the provider bills it like any other picture.")}
      onSubmit={start}
      submitting={starting}
      submitDisabled={waiting}
      submitLabel={state === "idle" ? tx("Run test") : tx("Run again")}
      cancelLabel={tx("Close")}
    >
      <TextField label={tx("Person photo link")} required type="url" dir="ltr" placeholder="https://" value={person} disabled={waiting} onChange={(value) => { setPerson(value); setErrors((current) => ({ ...current, person_image: undefined })); }} error={errors.person_image} />
      <TextField label={tx("Garment photo link")} required type="url" dir="ltr" placeholder="https://" value={outfit} disabled={waiting} onChange={(value) => { setOutfit(value); setErrors((current) => ({ ...current, outfit_image: undefined })); }} error={errors.outfit_image} />
      <div aria-live="polite" className="grid gap-2">
        {waiting ? (
          <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
            <Spinner size="sm" /> {tx("Making the picture. This can take a minute or two; the page checks every few seconds.")}
          </p>
        ) : null}
        {waiting && problem ? <p className="text-[12px] text-subtle">{tx("The last check did not get through: {error}", { error: problem })}</p> : null}
        {state === "gave-up" ? (
          <p role="alert" className="rounded-lg bg-tint-warning px-3 py-2 text-[13px] text-foreground">
            {tx("No result after three minutes. The request is still listed under Try-on requests, where it will show how it ended.")}
          </p>
        ) : null}
        {failed && request ? (
          <div role="alert" className="rounded-lg bg-tint-danger px-3 py-2 text-[13px] text-destructive">
            <p className="font-medium">{errorText(request.error_code) || tx("The test failed.")}</p>
            {request.error_detail || request.error ? <p dir="auto" className="mt-1 text-[12px] break-words opacity-80">{request.error_detail || request.error}</p> : null}
          </div>
        ) : null}
        {state === "done" && request?.status === "completed" ? (
          <div className="grid gap-2">
            <p className="text-[13px] text-success">
              {request.duration_ms != null ? tx("Picture made in {time}.", { time: durationText(request.duration_ms) }) : tx("Picture made.")}
            </p>
            {request.result ? (
              <a href={request.result} target="_blank" rel="noreferrer" aria-label={tx("Open the picture in a new tab")}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={request.result} alt={tx("Try-on result")} className="max-h-80 w-full rounded-lg border border-border bg-muted object-contain" />
              </a>
            ) : (
              <p className="text-[13px] text-muted-foreground">{tx("The request finished without a picture link.")}</p>
            )}
          </div>
        ) : null}
      </div>
    </FormModal>
  );
}

/* ---------- settings ---------- */

function SettingsSection({ config, apply }: { config: Config; apply: Apply }) {
  const canEdit = config.can_edit;
  const [form, setForm] = useState<SettingsDraft>(config.settings);
  const [errors, setErrors] = useState<SettingsErrors>({});
  const [saving, setSaving] = useState(false);
  const patch = useMemo(() => settingsPatch(config.settings, form), [config.settings, form]);
  const dirty = Object.keys(patch).length > 0 || form.max_attempts == null || form.wishlist_daily_cap == null;
  useUnsavedChanges(dirty);

  const set = <K extends keyof SettingsDraft>(key: K, value: SettingsDraft[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const modelOptions = config.models.map((model) => ({ value: model.model_id, label: model.enabled ? model.label : tx("{name} (off)", { name: model.label }) }));

  async function save() {
    const found = settingsProblems(form, config.models);
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      apply(await saveSettings(patch));
      toast.success(tx("Try-on settings saved."));
    } catch (err) {
      toast.error(tx("The settings were not saved: {error}. Nothing was changed.", { error: callErrorText(err) }));
    } finally {
      setSaving(false);
    }
  }

  const shown = config.public;
  return (
    <Section
      title={tx("Settings")}
      description={tx("How try-on behaves for customers.")}
      actions={
        canEdit ? (
          <>
            {dirty ? (
              <Button variant="outline" size="sm" disabled={saving} onClick={() => { setForm(config.settings); setErrors({}); }}>
                {tx("Discard changes")}
              </Button>
            ) : null}
            <Button size="sm" disabled={!dirty || saving} onClick={() => void save()}>
              {saving ? <Spinner size="sm" className="text-current" /> : null}
              {tx("Save settings")}
            </Button>
          </>
        ) : undefined
      }
    >
      <div className="grid gap-4">
        <SwitchField label={tx("Try-on is on")} hint={tx("Switched off, customers cannot start a try-on and no previews are made.")} checked={form.enabled} disabled={!canEdit} onChange={(value) => set("enabled", value)} />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label={tx("Main model")} value={form.default_model_id} onChange={(value) => set("default_model_id", value)} options={modelOptions} disabled={!canEdit} error={errors.default_model_id} />
          <SelectField
            label={tx("Alternative model")}
            clearable
            placeholder={tx("None")}
            value={form.fallback_model_id}
            onChange={(value) => set("fallback_model_id", value)}
            options={modelOptions}
            disabled={!canEdit}
            hint={tx("Used when the main model fails.")}
            error={errors.fallback_model_id}
          />
        </div>
        <TextareaField label={tx("Instruction for a try-on")} required rows={5} dir="auto" value={form.prompt} onChange={(value) => set("prompt", value)} disabled={!canEdit} hint={tx("What the model is told to do with the two photos.")} error={errors.prompt} />
        <TextareaField label={tx("Instruction for saved-product previews")} rows={5} dir="auto" value={form.wishlist_prompt} onChange={(value) => set("wishlist_prompt", value)} disabled={!canEdit} error={errors.wishlist_prompt} />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label={tx("Picture size")} dir="ltr" value={form.resolution} onChange={(value) => set("resolution", value)} disabled={!canEdit} hint={tx("For example 1K. Leave empty to use each model's usual size.")} error={errors.resolution} />
          <NumberField
            label={tx("Attempts per request")}
            required
            integer
            min={ATTEMPTS_MIN}
            max={ATTEMPTS_MAX}
            value={form.max_attempts}
            onChange={(value) => set("max_attempts", value)}
            disabled={!canEdit}
            hint={tx("Between {min} and {max}.", { min: ATTEMPTS_MIN, max: ATTEMPTS_MAX })}
            error={errors.max_attempts}
          />
        </div>
        <SwitchField
          label={tx("Create previews when a customer saves a product")}
          hint={tx("Free for the customer, and only for customers who switched previews on in the app.")}
          checked={form.wishlist_preview_enabled}
          disabled={!canEdit}
          onChange={(value) => set("wishlist_preview_enabled", value)}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <NumberField
            label={tx("Previews per customer per day")}
            required
            integer
            min={0}
            max={DAILY_CAP_MAX}
            value={form.wishlist_daily_cap}
            onChange={(value) => set("wishlist_daily_cap", value)}
            disabled={!canEdit}
            hint={tx("Between 0 and {max}.", { max: DAILY_CAP_MAX })}
            error={errors.wishlist_daily_cap}
          />
        </div>
        <p className="rounded-lg bg-muted px-3 py-2 text-[12px] text-muted-foreground">
          {tx("What the app sees now: {state}, {credits} per try-on, {previews}.", {
            state: shown.enabled ? tx("try-on on") : tx("try-on off"),
            credits: tx("{n} credits", { n: shown.credit_cost_hint }),
            previews: shown.wishlist_preview_enabled ? tx("saved-product previews on") : tx("saved-product previews off"),
          })}
        </p>
      </div>
    </Section>
  );
}
