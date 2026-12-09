import { z } from "zod";

/**
 * Legal documents, their versions and the operator details they need.
 *
 * Nothing in this file approves a document. A version is `draft` until a person with authority records an
 * approval here, in a reviewed change (docs/phase6/POLICY-VERSIONING.md). Public registration cannot open while
 * a required document is a draft or the operator details are missing (`launchBlockers`).
 */

export const LEGAL_DOCUMENTS = ["privacy", "kvkk", "terms", "cookies", "community", "requests"] as const;
export type LegalDocumentId = (typeof LEGAL_DOCUMENTS)[number];

export const LEGAL_LOCALES = ["tr", "en"] as const;
export type LegalLocale = (typeof LEGAL_LOCALES)[number];

export type PolicyStatus = "draft" | "approved";

export interface PolicyVersion {
  /** ISO date the text was fixed; unique within a document. */
  version: string;
  status: PolicyStatus;
  /** Set only when approved. */
  approvedAt: string | null;
  publishedAt: string | null;
  effectiveAt: string | null;
  /**
   * Terms only: a material change that every existing user has to accept again. Informational versions (typos,
   * clarifications, notice updates) leave it false. The first version of a document is always material.
   */
  reacceptance: boolean;
  /** SHA-256 of the canonical content (tr + en). Required once approved; approved content never changes. */
  contentHash: string | null;
  /** One line per language, shown in the version list. */
  summary: { tr: string; en: string };
}

export type PolicyRegistry = Readonly<Record<LegalDocumentId, readonly PolicyVersion[]>>;

const DRAFT_SUMMARY = {
  tr: "İlk taslak. Hukuki olarak onaylanmamıştır.",
  en: "First draft. Not legally approved.",
} as const;

function firstDraft(): readonly PolicyVersion[] {
  return [
    {
      version: "2026-12-09",
      status: "draft",
      approvedAt: null,
      publishedAt: null,
      effectiveAt: null,
      reacceptance: true,
      contentHash: null,
      summary: DRAFT_SUMMARY,
    },
  ];
}

/** Every document is a draft in this release. */
export const LEGAL_REGISTRY: PolicyRegistry = {
  privacy: firstDraft(),
  kvkk: firstDraft(),
  terms: firstDraft(),
  cookies: firstDraft(),
  community: firstDraft(),
  requests: firstDraft(),
};

/** Documents that must be approved and in force before registration may open. */
export const LAUNCH_REQUIRED_DOCUMENTS: readonly LegalDocumentId[] = LEGAL_DOCUMENTS;

const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const VERSION = /^\d{4}-\d{2}-\d{2}(\.\d+)?$/;

/** Structural rules for a registry; used by tests and at start-up. Returns human-readable problems. */
export function validateRegistry(registry: PolicyRegistry): string[] {
  const problems: string[] = [];
  for (const doc of LEGAL_DOCUMENTS) {
    const versions = registry[doc];
    if (versions.length === 0) problems.push(`${doc}: no version`);
    const seen = new Set<string>();
    let previous = "";
    versions.forEach((v, index) => {
      const at = `${doc}@${v.version}`;
      if (!VERSION.test(v.version)) problems.push(`${at}: version must be a date`);
      if (seen.has(v.version)) problems.push(`${at}: duplicate version`);
      seen.add(v.version);
      if (v.version <= previous) problems.push(`${at}: versions must be in ascending order`);
      previous = v.version;
      if (index === 0 && !v.reacceptance) problems.push(`${at}: the first version is always material`);
      if (v.reacceptance && doc !== "terms" && index > 0) problems.push(`${at}: only terms can require acceptance`);
      if (v.status === "approved") {
        for (const [field, value] of [
          ["approvedAt", v.approvedAt],
          ["publishedAt", v.publishedAt],
          ["effectiveAt", v.effectiveAt],
        ] as const) {
          if (!value || !ISO_DATE_TIME.test(value)) problems.push(`${at}: approved needs ${field}`);
        }
        if (!v.contentHash || !/^[0-9a-f]{64}$/.test(v.contentHash)) problems.push(`${at}: approved needs contentHash`);
        if (v.effectiveAt && v.publishedAt && v.effectiveAt < v.publishedAt) {
          problems.push(`${at}: effective before published`);
        }
      } else if (v.approvedAt || v.publishedAt || v.effectiveAt) {
        problems.push(`${at}: a draft cannot carry approval dates`);
      }
    });
  }
  return problems;
}

export function versionsOf(registry: PolicyRegistry, doc: LegalDocumentId): readonly PolicyVersion[] {
  return registry[doc];
}

