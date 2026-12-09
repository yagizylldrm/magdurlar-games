import type { LegalDocumentId, LegalLocale } from "@magdurlar/shared";

/** Public URLs of the legal documents. The Turkish data-request page keeps its existing address. */
const SLUGS: Record<LegalLocale, Record<LegalDocumentId, string>> = {
  tr: {
    privacy: "/yasal/gizlilik",
    kvkk: "/yasal/kvkk",
    terms: "/yasal/kosullar",
    cookies: "/yasal/cerezler",
    community: "/yasal/topluluk",
    requests: "/veri-talepleri",
  },
  en: {
    privacy: "/en/legal/privacy",
    kvkk: "/en/legal/kvkk",
    terms: "/en/legal/terms",
    cookies: "/en/legal/cookies",
    community: "/en/legal/community",
    requests: "/en/legal/requests",
  },
};

export const LEGAL_INDEX: Record<LegalLocale, string> = { tr: "/yasal", en: "/en/legal" };

export function legalPath(doc: LegalDocumentId, locale: LegalLocale, version?: string): string {
  const base = SLUGS[locale][doc];
  return version ? `${base}/${version}` : base;
}

/** The document behind a route segment (`/yasal/:slug`), or null. */
export function docFromSlug(locale: LegalLocale, slug: string | undefined): LegalDocumentId | null {
  if (!slug) return null;
  const prefix = locale === "tr" ? "/yasal/" : "/en/legal/";
  for (const [doc, path] of Object.entries(SLUGS[locale]) as [LegalDocumentId, string][]) {
    if (path.startsWith(prefix) && path === `${prefix}${slug}`) return doc;
  }
  return null;
}

export function otherLocale(locale: LegalLocale): LegalLocale {
  return locale === "tr" ? "en" : "tr";
}
