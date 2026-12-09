import type { VersionContent } from "./types.ts";

/**
 * Canonical text of a version's content (Turkish and English): stable key order, no whitespace. The SHA-256 of
 * this string is `contentHash` in the policy registry for an approved version. `bun scripts/legal-hash.ts`
 * prints it (docs/phase6/POLICY-VERSIONING.md).
 */
export function canonicalContent(content: VersionContent): string {
  return JSON.stringify({ tr: content.tr, en: content.en }, (_key, value: unknown) => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    }
    return value;
  });
}
