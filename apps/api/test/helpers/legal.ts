import {
  LEGAL_DOCUMENTS,
  LEGAL_REGISTRY,
  type OperatorConfig,
  type PolicyRegistry,
  type PolicyVersion,
} from "@magdurlar/shared";

const HASH = "a".repeat(64);

/** A registry in which every document has an approved, effective version dated `effectiveAt`. */
export function approvedRegistry(
  effectiveAt = "2026-01-01T00:00:00.000Z",
  extra: Partial<Record<(typeof LEGAL_DOCUMENTS)[number], readonly PolicyVersion[]>> = {},
): PolicyRegistry {
  const approved = (version: string, reacceptance = true): PolicyVersion => ({
    version,
    status: "approved",
    approvedAt: effectiveAt,
    publishedAt: effectiveAt,
    effectiveAt,
    reacceptance,
    contentHash: HASH,
    summary: { tr: "Test sürümü", en: "Test version" },
  });
  const entries = LEGAL_DOCUMENTS.map((doc) => [doc, extra[doc] ?? [approved("2026-01-01")]] as const);
  return Object.fromEntries(entries) as unknown as PolicyRegistry;
}

export { LEGAL_REGISTRY };

/** Fictional operator details for tests. Not a real organisation. */
export function fictionalOperator(): OperatorConfig {
  return {
    schemaVersion: 1,
    controller: {
      legalName: "Fictional Games Holding A.Ş.",
      legalForm: "company",
      registrationNumber: "0000000000",
      address: { lines: ["1 Fictional Street"], postalCode: "00000", city: "Fictional City", country: "Türkiye" },
    },
    jointControllers: [],
    transferSafeguards: {
      tr: "Aktarım mekanizması hukuk danışmanı tarafından onaylanmıştır (test verisi).",
      en: "The transfer mechanism was approved by counsel (test data).",
    },
    counselReview: { reviewedOn: "2026-01-01", reference: "fictional-reference-1" },
  };
}
