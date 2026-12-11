/**
 * Writes the word lists the Translations page shows:
 *   src/features/catalog/ui-words/panel-places.json  (from this repo's src)
 *   src/features/catalog/ui-words/app-words.json     (from the Flutter app, when ../Azyaa is next to this repo)
 * Run `npm run words` after adding texts; a test fails while panel-places.json is out of date.
 */
import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { appWords, inlineTextCount, panelPlaces } from "./ui-words-lib.mjs";

const OUT = "src/features/catalog/ui-words";

function files(dir, pattern) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path, pattern);
    return pattern.test(name) ? [path] : [];
  });
}

const panel = panelPlaces(
  files("src", /\.tsx?$/).map((path) => ({
    path,
    source: readFileSync(path, "utf8"),
  })),
);
writeFileSync(
  join(OUT, "panel-places.json"),
  JSON.stringify(panel, null, 1) + "\n",
);
console.log(`panel: ${Object.keys(panel).length} texts`);

const app = process.env.AZYAA_APP_DIR || "../Azyaa";
const dart = join(app, "lib/flutter_flow/internationalization.dart");
if (existsSync(dart)) {
  const words = appWords(readFileSync(dart, "utf8"));
  const inline = inlineTextCount(
    files(join(app, "lib"), /\.dart$/).map((path) =>
      readFileSync(path, "utf8"),
    ),
  );
  writeFileSync(
    join(OUT, "app-words.json"),
    JSON.stringify({ inline, words }, null, 1) + "\n",
  );
  console.log(
    `app: ${words.length} keyed texts, ${inline} written inside screens`,
  );
} else {
  console.log(`app: ${dart} not found, app-words.json left as it is`);
}
