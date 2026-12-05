import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createRegistry } from "@magdurlar/game-engine";
import { GAME_CATALOG } from "@magdurlar/shared";
import { PRODUCTION_GAME_PACKAGES, productionGames } from "../src/games/production-games.ts";

const ROOT = join(import.meta.dir, "../../..");

describe("production game registration", () => {
  test("every registered definition matches its catalog entry", () => {
    const ids = productionGames.map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const def of productionGames) {
      const entry = GAME_CATALOG.find((g) => g.id === def.id);
      expect(entry, `${def.id} is not in GAME_CATALOG`).toBeDefined();
      expect(def.minPlayers).toBe(entry?.minPlayers as number);
      expect(def.maxPlayers).toBe(entry?.maxPlayers as number);
      // `meta` is only for games outside the catalog (test games).
      expect(def.meta).toBeUndefined();
    }
    expect(ids).not.toContain("fixture");
  });

  test("the production registry accepts the definitions", () => {
    const registry = createRegistry({ production: true, games: [...productionGames], includeTestGames: false });
    expect(registry.list().every((g) => !g.testOnly)).toBe(true);
  });

  test("every games/* package except the fixture is wired into the registry", () => {
    const dirs = readdirSync(join(ROOT, "games"), { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name !== "fixture")
      .map((d) => d.name)
      .sort();
    expect(Object.keys(PRODUCTION_GAME_PACKAGES).sort()).toEqual(dirs);
  });

  test("web and shared code may not import any server-only package", () => {
    const biome = JSON.parse(readFileSync(join(ROOT, "biome.json"), "utf8")) as {
      overrides: {
        includes: string[];
        linter?: { rules?: { style?: { noRestrictedImports?: { options?: { paths?: Record<string, string> } } } } };
      }[];
    };
    const gamePackages = readdirSync(join(ROOT, "games"), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => `@magdurlar/game-${d.name}`);
    const required = [
      "@magdurlar/game-engine",
      "@magdurlar/game-engine/testing",
      "@magdurlar/database",
      ...gamePackages,
    ];
    for (const scope of ["apps/web/**", "packages/shared/**"]) {
      const override = biome.overrides.find((o) => o.includes.includes(scope));
      const paths = Object.keys(override?.linter?.rules?.style?.noRestrictedImports?.options?.paths ?? {});
      for (const name of required) expect(paths, `${scope} must restrict ${name}`).toContain(name);
    }
  });
});
