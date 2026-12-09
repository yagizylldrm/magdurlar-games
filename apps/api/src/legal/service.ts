import type { PrismaClient } from "@magdurlar/database";
import {
  type AcceptTermsInput,
  findVersion,
  inForce,
  type LegalLocale,
  type LegalStatus,
  latestVersion,
  type PolicyRegistry,
  type PresentedVersions,
  presentedVersions,
  requiredTermsVersion,
  satisfiesTerms,
} from "@magdurlar/shared";
import { DomainError } from "../errors.ts";

export interface ValidatedDeclarations {
  termsVersion: string;
  privacyNoticeVersion: string;
  kvkkNoticeVersion: string;
  locale: LegalLocale;
}

/**
 * Terms acceptance and the age self-declaration. The server is the authority: every version the client sends is
 * compared with the registry, and the acceptance time is the database clock. Registry versions of documents that
 * are still drafts can be presented (development, staging) but are never *required* of existing accounts.
 */
export class LegalService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly registry: PolicyRegistry,
    private readonly now: () => Date = () => new Date(),
  ) {}

  presented(): PresentedVersions {
    return presentedVersions(this.registry);
  }

  required(): string | null {
    return requiredTermsVersion(this.registry, this.now());
  }

  /** Registration: both declarations present and every version equal to the one being shown. */
  validateRegistration(input: AcceptTermsInput): ValidatedDeclarations {
    if (!input.acceptedTermsVersion) {
      throw new DomainError("TERMS_NOT_ACCEPTED", "Kullanım Koşulları kabul edilmeden kayıt olunamaz.");
    }
    if (input.adultConfirmed !== true) {
      throw new DomainError("ADULT_DECLARATION_REQUIRED", "Kayıt için 18 yaşında veya daha büyük olmalısın.");
    }
    const shown = this.presented();
    const mismatch =
      input.acceptedTermsVersion !== shown.terms ||
      input.privacyNoticeVersion !== shown.privacy ||
      input.kvkkNoticeVersion !== shown.kvkk;
    if (mismatch) {
      throw new DomainError("POLICY_VERSION_MISMATCH", "Metinler güncellendi. Sayfayı yenileyip tekrar dene.", {
        current: shown,
      });
    }
    return {
      termsVersion: shown.terms,
      privacyNoticeVersion: shown.privacy,
      kvkkNoticeVersion: shown.kvkk,
      locale: input.locale ?? "tr",
    };
  }

  /** The row for a new account. The caller passes its own transaction client or the shared one. */
  async recordRegistration(userId: string, declared: ValidatedDeclarations): Promise<void> {
    await this.prisma.legalAcceptance.create({
      data: {
        userId,
        termsVersion: declared.termsVersion,
        adultDeclared: true,
        privacyNoticeVersion: declared.privacyNoticeVersion,
        kvkkNoticeVersion: declared.kvkkNoticeVersion,
        locale: declared.locale,
        context: "registration",
      },
    });
  }

  async status(userId: string): Promise<LegalStatus> {
    const rows = await this.prisma.legalAcceptance.findMany({
      where: { userId },
      orderBy: { acceptedAt: "desc" },
      select: { termsVersion: true, adultDeclared: true, acceptedAt: true },
    });
    const required = this.required();
    const newest = rows[0] ?? null;
    return {
      requiredTermsVersion: required,
      currentTermsVersion: inForce(this.registry, "terms", this.now())?.version ?? null,
      termsSatisfied:
        required === null ||
        satisfiesTerms(
          this.registry,
          rows.map((r) => r.termsVersion),
          required,
        ),
      acceptedTermsVersion: newest?.termsVersion ?? null,
      acceptedAt: newest?.acceptedAt.toISOString() ?? null,
      adultDeclared: rows.some((r) => r.adultDeclared),
      notices: {
        privacy: latestVersion(this.registry, "privacy").version,
        kvkk: latestVersion(this.registry, "kvkk").version,
      },
    };
  }

  /**
   * An existing account accepts the terms in force. Only possible when an approved version is in force: an
   * acceptance of a draft would be evidence of nothing.
   */
  async accept(userId: string, input: AcceptTermsInput): Promise<LegalStatus> {
    const current = inForce(this.registry, "terms", this.now());
    if (!current) throw new DomainError("TERMS_NOT_EFFECTIVE", "Şu anda kabul edilecek yürürlükte bir koşul yok.");
    if (!input.acceptedTermsVersion) {
      throw new DomainError("TERMS_NOT_ACCEPTED", "Kullanım Koşulları kabul edilmeden devam edilemez.");
    }
    if (input.adultConfirmed !== true) {
      throw new DomainError("ADULT_DECLARATION_REQUIRED", "Devam etmek için 18 yaşında veya daha büyük olmalısın.");
    }
    const stale =
      input.acceptedTermsVersion !== current.version ||
      (input.privacyNoticeVersion !== undefined &&
        !findVersion(this.registry, "privacy", input.privacyNoticeVersion)) ||
      (input.kvkkNoticeVersion !== undefined && !findVersion(this.registry, "kvkk", input.kvkkNoticeVersion));
    if (stale) {
      throw new DomainError("POLICY_VERSION_MISMATCH", "Metinler güncellendi. Sayfayı yenileyip tekrar dene.", {
        currentTermsVersion: current.version,
      });
    }
    // Idempotent: a second tab or a retry changes nothing and keeps the first acceptance time.
    await this.prisma.legalAcceptance.upsert({
      where: { userId_termsVersion: { userId, termsVersion: current.version } },
      create: {
        userId,
        termsVersion: current.version,
        adultDeclared: true,
        privacyNoticeVersion: input.privacyNoticeVersion ?? null,
        kvkkNoticeVersion: input.kvkkNoticeVersion ?? null,
        locale: input.locale ?? "tr",
        context: "later",
      },
      update: {},
    });
    return this.status(userId);
  }

  /** Creating or joining a table needs the required terms. Everything else, privacy controls included, does not. */
  async assertAccepted(userId: string): Promise<void> {
    const required = this.required();
    if (required === null) return;
    const rows = await this.prisma.legalAcceptance.findMany({ where: { userId }, select: { termsVersion: true } });
    if (
      !satisfiesTerms(
        this.registry,
        rows.map((r) => r.termsVersion),
        required,
      )
    ) {
      throw new DomainError(
        "TERMS_REQUIRED",
        "Yeni Kullanım Koşulları'nı kabul etmeden masa kuramaz veya masaya katılamazsın. Profil sayfasından kabul edebilirsin.",
      );
    }
  }
}
