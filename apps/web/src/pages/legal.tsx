import {
  findVersion,
  LEGAL_DOCUMENTS,
  LEGAL_REGISTRY,
  type LegalDocumentId,
  type LegalLocale,
  latestVersion,
  versionsOf,
} from "@magdurlar/shared";
import { useEffect } from "react";
import { Link, useParams } from "react-router";
import { Notice } from "@/components/ui/notice.tsx";
import { currentLocale, setLocale } from "@/i18n/index.ts";
import { CHROME } from "@/legal/chrome.ts";
import { CONTENT } from "@/legal/documents/index.ts";
import { docFromSlug, LEGAL_INDEX, legalPath, otherLocale } from "@/legal/paths.ts";
import { SectionView } from "@/legal/render.tsx";
import { usePageTitle } from "@/lib/page-title.ts";
import { NotFoundPage } from "./not-found.tsx";

const formatDate = (iso: string | null, locale: LegalLocale): string | null =>
  iso ? new Date(iso).toLocaleDateString(locale === "tr" ? "tr-TR" : "en-GB", { dateStyle: "long" }) : null;

/**
 * A language-specific legal URL is an explicit language choice: the interface follows it once, when the route's
 * language changes. It does not re-run when the interface language changes, so the language switch is not undone
 * while it navigates to the sibling page.
 */
function useAdoptRouteLocale(locale: LegalLocale): void {
  useEffect(() => {
    if (currentLocale() !== locale) setLocale(locale);
  }, [locale]);
}

/** One legal document in one language. Public: no account, and available while registration is closed. */
export function LegalDocumentPage({ locale, doc: fixed }: { locale: LegalLocale; doc?: LegalDocumentId }) {
  const params = useParams();
  useAdoptRouteLocale(locale);
  const doc = fixed ?? docFromSlug(locale, params.slug);
  const version = doc
    ? findVersion(LEGAL_REGISTRY, doc, params.version ?? latestVersion(LEGAL_REGISTRY, doc).version)
    : null;
  const content = doc && version ? CONTENT[doc][version.version]?.[locale] : undefined;
  const c = CHROME[locale];
  usePageTitle(content?.title ?? c.nav);
  if (!doc || !version || !content) return <NotFoundPage />;

  const draft = version.status === "draft";
  const latest = latestVersion(LEGAL_REGISTRY, doc);
  const sibling = otherLocale(locale);
  const effective = formatDate(version.effectiveAt, locale);
  const published = formatDate(version.publishedAt, locale);
  const history = [...versionsOf(LEGAL_REGISTRY, doc)].reverse();

  return (
    <article lang={c.lang} className="mx-auto flex max-w-3xl flex-col gap-6">
      <nav aria-label={c.nav} className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <Link to={LEGAL_INDEX[locale]} className="rounded-sm text-accent underline underline-offset-4">
          {c.nav}
        </Link>
        <Link
          to={legalPath(doc, sibling, params.version)}
          lang={CHROME[sibling].lang}
          hrefLang={CHROME[sibling].lang}
          onClick={() => setLocale(sibling)}
          className="rounded-sm text-accent underline underline-offset-4"
        >
          {c.switchTo.label}
        </Link>
      </nav>
      <header className="flex flex-col gap-3">
        <h1 className="text-3xl sm:text-4xl">{content.title}</h1>
        <p className="text-secondary">{content.lead}</p>
        <p className="text-muted text-sm">
          {c.version} {version.version} · {draft ? c.draftBadge : c.approvedBadge} · {c.effective}:{" "}
          {effective ?? c.notEffectiveYet}
          {published ? ` · ${c.published}: ${published}` : ""}
        </p>
        {draft ? (
          <Notice tone="warning">
            <strong className="font-medium">{c.draftTitle}. </strong>
            {c.draftBody}
          </Notice>
        ) : null}
        {version.version !== latest.version ? (
          <Notice>
            <Link to={legalPath(doc, locale)} className="underline underline-offset-4">
              {c.currentVersion}: {latest.version}
            </Link>
          </Notice>
        ) : null}
      </header>
      <nav aria-label={c.contents} className="rounded-md bg-table px-4 py-3 text-sm">
        <h2 className="mb-1 font-medium text-fg">{c.contents}</h2>
        <ol className="list-decimal space-y-0.5 pl-5">
          {content.sections.map((s) => (
            <li key={s.id}>
              <a
                href={`#h-${s.id}`}
                className="inline-block min-h-6 rounded-sm py-0.5 text-accent underline underline-offset-4"
              >
                {s.title}
              </a>
            </li>
          ))}
        </ol>
      </nav>
      {content.sections.map((s) => (
        <SectionView key={s.id} section={s} locale={locale} draft={draft} />
      ))}
      <section aria-labelledby="h-history" className="flex flex-col gap-2">
        <h2 id="h-history" className="font-semibold text-2xl text-fg">
          {c.history}
        </h2>
        {history.length === 1 ? <p className="text-secondary text-sm">{c.historyEmpty}</p> : null}
        <ul className="space-y-1 text-sm text-secondary">
          {history.map((v) => (
            <li key={v.version}>
              {v.version === version.version ? (
                <strong className="text-fg">{v.version}</strong>
              ) : (
                <Link
                  to={legalPath(doc, locale, v.version)}
                  className="rounded-sm text-accent underline underline-offset-4"
                >
                  {v.version}
                </Link>
              )}{" "}
              · {v.status === "draft" ? c.statusDraft : c.statusApproved} · {v.summary[locale]}
            </li>
          ))}
        </ul>
      </section>
      {locale === "en" ? <p className="text-muted text-xs">{c.turkishPrevails}</p> : null}
    </article>
  );
}

/** List of every document with its newest version and status. */
export function LegalIndexPage({ locale }: { locale: LegalLocale }) {
  const c = CHROME[locale];
  useAdoptRouteLocale(locale);
  usePageTitle(c.indexTitle);
  return (
    <div lang={c.lang} className="mx-auto flex max-w-3xl flex-col gap-6">
      <nav aria-label={c.nav} className="flex justify-end text-sm">
        <Link
          to={LEGAL_INDEX[otherLocale(locale)]}
          lang={CHROME[otherLocale(locale)].lang}
          hrefLang={CHROME[otherLocale(locale)].lang}
          onClick={() => setLocale(otherLocale(locale))}
          className="rounded-sm text-accent underline underline-offset-4"
        >
          {c.switchTo.label}
        </Link>
      </nav>
      <h1 className="text-3xl sm:text-4xl">{c.indexTitle}</h1>
      <p className="text-secondary">{c.indexLead}</p>
      <ul className="flex flex-col gap-3">
        {LEGAL_DOCUMENTS.map((doc) => {
          const v = latestVersion(LEGAL_REGISTRY, doc);
          return (
            <li key={doc} className="rounded-md border border-line bg-surface px-4 py-3">
              <Link to={legalPath(doc, locale)} className="font-medium text-accent underline underline-offset-4">
                {c.documents[doc]}
              </Link>
              <p className="text-muted text-sm">
                {c.version} {v.version} · {v.status === "draft" ? c.statusDraft : c.statusApproved}
              </p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export const TrLegalDocument = () => <LegalDocumentPage locale="tr" />;
export const EnLegalDocument = () => <LegalDocumentPage locale="en" />;
export const TrLegalIndex = () => <LegalIndexPage locale="tr" />;
export const EnLegalIndex = () => <LegalIndexPage locale="en" />;