/** The newest version, approved or not: what a page and the registration form present. */
export function latestVersion(registry: PolicyRegistry, doc: LegalDocumentId): PolicyVersion {
  const versions = registry[doc];
  const last = versions[versions.length - 1];
  if (!last) throw new Error(`no version of ${doc}`);
  return last;
}

export function findVersion(registry: PolicyRegistry, doc: LegalDocumentId, version: string): PolicyVersion | null {
  return registry[doc].find((v) => v.version === version) ?? null;
}

/** The newest approved version that has taken effect; null while only drafts exist. */
export function inForce(registry: PolicyRegistry, doc: LegalDocumentId, now: Date): PolicyVersion | null {
  const iso = now.toISOString();
  let found: PolicyVersion | null = null;
  for (const v of registry[doc]) {
    if (v.status === "approved" && v.effectiveAt !== null && v.effectiveAt <= iso) found = v;
  }
  return found;
}

/**
 * The terms version an account must have accepted before it may create or join tables: the newest approved,
 * effective version that asks for renewed acceptance. Null means nothing is required (drafts never are).
 */
export function requiredTermsVersion(registry: PolicyRegistry, now: Date): string | null {
  const iso = now.toISOString();
  let required: string | null = null;
  for (const v of registry.terms) {
    if (v.status === "approved" && v.effectiveAt !== null && v.effectiveAt <= iso && v.reacceptance) {
      required = v.version;
    }
  }
  return required;
}

/** Whether accepting `accepted` satisfies `required` (the same version or a later one). */
export function satisfiesTerms(registry: PolicyRegistry, accepted: readonly string[], required: string): boolean {
  const order = registry.terms.map((v) => v.version);
  const need = order.indexOf(required);
  if (need < 0) return false;
  return accepted.some((version) => order.indexOf(version) >= need);
}

/** The versions shown on the registration form and sent back with it. */
export interface PresentedVersions {
  terms: string;
  privacy: string;
  kvkk: string;
}

export function presentedVersions(registry: PolicyRegistry): PresentedVersions {
  return {
    terms: latestVersion(registry, "terms").version,
    privacy: latestVersion(registry, "privacy").version,
    kvkk: latestVersion(registry, "kvkk").version,
  };
}

// ---------------------------------------------------------------------------
// Operator details
// ---------------------------------------------------------------------------

const Text = (max: number) => z.string().trim().min(1).max(max);

const AddressSchema = z.strictObject({
  lines: z.array(Text(200)).min(1).max(5),
  postalCode: Text(20),
  city: Text(100),
  country: Text(100),
});

const PartySchema = z.strictObject({
  legalName: z.string().trim().min(2).max(200),
  /** There is deliberately no "informal team" option: a controller needs a legal identity. */
  legalForm: z.enum(["company", "association", "sole_proprietor", "partnership", "other"]),
  registrationNumber: Text(100).optional(),
  address: AddressSchema,
  representative: z.strictObject({ name: Text(200), role: Text(100) }).optional(),
});

const TwoLanguageText = z.strictObject({
  tr: z.string().trim().min(20).max(3000),
  en: z.string().trim().min(20).max(3000),
});

/**
 * Operator details, read at start-up from the file named by LEGAL_CONFIG_FILE and published in the notices.
 * Real values never belong in the repository; `infrastructure/legal-config.example.json` holds placeholders.
 */
export const OperatorConfigSchema = z.strictObject({
  schemaVersion: z.literal(1),
  controller: PartySchema,
  jointControllers: z.array(PartySchema).max(10).default([]),
  /** The essence of a joint-controller arrangement (GDPR Art. 26(2)); required when there are joint controllers. */
  jointArrangement: TwoLanguageText.optional(),
  /** The transfer mechanism counsel approved for Cloudflare and any other recipient abroad. */
  transferSafeguards: TwoLanguageText.optional(),
  verbis: z
    .strictObject({ status: z.enum(["registered", "exempt", "pending_counsel"]), reference: Text(200).optional() })
    .optional(),
  euUkRepresentative: PartySchema.optional(),
  /** Internal record that counsel reviewed the documents; never published. */
  counselReview: z.strictObject({ reviewedOn: z.iso.date(), reference: Text(200) }).optional(),
});
export type OperatorConfig = z.infer<typeof OperatorConfigSchema>;
export type OperatorParty = z.infer<typeof PartySchema>;

/** What the notices may show: everything except the internal counsel reference. */
export type PublicOperator = Omit<OperatorConfig, "counselReview">;

export function toPublicOperator(config: OperatorConfig): PublicOperator {
  const { counselReview: _internal, ...rest } = config;
  return rest;
}

