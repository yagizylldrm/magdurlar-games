import { useLocale } from "@/i18n/index.ts";
import { LegalContact } from "@/legal/render.tsx";

/** How to reach us about personal data. Shown on a public page and in the signed-in account area. */
export function ContactDetails() {
  return <LegalContact locale={useLocale()} />;
}
