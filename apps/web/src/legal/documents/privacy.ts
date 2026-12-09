import { contact, operator, p, review, section, table, ul } from "../dsl.ts";
import type { VersionContent } from "../types.ts";

/** Privacy Policy, first draft. Sources: docs/phase6/DATA-INVENTORY.md, DATA-FLOWS.md, RETENTION-IMPLEMENTATION.md. */
export const privacy: VersionContent = {
  tr: {
    title: "Gizlilik Politikası",
    lead: "Mağdurlar Oyun'da hangi kişisel verilerin işlendiğini, neden işlendiğini, kimlerle paylaşıldığını ve haklarını nasıl kullanabileceğini anlatır. Bu bir bilgilendirme metnidir; kabul etmen veya onay vermen istenmez.",
    sections: [
      section(
        "sorumlu",
        "Veri sorumlusu",
        p(
          "Hizmet, Mağdurlar ekibi tarafından birlikte işletilmektedir. Veri sorumlusunun yasal kimliği ve iletişim adresi aşağıda, yapılandırıldığında gösterilir.",
        ),
        operator,
        review(
          "Gayriresmî bir ekip adı yasal bir veri sorumlusu kimliği sayılmaz. İşletenlerin kimliği, ortak veri sorumluluğu düzenlemesi ve (gerekiyorsa) AB/BK temsilcisi netleştirilmeden bu metin yayımlanamaz (O-1, O-2, L-2).",
        ),
      ),
      section(
        "kapsam",
        "Kimler için, neyi kapsar",
        p(
          "Bu politika, Mağdurlar Oyun'un web sitesini ve oyun hizmetini kullanan herkes için geçerlidir. Hizmet yalnızca 18 yaşında veya daha büyük kişilere yöneliktir, ücretsizdir, gerçek para ile bahis içermez; reklam, analiz veya izleme aracı kullanmaz.",
        ),
      ),
      section(
        "veriler",
        "İşlediğimiz veriler",
        table(
          ["Veri grubu", "İçerik", "Nereden gelir"],
          [
            "Hesap",
            "Kullanıcı adı, görünen ad, hesabın oluşturulma ve güncellenme zamanı, son etkinlik günü. Sistem, kullanılmayan dahili bir yer tutucu e-posta adresi üretir; bu adres sana gösterilmez ve kullanılmaz.",
            "Sen kayıt olurken yazarsın",
          ],
          ["Şifre", "Şifren yalnızca özet (hash) olarak saklanır; düz hâli saklanmaz.", "Sen"],
          [
            "Oturumlar",
            "Oturum belirteci, oluşturma ve geçerlilik zamanları, IP adresi ve tarayıcı bilgisi (user agent).",
            "Tarayıcın / ağın",
          ],
          [
            "Masalar ve üyelik",
            "Masa adı, oda kodu, sahibi, oyun türü, koltuk, hazır ve çevrimiçi durumu, bağlantı kopma zamanı.",
            "Sen ve oyun sırasında sistem",
          ],
          [
            "Oyun kayıtları",
            "Oyuna katılan kullanıcılar, oyunun durumu ve sonucu, yapılan hamleler. Gizli bilgiler (elindeki kartlar, çekilen taşlar) yalnızca sunucuda tutulur; diğer oyunculara gösterilmez.",
            "Sen ve oyun sırasında sistem",
          ],
          [
            "Kullanım Koşulları kaydı",
            "Kabul ettiğin Koşullar sürümü, sunucunun kaydettiği zaman, 18 yaş beyanı ve o sırada gösterilen bildirim sürümleri. Doğum tarihi veya kimlik belgesi alınmaz.",
            "Kayıt sırasında sen",
          ],
          [
            "Sunucu ve ağ günlükleri",
            "İstek zamanı, istenen adres (özel oda bağlantısındaki oda kodu dâhil), IP adresi, durum kodu, tarayıcı bilgisi.",
            "Tarayıcın / ağın",
          ],
          [
            "Kısa süreli sayaçlar",
            "Deneme sınırlaması için IP adresi, kullanıcı adı veya hesap ve oturum kimliğine bağlı sayaçlar; dakikalar ile bir saat arasında kendiliğinden silinir.",
            "Sistem",
          ],
          [
            "Silme kaydı",
            "Silinen bir hesabın kimliğinin anahtarlı özeti ve silme tarihi; yedekten geri dönüşte silmeyi tekrarlamak için. Başka kişisel bilgi içermez.",
            "Sistem",
          ],
        ),
        p(
          "Toplamadıklarımız: gerçek e-posta adresi, gerçek ad (görünen adına kendin yazmadıkça), telefon, doğum tarihi, konum, ödeme bilgisi, kimlik belgesi, reklam veya cihaz tanımlayıcıları, analiz olayları.",
        ),
      ),
      section(
        "amaclar",
        "Amaçlar ve önerilen hukuki sebepler",
        table(
          ["Amaç", "Önerilen hukuki sebep (inceleme gerekir)"],
          [
            "Hesabı açmak, kimliğini doğrulamak, oturumunu sürdürmek",
            "Sözleşmenin kurulması veya ifası (KVKK m.5/2-c; GDPR m.6/1-b)",
          ],
          ["Masaları, oyunları ve çok oyunculu oynamayı sağlamak", "Sözleşmenin ifası (KVKK m.5/2-c; GDPR m.6/1-b)"],
          [
            "Güvenlik, kötüye kullanımın önlenmesi, deneme sınırlaması, hata ayıklama",
            "Meşru menfaat (KVKK m.5/2-f; GDPR m.6/1-f)",
          ],
          ["Koşullar kabulünün kanıtını tutmak", "Meşru menfaat; olası uyuşmazlıkta hakkın tesisi (KVKK m.5/2-e)"],
          ["Veri taleplerini yanıtlamak, silme kaydını tutmak", "Hukuki yükümlülük ve meşru menfaat"],
          ["Kanunun gerektirdiği kayıtları saklamak", "Hukuki yükümlülük (KVKK m.5/2-a, ç; GDPR m.6/1-c)"],
        ),
        review(
          "Hukuki sebepler öneridir; hukuk danışmanı onaylamadan kesin değildir (L-3). Açık rıza istemiyoruz; hizmetin işleyişi için rıza gerektiren bir işlem yoktur. 5651 sayılı Kanun kapsamında trafik kaydı saklama yükümlülüğü olup olmadığı açık bir sorudur (L-8).",
        ),
      ),
      section(
        "alicilar",
        "Verileri kimler görür",
        ul(
          "Diğer oyuncular: kullanıcı adını, görünen adını, masa adını, oda sahibini ve çevrimiçi durumunu görür. Oyunun herkese açık kısmını (masadaki kartlar, hamleler) görür; gizli bilgini görmez.",
          "Cloudflare: Sitenin önünde çalışır; tüm trafiği (şifre dâhil istek gövdelerini, çerezleri, WebSocket mesajlarını, IP adresini) geçiş sırasında işler.",
          "Sunucuyu işletenler: Hizmeti çalıştıran sunucuya erişimi olan Mağdurlar ekibi üyeleri tüm kayıtlara erişebilir. Bu sunucunun Türkiye'de bulunduğu bilgisi sahibi tarafından verilmiştir ve ayrıca doğrulanmamıştır.",
          "Yedekleme depolaması: Düzenli, şifreli ve harici bir yedekleme düzeni henüz tanımlanmamıştır; kullanılırsa bir veri işleyen olur. Hangi sağlayıcının kullanıldığı teyit edilmelidir.",
          "GitHub: Yalnızca kaynak kodu barındırır; kullanıcı verisi içermez.",
        ),
        review(
          "Cloudflare ve diğer alıcıların veri işleyen / bağımsız sorumlu rolleri ile sözleşmeleri teyit edilmelidir (L-6, L-7).",
        ),
      ),
      section(
        "yurtdisi",
        "Yurt dışına aktarım",
        p(
          "Verilerin tamamının Türkiye'de kaldığını söyleyemeyiz. Cloudflare, Inc. bir ABD şirketidir ve ağı dünyanın birçok yerinde bulunur; trafiğin bir bölümü Türkiye dışında işlenebilir. Yedekleme depolaması veya yöneticilerin yurt dışından erişimi de ayrı birer aktarım olabilir.",
        ),
        review(
          "KVKK m.9 kapsamındaki güvence (standart sözleşme veya başka bir mekanizma) ile GDPR Bölüm V mekanizması hukuk danışmanıyla belirlenmelidir (L-6, L-7). Belirlenen mekanizma yukarıdaki veri sorumlusu bölümünde gösterilir.",
        ),
      ),
      section(
        "saklama",
        "Ne kadar saklıyoruz",
        table(
          ["Veri", "Süre", "Durum"],
          ["Hesap bilgileri", "Hesabı silene kadar. Öneri: 24 ay etkinlik olmazsa silmek", "Otomatik silme çalışmıyor"],
          ["Şifre özeti", "Hesap var olduğu sürece", "—"],
          [
            "Oturumlar",
            "30 gün geçerli, kullanıldıkça uzar. Önerilen temizlik: süresi dolduktan 1 saat sonra",
            "Temizlik şu an yalnızca sayıyor, silmiyor",
          ],
          ["Koşullar kabul kaydı", "Hesap var olduğu sürece", "Süre hukuki incelemeye açık (L-14)"],
          ["Kapanan masalar", "Önerilen: kapandıktan 24 saat sonra", "Şu an yalnızca sayıyor"],
          ["Ham oyun hamle kayıtları", "Önerilen: oyun bittikten 7 gün sonra", "Şu an yalnızca sayıyor"],
          ["Biten oyun geçmişi", "Önerilen: 12 ay", "Şu an yalnızca sayıyor"],
          ["Kısa süreli sayaçlar", "Dakikalardan bir saate kadar", "Kendiliğinden silinir"],
          ["Sunucu ve ağ günlükleri", "Henüz belirlenmedi", "Süre ve saklama yükümlülüğü inceleniyor (L-8)"],
          ["Yedekler", "Henüz belirlenmedi", "Silinen hesaplar yedeklerde kalabilir"],
          ["Silme kaydı", "Yedek süresi belirlenene kadar", "—"],
        ),
        p(
          "Önerilen süreler ürün kararlarıdır, yasal zorunluluk olarak doğrulanmış değildir. Otomatik silme işleri uygulamada hazırdır ancak şu an silmeden yalnızca sayma (kuru çalıştırma) modundadır; bu işler etkinleştirilene kadar veriler bu sürelerden uzun tutulabilir. Hukuki bir sebeple (örneğin bir hak talebi veya yasal yükümlülük) saklanması gereken kayıtlar bu sürelerin dışında tutulabilir.",
        ),
        review("Süreler sahibi ve hukuk danışmanı onaylayana kadar öneridir (O-11, O-13, L-14)."),
      ),
      section(
        "silme",
        "Hesabı silmek ve geçmiş oyunlar",
        p(
          'Profil sayfasından hesabını kendin silebilirsin. Hesabın, şifre özetin ve oturumların silinir; açtığın masaların adı kaldırılır (devam eden bir masa "Masa" adını alır). Oynadığın oyunların kayıtları diğer oyuncular için kalır; senin yerine her oyunda rastgele bir yer tutucu yazılır.',
        ),
        ul(
          "Bu tam anonimlik değildir: seninle oynayanlar kim olduğunu tahmin edebilir ve oyunun kendisi (tarih, sonuç, hamleler) başka bilgilerle birleştirilebilir.",
          "Yedekler ve sunucu günlükleri hemen silinmez; kendi süreleri dolunca yok olur. Bir yedek geri yüklenirse silinmiş hesap, silme kaydı sayesinde yeniden silinir.",
          "Devam eden bir oyundayken silersen oyun, masadan ayrılma kurallarıyla sona erer.",
          "Yasal bir saklama yükümlülüğü veya başka bir hukuki sebep varsa silme reddedilebilir veya ertelenebilir; bu durumda sana bildirilir.",
        ),
      ),
      section(
        "haklar",
        "Haklarını nasıl kullanırsın",
        p(
          "KVKK m.11 ve (uygulanıyorsa) GDPR m.15–22 uyarınca verilerinin işlenip işlenmediğini öğrenme, bilgi isteme, düzeltme, silme, işlemeyi kısıtlama, itiraz etme, aktarılan kişileri öğrenme ve (GDPR kapsamında) verini taşıma haklarına sahipsin.",
        ),
        ul(
          "Hesap sayfasından: verilerini JSON olarak indir, görünen adını ve kullanıcı adını değiştir, oturumlarını yönet, hesabını sil.",
          "Diğer talepler için e-posta: aşağıdaki adres.",
        ),
        contact,
        p(
          "İndirdiğin dosya yasal erişim hakkının tamamı yerine geçmez; hamle ayrıntıları ve gizli oyun bilgileri gibi bazı veriler dosyada yer almaz. Bunlar için e-posta ile başvurabilirsin.",
        ),
        p(
          "Başvurularını KVKK m.13 uyarınca en geç otuz gün, GDPR kapsamında bir ay içinde yanıtlamayı hedefleriz. Memnun kalmazsan Kişisel Verileri Koruma Kurulu'na (KVKK m.14) veya bulunduğun yerdeki denetim otoritesine şikâyet edebilirsin.",
        ),
        review("Yanıt süreleri, kimlik doğrulama yöntemi ve başvuru kanalı hukuk danışmanıyla netleştirilecek (L-18)."),
      ),
      section(
        "guvenlik",
        "Güvenlik",
        p(
          "Şifreler özet olarak saklanır. Oturum çerezi tarayıcı kodundan okunamaz (HttpOnly). Oyunun ham durumu ve gizli bilgiler sunucudan çıkmaz; tarayıcıya yalnızca sana gösterilmesi gereken görünüm gönderilir. Erişim, sunucuyu işleten kişilerle sınırlıdır. Hiçbir güvenlik önlemi tam koruma sağlamaz.",
        ),
      ),
      section(
        "cocuklar",
        "Çocuklar",
        p(
          "Hizmet 18 yaşından küçükler için değildir. Kayıtta yaşını kendin beyan edersin; bu beyan yaşın kanıtı değildir ve yaşın doğrulanmaz. Reşit olmayan birinin hesap açtığını öğrenirsek hesabı kapatabiliriz.",
        ),
        review(
          "Reşit olmayanlar, yaş doğrulama ve 7578 sayılı Kanun'un etkisi hukuk danışmanıyla değerlendirilecek (L-10, L-11, L-20).",
        ),
      ),
      section(
        "otomatik",
        "Otomatik karar",
        p(
          "Seni etkileyen, yalnızca otomatik işlemeye dayanan bir karar vermiyoruz. Hesaplar, kullanıcı adı çakışması dışında otomatik olarak sınırlandırılmaz veya kapatılmaz.",
        ),
      ),
      section(
        "degisiklik",
        "Değişiklikler",
        p(
          "Bu politikanın her sürümü sürüm numarası ve tarihiyle saklanır; yayımlanmış bir sürümün anlamı sessizce değiştirilmez. Önemli değişiklikler hesabında ve bu sayfada duyurulur. Bu politikanın kabul edilmesi istenmez; yalnızca Kullanım Koşulları ayrıca kabul edilir.",
        ),
      ),
      section("iletisim", "İletişim", contact),
    ],
  },
  en: {
    title: "Privacy Policy",
    lead: "Explains what personal data Mağdurlar Oyun processes, why, who receives it and how you can exercise your rights. This is an information notice: you are not asked to accept it or to consent.",
    sections: [
      section(
        "controller",
        "Who is responsible",
        p(
          "The service is operated jointly by the Mağdurlar team. The legal identity and contact address of the controller are shown below once configured.",
        ),
        operator,
        review(
          "An informal team name is not a legally sufficient controller identity. This text cannot be published until the operators' identity, the joint-controller arrangement and (if required) an EU/UK representative are settled (O-1, O-2, L-2).",
        ),
      ),
      section(
        "scope",
        "Who and what this covers",
        p(
          "This policy applies to everyone who uses the Mağdurlar Oyun website and game service. The service is for people aged 18 or older, is free of charge, involves no real-money wagering, and uses no advertising, analytics or tracking tools.",
        ),
      ),
      section(
        "data",
        "Data we process",
        table(
          ["Category", "Content", "Source"],
          [
            "Account",
            "Username, display name, when the account was created and updated, last activity day. The system generates an internal placeholder email address that is never shown to you or used.",
            "You, when you register",
          ],
          ["Password", "Stored only as a hash; the plain password is not stored.", "You"],
          [
            "Sessions",
            "Session token, creation and expiry times, IP address and browser information (user agent).",
            "Your browser / network",
          ],
          [
            "Tables and membership",
            "Table name, room code, owner, game type, seat, ready and online state, time of disconnection.",
            "You and the system during play",
          ],
          [
            "Game records",
            "Which users took part, game state and result, moves made. Hidden information (your cards, drawn tiles) stays on the server and is not shown to other players.",
            "You and the system during play",
          ],
          [
            "Terms acceptance record",
            "The Terms version you accepted, the time recorded by the server, your declaration of being 18 or older and the notice versions shown at the time. No date of birth or identity document is collected.",
            "You, at registration",
          ],
          [
            "Server and network logs",
            "Request time, requested address (including the room code in a private-room link), IP address, status code, browser information.",
            "Your browser / network",
          ],
          [
            "Short-lived counters",
            "Counters for attempt limits tied to an IP address, username, or account and session identifier; they expire on their own within minutes to an hour.",
            "The system",
          ],
          [
            "Deletion record",
            "A keyed hash of the identifier of a deleted account and the deletion date, so deletion can be repeated after a backup is restored. It holds no other personal information.",
            "The system",
          ],
        ),
        p(
          "What we do not collect: a real email address, a real name (unless you type one as your display name), phone number, date of birth, location, payment data, identity documents, advertising or device identifiers, analytics events.",
        ),
      ),
      section(
        "purposes",
        "Purposes and proposed legal bases",
        table(
          ["Purpose", "Proposed legal basis (subject to review)"],
          [
            "Opening the account, authenticating you, keeping you signed in",
            "Contract (KVKK Art. 5(2)(c); GDPR Art. 6(1)(b))",
          ],
          ["Providing tables, games and multiplayer play", "Contract (KVKK Art. 5(2)(c); GDPR Art. 6(1)(b))"],
          [
            "Security, preventing abuse, attempt limits, troubleshooting",
            "Legitimate interests (KVKK Art. 5(2)(f); GDPR Art. 6(1)(f))",
          ],
          [
            "Keeping evidence of acceptance of the Terms",
            "Legitimate interests; establishing or defending a legal claim (KVKK Art. 5(2)(e))",
          ],
          ["Answering data requests, keeping the deletion record", "Legal obligation and legitimate interests"],
          ["Keeping records the law requires", "Legal obligation (KVKK Art. 5(2)(a), (ç); GDPR Art. 6(1)(c))"],
        ),
        review(
          "The legal bases are proposals, not conclusions, until counsel confirms them (L-3). We do not ask for consent: no processing needed to run the service requires it. Whether Law 5651 requires traffic-data retention is an open question (L-8).",
        ),
      ),
      section(
        "recipients",
        "Who sees the data",
        ul(
          "Other players see your username, display name, table name, the table owner and your online state. They see the public part of a game (cards on the table, moves) but not your hidden information.",
          "Cloudflare sits in front of the site and handles all traffic in transit (request bodies including passwords, cookies, WebSocket messages, IP address).",
          "The operators of the server: members of the Mağdurlar team with access to the server running the service can reach all records. That this server is located in Türkiye was stated by the owner and has not been independently verified.",
          "Backup storage: no regular, encrypted off-site backup arrangement has been defined yet; if one is used, its provider becomes a processor. Which provider is used must be confirmed.",
          "GitHub hosts source code only; it holds no user data.",
        ),
        review(
          "The processor / independent-controller roles and contracts of Cloudflare and other recipients must be confirmed (L-6, L-7).",
        ),
      ),
      section(
        "transfers",
        "Transfers abroad",
        p(
          "We cannot say that all data stays in Türkiye. Cloudflare, Inc. is a US company whose network has locations around the world, so part of the traffic may be processed outside Türkiye. Backup storage or administrators accessing the server from abroad could be further transfers.",
        ),
        review(
          "The KVKK Art. 9 safeguard (standard contract or another mechanism) and the GDPR Chapter V mechanism must be determined with counsel (L-6, L-7). The mechanism, once determined, is shown in the controller section above.",
        ),
      ),
      section(
        "retention",
        "How long we keep it",
        table(
          ["Data", "Period", "Status"],
          [
            "Account details",
            "Until you delete the account. Proposal: delete after 24 months without activity",
            "Automatic deletion is not running",
          ],
          ["Password hash", "As long as the account exists", "—"],
          [
            "Sessions",
            "Valid for 30 days, extended while used. Proposed cleanup: one hour after expiry",
            "The cleanup currently counts only; it does not delete",
          ],
          ["Terms acceptance record", "As long as the account exists", "Period open for legal review (L-14)"],
          ["Closed tables", "Proposed: 24 hours after closing", "Counting only for now"],
          ["Raw game move records", "Proposed: seven days after the game ends", "Counting only for now"],
          ["Finished game history", "Proposed: 12 months", "Counting only for now"],
          ["Short-lived counters", "Minutes to one hour", "Expire on their own"],
          ["Server and network logs", "Not yet decided", "Period and any legal retention duty under review (L-8)"],
          ["Backups", "Not yet decided", "Deleted accounts may remain in backups"],
          ["Deletion record", "Until a backup period is decided", "—"],
        ),
        p(
          "The proposed periods are product decisions, not statutory requirements. The automatic deletion jobs are built into the application but currently run in counting mode (dry run) and delete nothing; until they are enabled data may be kept longer than these periods. Records that must be kept for a legal reason (for example a legal claim or obligation) may be kept beyond them.",
        ),
        review("The periods remain proposals until the owner and counsel approve them (O-11, O-13, L-14)."),
      ),
      section(
        "deletion",
        "Deleting your account and past games",
        p(
          'You can delete your account yourself on the Profile page. Your account, password hash and sessions are deleted, and the names of tables you opened are removed (a table that carries on is renamed "Masa"). Records of games you played stay for the other players; a random placeholder replaces you in each game.',
        ),
        ul(
          "This is not full anonymity: the people you played with may be able to guess who you were, and the game itself (date, result, moves) can be combined with other information.",
          "Backups and server logs are not erased at once; they disappear when their own periods end. If a backup is restored, the deleted account is deleted again using the deletion record.",
          "If you delete while in a running game, the game ends under the rules for leaving a table.",
          "If a legal retention duty or another legal ground applies, deletion may be refused or postponed; you are told if so.",
        ),
      ),
      section(
        "rights",
        "How to use your rights",
        p(
          "Under KVKK Art. 11 and (where it applies) GDPR Arts. 15–22 you may learn whether your data is processed, request information, correct it, erase it, restrict processing, object, learn who it was passed to and (under GDPR) receive it in portable form.",
        ),
        ul(
          "From your account page: download your data as JSON, change your display name and username, manage sessions, delete the account.",
          "For anything else: email the address below.",
        ),
        contact,
        p(
          "The file you download does not replace the full statutory right of access; some data, such as the detail of individual moves and hidden game information, is not in it. You can write to us for those.",
        ),
        p(
          "We aim to answer requests within thirty days (KVKK Art. 13) and, under GDPR, within one month. If you are not satisfied you may complain to the Personal Data Protection Board (KVKK Art. 14) or to the supervisory authority where you live.",
        ),
        review(
          "Response times, the identity-verification method and the request channel are to be settled with counsel (L-18).",
        ),
      ),
      section(
        "security",
        "Security",
        p(
          "Passwords are stored as hashes. The session cookie cannot be read by browser scripts (HttpOnly). The raw game state and hidden information never leave the server; the browser receives only the view meant for you. Access is limited to the people operating the server. No security measure gives complete protection.",
        ),
      ),
      section(
        "children",
        "Children",
        p(
          "The service is not for people under 18. At registration you declare your age yourself; this declaration is not proof of age and your age is not verified. If we learn that a minor has opened an account we may close it.",
        ),
        review(
          "Minors, age verification and the effect of Law 7578 are to be assessed with counsel (L-10, L-11, L-20).",
        ),
      ),
      section(
        "automated",
        "Automated decisions",
        p(
          "We make no decision about you based solely on automated processing that affects you. Accounts are not restricted or closed automatically, other than a username already being taken.",
        ),
      ),
      section(
        "changes",
        "Changes",
        p(
          "Every version of this policy is kept with its version number and date; the meaning of a published version is never edited silently. Material changes are announced in your account and on this page. You are not asked to accept this policy; only the Terms of Service are accepted separately.",
        ),
      ),
      section("contact", "Contact", contact),
    ],
  },
};
