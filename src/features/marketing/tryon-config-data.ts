"use client";

import { callFunction } from "@/lib/functions";
import { tryonApi } from "./tryon-config";

/*
 * The calls of the "Try-on settings" and "Try-on requests" pages. Everything
 * goes through one back office function, `tryonAdmin`, which alone can read the
 * providers, their keys, the models and the requests of every customer.
 * Shapes and rules live in `tryon-config.ts`.
 */

export const TRYON_ADMIN = "tryonAdmin";

const api = tryonApi((data) => callFunction(TRYON_ADMIN, data));

export const {
  getConfig,
  seedDefaults,
  saveProvider,
  clearProviderKey,
  saveModel,
  deleteModel,
  saveSettings,
  testModel,
  getRequest,
  listRequests,
  retryRequest,
} = api;
