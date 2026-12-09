import { LEGAL_DOCUMENTS, type LegalDocumentId, type LegalLocale } from "@magdurlar/shared";

/**
 * Wording around the documents (navigation, draft notice, labels). Document text itself lives in
 * `documents/`. Only the legal pages are bilingual in this phase; the application is not localised yet.
 */
interface Chrome {
  lang: string;
  indexTitle: string;
  indexLead: string;
  nav: string;
  documents: Record<LegalDocumentId, string>;
  draftTitle: string;
  draftBody: string;
  draftBadge: string;
  approvedBadge: string;
  version: string;
  effective: string;
  notEffectiveYet: string;
  published: string;
  contents: string;
  history: string;
  historyEmpty: string;
  currentVersion: string;
  summary: string;
  viewVersion: string;
  switchTo: { label: string; lang: string };
  reviewLabel: string;
  operatorMissing: string;
  operatorLegalForm: string;
  operatorRegistration: string;
  operatorAddress: string;
  operatorRepresentative: string;
  operatorJoint: string;
  operatorArrangement: string;
  operatorLoading: string;
  operatorTransfers: string;
  notFound: string;
  turkishPrevails: string;
  contactIntro: string;
  contactKinds: readonly string[];
  contactLockedTitle: string;
  contactLocked: string;
  contactNever: string;
  footerLegal: string;
  footerRequests: string;
  statusDraft: string;
  statusApproved: string;
}

const legalForms: Record<LegalLocale, Record<string, string>> = {
  tr: {
    company: "Şirket",
    association: "Dernek",
    sole_proprietor: "Şahıs işletmesi",
    partnership: "Adi ortaklık",
    other: "Diğer",
  },
  en: {
    company: "Company",
    association: "Association",
    sole_proprietor: "Sole proprietor",
    partnership: "Partnership",
    other: "Other",
  },
};

export const legalForm = (locale: LegalLocale, form: string): string => legalForms[locale][form] ?? form;

