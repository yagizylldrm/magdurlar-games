import { Link } from "react-router";
import { Notice } from "@/components/ui/notice.tsx";
import { useT } from "@/i18n/index.ts";
import { useLegalStatus } from "./use-legal-status.ts";

/**
 * Shown to an existing account when an approved, effective Terms version needs acceptance. It is a banner, not a
 * gate: sign-out, export, deletion and every privacy control stay reachable, and no game is interrupted by it.
 * Nothing appears while only drafts exist (requiredTermsVersion is null).
 */
export function TermsBanner() {
  const t = useT();
  const status = useLegalStatus();
  const data = status.data;
  if (!data?.requiredTermsVersion || data.termsSatisfied) return null;
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-4 sm:px-6">
      <Notice tone="info">
        <p>
          {t.app.legal.bannerText(data.currentTermsVersion ?? data.requiredTermsVersion)}{" "}
          <Link to="/profil#kosullar" className="font-medium underline underline-offset-4">
            {t.app.legal.bannerLink}
          </Link>
        </p>
      </Notice>
    </div>
  );
}
