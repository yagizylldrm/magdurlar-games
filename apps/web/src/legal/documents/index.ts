import type { LegalDocumentId } from "@magdurlar/shared";
import type { VersionContent } from "../types.ts";
import { community } from "./community.ts";
import { cookies } from "./cookies.ts";
import { kvkk } from "./kvkk.ts";
import { privacy } from "./privacy.ts";
import { requests } from "./requests.ts";
import { terms } from "./terms.ts";

/**
 * Content per document and version. A version that has been approved is never edited: a change is a new
 * version (docs/phase6/POLICY-VERSIONING.md). apps/web/test/legal.test.ts checks every registry version has
 * content here and that approved content still matches the hash recorded for it.
 */
export const CONTENT: Record<LegalDocumentId, Record<string, VersionContent>> = {
  privacy: { "2026-12-09": privacy },
  kvkk: { "2026-12-09": kvkk },
  terms: { "2026-12-09": terms },
  cookies: { "2026-12-09": cookies },
  community: { "2026-12-09": community },
  requests: { "2026-12-09": requests },
};
