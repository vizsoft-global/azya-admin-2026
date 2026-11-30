// One id per build, shared by next.config.ts (baked into the pages) and
// scripts/write-version.mjs (public/version.json). The running panel compares
// the two to notice a newer release, so both MUST come from here.
//
// A release built on a developer's machine (the usual way: wrangler pages
// deploy) has none of the CI variables, so the id is the commit plus the
// minute of the build: two releases of the same commit still differ, and the
// two callers, which run seconds apart, still agree.
import { execSync } from "node:child_process";

function gitSha() {
  try {
    return execSync("git rev-parse --short=12 HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "";
  }
}

export function buildId(now = new Date()) {
  const fromCi = process.env.AZYA_BUILD_ID ?? process.env.CF_PAGES_COMMIT_SHA ?? process.env.GITHUB_SHA ?? process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.VERCEL_DEPLOYMENT_ID;
  if (fromCi) return fromCi;
  const sha = gitSha();
  // Minutes, not seconds: next.config.ts is read a moment after write-version.mjs ran.
  const stamp = now.toISOString().slice(0, 16).replace(/[-:T]/g, "");
  return sha ? `${sha}-${stamp}` : `local-${now.getTime()}`;
}
