/**
 * Prints the contentHash to record in the policy registry when a legal text version is approved:
 *   bun infrastructure/scripts/legal-hash.ts            every version
 *   bun infrastructure/scripts/legal-hash.ts terms 2026-12-09
 * Read-only. Approval itself is a human decision (docs/phase6/POLICY-VERSIONING.md).
 */
import { createHash } from "node:crypto";
import { canonicalContent } from "../../apps/web/src/legal/canonical.ts";
import { CONTENT } from "../../apps/web/src/legal/documents/index.ts";
import { LEGAL_DOCUMENTS } from "../../packages/shared/src/legal.ts";

const [onlyDoc, onlyVersion] = process.argv.slice(2);
for (const doc of LEGAL_DOCUMENTS) {
  if (onlyDoc && onlyDoc !== doc) continue;
  for (const [version, content] of Object.entries(CONTENT[doc])) {
    if (onlyVersion && onlyVersion !== version) continue;
    console.log(`${doc}@${version} ${createHash("sha256").update(canonicalContent(content)).digest("hex")}`);
  }
}
