import { tx, txKey } from "@/lib/i18n/tx";
import type { StatusTone } from "@/lib/status";

/*
 * Rules of the "Try-on settings" and "Try-on requests" pages: the shapes the
 * back office (`tryonAdmin`) answers with, what a form may send, and the plain
 * wording for statuses and failures. No Firebase and no React here; the calls
 * themselves are in `tryon-config-data.ts`.
 */

export type ProviderKind = "gemini" | "openai";
export type ApiStyle = "interactions" | "generate_content" | "images_edit";

export type Provider = {
  provider_id: string;
  label: string;
  kind: ProviderKind;
  base_url: string;
  enabled: boolean;
  notes: string;
  has_key: boolean;
  /** The last four characters only, e.g. "…4f2a"; "" when no key is stored. The key itself never reaches the panel. */
  key_hint: string;
};

export type Model = {
  model_id: string;
  label: string;
  provider_id: string;
  model: string;
  api_style: ApiStyle;
  resolutions: string[];
  default_resolution: string;
  credit_cost: number;
  timeout_seconds: number;
  prompt_override: string;
  extra: Record<string, unknown>;
  enabled: boolean;
  is_default: boolean;
  sort_order: number;
};

export type Settings = {
  enabled: boolean;
  default_model_id: string;
  fallback_model_id: string;
  prompt: string;
  wishlist_prompt: string;
  resolution: string;
  credit_cost_fallback: number;
  max_attempts: number;
  wishlist_preview_enabled: boolean;
  wishlist_daily_cap: number;
};

export type PublicSettings = { enabled: boolean; credit_cost_hint: number; wishlist_preview_enabled: boolean };

export type Config = {
  providers: Provider[];
  models: Model[];
  settings: Settings;
  public: PublicSettings;
  can_edit: boolean;
  seeded: boolean;
};

export type RequestStatus = "pending" | "processing" | "completed" | "failed" | "archived";
export type RequestKind = "manual" | "wishlist" | "test";

export type Request = {
  id: string;
  /** Milliseconds. */
  created_at: number;
  user_id: string;
  status: string;
  kind: string;
  product_id: string;
  model_id: string;
  model: string;
  provider_id: string;
  attempt: number;
  credits_charged: number;
  credits_refunded: number;
  error: string;
  /** What the provider itself said about a failure. Only `get_request` returns it; "" otherwise. */
  error_detail: string;
  error_code: string;
  duration_ms: number | null;
  /** Download URL of the finished picture, "" until there is one. */
  result: string;
  person_image: string;
  outfit_image: string;
  is_test: boolean;
};

export type RequestPage = { requests: Request[]; next_before: number | null };

/* ---------- reading what the back office answers ---------- */

