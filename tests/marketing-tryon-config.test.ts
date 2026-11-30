import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sent: { name: string; data: unknown }[] = [];

vi.mock("@/lib/firebase", () => ({ getFirebase: () => ({ functions: {} }) }));
vi.mock("firebase/functions", () => ({
  httpsCallable: (_functions: unknown, name: string) => async (data: unknown) => {
    sent.push({ name, data });
    return { data: {} };
  },
}));

import { ar } from "@/features/marketing/ar";
import {
  REQUEST_KINDS,
  REQUEST_STATUSES,
  STYLE_LABEL,
  callErrorText,
  creditsText,
  draftFromModel,
  durationText,
  errorText,
  isFinished,
  isNotReleased,
  keyStateText,
  kindKey,
  modelFromDraft,
  modelProblem,
  modelProblems,
  newModelDraft,
  newModelId,
  parseExtra,
  parseResolutions,
  readConfig,
  readRequest,
  readRequestPage,
  settingsPatch,
  settingsProblem,
  settingsProblems,
  statusKey,
  statusTone,
  testProblems,
  tryonApi,
  withProvider,
  type Model,
  type Settings,
} from "@/features/marketing/tryon-config";
import * as data from "@/features/marketing/tryon-config-data";
import { dictionary } from "@/lib/i18n/dictionary";
import { setTxLang } from "@/lib/i18n/tx";

const google = { provider_id: "google", kind: "gemini" as const };
const openai = { provider_id: "openai", kind: "openai" as const };

const model: Model = {
  model_id: "nano",
  label: "Nano Banana",
  provider_id: "google",
  model: "gemini-nano-banana-2.1",
  api_style: "interactions",
  resolutions: ["1K", "2K", "4K"],
  default_resolution: "1K",
  credit_cost: 1,
  timeout_seconds: 120,
  prompt_override: "",
  extra: {},
  enabled: true,
  is_default: true,
  sort_order: 1,
};

const settings: Settings = {
  enabled: true,
  default_model_id: "nano",
  fallback_model_id: "flare",
  prompt: "Dress the person.",
  wishlist_prompt: "Dress the person, full body.",
  resolution: "1K",
  credit_cost_fallback: 1,
  max_attempts: 2,
  wishlist_preview_enabled: true,
  wishlist_daily_cap: 5,
};

afterEach(() => setTxLang("en"));

describe("failure wording", () => {
  const codes = ["invalid_key", "rate_limited", "blocked", "provider_error", "timeout", "no_image", "bad_input", "no_model"];

  it("has one plain sentence for each of the eight failure codes", () => {
    const texts = codes.map((code) => errorText(code));
    expect(errorText("invalid_key")).toBe("The provider rejected the API key.");
    expect(new Set(texts).size).toBe(8);
    for (const [index, text] of texts.entries()) {
      expect(text, codes[index]).toMatch(/^[A-Z].*\.$/);
      expect(text).not.toContain(codes[index]);
    }
  });

  it("says nothing for no code and keeps an unknown code visible", () => {
    expect(errorText("")).toBe("");
    expect(errorText(null)).toBe("");
    expect(errorText(undefined)).toBe("");
    expect(errorText("quota_gone")).toBe("Something went wrong (quota_gone).");
  });

  it("comes out in Arabic when the panel is in Arabic", () => {
    setTxLang("ar");
    for (const code of codes) expect(errorText(code), code).toMatch(/[؀-ۿ]/);
  });
});

