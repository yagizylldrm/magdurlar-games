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

/**
 * The same legal page in another language, for the language selector. Null when the path is not a legal
 * page. Version-pinned paths keep their version; an unknown slug falls back to the index.
 */
export function legalPathIn(pathname: string, to: LegalLocale): string | null {
  const from: LegalLocale | null =
    pathname === "/yasal" || pathname.startsWith("/yasal/") || pathname === "/veri-talepleri"
      ? "tr"
      : pathname === "/en/legal" || pathname.startsWith("/en/legal/")
        ? "en"
        : null;
  if (!from) return null;
  if (from === to) return pathname;
  if (pathname === LEGAL_INDEX[from]) return LEGAL_INDEX[to];
  const [base, version] = ((): [string, string | undefined] => {
    if (pathname === SLUGS[from].requests) return [pathname, undefined];
    const parts = pathname.split("/");
    const baseParts = from === "tr" ? parts.slice(0, 3) : parts.slice(0, 4);
    return [baseParts.join("/"), parts.slice(baseParts.length)[0]];
  })();
  const doc = (Object.entries(SLUGS[from]) as [LegalDocumentId, string][]).find(([, p]) => p === base)?.[0];
  return doc ? legalPath(doc, to, version) : LEGAL_INDEX[to];
}
