import type { NextConfig } from "next";

import { existsSync, readFileSync } from "node:fs";
import { buildId as freshBuildId } from "./scripts/build-id.mjs";

// One id per build; the browser compares it with /version.json to detect a new release.
// `npm run build` writes the id to .build-id first (scripts/write-version.mjs), and it is
// read back here so the page and /version.json always carry the same one.
const buildId = existsSync(".build-id") ? readFileSync(".build-id", "utf8").trim() || freshBuildId() : freshBuildId();

const nextConfig: NextConfig = {
  // Cloudflare Pages serves a finished static bundle, so there is no Node/edge server.
  // Anything that needs one (route handlers, force-dynamic) is not allowed under export.
  output: "export",
  // The optimiser needs a server; the panel loads Firebase Storage URLs directly instead.
  images: { unoptimized: true },
  env: { NEXT_PUBLIC_BUILD_ID: buildId },
};

export default nextConfig;