describe("statuses and kinds", () => {
  it("gives each status a tone", () => {
    expect(REQUEST_STATUSES.map((status) => statusTone(status))).toEqual(["warning", "progress", "success", "danger", "neutral"]);
    expect(statusTone("something else")).toBe("neutral");
    expect(statusTone(null)).toBe("neutral");
  });

  it("names the kinds Manual, Wishlist preview and Test", () => {
    expect(REQUEST_KINDS.map(kindKey)).toEqual(["Manual", "Wishlist preview", "Test"]);
    expect(kindKey("later")).toBe("later");
  });

  it("has Arabic for every label that is looked up through a variable", () => {
    const labels = [...REQUEST_STATUSES.map(statusKey), ...REQUEST_KINDS.map(kindKey), ...Object.values(STYLE_LABEL)];
    expect(labels.filter((label) => !dictionary[label])).toEqual([]);
    expect(ar["Wishlist preview"]).toBeTruthy();
  });

  it("knows when a request will not change any more", () => {
    expect(REQUEST_STATUSES.filter(isFinished)).toEqual(["completed", "failed", "archived"]);
  });

  it("writes durations and credits for a person", () => {
    expect(durationText(850)).toBe("850 ms");
    expect(durationText(12340)).toBe("12.3 s");
    expect(durationText(125000)).toBe("2 min 5 s");
    expect(durationText(null)).toBe("");
    expect(creditsText({ credits_charged: 0, credits_refunded: 0 })).toBe("Free");
    expect(creditsText({ credits_charged: 2, credits_refunded: 0 })).toBe("2 taken");
    expect(creditsText({ credits_charged: 2, credits_refunded: 2 })).toBe("2 taken, 2 given back");
  });

  it("shows only the tail of a key", () => {
    expect(keyStateText({ has_key: true, key_hint: "…4f2a" })).toBe("Key saved · ends in 4f2a");
    expect(keyStateText({ has_key: true, key_hint: "" })).toBe("Key saved");
    expect(keyStateText({ has_key: false, key_hint: "" })).toBe("No key yet");
  });
});

describe("call errors", () => {
  it("treats a missing or crashing function as not released", () => {
    for (const code of ["functions/not-found", "not-found", "functions/internal", "internal", "functions/unimplemented"]) {
      expect(isNotReleased({ code }), code).toBe(true);
      expect(callErrorText({ code, message: "INTERNAL" })).toBe("The try-on back office is not released yet.");
    }
    expect(isNotReleased({ code: "functions/permission-denied" })).toBe(false);
    expect(isNotReleased(new Error("offline"))).toBe(false);
  });

  it("words refusals and other failures plainly", () => {
    expect(callErrorText({ code: "functions/failed-precondition", details: { code: "no_credits" }, message: "x" })).toBe("The customer does not have enough credits.");
    expect(callErrorText({ code: "functions/permission-denied", message: "x" })).toBe("Your account is not allowed to do this.");
    expect(callErrorText(new Error("Something odd"))).toBe("Something odd");
    expect(callErrorText(null)).toBe("unknown error");
  });
});

describe("reading the back office's answers", () => {
  it("fills in everything that is missing", () => {
    const config = readConfig(undefined);
    expect(config).toMatchObject({ providers: [], models: [], can_edit: false, seeded: false });
    expect(config.settings).toMatchObject({ enabled: false, default_model_id: "", max_attempts: 2, wishlist_daily_cap: 5, credit_cost_fallback: 1 });
    expect(config.public).toEqual({ enabled: false, credit_cost_hint: 0, wishlist_preview_enabled: false });
  });

  it("keeps what is there, orders the models and never carries a key", () => {
    const config = readConfig({
      providers: [{ provider_id: "google", label: "Google Gemini", kind: "gemini", enabled: true, has_key: true, key_hint: "…4f2a", api_key: "must-not-pass" }, { label: "no id" }],
      models: [{ ...model, model_id: "b", sort_order: 2 }, { ...model, model_id: "a", sort_order: 1 }, { ...model, model_id: "c", sort_order: 3, api_style: "images_generate" }],
      settings,
      public: { enabled: true, credit_cost_hint: 1, wishlist_preview_enabled: true },
      can_edit: true,
      seeded: true,
    });
    expect(config.providers).toHaveLength(1);
    expect(JSON.stringify(config)).not.toContain("must-not-pass");
    expect(config.models.map((item) => item.model_id)).toEqual(["a", "b", "c"]);
    expect(config.models[2].api_style).toBe("interactions");
    expect(config.settings).toEqual(settings);
    expect(config.can_edit).toBe(true);
    expect(config.seeded).toBe(true);
  });

  it("reads a request and a page of requests", () => {
    const request = readRequest({ id: "r1", created_at: 1764460800000, status: "failed", kind: "wishlist", error_code: "timeout", credits_charged: 1, credits_refunded: 1, duration_ms: 4200, is_test: false });
    expect(request).toMatchObject({ id: "r1", created_at: 1764460800000, status: "failed", kind: "wishlist", error_code: "timeout", result: "", duration_ms: 4200, model: "" });
    expect(readRequest({ id: "r2" }).duration_ms).toBeNull();
    expect(readRequestPage({ requests: [{ id: "r1" }, { status: "no id" }], next_before: 123 })).toMatchObject({ requests: [{ id: "r1" }], next_before: 123 });
    expect(readRequestPage({}).next_before).toBeNull();
    expect(readRequestPage(null).requests).toEqual([]);
  });
});

