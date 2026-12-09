import { contact, operator, p, review, section, table, ul } from "../dsl.ts";
import type { VersionContent } from "../types.ts";

/** KVKK Aydınlatma Metni, first draft (6698 sayılı Kanun m.10). Turkish is the primary text; English is a courtesy translation. */
export const kvkk: VersionContent = {
  tr: {
    title: "KVKK Aydınlatma Metni",
    lead: "6698 sayılı Kişisel Verilerin Korunması Kanunu'nun 10. maddesi uyarınca hazırlanmış aydınlatma metnidir. Bir onay veya rıza metni değildir; kabul etmen istenmez.",
    sections: [
      section(
        "sorumlu",
        "Veri sorumlusu ve temsilcisi",
        p(
          "Mağdurlar Oyun hizmeti Mağdurlar ekibi tarafından birlikte işletilmektedir. Veri sorumlusunun kimliği ve adresi yapılandırıldığında aşağıda gösterilir.",
        ),
        operator,
        review(
          "Veri sorumlusunun yasal kimliği, VERBİS yükümlülüğü ve (varsa) temsilcisi belirlenmeden yayımlanamaz (O-1, O-2, L-15).",
        ),
      ),
      section(
        "amac",
        "Kişisel verilerin işlenme amaçları",
        ul(
          "Hesabın oluşturulması, kimlik doğrulama ve oturumun sürdürülmesi",
          "Masa kurma, katılma ve oyunların çok oyunculu olarak oynatılması",
          "Bilgi güvenliğinin sağlanması, kötüye kullanımın ve aşırı denemelerin önlenmesi, hata ayıklama",
          "Kullanım Koşulları kabulünün ve 18 yaş beyanının kaydının tutulması",
          "Veri sahibi taleplerinin yanıtlanması ve silme kaydının tutulması",
          "Kanunun gerektirdiği yükümlülüklerin yerine getirilmesi",
        ),
      ),
      section(
        "veriler",
        "İşlenen kişisel veri kategorileri",
        table(
          ["Kategori", "Veriler"],
          ["Kimlik / hesap", "Kullanıcı adı, görünen ad, hesap oluşturma ve güncelleme zamanı, son etkinlik günü"],
          ["Doğrulama", "Şifre özeti (hash); oturum belirteci, oturum zamanları"],
          ["İşlem güvenliği", "IP adresi, tarayıcı bilgisi, istek günlükleri, deneme sayaçları"],
          ["Oyun ve kullanım", "Masa üyeliği, koltuk, çevrimiçi durumu, oyun kayıtları ve sonuçları"],
          [
            "Hukuki işlem",
            "Kullanım Koşulları sürümü, kabul zamanı, 18 yaş beyanı, gösterilen bildirim sürümleri; silme kaydı",
          ],
        ),
        p(
          "Özel nitelikli kişisel veri toplanmaz. Kimlik belgesi, doğum tarihi, gerçek e-posta, konum veya ödeme bilgisi toplanmaz.",
        ),
      ),
      section(
        "yontem",
        "Toplama yöntemi ve hukuki sebepler",
        p(
          "Veriler, kayıt formu, giriş, oyun sırasındaki eylemlerin ve tarayıcının sunucuya iletilmesi yoluyla elektronik ortamda toplanır. Önerilen hukuki sebepler: sözleşmenin kurulması veya ifası (m.5/2-c), veri sorumlusunun meşru menfaati (m.5/2-f), bir hakkın tesisi, kullanılması veya korunması (m.5/2-e) ve hukuki yükümlülük (m.5/2-a, ç). Açık rızaya dayanan bir işleme yoktur.",
        ),
        review("Hukuki sebepler öneridir; hukuk danışmanı onaylamalıdır (L-3, L-4)."),
      ),
      section(
        "aktarim",
        "Kişisel verilerin aktarıldığı alıcılar ve amaçlar",
        ul(
          "Diğer oyuncular: kullanıcı adı, görünen ad, masa bilgisi ve çevrimiçi durumu (oyunun işleyişi için).",
          "Cloudflare, Inc.: sitenin önünde trafiği ileten hizmet sağlayıcı; geçiş sırasında tüm trafiği işler (güvenlik ve iletim amacıyla). Yurt dışı aktarımı niteliğindedir.",
          "Sunucuyu işleten Mağdurlar ekibi üyeleri: hizmetin yürütülmesi ve güvenliği.",
          "Yedekleme depolaması: kullanılması hâlinde yedek saklama amacıyla; sağlayıcı teyit edilecektir.",
          "Yetkili kamu kurumları: kanunen zorunlu olduğunda.",
        ),
        p(
          "Yurt dışına aktarım için m.9 uyarınca kullanılan güvence, yukarıdaki bölümde yapılandırıldığında gösterilir. Verilerin tamamının Türkiye'de kaldığı söylenemez.",
        ),
        review("KVKK m.9 güvencesi (standart sözleşme ve Kurum'a bildirim dâhil) belirlenmelidir (L-6)."),
      ),
      section(
        "saklama",
        "Saklama süreleri",
        p(
          "Hesap verileri hesap silinene kadar saklanır. Oturumlar 30 gün geçerlidir. Önerilen süreler: süresi dolan oturumlar 1 saat, kapanan masalar 24 saat, ham hamle kayıtları 7 gün, biten oyun geçmişi 12 ay, etkin olmayan hesaplar 24 ay. Bu süreler öneridir ve otomatik silme şu an çalışmamaktadır (yalnızca sayma modundadır). Günlükler ve yedekler için süre henüz belirlenmemiştir.",
        ),
        review("Süreler ve 5651 sayılı Kanun kapsamındaki saklama yükümlülüğü incelenecektir (L-8, L-14)."),
      ),
      section(
        "haklar",
        "KVKK m.11 kapsamındaki haklarınız",
        ul(
          "Kişisel verilerinizin işlenip işlenmediğini öğrenme",
          "İşlenmişse buna ilişkin bilgi talep etme",
          "İşlenme amacını ve amacına uygun kullanılıp kullanılmadığını öğrenme",
          "Yurt içinde veya yurt dışında aktarıldığı üçüncü kişileri bilme",
          "Eksik veya yanlış işlenmişse düzeltilmesini isteme",
          "Kanunda öngörülen şartlar çerçevesinde silinmesini veya yok edilmesini isteme; bunların aktarıldığı üçüncü kişilere bildirilmesini isteme",
          "İşlenen verilerin otomatik sistemlerle analiz edilmesi sonucu aleyhinize bir sonuç çıkmasına itiraz etme",
          "Kanuna aykırı işlenme sebebiyle zarara uğramanız hâlinde zararın giderilmesini talep etme",
        ),
      ),
      section(
        "basvuru",
        "Başvuru yöntemi",
        p(
          "Hesap sayfasından verilerinizi indirebilir, düzeltebilir ve hesabınızı silebilirsiniz. Diğer başvurular için aşağıdaki e-posta adresine yazabilirsiniz. Başvurular, niteliğine göre en geç otuz gün içinde yanıtlanır (m.13). Şifre sıfırlama olmadığından hesabınıza giremiyorsanız yine bu adrese yazabilirsiniz; kimlik belgesi istenmez, hesaba ilişkin sorular sorulabilir. Başvurunuzun yanıtından memnun kalmazsanız Kişisel Verileri Koruma Kurulu'na şikâyette bulunabilirsiniz (m.14).",
        ),
        contact,
        review(
          "Başvuru usulü ve kimlik doğrulama, Veri Sorumlusuna Başvuru Usul ve Esaslarına Dair Tebliğ'e göre doğrulanmalıdır (L-18).",
        ),
      ),
    ],
  },
  en: {
    title: "KVKK Information Notice",
    lead: "A courtesy English translation of the information notice required by Article 10 of Turkish Law No. 6698 (KVKK). It is not a consent form; you are not asked to accept it.",
    sections: [
      section(
        "controller",
        "Controller and representative",
        p(
          "The Mağdurlar Oyun service is operated jointly by the Mağdurlar team. The controller's identity and address are shown below once configured.",
        ),
        operator,
        review(
          "This notice cannot be published until the controller's legal identity, any VERBIS duty and any representative are determined (O-1, O-2, L-15).",
        ),
      ),
      section(
        "purposes",
        "Purposes of processing",
        ul(
          "Creating the account, authentication and keeping the session",
          "Creating and joining tables and playing games with other people",
          "Information security, preventing abuse and excessive attempts, troubleshooting",
          "Keeping a record of acceptance of the Terms and of the declaration of being 18 or older",
          "Answering data-subject requests and keeping the deletion record",
          "Meeting obligations required by law",
        ),
      ),
      section(
        "categories",
        "Categories of personal data",
        table(
          ["Category", "Data"],
          ["Identity / account", "Username, display name, account creation and update time, last activity day"],
          ["Authentication", "Password hash; session token, session times"],
          ["Transaction security", "IP address, browser information, request logs, attempt counters"],
          ["Gameplay and use", "Table membership, seat, online state, game records and results"],
          [
            "Legal record",
            "Terms version, acceptance time, declaration of being 18 or older, notice versions shown; deletion record",
          ],
        ),
        p(
          "No special categories of personal data are collected. No identity document, date of birth, real email address, location or payment data is collected.",
        ),
      ),
      section(
        "method",
        "Collection method and legal grounds",
        p(
          "Data is collected electronically through the registration form, sign-in, your actions during play and the information your browser sends to the server. Proposed legal grounds: establishment or performance of a contract (Art. 5(2)(c)), the controller's legitimate interests (Art. 5(2)(f)), establishment, exercise or protection of a right (Art. 5(2)(e)) and legal obligation (Art. 5(2)(a), (ç)). No processing relies on explicit consent.",
        ),
        review("The legal grounds are proposals and must be confirmed by counsel (L-3, L-4)."),
      ),
      section(
        "recipients",
        "Recipients and purposes of transfer",
        ul(
          "Other players: username, display name, table information and online state (to run the game).",
          "Cloudflare, Inc.: the provider that relays traffic in front of the site; it processes all traffic in transit (for security and delivery). This is a transfer abroad.",
          "Members of the Mağdurlar team who operate the server: running and securing the service.",
          "Backup storage: if used, to keep backups; the provider is to be confirmed.",
          "Competent public authorities: where the law requires.",
        ),
        p(
          "The safeguard used under Art. 9 for transfers abroad is shown above once configured. It cannot be said that all data stays in Türkiye.",
        ),
        review(
          "The Art. 9 safeguard (including a standard contract and notification to the Authority) must be determined (L-6).",
        ),
      ),
      section(
        "retention",
        "Retention",
        p(
          "Account data is kept until the account is deleted. Sessions are valid for 30 days. Proposed periods: expired sessions one hour, closed tables 24 hours, raw move records seven days, finished game history 12 months, inactive accounts 24 months. These are proposals, and automatic deletion is not currently running (it is in counting mode only). No period has been set yet for logs and backups.",
        ),
        review("The periods and any retention duty under Law 5651 will be examined (L-8, L-14)."),
      ),
      section(
        "rights",
        "Your rights under Article 11",
        ul(
          "To learn whether your personal data is processed",
          "To request information if it has been processed",
          "To learn the purpose of processing and whether it is used accordingly",
          "To know the third parties to whom it is transferred in Türkiye or abroad",
          "To request correction if it is incomplete or inaccurate",
          "To request erasure or destruction under the conditions in the Law, and notification of this to the third parties it was transferred to",
          "To object to a result against you arising from analysis of the data exclusively by automated systems",
          "To claim compensation if you suffer damage due to unlawful processing",
        ),
      ),
      section(
        "application",
        "How to apply",
        p(
          "On your account page you can download, correct and delete your data. For other applications write to the email address below. Applications are answered according to their nature within thirty days at most (Art. 13). Because there is no password reset, if you cannot sign in you can write to the same address; no identity document is requested and questions about the account may be asked. If you are not satisfied with the answer you may complain to the Personal Data Protection Board (Art. 14).",
        ),
        contact,
        review(
          "The application procedure and identity verification are to be checked against the Communiqué on Application Procedures to the Data Controller (L-18).",
        ),
      ),
    ],
  },
};