export const CHROME: Record<LegalLocale, Chrome> = {
  tr: {
    lang: "tr",
    indexTitle: "Yasal metinler",
    indexLead:
      "Gizlilik, kullanım koşulları, çerezler ve topluluk kuralları. Bu sayfalara hesap açmadan ve kayıtlar kapalıyken de ulaşabilirsin.",
    nav: "Yasal metinler",
    documents: {
      privacy: "Gizlilik Politikası",
      kvkk: "KVKK Aydınlatma Metni",
      terms: "Kullanım Koşulları",
      cookies: "Çerez ve Tarayıcı Depolama Politikası",
      community: "Topluluk Kuralları",
      requests: "Veri talepleri",
    },
    draftTitle: "Taslak metin",
    draftBody:
      "Bu metin hukuken onaylanmamış bir taslaktır. Yürürlükte olan bir bildirim, sözleşme veya taahhüt değildir; hukuk danışmanı incelemesinden sonra değişebilir.",
    draftBadge: "Taslak",
    approvedBadge: "Onaylı",
    version: "Sürüm",
    effective: "Yürürlük tarihi",
    notEffectiveYet: "Henüz yürürlükte değil",
    published: "Yayın tarihi",
    contents: "İçindekiler",
    history: "Sürüm geçmişi",
    historyEmpty: "Yalnızca bir sürüm var.",
    currentVersion: "En güncel",
    summary: "Değişiklik özeti",
    viewVersion: "Bu sürümü aç",
    switchTo: { label: "English", lang: "en" },
    reviewLabel: "İnceleme gerekli",
    operatorMissing:
      "Veri sorumlusunun yasal kimliği ve adresi henüz yapılandırılmadı. Bu bilgi tamamlanmadan metin yürürlüğe girmez.",
    operatorLegalForm: "Hukuki tür",
    operatorRegistration: "Sicil veya vergi numarası",
    operatorAddress: "Adres",
    operatorRepresentative: "Temsilci",
    operatorJoint: "Birlikte sorumlu olanlar",
    operatorArrangement: "Ortak sorumluluk düzenlemesinin özeti",
    operatorLoading: "Veri sorumlusu bilgileri yükleniyor…",
    operatorTransfers: "Yurt dışı aktarım güvencesi",
    notFound: "Böyle bir metin ya da sürüm yok.",
    turkishPrevails:
      "Türkçe metin esastır; İngilizce metin kolaylık içindir. (Taslak: hangi dilin geçerli olacağı hukuk danışmanıyla netleştirilecek.)",
    contactIntro: "Kişisel verilerinle ilgili her talep için bize e-postayla ulaşabilirsin.",
    contactKinds: [
      "Verilerine erişim",
      "Yanlış bilginin düzeltilmesi",
      "Silme",
      "İşlemenin kısıtlanması",
      "İşlemeye itiraz",
      "Kanunun tanıdığı diğer haklar",
    ],
    contactLockedTitle: "Hesabına giremiyor musun?",
    contactLocked:
      "Şifre sıfırlama yoktur. Yine de aynı adrese yazabilirsin; kullanıcı adını belirt. Talebi yerine getirmeden önce hesabın sana ait olduğunu anlamak için yalnızca hesapla ilgili birkaç soru sorabiliriz. Kimlik belgesi gönderme; istemiyoruz. Doğrulayamazsak bunu sana söyleriz.",
    contactNever: "Şifreni hiçbir zaman e-postayla gönderme.",
    footerLegal: "Yasal metinler",
    footerRequests: "Veri talepleri",
    statusDraft: "Taslak",
    statusApproved: "Onaylı",
  },
  en: {
    lang: "en",
    indexTitle: "Legal documents",
    indexLead:
      "Privacy, terms of service, cookies and community guidelines. These pages are available without an account and while registration is closed.",
    nav: "Legal documents",
    documents: {
      privacy: "Privacy Policy",
      kvkk: "KVKK Information Notice",
      terms: "Terms of Service",
      cookies: "Cookie and Browser Storage Policy",
      community: "Community Guidelines",
      requests: "Data subject requests",
    },
    draftTitle: "Draft text",
    draftBody:
      "This text is a legally unapproved draft. It is not an effective notice, contract or commitment and may change after review by legal counsel.",
    draftBadge: "Draft",
    approvedBadge: "Approved",
    version: "Version",
    effective: "Effective date",
    notEffectiveYet: "Not yet in force",
    published: "Published",
    contents: "Contents",
    history: "Version history",
    historyEmpty: "There is only one version.",
    currentVersion: "Latest",
    summary: "Summary of changes",
    viewVersion: "Open this version",
    switchTo: { label: "Türkçe", lang: "tr" },
    reviewLabel: "Review required",
    operatorMissing:
      "The controller's legal identity and address are not configured yet. This text cannot take effect until they are.",
    operatorLegalForm: "Legal form",
    operatorRegistration: "Registration or tax number",
    operatorAddress: "Address",
    operatorRepresentative: "Representative",
    operatorJoint: "Joint controllers",
    operatorArrangement: "Summary of the joint-controller arrangement",
    operatorLoading: "Loading controller details…",
    operatorTransfers: "Safeguard for transfers abroad",
    notFound: "There is no such document or version.",
    turkishPrevails:
      "The Turkish text prevails; this English text is a courtesy translation. (Draft: which language prevails is to be settled with legal counsel.)",
    contactIntro: "You can write to us by email about anything concerning your personal data.",
    contactKinds: [
      "Access to your data",
      "Correction of inaccurate information",
      "Erasure",
      "Restriction of processing",
      "Objection to processing",
      "Other rights granted by law",
    ],
    contactLockedTitle: "Locked out of your account?",
    contactLocked:
      "There is no password reset. You can still write to the same address and give your username. Before acting on a request we may ask a few questions about the account, only to understand that it is yours. We do not ask for identity documents. If we cannot verify the request we will tell you.",
    contactNever: "Never send your password by email.",
    footerLegal: "Legal documents",
    footerRequests: "Data requests",
    statusDraft: "Draft",
    statusApproved: "Approved",
  },
};

export const DOCUMENT_ORDER: readonly LegalDocumentId[] = LEGAL_DOCUMENTS;