describe("model form", () => {
  it("prefills a Gemini model", () => {
    expect(newModelDraft(google)).toMatchObject({ model_id: "", provider_id: "google", api_style: "interactions", resolutions: "1K, 2K, 4K", default_resolution: "1K", enabled: true, is_default: false });
  });

  it("prefills an OpenAI model", () => {
    expect(newModelDraft(openai, 4)).toMatchObject({ provider_id: "openai", api_style: "images_edit", resolutions: "1024x1024, 1024x1536, 1536x1024", default_resolution: "1024x1536", sort_order: 4 });
  });

  it("follows the provider when it is changed to another kind, and keeps the sizes otherwise", () => {
    const draft = { ...newModelDraft(google), api_style: "generate_content" as const, resolutions: "2K", default_resolution: "2K" };
    expect(withProvider(draft, { provider_id: "google-2", kind: "gemini" })).toMatchObject({ provider_id: "google-2", api_style: "generate_content", resolutions: "2K" });
    expect(withProvider(draft, openai)).toMatchObject({ provider_id: "openai", api_style: "images_edit", default_resolution: "1024x1536" });
  });

  const good = { ...newModelDraft(google), label: "Nano Banana", model: "gemini-nano-banana-2.1" };

  it("accepts a complete form", () => {
    expect(modelProblem(good, [google, openai])).toBeNull();
    expect(modelProblems(good, [google, openai])).toEqual({});
  });

  it("requires the provider, name, model name, sizes and usual size", () => {
    const errors = modelProblems({ ...good, provider_id: "", label: " ", model: "", resolutions: " , ", default_resolution: "" });
    expect(Object.keys(errors).sort()).toEqual(["default_resolution", "label", "model", "provider_id", "resolutions"]);
    expect(modelProblem({ ...good, label: "" })).toBe("Enter a name for the model.");
  });

  it("wants the usual size to be one of the sizes", () => {
    expect(modelProblems({ ...good, default_resolution: "8K" }).default_resolution).toBeTruthy();
    expect(modelProblems({ ...good, resolutions: "1K,8K", default_resolution: "8K" }).default_resolution).toBeUndefined();
  });

  it("limits a style to the provider's kind", () => {
    expect(modelProblems({ ...good, api_style: "images_edit" }, [google, openai]).api_style).toBeTruthy();
    expect(modelProblems({ ...good, provider_id: "openai", api_style: "images_edit" }, [google, openai]).api_style).toBeUndefined();
  });

  it("wants credits as a whole number from 0", () => {
    for (const credit_cost of [null, -1, 1.5]) expect(modelProblems({ ...good, credit_cost }).credit_cost, String(credit_cost)).toBeTruthy();
    for (const credit_cost of [0, 3]) expect(modelProblems({ ...good, credit_cost }).credit_cost).toBeUndefined();
  });

  it("wants a time limit of 10 to 240 seconds", () => {
    for (const timeout_seconds of [null, 9, 541, 30.5]) expect(modelProblems({ ...good, timeout_seconds }).timeout_seconds, String(timeout_seconds)).toBeTruthy();
    for (const timeout_seconds of [10, 240]) expect(modelProblems({ ...good, timeout_seconds }).timeout_seconds).toBeUndefined();
  });

  it("wants the extra options to be a JSON object", () => {
    for (const extra of ["[1]", "3", '"text"', "null", "{broken"]) expect(modelProblems({ ...good, extra }).extra, extra).toBeTruthy();
    for (const extra of ["", "  ", '{"quality":"high"}']) expect(modelProblems({ ...good, extra }).extra).toBeUndefined();
    expect(parseExtra('{"quality":"high"}')).toEqual({ quality: "high" });
    expect(parseExtra("")).toEqual({});
    expect(parseExtra("[]")).toBeNull();
  });

  it("reads a comma list of sizes", () => {
    expect(parseResolutions(" 1K, 2K ,, 4K,1K ")).toEqual(["1K", "2K", "4K"]);
  });

  it("makes an id for a new model and keeps the id of a saved one", () => {
    expect(newModelId("gemini-nano-banana-2.1", [])).toBe("gemini-nano-banana-2-1");
    expect(newModelId("GPT Image", ["gpt-image", "gpt-image-2"])).toBe("gpt-image-3");
    expect(newModelId("…", [])).toBe("model");
    expect(modelFromDraft({ ...good, extra: '{"a":1}', label: " Nano " }, [])).toMatchObject({ model_id: "gemini-nano-banana-2-1", label: "Nano", resolutions: ["1K", "2K", "4K"], extra: { a: 1 }, credit_cost: 1 });
    expect(modelFromDraft(draftFromModel(model), ["nano"])).toEqual(model);
  });
});

