import { describe, expect, test } from "bun:test";
import {
  findVersion,
  inForce,
  LEGAL_DOCUMENTS,
  LEGAL_REGISTRY,
  latestVersion,
  launchBlockers,
  type OperatorConfig,
  OperatorConfigSchema,
  type PolicyRegistry,
  type PolicyVersion,
  presentedVersions,
  requiredTermsVersion,
  satisfiesTerms,
  toPublicOperator,
  validateRegistry,
} from "../src/legal.ts";

const NOW = new Date("2026-06-01T00:00:00.000Z");

const approved = (version: string, reacceptance: boolean, effectiveAt = "2026-01-01T00:00:00.000Z"): PolicyVersion => ({
  version,
  status: "approved",
  approvedAt: effectiveAt,
  publishedAt: effectiveAt,
  effectiveAt,
  reacceptance,
  contentHash: "b".repeat(64),
  summary: { tr: "x", en: "x" },
});

function registryWith(terms: readonly PolicyVersion[]): PolicyRegistry {
  const one = [approved("2026-01-01", true)];
  const base = { privacy: one, kvkk: one, cookies: one, community: one, requests: one };
  return { ...base, terms };
}

function operator(): OperatorConfig {
  return OperatorConfigSchema.parse({
    schemaVersion: 1,
    controller: {
      legalName: "Fictional Games A.Ş.",
      legalForm: "company",
      address: { lines: ["1 Fictional Street"], postalCode: "00000", city: "Fictional City", country: "Türkiye" },
    },
    transferSafeguards: {
      tr: "Onaylı aktarım mekanizması (test verisi).",
      en: "Approved transfer mechanism (test data).",
    },
    counselReview: { reviewedOn: "2026-01-01", reference: "ref-1" },
  });
}

describe("registry", () => {
  test("the shipped registry is structurally valid and approves nothing", () => {
    expect(validateRegistry(LEGAL_REGISTRY)).toEqual([]);
    for (const doc of LEGAL_DOCUMENTS) {
      for (const v of LEGAL_REGISTRY[doc]) {
        expect(v.status).toBe("draft");
        expect(v.effectiveAt).toBeNull();
      }
      expect(inForce(LEGAL_REGISTRY, doc, NOW)).toBeNull();
    }
    expect(requiredTermsVersion(LEGAL_REGISTRY, NOW)).toBeNull();
  });

  test("structural problems are reported", () => {
    const broken = registryWith([
      { ...approved("2026-02-01", true), contentHash: null },
      { ...approved("2026-02-01", true) },
      { ...approved("2026-01-15", false), effectiveAt: "not a date" },
      { ...approved("2026-03-01", true), status: "draft" },
    ]);
    const problems = validateRegistry(broken).join("\n");
    expect(problems).toContain("approved needs contentHash");
    expect(problems).toContain("duplicate version");
    expect(problems).toContain("ascending order");
    expect(problems).toContain("approved needs effectiveAt");
    expect(problems).toContain("a draft cannot carry approval dates");
  });

  test("only terms may require renewed acceptance", () => {
    const registry = {
      ...registryWith([approved("2026-01-01", true)]),
      privacy: [approved("2026-01-01", true), approved("2026-03-01", true)],
    };
    expect(validateRegistry(registry).join()).toContain("only terms can require acceptance");
  });

  test("an approved version takes effect on its date, not before", () => {
    const registry = registryWith([
      approved("2026-01-01", true),
      approved("2026-09-01", true, "2026-09-01T00:00:00.000Z"),
    ]);
    expect(inForce(registry, "terms", NOW)?.version).toBe("2026-01-01");
    expect(inForce(registry, "terms", new Date("2026-09-01T00:00:00.000Z"))?.version).toBe("2026-09-01");
    expect(latestVersion(registry, "terms").version).toBe("2026-09-01");
    expect(findVersion(registry, "terms", "1999-01-01")).toBeNull();
    expect(presentedVersions(registry).terms).toBe("2026-09-01");
  });
});