const PLACEHOLDER = /\b(placeholder|example|changeme|change-me|todo|tbd|lorem ipsum)\b|<[^>]+>|x{4,}/i;
const INFORMAL_NAMES = new Set(
  [
    "mağdurlar",
    "magdurlar",
    "mağdurlar ekibi",
    "magdurlar ekibi",
    "mağdurlar team",
    "magdurlar team",
    "team",
    "ekip",
  ].map((n) => n.toLocaleLowerCase("tr")),
);

function* strings(value: unknown): Generator<string> {
  if (typeof value === "string") yield value;
  else if (Array.isArray(value)) for (const item of value) yield* strings(item);
  else if (value && typeof value === "object") for (const item of Object.values(value)) yield* strings(item);
}

export type LaunchBlocker =
  | "operator_config_missing"
  | "operator_config_invalid"
  | "operator_placeholder"
  | "operator_informal_identity"
  | "operator_joint_arrangement_missing"
  | "operator_transfer_safeguards_missing"
  | "operator_counsel_review_missing"
  | `document_not_approved:${LegalDocumentId}`
  | `document_not_effective:${LegalDocumentId}`
  | "registry_invalid";

/**
 * Everything that must be resolved before public registration may open. Codes only, never values, so the result
 * is safe to log. An empty list is necessary, not sufficient: the owner's explicit launch approval is separate.
 */
export function launchBlockers(
  registry: PolicyRegistry,
  operator: OperatorConfig | null | "invalid",
  now: Date,
): LaunchBlocker[] {
  const blockers: LaunchBlocker[] = [];
  if (validateRegistry(registry).length > 0) blockers.push("registry_invalid");
  if (operator === null) blockers.push("operator_config_missing");
  else if (operator === "invalid") blockers.push("operator_config_invalid");
  else {
    for (const text of strings(operator)) {
      if (PLACEHOLDER.test(text)) {
        blockers.push("operator_placeholder");
        break;
      }
    }
    const parties = [operator.controller, ...operator.jointControllers];
    if (parties.some((p) => INFORMAL_NAMES.has(p.legalName.trim().toLocaleLowerCase("tr")))) {
      blockers.push("operator_informal_identity");
    }
    if (operator.jointControllers.length > 0 && !operator.jointArrangement) {
      blockers.push("operator_joint_arrangement_missing");
    }
    if (!operator.transferSafeguards) blockers.push("operator_transfer_safeguards_missing");
    if (!operator.counselReview) blockers.push("operator_counsel_review_missing");
  }
  for (const doc of LAUNCH_REQUIRED_DOCUMENTS) {
    const latest = registry[doc][registry[doc].length - 1];
    if (latest?.status !== "approved") blockers.push(`document_not_approved:${doc}`);
    else if (!inForce(registry, doc, now)) blockers.push(`document_not_effective:${doc}`);
  }
  return blockers;
}

// ---------------------------------------------------------------------------
// API shapes
// ---------------------------------------------------------------------------

export const LegalLocaleSchema = z.enum(LEGAL_LOCALES);

/** Declarations sent with registration. Everything is checked again on the server. */
export const LegalDeclarationShape = {
  /** Present only when the Terms checkbox is ticked. */
  acceptedTermsVersion: z.string().trim().min(1).max(40).optional(),
  /** Separate self-declaration of being at least 18; never pre-ticked, never proof of age. */
  adultConfirmed: z.boolean().optional(),
  /** The notice versions the person was shown. Information only: no consent is given to them. */
  privacyNoticeVersion: z.string().trim().min(1).max(40).optional(),
  kvkkNoticeVersion: z.string().trim().min(1).max(40).optional(),
  locale: LegalLocaleSchema.optional(),
} as const;

export const AcceptTermsSchema = z.strictObject(LegalDeclarationShape);
export type AcceptTermsInput = z.input<typeof AcceptTermsSchema>;

export interface LegalStatus {
  /** The terms version that must be accepted now; null when nothing is required (no approved version in force). */
  requiredTermsVersion: string | null;
  /** The newest approved terms version in force: the one to read and accept. Null while only drafts exist. */
  currentTermsVersion: string | null;
  /** True when nothing is required or the account has accepted a sufficient version. */
  termsSatisfied: boolean;
  acceptedTermsVersion: string | null;
  acceptedAt: string | null;
  /** Self-declaration made at acceptance. Absent for accounts that never accepted: never inferred. */
  adultDeclared: boolean;
  /** The newest notice versions, for information. Accepting them is not a thing. */
  notices: { privacy: string; kvkk: string };
}

export interface LegalAcceptanceRecord {
  termsVersion: string;
  adultDeclared: boolean;
  privacyNoticeVersion: string | null;
  kvkkNoticeVersion: string | null;
  locale: LegalLocale;
  context: "registration" | "later";
  acceptedAt: string;
}

export interface OperatorResponse {
  /** Present only when the details are configured and valid. */
  operator: PublicOperator | null;
}