describe("settings form", () => {
  it("accepts the seeded settings", () => {
    expect(settingsProblem(settings, [{ model_id: "nano" }, { model_id: "flare" }])).toBeNull();
  });

  it("needs a main model to switch try-on on, and a different alternative", () => {
    expect(settingsProblems({ ...settings, default_model_id: "" }).default_model_id).toBeTruthy();
    expect(settingsProblems({ ...settings, enabled: false, default_model_id: "" }).default_model_id).toBeUndefined();
    expect(settingsProblems({ ...settings, fallback_model_id: "nano" }).fallback_model_id).toBeTruthy();
    expect(settingsProblems({ ...settings, fallback_model_id: "" }).fallback_model_id).toBeUndefined();
    expect(settingsProblems(settings, [{ model_id: "nano" }]).fallback_model_id).toBeTruthy();
  });

  it("needs the instructions", () => {
    expect(settingsProblems({ ...settings, prompt: " " }).prompt).toBeTruthy();
    expect(settingsProblems({ ...settings, wishlist_prompt: "" }).wishlist_prompt).toBeTruthy();
    expect(settingsProblems({ ...settings, wishlist_prompt: "", wishlist_preview_enabled: false }).wishlist_prompt).toBeUndefined();
  });

  it("wants 1 to 3 attempts", () => {
    for (const max_attempts of [null, 0, 4, 1.5]) expect(settingsProblems({ ...settings, max_attempts }).max_attempts, String(max_attempts)).toBeTruthy();
    for (const max_attempts of [1, 3]) expect(settingsProblems({ ...settings, max_attempts }).max_attempts).toBeUndefined();
  });

  it("wants 0 to 50 previews a day", () => {
    for (const wishlist_daily_cap of [null, -1, 51, 2.5]) expect(settingsProblems({ ...settings, wishlist_daily_cap }).wishlist_daily_cap, String(wishlist_daily_cap)).toBeTruthy();
    for (const wishlist_daily_cap of [0, 50]) expect(settingsProblems({ ...settings, wishlist_daily_cap }).wishlist_daily_cap).toBeUndefined();
  });

  it("sends only what changed", () => {
    expect(settingsPatch(settings, settings)).toEqual({});
    expect(settingsPatch(settings, { ...settings, prompt: " Dress the person. " })).toEqual({});
    expect(settingsPatch(settings, { ...settings, enabled: false, fallback_model_id: "", wishlist_daily_cap: 0 })).toEqual({ enabled: false, fallback_model_id: "", wishlist_daily_cap: 0 });
  });
});

describe("test photos", () => {
  it("must be https links", () => {
    expect(testProblems("https://img.test/a.jpg", " https://img.test/b.jpg ")).toEqual({});
    expect(Object.keys(testProblems("http://img.test/a.jpg", ""))).toEqual(["person_image", "outfit_image"]);
    expect(Object.keys(testProblems("https://img.test/a.jpg", "b.jpg"))).toEqual(["outfit_image"]);
  });
});

