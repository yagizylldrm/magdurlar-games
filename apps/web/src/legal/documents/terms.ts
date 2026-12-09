import { contact, ol, p, review, section, ul } from "../dsl.ts";
import type { VersionContent } from "../types.ts";

/**
 * Terms of Service, first draft. Deliberately silent on governing law, venue, arbitration and any limit on
 * liability: those need legal review (L-16). Nothing here limits a right the law gives you.
 */
export const terms: VersionContent = {
  tr: {
    title: "Kullanım Koşulları",
    lead: "Mağdurlar Oyun'u kullanırken uyulacak kurallar. Kayıt olurken bu koşulları ayrı bir kutuyla kabul edersin. Gizlilik Politikası ve KVKK Aydınlatma Metni bilgilendirme metinleridir; onların kabulü istenmez.",
    sections: [
      section(
        "taraflar",
        "Hizmet ve kimler sunar",
        p(
          "Mağdurlar Oyun, tarayıcıda oynanan ücretsiz bir çok oyunculu kart ve masa oyunları hizmetidir. Hizmet Mağdurlar ekibi tarafından birlikte işletilmektedir; yasal kimlik ve iletişim bilgileri Gizlilik Politikası'nda yapılandırıldığında gösterilir.",
        ),
        review("Hizmeti sunan tarafın yasal kimliği netleşmeden bu koşullar yürürlüğe giremez (O-1, O-2)."),
      ),
      section(
        "yas",
        "Yaş sınırı",
        p(
          "Hizmeti kullanmak için en az 18 yaşında olmalısın. Kayıtta yaşını kendin beyan edersin; bu beyan yaşın kanıtı değildir ve yaşın doğrulanmaz. Reşit olmadığını öğrenirsek hesabı kapatabiliriz.",
        ),
        review("Yaş sınırı ve doğrulama yaklaşımı hukuk danışmanıyla değerlendirilecek (L-10, L-11)."),
      ),
      section(
        "hesap",
        "Hesap ve güvenlik",
        ul(
          "Şifreni gizli tut; hesabında olan her şeyden sen sorumlusun. Başkasının hesabını kullanma.",
          "E-posta adresi toplamıyoruz; bu yüzden şifre sıfırlama yoktur. Şifreni unutursan hesabına erişemeyebilirsin.",
          "Hesabına yetkisiz erişim olduğunu düşünüyorsan Profil sayfasından oturumları kapat ve şifreni değiştir.",
          "Hesabını, oturumunu veya oyun sonuçlarını satma, devretme veya satın alma.",
        ),
      ),
      section(
        "isim",
        "Kullanıcı adı ve görünen ad",
        ul(
          'Kullanıcı adı 3–20 karakterdir; küçük Latin harfleri, rakam, alt çizgi ve nokta içerebilir (sonda nokta ve art arda iki nokta olamaz). "admin" ve "magdurlar" gibi bazı adlar ayrılmıştır.',
          "Görünen ad 1–32 karakterdir; her yazı sisteminden harf, rakam, boşluk ve sınırlı noktalama içerebilir.",
          "Başkasını taklit eden, hakaret, nefret veya cinsel içerik taşıyan ya da kişisel bilgi (gerçek adın veya adresin gibi) ifşa eden adlar kullanma. Görünen adın diğer oyunculara gösterilir.",
        ),
      ),
      section(
        "davranis",
        "Oyunlarda ve masalarda davranış",
        p("Ayrıntılar Topluluk Kuralları'nda; bu koşulların parçasıdır. Özetle:"),
        ul(
          "Hile yapma: otomasyon, betik, hata sömürme, oyunun gizli bilgilerine yetkisiz erişim, birlikte hile (danışıklı oyun) yasaktır.",
          "Taciz, tehdit, nefret söylemi ve diğer oyuncuları rahatsız eden davranışlar yasaktır.",
          "Adil oyna: oyunu bilerek terk etme veya geciktirme yoluyla başkalarının oyununu bozma.",
        ),
      ),
      section(
        "para",
        "Gerçek para ve bahis yok",
        p(
          "Hizmet ücretsizdir ve gerçek para, sanal para birimi veya ödül içermez. Hizmeti bahis, kumar, para ya da değerli bir şey karşılığı oyun oynamak için kullanamazsın; oyun sonucu üzerinden anlaşma yapamaz, sonuç satamaz veya satın alamazsın.",
        ),
      ),
      section(
        "erisim",
        "Hizmetin kullanılabilirliği",
        p(
          "Hizmeti kesintisiz sunmayı hedefleriz ancak bakım, arıza veya diğer sebeplerle kesintiler olabilir; sürekli erişim garanti edilmez. Oyunlar yarıda kalırsa sonuç kaydedilmeyebilir. Hizmeti değiştirebilir veya sonlandırabiliriz.",
        ),
        review("Sorumluluk sınırlaması bilerek yazılmamıştır; hukuk danışmanı tarafından değerlendirilecek (L-16)."),
      ),
      section(
        "kisitlama",
        "Hesap kısıtlaması ve sonlandırma",
        p(
          "Bu koşulları veya Topluluk Kuralları'nı ihlal eden hesapları kısıtlayabilir veya kapatabiliriz. Şu anda hizmette şikâyet etme veya otomatik denetim aracı yoktur; müdahale, işletenlerin elle ve vaka bazında yaptığı bir işlemdir ve her davranışın izleneceği anlamına gelmez. Hesabını istediğin zaman Profil sayfasından silebilirsin.",
        ),
        review("Kısıtlama usulü, itiraz yolu ve bildirim hukuk danışmanıyla netleştirilecek."),
      ),
      section(
        "gizlilik",
        "Gizlilik ve veri sahibi hakları",
        p(
          "Kişisel verilerinin nasıl işlendiği Gizlilik Politikası ve KVKK Aydınlatma Metni'nde anlatılır. Verilerine erişme, düzeltme, silme ve diğer haklarını kullanma yolları Veri talepleri sayfasındadır. Bu koşullar, kanunun sana tanıdığı hiçbir hakkı sınırlamaz.",
        ),
      ),
      section(
        "degisiklik",
        "Koşullarda değişiklik",
        ol(
          "Bu koşulların her sürümü sürüm numarası ve tarihiyle saklanır; yürürlüğe girmiş bir sürümün anlamı sessizce değiştirilmez.",
          "Esaslı bir değişiklikte, yürürlüğe girdiğinde hesabında bildirilir ve yeni masa kurmak veya masaya katılmak için yeni sürümü kabul etmen istenir. Bu sırada verilerini indirebilir, hesabını silebilir ve çıkış yapabilirsin; bunlar kabule bağlı değildir. Devam eden oyunların kesilmez.",
          "Yalnızca açıklık veya yazım düzeltmesi gibi esaslı olmayan değişiklikler için yeniden kabul istenmez; bilgilendirme yapılır.",
        ),
      ),
      section(
        "iletisim",
        "İletişim ve şikâyet",
        p(
          "Kişisel verilerle ilgili konularda aşağıdaki adrese yazabilirsin. Diğer şikâyetler için ayrı bir iletişim kanalı henüz belirlenmemiştir.",
        ),
        contact,
        review("Genel iletişim ve şikâyet kanalı yayından önce sahibi tarafından belirlenmelidir (O-2)."),
      ),
      section(
        "hukuk",
        "Uygulanacak hukuk ve yetki",
        review(
          "Uygulanacak hukuk, yetkili mahkeme ve uyuşmazlık çözümü bilerek yazılmamıştır; hukuk danışmanı değerlendirecek (L-16). Zorunlu tüketici ve kişisel veri hükümleri saklıdır.",
        ),
      ),
    ],
  },
  en: {
    title: "Terms of Service",
    lead: "The rules for using Mağdurlar Oyun. At registration you accept these Terms with a separate checkbox. The Privacy Policy and the KVKK Information Notice are information texts; you are not asked to accept them.",
    sections: [
      section(
        "parties",
        "The service and who provides it",
        p(
          "Mağdurlar Oyun is a free multiplayer card and board-game service played in the browser. It is operated jointly by the Mağdurlar team; the legal identity and contact details are shown in the Privacy Policy once configured.",
        ),
        review("These Terms cannot take effect until the legal identity of the provider is settled (O-1, O-2)."),
      ),
      section(
        "age",
        "Minimum age",
        p(
          "You must be at least 18 to use the service. At registration you declare your age yourself; the declaration is not proof of age and your age is not verified. If we learn that you are not an adult we may close the account.",
        ),
        review("The age limit and verification approach are to be assessed with counsel (L-10, L-11)."),
      ),
      section(
        "account",
        "Your account and its security",
        ul(
          "Keep your password secret; you are responsible for what happens on your account. Do not use anyone else's account.",
          "We do not collect an email address, so there is no password reset. If you forget your password you may lose access to your account.",
          "If you think someone has accessed your account without permission, end your sessions on the Profile page and change your password.",
          "Do not sell, transfer or buy accounts, sessions or game outcomes.",
        ),
      ),
      section(
        "names",
        "Usernames and display names",
        ul(
          'A username is 3–20 characters and may contain lowercase Latin letters, digits, underscore and dot (no dot at the end, no two dots in a row). Some names such as "admin" and "magdurlar" are reserved.',
          "A display name is 1–32 characters and may contain letters of any script, digits, spaces and limited punctuation.",
          "Do not use names that impersonate someone, contain insults, hate or sexual content, or disclose personal information such as your real name or address. Your display name is shown to other players.",
        ),
      ),
      section(
        "conduct",
        "Conduct in games and at tables",
        p("The details are in the Community Guidelines, which are part of these Terms. In short:"),
        ul(
          "Do not cheat: automation, scripts, exploiting bugs, unauthorised access to a game's hidden information and collusion are forbidden.",
          "Harassment, threats, hate speech and other behaviour that disturbs other players are forbidden.",
          "Play fairly: do not spoil others' games by deliberately abandoning or stalling.",
        ),
      ),
      section(
        "money",
        "No real money and no wagering",
        p(
          "The service is free and involves no real money, virtual currency or prizes. You may not use it to bet, gamble or play for money or anything of value; you may not agree on, sell or buy game results.",
        ),
      ),
      section(
        "availability",
        "Availability",
        p(
          "We aim to keep the service available but there may be interruptions for maintenance, faults or other reasons; continuous access is not guaranteed. If a game is interrupted its result may not be recorded. We may change or end the service.",
        ),
        review("A limitation of liability is deliberately not drafted; counsel will assess it (L-16)."),
      ),
      section(
        "restriction",
        "Restricting and ending accounts",
        p(
          "We may restrict or close accounts that break these Terms or the Community Guidelines. At present the service has no in-app reporting or automated moderation tool; any action is taken manually by the operators case by case, and this does not mean that all behaviour is monitored. You can delete your account at any time on the Profile page.",
        ),
        review("The restriction procedure, appeal route and notice are to be settled with counsel."),
      ),
      section(
        "privacy",
        "Privacy and data-subject rights",
        p(
          "How your personal data is processed is explained in the Privacy Policy and the KVKK Information Notice. How to access, correct, erase and exercise your other rights is on the Data requests page. These Terms do not limit any right the law gives you.",
        ),
      ),
      section(
        "changes",
        "Changes to these Terms",
        ol(
          "Every version of these Terms is kept with its version number and date; the meaning of a version that took effect is never edited silently.",
          "For a material change, you are told in your account when it takes effect and are asked to accept the new version before you create or join a table. Meanwhile you can still download your data, delete your account and sign out; none of that depends on acceptance. Games in progress are not cut off.",
          "For non-material changes such as clarifications or corrections, no new acceptance is requested; you are informed.",
        ),
      ),
      section(
        "contact",
        "Contact and complaints",
        p(
          "For anything about personal data write to the address below. A separate contact channel for other complaints has not been set up yet.",
        ),
        contact,
        review("A general contact and complaint channel must be set by the owner before publication (O-2)."),
      ),
      section(
        "law",
        "Governing law and jurisdiction",
        review(
          "Governing law, jurisdiction and dispute resolution are deliberately not drafted; counsel will assess them (L-16). Mandatory consumer and data-protection provisions are unaffected.",
        ),
      ),
    ],
  },
};
