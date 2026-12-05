/**
 * Fails if server-only code ended up in the web bundle.
 * Marker strings are unique identifiers defined in packages/game-engine and games/*.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const DIST = join(import.meta.dir, "../../apps/web/dist");
const MARKERS = ["__MAGDURLAR_GAME_ENGINE__", "__MAGDURLAR_GAME_FIXTURE__", "__MAGDURLAR_SERVER_ONLY__"];

async function* walk(dir: string): AsyncGenerator<string> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else if (/\.(js|mjs|html|map)$/.test(entry.name)) yield path;
  }
}

let leaks = 0;
let files = 0;
for await (const path of walk(DIST)) {
  files++;
  const content = await readFile(path, "utf8");
  for (const marker of MARKERS) {
    if (content.includes(marker)) {
      console.error(`server-only marker ${marker} found in ${path}`);
      leaks++;
    }
  }
}
if (files === 0) {
  console.error(`no build output in ${DIST}; run the web build first`);
  process.exit(1);
}
if (leaks > 0) process.exit(1);
console.log(`engine-leak check passed (${files} files scanned)`);