describe("tryonAdmin wrappers", () => {
  const calls: Record<string, unknown>[] = [];
  let answer: unknown = {};
  const api = tryonApi(async (payload) => {
    calls.push(payload);
    return answer;
  });

  beforeEach(() => {
    calls.length = 0;
    sent.length = 0;
    answer = {};
  });

  it("get_config and seed_defaults send only the action and answer a Config", async () => {
    answer = { seeded: true, can_edit: true, providers: [{ provider_id: "google", kind: "gemini" }] };
    const config = await api.getConfig();
    expect(config.seeded).toBe(true);
    expect(config.providers[0].provider_id).toBe("google");
    await api.seedDefaults();
    expect(calls).toEqual([{ action: "get_config" }, { action: "seed_defaults" }]);
  });

  it("save_provider sends the provider, and the key only when one was typed", async () => {
    await api.saveProvider({ provider_id: "google", enabled: false });
    await api.saveProvider({ provider_id: "google" }, "");
    await api.saveProvider({ provider_id: "google" }, "sk-test-1234");
    expect(calls).toEqual([
      { action: "save_provider", provider: { provider_id: "google", enabled: false } },
      { action: "save_provider", provider: { provider_id: "google" } },
      { action: "save_provider", provider: { provider_id: "google" }, api_key: "sk-test-1234" },
    ]);
  });

  it("clear_provider_key sends provider_id", async () => {
    await api.clearProviderKey("openai");
    expect(calls).toEqual([{ action: "clear_provider_key", provider_id: "openai" }]);
  });

  it("save_model sends the whole model and delete_model its id", async () => {
    await api.saveModel(model);
    await api.deleteModel("nano");
    expect(calls).toEqual([
      { action: "save_model", model },
      { action: "delete_model", model_id: "nano" },
    ]);
  });

  it("save_settings sends the changed settings", async () => {
    await api.saveSettings({ enabled: false });
    expect(calls).toEqual([{ action: "save_settings", settings: { enabled: false } }]);
  });

  it("test_model sends the model and both photos and answers the request id", async () => {
    answer = { request_id: "req-1" };
    expect(await api.testModel({ model_id: "nano", person_image: " https://img.test/p.jpg", outfit_image: "https://img.test/o.jpg " })).toBe("req-1");
    expect(calls).toEqual([{ action: "test_model", model_id: "nano", person_image: "https://img.test/p.jpg", outfit_image: "https://img.test/o.jpg" }]);
  });

  it("get_request sends request_id and unwraps the request", async () => {
    answer = { request: { id: "req-1", status: "completed", result: "https://img.test/r.png" } };
    expect(await api.getRequest("req-1")).toMatchObject({ id: "req-1", status: "completed", result: "https://img.test/r.png" });
    expect(calls).toEqual([{ action: "get_request", request_id: "req-1" }]);
  });

  it("list_requests sends only the filters that are set", async () => {
    answer = { requests: [{ id: "a" }], next_before: 99 };
    expect(await api.listRequests()).toMatchObject({ requests: [{ id: "a" }], next_before: 99 });
    await api.listRequests({ status: "failed", kind: "wishlist", limit: 50, before: 1764460800000 });
    await api.listRequests({ status: undefined, kind: undefined, limit: 50, before: null });
    expect(calls).toEqual([
      { action: "list_requests" },
      { action: "list_requests", status: "failed", kind: "wishlist", limit: 50, before: 1764460800000 },
      { action: "list_requests", limit: 50 },
    ]);
  });

  it("retry_request sends request_id", async () => {
    answer = { request_id: "req-1", status: "pending" };
    expect(await api.retryRequest("req-1")).toEqual({ request_id: "req-1", status: "pending" });
    expect(calls).toEqual([{ action: "retry_request", request_id: "req-1" }]);
  });

  it("the page's wrappers all go to the tryonAdmin function", async () => {
    await data.getConfig();
    await data.seedDefaults();
    await data.saveProvider({ provider_id: "google" }, "sk-test-1234");
    await data.clearProviderKey("google");
    await data.saveModel(model);
    await data.deleteModel("nano");
    await data.saveSettings({ enabled: true });
    await data.testModel({ model_id: "nano", person_image: "https://img.test/p.jpg", outfit_image: "https://img.test/o.jpg" });
    await data.getRequest("req-1");
    await data.listRequests({ status: "failed" });
    await data.retryRequest("req-1");
    expect(new Set(sent.map((call) => call.name))).toEqual(new Set(["tryonAdmin"]));
    expect(sent.map((call) => (call.data as { action: string }).action)).toEqual([
      "get_config",
      "seed_defaults",
      "save_provider",
      "clear_provider_key",
      "save_model",
      "delete_model",
      "save_settings",
      "test_model",
      "get_request",
      "list_requests",
      "retry_request",
    ]);
  });
});
