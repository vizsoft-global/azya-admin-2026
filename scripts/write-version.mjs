// Writes public/version.json so the running page can poll for a newer deploy.
// A static file replaces the old /api/version route, which "output: export" forbids.
// The id comes from scripts/build-id.mjs, the same place next.config.ts takes it from.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { buildId } from "./build-id.mjs";

// Fixed for the whole build: next.config.ts reads this same value from the environment file below.
const id = buildId();
const target = "public/version.json";
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, `${JSON.stringify({ buildId: id }, null, 2)}\n`);
// A minute can tick over between this script and `next build`; the file makes the two ids one.
writeFileSync(".build-id", id);
console.log(`wrote ${target} (${id})`);
