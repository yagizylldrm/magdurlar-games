import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { isServerOnlyPath, serverOnlyGuard } from "./server-only-guard.ts";

const ROOT = "/repo/magdurlar";
const at = (path: string) => join(ROOT, path);

describe("isServerOnlyPath", () => {
  test.each([
    "games/pisti/src/index.ts",
    "games/fixture/src/index.ts",
    "games/okey/src/melds/run.ts",
    "packages/game-engine/src/index.ts",
    "packages/game-engine/src/testing.ts",
    "packages/database/src/generated/prisma/client.ts",
  ])("blocks %s", (path) => {
    expect(isServerOnlyPath(at(path), ROOT)).toBe(true);
    expect(isServerOnlyPath(`${at(path)}?import`, ROOT)).toBe(true);
  });

  test.each([
    "apps/web/src/games/pisti/board.tsx",
    "apps/web/src/games/boards.ts",
    "apps/web/src/games/cards/playing-card.tsx",
    "packages/shared/src/games/cards.ts",
    "packages/shared/src/index.ts",
    "apps/web/src/main.tsx",
    // Look-alike prefixes are not inside the server-only directories.
    "games-extra/x.ts",
    "packages/game-engine-ui/x.ts",
    "packages/databases/x.ts",
    "node_modules/react/index.js",
  ])("allows %s", (path) => {
    expect(isServerOnlyPath(at(path), ROOT)).toBe(false);
  });

  test("allows bare, relative and virtual ids", () => {
    for (const id of [
      "@magdurlar/game-engine",
      "./games/pisti/board.tsx",
      "games/pisti/src/index.ts",
      "\0virtual:games",
    ]) {
      expect(isServerOnlyPath(id, ROOT)).toBe(false);
    }
  });

  test("paths that escape a root with .. are judged by where they resolve", () => {
    expect(isServerOnlyPath(`${ROOT}/apps/web/../../games/dama/src/index.ts`, ROOT)).toBe(true);
    expect(isServerOnlyPath(`${ROOT}/apps/web/../games/dama/src/index.ts`, ROOT)).toBe(false);
    expect(isServerOnlyPath(`${ROOT}/games/../apps/web/src/main.tsx`, ROOT)).toBe(false);
    expect(isServerOnlyPath(`${ROOT}/../games/dama/src/index.ts`, ROOT)).toBe(false);
  });
});

type Hook = (this: unknown, ...args: unknown[]) => unknown;

function context(resolvedId: string | null, external = false) {
  return {
    resolve: async () => (resolvedId === null ? null : { id: resolvedId, external }),
    error: (msg: string): never => {
      throw new Error(msg);
    },
  };
}

describe("serverOnlyGuard plugin", () => {
  const plugin = serverOnlyGuard(ROOT);
  const resolveId = plugin.resolveId as unknown as Hook;
  const load = plugin.load as unknown as Hook;

  test("rejects a specifier that resolves into a game package", async () => {
    const ctx = context(at("games/satranc/src/index.ts"));
    await expect(
      resolveId.call(ctx, "@magdurlar/game-satranc", at("apps/web/src/pages/room.tsx"), {}) as Promise<unknown>,
    ).rejects.toThrow(/server-only module/);
  });

  test("rejects a specifier that resolves into the engine through a workspace symlink", async () => {
    const ctx = context(at("packages/game-engine/src/index.ts"));
    await expect(
      resolveId.call(ctx, "@magdurlar/game-engine", at("apps/web/src/main.tsx"), {}) as Promise<unknown>,
    ).rejects.toThrow(/game-engine/);
  });

  test("passes browser-side game modules through unchanged", async () => {
    for (const path of ["apps/web/src/games/satranc/board.tsx", "packages/shared/src/games/satranc.ts"]) {
      const ctx = context(at(path));
      await expect(
        resolveId.call(ctx, "./x", at("apps/web/src/games/boards.ts"), {}) as Promise<unknown>,
      ).resolves.toEqual({
        id: at(path),
        external: false,
      });
    }
  });

  test("ignores unresolved and external ids", async () => {
    await expect(resolveId.call(context(null), "missing", undefined, {}) as Promise<unknown>).resolves.toBeNull();
    const external = context(at("games/tavla/src/index.ts"), true);
    await expect(resolveId.call(external, "x", undefined, {}) as Promise<unknown>).resolves.toBeDefined();
  });

  test("load refuses server-only files and leaves others to Vite", () => {
    const ctx = context(null);
    expect(() => load.call(ctx, at("packages/database/src/index.ts"))).toThrow(/server-only module/);
    expect(load.call(ctx, at("apps/web/src/games/tavla/board.tsx"))).toBeNull();
  });
});