describe("renewed acceptance", () => {
  const registry = registryWith([
    approved("2026-01-01", true, "2026-01-01T00:00:00.000Z"),
    approved("2026-03-01", false, "2026-03-01T00:00:00.000Z"),
    approved("2026-05-01", true, "2026-05-01T00:00:00.000Z"),
    approved("2026-05-20", false, "2026-05-20T00:00:00.000Z"),
  ]);

  test("the required version is the newest material one in force", () => {
    expect(requiredTermsVersion(registry, NOW)).toBe("2026-05-01");
    expect(requiredTermsVersion(registry, new Date("2026-04-01T00:00:00.000Z"))).toBe("2026-01-01");
  });

  test("an informational update does not require anyone to accept again", () => {
    expect(satisfiesTerms(registry, ["2026-05-01"], "2026-05-01")).toBe(true);
    expect(satisfiesTerms(registry, ["2026-05-20"], "2026-05-01")).toBe(true);
    expect(satisfiesTerms(registry, ["2026-03-01"], "2026-05-01")).toBe(false);
    expect(satisfiesTerms(registry, [], "2026-05-01")).toBe(false);
    expect(satisfiesTerms(registry, ["2026-05-01"], "1999-01-01")).toBe(false);
  });

  test("a draft never becomes required", () => {
    const withDraft = registryWith([
      approved("2026-01-01", true),
      { ...approved("2026-07-01", true), status: "draft" },
    ]);
    expect(requiredTermsVersion(withDraft, NOW)).toBe("2026-01-01");
  });
});

describe("launch blockers", () => {
  test("drafts and missing operator details block launch", () => {
    const blockers = launchBlockers(LEGAL_REGISTRY, null, NOW);
    expect(blockers).toContain("operator_config_missing");
    for (const doc of LEGAL_DOCUMENTS) expect(blockers).toContain(`document_not_approved:${doc}`);
  });

  test("an invalid file blocks launch", () => {
    expect(launchBlockers(registryWith([approved("2026-01-01", true)]), "invalid", NOW)).toContain(
      "operator_config_invalid",
    );
  });

  test("approved documents and complete operator details leave nothing", () => {
    expect(launchBlockers(registryWith([approved("2026-01-01", true)]), operator(), NOW)).toEqual([]);
  });

  test("an approved document that is not yet effective blocks launch", () => {
    const later = registryWith([approved("2026-01-01", true, "2027-01-01T00:00:00.000Z")]);
    expect(launchBlockers(later, operator(), NOW)).toEqual(["document_not_effective:terms"]);
  });

  test.each([
    ["Placeholder Ltd.", "operator_placeholder"],
    ["<LEGAL NAME>", "operator_placeholder"],
    ["Example Corp", "operator_placeholder"],
    ["Mağdurlar", "operator_informal_identity"],
    ["magdurlar ekibi", "operator_informal_identity"],
  ])("controller name %p is refused", (legalName, blocker) => {
    const op = { ...operator(), controller: { ...operator().controller, legalName } };
    expect(launchBlockers(registryWith([approved("2026-01-01", true)]), op, NOW)).toContain(blocker as never);
  });

  test("joint controllers need a described arrangement; transfers and counsel review are required", () => {
    const registry = registryWith([approved("2026-01-01", true)]);
    const base = operator();
    const joint = { ...base, jointControllers: [base.controller] };
    expect(launchBlockers(registry, joint, NOW)).toContain("operator_joint_arrangement_missing");
    const { transferSafeguards: _t, counselReview: _c, ...rest } = base;
    const incomplete = launchBlockers(registry, rest as OperatorConfig, NOW);
    expect(incomplete).toContain("operator_transfer_safeguards_missing");
    expect(incomplete).toContain("operator_counsel_review_missing");
  });

  test("blockers are codes, never values", () => {
    const op = { ...operator(), controller: { ...operator().controller, legalName: "Secret Person Placeholder" } };
    expect(JSON.stringify(launchBlockers(LEGAL_REGISTRY, op, NOW))).not.toContain("Secret");
  });
});

describe("operator config", () => {
  test("is strict: unknown keys and an informal-team legal form are rejected", () => {
    const base = operator();
    expect(OperatorConfigSchema.safeParse({ ...base, extra: 1 }).success).toBe(false);
    expect(
      OperatorConfigSchema.safeParse({ ...base, controller: { ...base.controller, legalForm: "informal_team" } })
        .success,
    ).toBe(false);
    expect(
      OperatorConfigSchema.safeParse({ ...base, controller: { ...base.controller, address: { lines: [] } } }).success,
    ).toBe(false);
  });

  test("the public view never carries the counsel reference", () => {
    const view = toPublicOperator(operator());
    expect(JSON.stringify(view)).not.toContain("ref-1");
    expect("counselReview" in view).toBe(false);
  });
});