type Dict = Record<string, unknown>;
const dict = (value: unknown): Dict => (value && typeof value === "object" && !Array.isArray(value) ? (value as Dict) : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const str = (value: unknown) => (typeof value === "string" ? value : "");
const num = (value: unknown, fallback = 0) => (typeof value === "number" && Number.isFinite(value) ? value : fallback);
const bool = (value: unknown) => value === true;

const API_STYLES: ApiStyle[] = ["interactions", "generate_content", "images_edit"];

function readProvider(value: unknown): Provider {
  const raw = dict(value);
  return {
    provider_id: str(raw.provider_id),
    label: str(raw.label),
    kind: raw.kind === "openai" ? "openai" : "gemini",
    base_url: str(raw.base_url),
    enabled: bool(raw.enabled),
    notes: str(raw.notes),
    has_key: bool(raw.has_key),
    key_hint: str(raw.key_hint),
  };
}

function readModel(value: unknown): Model {
  const raw = dict(value);
  return {
    model_id: str(raw.model_id),
    label: str(raw.label),
    provider_id: str(raw.provider_id),
    model: str(raw.model),
    api_style: API_STYLES.includes(raw.api_style as ApiStyle) ? (raw.api_style as ApiStyle) : "interactions",
    resolutions: list(raw.resolutions).map(str).filter(Boolean),
    default_resolution: str(raw.default_resolution),
    credit_cost: num(raw.credit_cost),
    timeout_seconds: num(raw.timeout_seconds),
    prompt_override: str(raw.prompt_override),
    extra: dict(raw.extra),
    enabled: bool(raw.enabled),
    is_default: bool(raw.is_default),
    sort_order: num(raw.sort_order),
  };
}

function readSettings(value: unknown): Settings {
  const raw = dict(value);
  return {
    enabled: bool(raw.enabled),
    default_model_id: str(raw.default_model_id),
    fallback_model_id: str(raw.fallback_model_id),
    prompt: str(raw.prompt),
    wishlist_prompt: str(raw.wishlist_prompt),
    resolution: str(raw.resolution),
    credit_cost_fallback: num(raw.credit_cost_fallback, 1),
    max_attempts: num(raw.max_attempts, 2),
    wishlist_preview_enabled: bool(raw.wishlist_preview_enabled),
    wishlist_daily_cap: num(raw.wishlist_daily_cap, 5),
  };
}

/** The back office's answer as a `Config`, with every missing part filled in so a screen never reads `undefined`. */
export function readConfig(value: unknown): Config {
  const raw = dict(value);
  const shown = dict(raw.public);
  return {
    providers: list(raw.providers).map(readProvider).filter((provider) => provider.provider_id),
    models: list(raw.models)
      .map(readModel)
      .filter((model) => model.model_id)
      .sort((a, b) => a.sort_order - b.sort_order || a.label.localeCompare(b.label)),
    settings: readSettings(raw.settings),
    public: { enabled: bool(shown.enabled), credit_cost_hint: num(shown.credit_cost_hint), wishlist_preview_enabled: bool(shown.wishlist_preview_enabled) },
    can_edit: bool(raw.can_edit),
    seeded: bool(raw.seeded),
  };
}

export function readRequest(value: unknown): Request {
  const raw = dict(value);
  return {
    id: str(raw.id),
    created_at: num(raw.created_at),
    user_id: str(raw.user_id),
    status: str(raw.status),
    kind: str(raw.kind),
    product_id: str(raw.product_id),
    model_id: str(raw.model_id),
    model: str(raw.model),
    provider_id: str(raw.provider_id),
    attempt: num(raw.attempt),
    credits_charged: num(raw.credits_charged),
    // The back office answers yes or no: a refund always gives back everything that was taken.
    credits_refunded: raw.credits_refunded === true ? num(raw.credits_charged) : num(raw.credits_refunded),
    error: str(raw.error),
    error_detail: str(raw.error_detail),
    error_code: str(raw.error_code),
    duration_ms: typeof raw.duration_ms === "number" && Number.isFinite(raw.duration_ms) ? raw.duration_ms : null,
    result: str(raw.result),
    person_image: str(raw.person_image),
    outfit_image: str(raw.outfit_image),
    is_test: bool(raw.is_test),
  };
}

export function readRequestPage(value: unknown): RequestPage {
  const raw = dict(value);
  return {
    requests: list(raw.requests).map(readRequest).filter((request) => request.id),
    next_before: typeof raw.next_before === "number" && Number.isFinite(raw.next_before) ? raw.next_before : null,
  };
}

/* ---------- wording ---------- */

/** Why a request failed, in plain words. `""` when there is no failure code. */
export function errorText(code: string | null | undefined): string {
  switch (code) {
    case "invalid_key":
      return tx("The provider rejected the API key.");
    case "rate_limited":
      return tx("The provider is receiving too many requests right now.");
    case "blocked":
      return tx("The provider refused these photos under its safety rules.");
    case "provider_error":
      return tx("The provider had a problem on its side.");
    case "timeout":
      return tx("The provider took too long to answer.");
    case "no_image":
      return tx("The provider answered without a picture.");
    case "bad_input":
      return tx("One of the photos could not be used.");
    case "no_model":
      return tx("No model is set up for try-on.");
    case "":
    case null:
    case undefined:
      return "";
    default:
      return tx("Something went wrong ({code}).", { code });
  }
}

export const REQUEST_STATUSES: RequestStatus[] = ["pending", "processing", "completed", "failed", "archived"];
export const REQUEST_KINDS: RequestKind[] = ["manual", "wishlist", "test"];

const STATUS_LABEL: Record<string, string> = {
  pending: txKey("Waiting"),
  processing: txKey("In progress"),
  completed: txKey("Completed"),
  failed: txKey("Failed"),
  archived: txKey("Deleted by customer"),
};

const KIND_LABEL: Record<string, string> = {
  manual: txKey("Manual"),
  wishlist: txKey("Wishlist preview"),
  test: txKey("Test"),
};

/** English label of a request status; translate with `tx()` when showing it. */
export const statusKey = (status: string) => STATUS_LABEL[status] ?? status;
/** English label of a request kind; translate with `tx()` when showing it. */
export const kindKey = (kind: string) => KIND_LABEL[kind] ?? kind;

export function statusTone(status: string | null | undefined): StatusTone {
  switch (status) {
    case "pending":
      return "warning";
    case "processing":
      return "progress";
    case "completed":
      return "success";
    case "failed":
      return "danger";
    default:
      return "neutral";
  }
}

/** True once a request will not change by itself any more. */
export const isFinished = (status: string) => status === "completed" || status === "failed" || status === "archived";

/** "850 ms", "12.3 s" or "2 min 5 s". `""` when the request has not finished. */
export function durationText(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return "";
  if (ms < 1000) return tx("{n} ms", { n: Math.round(ms) });
  const seconds = ms / 1000;
  if (seconds < 60) return tx("{n} s", { n: seconds.toFixed(1) });
  return tx("{m} min {s} s", { m: Math.floor(seconds / 60), s: Math.round(seconds % 60) });
}

/** What the request cost the customer, and what was given back. */
export function creditsText(request: Pick<Request, "credits_charged" | "credits_refunded">): string {
  if (request.credits_charged <= 0) return tx("Free");
  if (request.credits_refunded > 0) return tx("{charged} taken, {refunded} given back", { charged: request.credits_charged, refunded: request.credits_refunded });
  return tx("{charged} taken", { charged: request.credits_charged });
}

/** "Key saved · ends in 4f2a" or "No key yet". */
export function keyStateText(provider: Pick<Provider, "has_key" | "key_hint">): string {
  if (!provider.has_key) return tx("No key yet");
  const tail = provider.key_hint.replace(/^[….\s]+/, "");
  return tail ? tx("Key saved · ends in {tail}", { tail }) : tx("Key saved");
}

/* ---------- errors of the calls ---------- */

/** The Firebase code of a thrown call error without its "functions/" prefix, e.g. "not-found". */
export function callCode(error: unknown): string {
  return str(dict(error).code).replace(/^functions\//, "");
}

/** True when the back office function is simply not there yet (or fails before it can answer). */
export function isNotReleased(error: unknown): boolean {
  const code = callCode(error);
  return code === "not-found" || code === "internal" || code === "unimplemented";
}

const REFUSAL: Record<string, string> = {
  disabled: txKey("Try-on is switched off."),
  no_model: txKey("No model is set up for try-on."),
  no_credits: txKey("The customer does not have enough credits."),
  in_flight: txKey("This customer already has a request in progress."),
  bad_input: txKey("One of the photos could not be used."),
};

/** One sentence for a failed call: never the raw Firebase text for the cases staff meet in practice. */
export function callErrorText(error: unknown): string {
  if (isNotReleased(error)) return tx("The try-on back office is not released yet.");
  const code = callCode(error);
  const refusal = REFUSAL[str(dict(dict(error).details).code)];
  if (refusal) return tx(refusal);
  if (code === "permission-denied") return tx("Your account is not allowed to do this.");
  if (code === "unauthenticated") return tx("You are signed out. Sign in again.");
  if (code === "unavailable" || code === "deadline-exceeded") return tx("The back office did not answer. Check the connection and try again.");
  const message = error instanceof Error ? error.message : str(dict(error).message);
  return message || tx("unknown error");
}

/* ---------- model form ---------- */

export const STYLES_BY_KIND: Record<ProviderKind, ApiStyle[]> = {
  gemini: ["interactions", "generate_content"],
  openai: ["images_edit"],
};

export const STYLE_LABEL: Record<ApiStyle, string> = {
  interactions: txKey("Interactions (Gemini)"),
  generate_content: txKey("Generate content (Gemini)"),
  images_edit: txKey("Image edit (OpenAI)"),
};

const KIND_DEFAULTS: Record<ProviderKind, { api_style: ApiStyle; resolutions: string[]; default_resolution: string }> = {
  gemini: { api_style: "interactions", resolutions: ["1K", "2K", "4K"], default_resolution: "1K" },
  openai: { api_style: "images_edit", resolutions: ["1024x1024", "1024x1536", "1536x1024"], default_resolution: "1024x1536" },
};

/** The model form. Lists and the extra options are edited as text; numbers are `null` while the box is empty. */
export type ModelDraft = {
  /** `""` for a model that has not been saved yet. */
  model_id: string;
  label: string;
  provider_id: string;
  model: string;
  api_style: ApiStyle;
  /** Comma list, e.g. "1K, 2K, 4K". */
  resolutions: string;
  default_resolution: string;
  credit_cost: number | null;
  timeout_seconds: number | null;
  prompt_override: string;
  /** A JSON object as text; empty means none. */
  extra: string;
  enabled: boolean;
  is_default: boolean;
  sort_order: number | null;
};

export const TIMEOUT_MIN = 10;
export const TIMEOUT_MAX = 240;
export const ATTEMPTS_MIN = 1;
export const ATTEMPTS_MAX = 3;
export const DAILY_CAP_MAX = 50;

/** An empty form for a new model of this provider, with the style and sizes that provider's models use. */
export function newModelDraft(provider: Pick<Provider, "provider_id" | "kind">, sortOrder = 0): ModelDraft {
  const defaults = KIND_DEFAULTS[provider.kind] ?? KIND_DEFAULTS.gemini;
  return {
    model_id: "",
    label: "",
    provider_id: provider.provider_id,
    model: "",
    api_style: defaults.api_style,
    resolutions: defaults.resolutions.join(", "),
    default_resolution: defaults.default_resolution,
    credit_cost: 1,
    timeout_seconds: 120,
    prompt_override: "",
    extra: "",
    enabled: true,
    is_default: false,
    sort_order: sortOrder,
  };
}

/** The form after its provider was changed: style and sizes follow the new provider when its kind differs. */
export function withProvider(draft: ModelDraft, provider: Pick<Provider, "provider_id" | "kind">): ModelDraft {
  const next = { ...draft, provider_id: provider.provider_id };
  if (STYLES_BY_KIND[provider.kind]?.includes(draft.api_style)) return next;
  const defaults = KIND_DEFAULTS[provider.kind] ?? KIND_DEFAULTS.gemini;
  return { ...next, api_style: defaults.api_style, resolutions: defaults.resolutions.join(", "), default_resolution: defaults.default_resolution };
}

export function draftFromModel(model: Model): ModelDraft {
  return {
    model_id: model.model_id,
    label: model.label,
    provider_id: model.provider_id,
    model: model.model,
    api_style: model.api_style,
    resolutions: model.resolutions.join(", "),
    default_resolution: model.default_resolution,
    credit_cost: model.credit_cost,
    timeout_seconds: model.timeout_seconds,
    prompt_override: model.prompt_override,
    extra: Object.keys(model.extra).length ? JSON.stringify(model.extra, null, 2) : "",
    enabled: model.enabled,
    is_default: model.is_default,
    sort_order: model.sort_order,
  };
}

/** "1K, 2K ,, 4K" → ["1K", "2K", "4K"], without repeats. */
export function parseResolutions(text: string): string[] {
  return [...new Set(text.split(/[,\n]/).map((item) => item.trim()).filter(Boolean))];
}

/** The extra options typed as text: an object, or `null` when the text is not a JSON object. Empty text is `{}`. */
export function parseExtra(text: string): Record<string, unknown> | null {
  if (!text.trim()) return {};
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const isWhole = (value: number | null): value is number => value != null && Number.isInteger(value);

export type ModelErrors = Partial<Record<keyof ModelDraft, string>>;

/** Every problem of the model form, by field. `providers` are the providers the model may belong to. */
export function modelProblems(draft: ModelDraft, providers: Pick<Provider, "provider_id" | "kind">[] = []): ModelErrors {
  const errors: ModelErrors = {};
  const provider = providers.find((item) => item.provider_id === draft.provider_id);
  if (!draft.provider_id) errors.provider_id = tx("Choose the provider.");
  if (!draft.label.trim()) errors.label = tx("Enter a name for the model.");
  if (!draft.model.trim()) errors.model = tx("Enter the model name exactly as the provider writes it.");
  if (!API_STYLES.includes(draft.api_style)) errors.api_style = tx("Choose how the model is called.");
  else if (provider && !STYLES_BY_KIND[provider.kind].includes(draft.api_style)) errors.api_style = tx("This provider's models cannot be called this way.");
  const sizes = parseResolutions(draft.resolutions);
  if (!sizes.length) errors.resolutions = tx("Enter at least one picture size.");
  if (!draft.default_resolution.trim()) errors.default_resolution = tx("Enter the size used when none is asked for.");
  else if (sizes.length && !sizes.includes(draft.default_resolution.trim())) errors.default_resolution = tx("The usual size must be one of the sizes in the list.");
  if (!isWhole(draft.credit_cost) || draft.credit_cost < 0) errors.credit_cost = tx("Enter the credits as a whole number, 0 or more.");
  if (!isWhole(draft.timeout_seconds) || draft.timeout_seconds < TIMEOUT_MIN || draft.timeout_seconds > TIMEOUT_MAX)
    errors.timeout_seconds = tx("Enter a time limit between {min} and {max} seconds.", { min: TIMEOUT_MIN, max: TIMEOUT_MAX });
  if (parseExtra(draft.extra) === null) errors.extra = tx("The extra options must be a JSON object, for example {example}.", { example: '{"quality": "high"}' });
  if (draft.sort_order != null && !Number.isInteger(draft.sort_order)) errors.sort_order = tx("Enter the order as a whole number.");
  return errors;
}

/** The first problem of the model form, or `null` when it can be saved. */
export function modelProblem(draft: ModelDraft, providers: Pick<Provider, "provider_id" | "kind">[] = []): string | null {
  return Object.values(modelProblems(draft, providers))[0] ?? null;
}

/** An id for a new model, made from its model name: "gemini-3.1 Pro" → "gemini-3-1-pro", with "-2", "-3" … when taken. */
export function newModelId(model: string, taken: string[]): string {
  const base = model.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "model";
  if (!taken.includes(base)) return base;
  let n = 2;
  while (taken.includes(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

/** The model as the back office stores it. Call only for a form `modelProblem` accepts. */
export function modelFromDraft(draft: ModelDraft, takenIds: string[] = []): Model {
  return {
    model_id: draft.model_id || newModelId(draft.model, takenIds),
    label: draft.label.trim(),
    provider_id: draft.provider_id,
    model: draft.model.trim(),
    api_style: draft.api_style,
    resolutions: parseResolutions(draft.resolutions),
    default_resolution: draft.default_resolution.trim(),
    credit_cost: draft.credit_cost ?? 0,
    timeout_seconds: draft.timeout_seconds ?? 0,
    prompt_override: draft.prompt_override.trim(),
    extra: parseExtra(draft.extra) ?? {},
    enabled: draft.enabled,
    is_default: draft.is_default,
    sort_order: draft.sort_order ?? 0,
  };
}

/* ---------- settings form ---------- */

/** The settings form: the same fields, with the numbers `null` while their box is empty. */
export type SettingsDraft = Omit<Settings, "max_attempts" | "wishlist_daily_cap"> & { max_attempts: number | null; wishlist_daily_cap: number | null };

export type SettingsErrors = Partial<Record<keyof Settings, string>>;

/** Every problem of the settings form, by field. With `models`, the chosen models must exist. */
export function settingsProblems(settings: SettingsDraft, models?: Pick<Model, "model_id">[]): SettingsErrors {
  const errors: SettingsErrors = {};
  const known = (id: string) => !models || models.some((model) => model.model_id === id);
  if (settings.enabled && !settings.default_model_id) errors.default_model_id = tx("Choose the main model before switching try-on on.");
  else if (settings.default_model_id && !known(settings.default_model_id)) errors.default_model_id = tx("This model no longer exists. Choose another one.");
  if (settings.fallback_model_id && settings.fallback_model_id === settings.default_model_id) errors.fallback_model_id = tx("The alternative must be a different model from the main one.");
  else if (settings.fallback_model_id && !known(settings.fallback_model_id)) errors.fallback_model_id = tx("This model no longer exists. Choose another one.");
  if (!settings.prompt.trim()) errors.prompt = tx("Write the instruction the model receives.");
  if (settings.wishlist_preview_enabled && !settings.wishlist_prompt.trim()) errors.wishlist_prompt = tx("Write the instruction used for saved-product previews.");
  if (!isWhole(settings.max_attempts) || settings.max_attempts < ATTEMPTS_MIN || settings.max_attempts > ATTEMPTS_MAX)
    errors.max_attempts = tx("Enter between {min} and {max} attempts.", { min: ATTEMPTS_MIN, max: ATTEMPTS_MAX });
  if (!isWhole(settings.wishlist_daily_cap) || settings.wishlist_daily_cap < 0 || settings.wishlist_daily_cap > DAILY_CAP_MAX)
    errors.wishlist_daily_cap = tx("Enter between 0 and {max} previews a day.", { max: DAILY_CAP_MAX });
  if (!Number.isInteger(settings.credit_cost_fallback) || settings.credit_cost_fallback < 0) errors.credit_cost_fallback = tx("Enter the credits as a whole number, 0 or more.");
  return errors;
}

/** The first problem of the settings form, or `null` when it can be saved. */
export function settingsProblem(settings: SettingsDraft, models?: Pick<Model, "model_id">[]): string | null {
  return Object.values(settingsProblems(settings, models))[0] ?? null;
}

/** Only the settings that differ from what is stored, with texts trimmed: what `save_settings` is sent. */
export function settingsPatch(before: Settings, after: SettingsDraft): Partial<Settings> {
  const tidy: Settings = {
    ...after,
    prompt: after.prompt.trim(),
    wishlist_prompt: after.wishlist_prompt.trim(),
    resolution: after.resolution.trim(),
    max_attempts: after.max_attempts ?? before.max_attempts,
    wishlist_daily_cap: after.wishlist_daily_cap ?? before.wishlist_daily_cap,
  };
  const patch: Dict = {};
  for (const key of Object.keys(tidy) as (keyof Settings)[]) {
    if (tidy[key] !== before[key]) patch[key] = tidy[key];
  }
  return patch as Partial<Settings>;
}

/* ---------- test run ---------- */

export const POLL_EVERY_MS = 3000;
export const POLL_FOR_MS = 3 * 60 * 1000;

const isHttps = (value: string) => {
  try {
    return new URL(value.trim()).protocol === "https:";
  } catch {
    return false;
  }
};

export type TestErrors = { person_image?: string; outfit_image?: string };

/** Both test photos must be https links, which is all the back office accepts. */
export function testProblems(personImage: string, outfitImage: string): TestErrors {
  const errors: TestErrors = {};
  if (!isHttps(personImage)) errors.person_image = tx("Paste a link that starts with https://.");
  if (!isHttps(outfitImage)) errors.outfit_image = tx("Paste a link that starts with https://.");
  return errors;
}

/* ---------- the calls ---------- */

/** Sends one `{ action, ... }` message to `tryonAdmin` and resolves with its answer. */
export type TryonCaller = (data: Record<string, unknown>) => Promise<unknown>;

export type ProviderChange = { provider_id: string; label?: string; base_url?: string; enabled?: boolean; notes?: string };
export type RequestFilter = { status?: string; kind?: string; limit?: number; before?: number | null };

/** One function per `tryonAdmin` action, on top of whatever sends the message. */
export function tryonApi(call: TryonCaller) {
  const config = async (data: Record<string, unknown>) => readConfig(await call(data));
  return {
    getConfig: () => config({ action: "get_config" }),
    seedDefaults: () => config({ action: "seed_defaults" }),
    /** `apiKey` left out or empty keeps the stored key. */
    saveProvider: (provider: ProviderChange, apiKey?: string) => config({ action: "save_provider", provider, ...(apiKey ? { api_key: apiKey } : {}) }),
    clearProviderKey: (providerId: string) => config({ action: "clear_provider_key", provider_id: providerId }),
    saveModel: (model: Model) => config({ action: "save_model", model }),
    deleteModel: (modelId: string) => config({ action: "delete_model", model_id: modelId }),
    saveSettings: (settings: Partial<Settings>) => config({ action: "save_settings", settings }),
    /** Starts a real try-on with this model, free of charge, and answers the id of its request. */
    testModel: async (input: { model_id: string; person_image: string; outfit_image: string }) =>
      str(dict(await call({ action: "test_model", model_id: input.model_id, person_image: input.person_image.trim(), outfit_image: input.outfit_image.trim() })).request_id),
    getRequest: async (requestId: string) => readRequest(dict(await call({ action: "get_request", request_id: requestId })).request),
    listRequests: async (filter: RequestFilter = {}) =>
      readRequestPage(
        await call({
          action: "list_requests",
          ...(filter.status ? { status: filter.status } : {}),
          ...(filter.kind ? { kind: filter.kind } : {}),
          ...(filter.limit ? { limit: filter.limit } : {}),
          ...(filter.before ? { before: filter.before } : {}),
        }),
      ),
    retryRequest: async (requestId: string) => {
      const answer = dict(await call({ action: "retry_request", request_id: requestId }));
      return { request_id: str(answer.request_id), status: str(answer.status) };
    },
  };
}

export type TryonApi = ReturnType<typeof tryonApi>;
