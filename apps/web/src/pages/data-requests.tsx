import { ContactDetails } from "@/components/account/contact.tsx";
import { usePageTitle } from "@/lib/page-title.ts";
import { accountStrings as t } from "@/lib/strings/account.ts";

/** Public: also for people who cannot sign in. Not a privacy notice. */
export function DataRequestsPage() {
  usePageTitle(t.contact.title);
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="text-3xl">{t.contact.title}</h1>
      <ContactDetails />
    </div>
  );
}
