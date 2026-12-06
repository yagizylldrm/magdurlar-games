/**
 * Fails if server-only code ended up in the web bundle, or if the web or shared package declares a
 * dependency on a server-only package. Marker strings are defined in packages/game-engine and every
 * games/* package (__MAGDURLAR_GAME_<NAME>__); any future game marker is matched by the pattern.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../..");
const DIST = join(ROOT, "apps/web/dist");
const MARKER = /__MAGDURLAR_(GAME_[A-Z0-9_]+|SERVER_ONLY)__/g;
/** Workspace packages each browser-facing package may depend on. */
const ALLOWED_WORKSPACE_DEPS: Record<string, string[]> = {
  "apps/web/package.json": ["@magdurlar/shared", "@magdurlar/config"],
  "packages/shared/package.json": ["@magdurlar/config"],
};

async function* walk(dir: string): AsyncGenerator<string> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else if (/\.(js|mjs|html|map)$/.test(entry.name)) yield path;
  }
}

let leaks = 0;

for (const [manifest, allowed] of Object.entries(ALLOWED_WORKSPACE_DEPS)) {
  const pkg = JSON.parse(await readFile(join(ROOT, manifest), "utf8")) as Record<
    string,
    Record<string, string> | undefined
  >;
  const deps = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies, ...pkg.optionalDependencies };
  for (const name of Object.keys(deps)) {
    if (name.startsWith("@magdurlar/") && !allowed.includes(name)) {
      console.error(`${manifest} depends on server-only package ${name}`);
      leaks++;
    }
  }
}

let files = 0;
for await (const path of walk(DIST)) {
  files++;
  const content = await readFile(path, "utf8");
  for (const match of new Set([...content.matchAll(MARKER)].map((m) => m[0]))) {
    console.error(`server-only marker ${match} found in ${path}`);
    leaks++;
  }
}
if (files === 0) {
  console.error(`no build output in ${DIST}; run the web build first`);
  process.exit(1);
}
if (leaks > 0) process.exit(1);
console.log(`engine-leak check passed (${files} files scanned)`);
