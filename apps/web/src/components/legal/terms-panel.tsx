import { LEGAL_REGISTRY, latestVersion } from "@magdurlar/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/field.tsx";
import { Notice, Spinner } from "@/components/ui/notice.tsx";
import { Panel, PanelTitle } from "@/components/ui/panel.tsx";
import { legalPath } from "@/legal/paths.ts";
import { api } from "@/lib/api.ts";
import { describeError } from "@/lib/errors.ts";
import { LEGAL_STATUS_KEY, useLegalStatus } from "./use-legal-status.ts";

const dateFormat = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long" });

/** Legal documents, and (only when an approved version is in force) the Terms acceptance. */
export function TermsPanel() {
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
      locale: "tr",
    });
  };

  return (
    <Panel aria-labelledby="kosullar-baslik" id="kosullar">
      <PanelTitle id="kosullar-baslik">Yasal metinler</PanelTitle>
      <ul className="mt-3 flex flex-col gap-1 text-sm">
        {(
          [
            ["privacy", "Gizlilik Politikası"],
            ["kvkk", "KVKK Aydınlatma Metni"],
            ["terms", "Kullanım Koşulları"],
            ["cookies", "Çerez ve Tarayıcı Depolama Politikası"],
            ["community", "Topluluk Kuralları"],
          ] as const
        ).map(([doc, label]) => (
          <li key={doc}>
            <Link to={legalPath(doc, "tr")} className="rounded-sm text-accent underline underline-offset-4">
              {label}
            </Link>
          </li>
        ))}
        <li>
          <Link to="/en/legal" lang="en" hrefLang="en" className="rounded-sm text-accent underline underline-offset-4">
            English
          </Link>
        </li>
      </ul>
      <p className="mt-3 text-muted text-xs">
        Gizlilik Politikası ve KVKK Aydınlatma Metni bilgilendirme metinleridir; onay istenmez.
      </p>
      <div className="mt-4 flex flex-col gap-3 text-sm text-secondary">
        {status.isPending ? <Spinner /> : null}
        {data && !data.requiredTermsVersion ? (
          <p>Şu anda kabul etmen gereken onaylı bir Kullanım Koşulları sürümü yok.</p>
        ) : null}
        {data?.acceptedTermsVersion && data.acceptedAt ? (
          <p>
            Kabul ettiğin sürüm: {data.acceptedTermsVersion} ({dateFormat.format(new Date(data.acceptedAt))}).
          </p>
        ) : null}
        {data?.requiredTermsVersion && !data.acceptedTermsVersion ? (
          <p>Bu hesap için kayıtlı bir koşullar kabulü yok.</p>
        ) : null}
        {data?.termsSatisfied && data.requiredTermsVersion ? <p>Güncel koşullar kabul edilmiş.</p> : null}
        {needs ? (
          <form onSubmit={submit} className="flex flex-col gap-1" noValidate>
            <Checkbox
              name="terms"
              checked={accepted}
              onChange={(e) => setAccepted(e.target.checked)}
              label={
                <>
                  <Link to={legalPath("terms", "tr", data.currentTermsVersion ?? undefined)} className="underline">
                    Kullanım Koşulları
                  </Link>
                  'nı (sürüm {data.currentTermsVersion}) okudum ve kabul ediyorum.
                </>
              }
            />
            <Checkbox
              name="adult"
              checked={adult}
              onChange={(e) => setAdult(e.target.checked)}
              label="En az 18 yaşında olduğumu beyan ederim."
              help="Bu bir beyandır; yaşın doğrulanmaz."
            />
            {error ? <Notice tone="error">{error}</Notice> : null}
            <Button type="submit" busy={accept.isPending} className="mt-2 self-start">
              Kabul et
            </Button>
          </form>
        ) : null}
      </div>
    </Panel>
  );
}
