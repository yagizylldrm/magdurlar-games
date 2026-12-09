import { contact, ol, p, review, section, ul } from "../dsl.ts";
import type { VersionContent } from "../types.ts";

/** Data subject requests. Extends the existing public contact page: the same contact block, plus the procedure. */
export const requests: VersionContent = {
  tr: {
    title: "Veri talepleri",
    lead: "Verilerinle ilgili haklarını nasıl kullanırsın: hesabından kendi başına, ya da bize e-postayla. Bu sayfa hesap açmadan da erişilebilir.",
    sections: [
      section(
        "hesap",
        "Hesabından kendin yapabileceklerin",
        ul(
          'Verilerini JSON dosyası olarak indir (Profil sayfası, "Verilerini indir").',
          "Görünen adını ve kullanıcı adını değiştir.",
          "Açık oturumlarını gör ve kapat.",
          "Hesabını sil: hesabın, şifre özetin ve oturumların silinir; oynadığın oyunların kayıtları diğer oyuncular için kalır, yerine rastgele bir yer tutucu yazılır. Bu tam anonimlik değildir; yedekler ve günlükler hemen silinmez.",
        ),
        p(
          "İndirdiğin dosya yasal erişim hakkının tamamı yerine geçmez. Hamle ayrıntıları ve gizli oyun bilgileri dosyada yer almaz; bunları e-postayla isteyebilirsin.",
        ),
      ),
      section("eposta", "E-postayla talep", contact),
      section(
        "yontem",
        "Talebin nasıl işlenir",
        ol(
          "Talebini al ve kaydet. Şifreni veya kimlik belgeni göndermeni istemeyiz.",
          "Hesabın sana ait olduğunu anlamak için gerekirse hesapla ilgili birkaç soru sorarız. Doğrulayamazsak bunu sana söyleriz.",
          "Talebini en geç otuz gün içinde (KVKK m.13) yanıtlamayı hedefleriz; GDPR kapsamında bir ay.",
          "Yanıtta ne yaptığımızı veya neden yapmadığımızı açıklarız. Yasal bir saklama yükümlülüğü veya başka bir hukuki sebep varsa talep reddedilebilir veya ertelenebilir.",
        ),
        review(
          "Başvuru kanalı, kimlik doğrulama (L-18), yanıt süreleri ve kayıt tutma süresi (L-14) hukuk danışmanıyla netleştirilecek.",
        ),
      ),
      section(
        "sikayet",
        "Şikâyet",
        p(
          "Yanıttan memnun kalmazsan Kişisel Verileri Koruma Kurulu'na (KVKK m.14) veya bulunduğun yerdeki veri koruma otoritesine şikâyet edebilirsin.",
        ),
      ),
    ],
  },
  en: {
    title: "Personal data requests",
    lead: "How to exercise your rights over your data: yourself from your account, or by email. This page is available without an account.",
    sections: [
      section(
        "account",
        "What you can do yourself from your account",
        ul(
          'Download your data as a JSON file (Profile page, "Download your data").',
          "Change your display name and username.",
          "See and end your open sessions.",
          "Delete your account: your account, password hash and sessions are deleted; records of games you played stay for the other players, with a random placeholder in your place. This is not full anonymity; backups and logs are not erased at once.",
        ),
        p(
          "The file you download does not replace the full statutory right of access. The detail of individual moves and hidden game information is not in it; you can ask for them by email.",
        ),
      ),
      section("email", "Requests by email", contact),
      section(
        "procedure",
        "How your request is handled",
        ol(
          "We receive and log your request. We never ask you to send your password or an identity document.",
          "If needed we ask a few questions about the account, only to understand that it is yours. If we cannot verify the request we tell you.",
          "We aim to answer within thirty days (KVKK Art. 13) and, under GDPR, within one month.",
          "The answer explains what we did or why we did not. If a legal retention duty or another legal ground applies, a request may be refused or postponed.",
        ),
        review(
          "The request channel, identity verification (L-18), response times and the record-keeping period (L-14) are to be settled with counsel.",
        ),
      ),
      section(
        "complaint",
        "Complaints",
        p(
          "If you are not satisfied with the answer you may complain to the Personal Data Protection Board (KVKK Art. 14) or to the data-protection authority where you live.",
        ),
      ),
    ],
  },
};
