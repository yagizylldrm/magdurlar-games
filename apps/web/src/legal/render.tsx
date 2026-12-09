import { type LegalLocale, type OperatorParty, PRIVACY_CONTACT } from "@magdurlar/shared";
import { useQuery } from "@tanstack/react-query";
import { Notice, Spinner } from "@/components/ui/notice.tsx";
import { api } from "@/lib/api.ts";
import { CHROME, legalForm } from "./chrome.ts";
import type { Block, Section } from "./types.ts";

/** The privacy contact and the kinds of request, in the document's language. */
export function LegalContact({ locale }: { locale: LegalLocale }) {
  const c = CHROME[locale];
  return (
    <div className="flex flex-col gap-3 text-sm text-secondary" lang={c.lang}>
      <p>{c.contactIntro}</p>
      <a
        href={`mailto:${PRIVACY_CONTACT}`}
        className="self-start break-all rounded-sm text-accent underline underline-offset-4"
      >
        {PRIVACY_CONTACT}
      </a>
      <ul className="list-disc pl-5">
        {c.contactKinds.map((kind) => (
          <li key={kind}>{kind}</li>
        ))}
      </ul>
      <h3 className="font-medium text-fg">{c.contactLockedTitle}</h3>
      <p>{c.contactLocked}</p>
      <p>{c.contactNever}</p>
    </div>
  );
}

function Party({ party, locale }: { party: OperatorParty; locale: LegalLocale }) {
  const c = CHROME[locale];
  return (
    <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[12rem_1fr]">
      <dt className="text-muted">{party.legalName}</dt>
      <dd>{legalForm(locale, party.legalForm)}</dd>
      {party.registrationNumber ? (
        <>
          <dt className="text-muted">{c.operatorRegistration}</dt>
          <dd>{party.registrationNumber}</dd>
        </>
      ) : null}
      <dt className="text-muted">{c.operatorAddress}</dt>
      <dd>
        {party.address.lines.join(", ")}, {party.address.postalCode} {party.address.city}, {party.address.country}
      </dd>
      {party.representative ? (
        <>
          <dt className="text-muted">{c.operatorRepresentative}</dt>
          <dd>
            {party.representative.name} ({party.representative.role})
          </dd>
        </>
      ) : null}
    </dl>
  );
}

/** Controller details come from the runtime operator configuration; without them the page says so. */
export function OperatorDetails({ locale }: { locale: LegalLocale }) {
  const c = CHROME[locale];
  const query = useQuery({ queryKey: ["legal-operator"], queryFn: api.legalOperator, staleTime: 5 * 60_000 });
  if (query.isPending) return <Spinner label={c.operatorLoading} />;
  const operator = query.data?.operator;
  if (!operator) return <Notice tone="warning">{c.operatorMissing}</Notice>;
  return (
    <div className="flex flex-col gap-4">
      <Party party={operator.controller} locale={locale} />
      {operator.jointControllers.length > 0 ? (
        <div className="flex flex-col gap-3">
          <h3 className="font-medium text-fg">{c.operatorJoint}</h3>
          {operator.jointControllers.map((party) => (
            <Party key={party.legalName} party={party} locale={locale} />
          ))}
          {operator.jointArrangement ? (
            <>
              <h3 className="font-medium text-fg">{c.operatorArrangement}</h3>
              <p className="text-sm text-secondary">{operator.jointArrangement[locale]}</p>
            </>
          ) : null}
        </div>
      ) : null}
      {operator.transferSafeguards ? (
        <>
          <h3 className="font-medium text-fg">{c.operatorTransfers}</h3>
          <p className="text-sm text-secondary">{operator.transferSafeguards[locale]}</p>
        </>
      ) : null}
    </div>
  );
}

function BlockView({ block, locale, draft }: { block: Block; locale: LegalLocale; draft: boolean }) {
  const c = CHROME[locale];
  switch (block.t) {
    case "p":
      return <p className="text-secondary leading-relaxed">{block.text}</p>;
    case "ul":
      return (
        <ul className="list-disc space-y-1 pl-5 text-secondary leading-relaxed">
          {block.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      );
    case "ol":
      return (
        <ol className="list-decimal space-y-1 pl-5 text-secondary leading-relaxed">
          {block.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ol>
      );
    case "table":
      return (
        <div className="overflow-x-auto rounded-md border border-line">
          <table className="w-full min-w-[32rem] border-collapse text-left text-sm">
            <thead className="bg-table text-fg">
              <tr>
                {block.head.map((cell) => (
                  <th key={cell} scope="col" className="px-3 py-2 font-medium">
                    {cell}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="text-secondary">
              {block.rows.map((row) => (
                <tr key={row[0]} className="border-line border-t align-top">
                  {row.map((cell, index) => (
                    <td key={`${row[0]}-${block.head[index]}`} className="px-3 py-2">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "review":
      // Review notes are for drafts; an approved text must not contain any (checked by a test).
      return draft ? (
        <Notice tone="info">
          <strong className="font-medium">{c.reviewLabel}: </strong>
          {block.text}
        </Notice>
      ) : null;
    case "operator":
      return <OperatorDetails locale={locale} />;
    case "contact":
      return <LegalContact locale={locale} />;
  }
}

export function SectionView({ section, locale, draft }: { section: Section; locale: LegalLocale; draft: boolean }) {
  return (
    <section aria-labelledby={`h-${section.id}`} className="flex flex-col gap-3">
      <h2 id={`h-${section.id}`} className="scroll-mt-20 font-semibold text-2xl text-fg">
        {section.title}
      </h2>
      {section.blocks.map((block, index) => (
        // Blocks are static content in a fixed order, so the position is a stable key.
        // biome-ignore lint/suspicious/noArrayIndexKey: static document structure
        <BlockView key={index} block={block} locale={locale} draft={draft} />
      ))}
    </section>
  );
}
