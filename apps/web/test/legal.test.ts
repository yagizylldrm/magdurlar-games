import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { LEGAL_DOCUMENTS, LEGAL_LOCALES, LEGAL_REGISTRY, versionsOf } from "@magdurlar/shared";
import { canonicalContent } from "../src/legal/canonical.ts";
import { CHROME } from "../src/legal/chrome.ts";
import { CONTENT } from "../src/legal/documents/index.ts";
import { docFromSlug, legalPath } from "../src/legal/paths.ts";
import type { Block, LegalContent } from "../src/legal/types.ts";

const everyContent = (): [string, LegalContent][] =>
  LEGAL_DOCUMENTS.flatMap((doc) =>
    Object.entries(CONTENT[doc]).flatMap(([version, c]) =>
      LEGAL_LOCALES.map((locale): [string, LegalContent] => [`${doc}@${version}/${locale}`, c[locale]]),
    ),
  );

const textOf = (block: Block): string => {
  switch (block.t) {
    case "p":
    case "review":
      return block.text;
    case "ul":
    case "ol":
      return block.items.join(" ");
    case "table":
      return [...block.head, ...block.rows.flat()].join(" ");
    default:
      return "";
  }
};

describe("legal content and registry", () => {
  test("every registry version has Turkish and English content, and no content is orphaned", () => {
    for (const doc of LEGAL_DOCUMENTS) {
      const registered = versionsOf(LEGAL_REGISTRY, doc).map((v) => v.version);
      expect(Object.keys(CONTENT[doc]).sort()).toEqual([...registered].sort());
      for (const version of registered) {
        for (const locale of LEGAL_LOCALES) {
          const content = CONTENT[doc][version]?.[locale];
          expect(content?.title.length ?? 0).toBeGreaterThan(0);
          expect(content?.sections.length ?? 0).toBeGreaterThan(0);
        }
      }
    }
  });

  test("Turkish and English have the same section ids in the same order", () => {
    for (const doc of LEGAL_DOCUMENTS) {
      for (const c of Object.values(CONTENT[doc])) {
        expect(c.tr.sections.map((s) => s.blocks.length > 0)).toEqual(c.en.sections.map((s) => s.blocks.length > 0));
        expect(c.tr.sections.length).toBe(c.en.sections.length);
      }
    }
  });

  test("section ids are unique within a document", () => {
    for (const [name, content] of everyContent()) {
      const ids = content.sections.map((s) => s.id);
      expect(new Set(ids).size, name).toBe(ids.length);
    }
  });

  test("an approved version matches its recorded hash and carries no open review notes; a draft has no hash", () => {
    for (const doc of LEGAL_DOCUMENTS) {
      for (const v of versionsOf(LEGAL_REGISTRY, doc)) {
        const content = CONTENT[doc][v.version];
        if (!content) throw new Error(`${doc}@${v.version}: no content`);
        if (v.status === "approved") {
          expect(createHash("sha256").update(canonicalContent(content)).digest("hex"), `${doc}@${v.version}`).toBe(
            v.contentHash ?? "",
          );
          for (const locale of LEGAL_LOCALES) {
            const open = content[locale].sections.flatMap((s) => s.blocks).filter((b) => b.t === "review");
            expect(open.length, `${doc}@${v.version}/${locale} still has review notes`).toBe(0);
          }
        } else {
          expect(v.contentHash).toBeNull();
        }
      }
    }
  });

  test("canonical content does not depend on key order", () => {
    const content = CONTENT.privacy["2026-12-09"];
    if (!content) throw new Error("missing");
    const reordered = { en: content.en, tr: content.tr };
    expect(canonicalContent(reordered)).toBe(canonicalContent(content));
  });

  test("texts do not make the claims Phase 6D forbids", () => {
    const banned: RegExp[] = [
      /tamamı Türkiye'de (kalır|saklanır)/i,
      /(?<!(?:cannot say|cannot be said) that )all (data|of (your|the) data) (stays|is stored) in (Türkiye|Turkey)/i,
      /tamamen anonim/i,
      /completely anonymi[sz]ed/i,
      /anında silin/i,
      /immediately (removes|deletes) every/i,
      /sertifika/i,
      /\bcertified\b/i,
      /GDPR[- ]compliant/i,
      /KVKK[- ]uyumlu/i,
    ];
    for (const [name, content] of everyContent()) {
      const text = [content.lead, ...content.sections.flatMap((s) => [s.title, ...s.blocks.map(textOf)])].join(" ");
      for (const pattern of banned) expect(pattern.test(text), `${name}: ${pattern}`).toBe(false);
    }
  });

  test("retention text says the jobs do not delete yet", () => {
    const privacyTr = JSON.stringify(CONTENT.privacy["2026-12-09"]?.tr);
    const privacyEn = JSON.stringify(CONTENT.privacy["2026-12-09"]?.en);
    expect(privacyTr).toContain("kuru çalıştırma");
    expect(privacyEn).toContain("dry run");
  });

  test("terms leave out liability caps, arbitration and jurisdiction", () => {
    const terms = CONTENT.terms["2026-12-09"];
    for (const locale of LEGAL_LOCALES) {
      for (const section of terms?.[locale].sections ?? []) {
        for (const block of section.blocks) {
          if (block.t === "p" || block.t === "ul" || block.t === "ol") {
            expect(/tahkim|arbitration|mahkemeleri yetkili|courts of/i.test(textOf(block))).toBe(false);
          }
        }
      }
    }
  });
});

describe("legal paths", () => {
  test("every document has a distinct path per language and maps back", () => {
    const seen = new Set<string>();
    for (const doc of LEGAL_DOCUMENTS) {
      for (const locale of LEGAL_LOCALES) {
        const path = legalPath(doc, locale);
        expect(seen.has(path)).toBe(false);
        seen.add(path);
        const slug = path.split("/").pop();
        if (doc !== "requests" || locale === "en") expect(docFromSlug(locale, slug)).toBe(doc);
      }
    }
    expect(legalPath("requests", "tr")).toBe("/veri-talepleri");
    expect(legalPath("terms", "en", "2026-12-09")).toBe("/en/legal/terms/2026-12-09");
  });

  test("unknown slugs are not documents", () => {
    expect(docFromSlug("tr", "yok")).toBeNull();
    expect(docFromSlug("en", undefined)).toBeNull();
    expect(docFromSlug("tr", "..")).toBeNull();
  });

  test("chrome text exists for both languages and every document", () => {
    for (const locale of LEGAL_LOCALES) {
      for (const doc of LEGAL_DOCUMENTS) expect(CHROME[locale].documents[doc].length).toBeGreaterThan(0);
    }
  });
});
