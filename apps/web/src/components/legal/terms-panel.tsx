import { LEGAL_REGISTRY, latestVersion } from "@magdurlar/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/field.tsx";
import { Notice, Spinner } from "@/components/ui/notice.tsx";
import { Panel, PanelTitle } from "@/components/ui/panel.tsx";
import { setLocale, useFormat, useLocale, useT } from "@/i18n/index.ts";
import { LEGAL_INDEX, legalPath } from "@/legal/paths.ts";
import { api } from "@/lib/api.ts";
import { describeError } from "@/lib/errors.ts";
import { LEGAL_STATUS_KEY, useLegalStatus } from "./use-legal-status.ts";

/** Legal documents, and (only when an approved version is in force) the Terms acceptance. */
export function TermsPanel() {
  const t = useT();
  const locale = useLocale();
  const { date } = useFormat();
  const status = useLegalStatus();
  const queryClient = useQueryClient();
  const [accepted, setAccepted] = useState(false);
  const [adult, setAdult] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const data = status.data;

  const accept = useMutation({
    mutationFn: api.acceptTerms,
    onSuccess: (next) => {
      queryClient.setQueryData(LEGAL_STATUS_KEY, next);
      setAccepted(false);
      setAdult(false);
    },
    onError: (e) => setError(describeError(e)),
  });

  const needs = data?.requiredTermsVersion && !data.termsSatisfied && data.currentTermsVersion;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!data?.currentTermsVersion) return;
    accept.mutate({
      acceptedTermsVersion: accepted ? data.currentTermsVersion : undefined,
      adultConfirmed: adult,
      privacyNoticeVersion: latestVersion(LEGAL_REGISTRY, "privacy").version,
      kvkkNoticeVersion: latestVersion(LEGAL_REGISTRY, "kvkk").version,
      locale,
    });
  };

  return (
    <Panel aria-labelledby="kosullar-baslik" id="kosullar">
      <PanelTitle id="kosullar-baslik">{t.app.legal.panelTitle}</PanelTitle>
      <ul className="mt-3 flex flex-col gap-1 text-sm">
        {(["privacy", "kvkk", "terms", "cookies", "community"] as const).map((doc) => (
          <li key={doc}>
            <Link to={legalPath(doc, locale)} className="rounded-sm text-accent underline underline-offset-4">
              {t.app.legal.docNames[doc]}
            </Link>
          </li>
        ))}
        <li>
          <Link
            to={LEGAL_INDEX[locale === "tr" ? "en" : "tr"]}
            lang={locale === "tr" ? "en" : "tr"}
            hrefLang={locale === "tr" ? "en" : "tr"}
            onClick={() => setLocale(locale === "tr" ? "en" : "tr")}
            className="rounded-sm text-accent underline underline-offset-4"
          >
            {t.app.legal.english}
          </Link>
        </li>
      </ul>
      <p className="mt-3 text-muted text-xs">{t.app.legal.noticesInfo}</p>
      <div className="mt-4 flex flex-col gap-3 text-sm text-secondary">
        {status.isPending ? <Spinner /> : null}
        {data && !data.requiredTermsVersion ? <p>{t.app.legal.noApproved}</p> : null}
        {data?.acceptedTermsVersion && data.acceptedAt ? (
          <p>{t.app.legal.acceptedVersion(data.acceptedTermsVersion, date(data.acceptedAt))}</p>
        ) : null}
        {data?.requiredTermsVersion && !data.acceptedTermsVersion ? <p>{t.app.legal.noRecord}</p> : null}
        {data?.termsSatisfied && data.requiredTermsVersion ? <p>{t.app.legal.satisfied}</p> : null}
        {needs ? (
          <form onSubmit={submit} className="flex flex-col gap-1" noValidate>
            <Checkbox
              name="terms"
              checked={accepted}
              onChange={(e) => setAccepted(e.target.checked)}
              label={
                <>
                  {t.app.legal.acceptTermsBefore}
                  <Link to={legalPath("terms", locale, data.currentTermsVersion ?? undefined)} className="underline">
                    {t.app.legal.acceptTermsLinkText}
                  </Link>
                  {t.app.legal.acceptTermsAfter(data.currentTermsVersion ?? "")}
                </>
              }
            />
            <Checkbox
              name="adult"
              checked={adult}
              onChange={(e) => setAdult(e.target.checked)}
              label={t.app.auth.adult}
              help={t.app.auth.adultHelp}
            />
            {error ? <Notice tone="error">{error}</Notice> : null}
            <Button type="submit" busy={accept.isPending} className="mt-2 self-start">
              {t.app.legal.accept}
            </Button>
          </form>
        ) : null}
      </div>
    </Panel>
  );
}
