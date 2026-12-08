import { accountStrings as t } from "@/lib/strings/account.ts";

/** How to reach us about personal data. Shown on a public page and in the signed-in account area. */
export function ContactDetails() {
  return (
    <div className="flex flex-col gap-3 text-sm text-secondary">
      <p>{t.contact.intro}</p>
      <a
        href={`mailto:${t.contact.email}`}
        className="self-start break-all rounded-sm text-accent underline underline-offset-4"
      >
        {t.contact.email}
      </a>
      <ul className="list-disc pl-5">
        {t.contact.kinds.map((kind) => (
          <li key={kind}>{kind}</li>
        ))}
      </ul>
      <h3 className="font-medium text-fg">{t.contact.lockedOutTitle}</h3>
      <p>{t.contact.lockedOut}</p>
      <p>{t.contact.never}</p>
    </div>
  );
}
