import { isAbsolute, relative, resolve } from "node:path";
import type { Plugin } from "vite";

/**
 * Directories whose modules must never be bundled into the web client: the server-side game packages,
 * the game engine and the database package. Browser-safe game code lives elsewhere
 * (apps/web/src/games, packages/shared/src/games) and is deliberately not covered.
 */
export function serverOnlyRoots(repoRoot: string): string[] {
  return ["games", "packages/game-engine", "packages/database"].map((dir) => resolve(repoRoot, dir));
}

/** True only for a resolved absolute file path inside one of the server-only roots. */
export function isServerOnlyPath(id: string, repoRoot: string): boolean {
  // Virtual modules ("\0…") and bare or relative specifiers are not file paths.
  if (id.startsWith("\0")) return false;
  const path = id.split("?")[0] ?? "";
  if (!isAbsolute(path)) return false;
  const absolute = resolve(path);
  return serverOnlyRoots(repoRoot).some((root) => {
    const rel = relative(root, absolute);
    return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
  });
}

function message(id: string, importer?: string): string {
  return `server-only module "${id}"${importer ? ` imported from "${importer}"` : ""} must not enter the web bundle`;
}

/**
 * Fails the build (and dev server requests) when a server-only module is resolved or loaded.
 * Works on resolved paths, so workspace symlinks and aliases cannot bypass it.
 */
export function serverOnlyGuard(repoRoot: string): Plugin {
  return {
    name: "magdurlar:server-only-guard",
    enforce: "pre",
    async resolveId(source, importer, options) {
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      if (resolved && !resolved.external && isServerOnlyPath(resolved.id, repoRoot)) {
        this.error(message(resolved.id, importer));
      }
      return resolved;
    },
    load(id) {
      if (isServerOnlyPath(id, repoRoot)) this.error(message(id));
      return null;
    },
  };
}
