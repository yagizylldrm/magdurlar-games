import { p, review, section, table, ul } from "../dsl.ts";
import type { VersionContent } from "../types.ts";

/**
 * Cookie and Browser Storage Policy, first draft. The lists below are checked by e2e/storage.e2e.ts, which fails
 * when the application stores anything not named here.
 */
export const cookies: VersionContent = {
  tr: {
    title: "Çerez ve Tarayıcı Depolama Politikası",
    lead: "Mağdurlar Oyun tarayıcında neyi saklar, neden saklar ve nasıl yönetirsin. Bu bir bilgilendirme metnidir; ayrıca bir onay istenmez, çünkü yalnızca hizmetin çalışması için gerekli olan veya senin seçtiğin ayarları saklarız.",
    sections: [
      section(
        "ozet",
        "Özet",
        ul(
          "Yalnızca birinci taraf (bu sitenin kendi) depolamasını kullanırız.",
          "Reklam, analiz veya izleme çerezi, üçüncü taraf betik veya yazı tipi yoktur.",
          "İsteğe bağlı depolama olmadığı için bir çerez onay şeridi göstermeyiz.",
        ),
      ),
      section(
        "liste",
        "Kullanılan depolama",
        table(
          ["Ad", "Amaç", "Süre", "Tür", "Zorunlu mu"],
          [
            "magdurlar.session_token (HTTPS üzerinde __Secure-magdurlar.session_token)",
            "Giriş yaptığını hatırlar. HttpOnly, SameSite=Lax, HTTPS'te Secure.",
            "30 gün; kullandıkça uzar. Çıkış yapınca silinir.",
            "Çerez, birinci taraf",
            "Evet: istediğin hizmetin çalışması için gerekli",
          ],
          [
            "mg.prefs.v1",
            "Ses, ses düzeyi, sıra sesi, hareket, titreşim ve hamle onayı ayarların. Sunucuya gönderilmez.",
            "Sen silene kadar",
            "localStorage, birinci taraf",
            "Ayar sen seçince yazılır; izleme amacı yoktur",
          ],
          [
            "Bellekteki durum (örneğin Okey istakası düzeni)",
            "Sayfa açıkken kullanım kolaylığı.",
            "Sayfa kapanınca silinir",
            "Sayfa belleği (depolama değil)",
            "—",
          ],
        ),
        p("sessionStorage, IndexedDB, hizmet çalışanı (service worker) veya başka bir kalıcı depolama kullanmıyoruz."),
      ),
      section(
        "cloudflare",
        "Cloudflare",
        p(
          "Site Cloudflare üzerinden sunulur. Cloudflare, yapılandırmaya bağlı olarak kendi güvenlik çerezlerini (örneğin __cf_bm veya cf_clearance) ayarlayabilir; bunları uygulamamız ayarlamaz ve içeriği bizce kullanılmaz. Şu anki Cloudflare yapılandırmasında böyle bir çerez olup olmadığı bu metin hazırlanırken doğrulanmamıştır.",
        ),
        review(
          "Cloudflare hesabında bot koruması, Web Analytics veya benzer özelliklerin açık olup olmadığı doğrulanmalı; çerez ayarlanıyorsa bu tabloya eklenmelidir (L-5).",
        ),
      ),
      section(
        "tarayici",
        "Tarayıcı özellikleri",
        p(
          "Yalnızca sen bir eyleme geçince kullanırız: davet bağlantısını panoya kopyalamak, ses çalmak ve (açtıysan) titreşim. Bunlar cihazından veri okumaz.",
        ),
      ),
      section(
        "yonetim",
        "Nasıl yönetirsin",
        ul(
          "Oyun ayarlarını Profil sayfasından değiştir.",
          "Tarayıcının site verilerini silerek çerezi ve ayarları kaldırabilirsin; oturum çerezini silersen çıkış yapmış olursun.",
          "Çıkış yapmak oturum çerezini siler.",
        ),
      ),
      section(
        "riza",
        "Onay ve bildirim ayrımı",
        p(
          "Bu metin bir bilgilendirmedir. Bugün kullandığımız depolama hizmetin çalışması için gerekli olduğundan veya senin seçtiğin bir ayarı sakladığından, açık rıza istemeyiz ve süslü bir onay şeridi göstermeyiz. İleride isteğe bağlı depolama (örneğin analiz) eklenirse: ilk önce yeni bir inceleme yapılır, depolama onay verilene kadar başlamaz, reddetmek kabul etmek kadar kolay olur, onay Gizlilik Politikası'ndan ayrı alınır ve istediğin zaman geri alınabilir.",
        ),
        review(
          "Bu depolamanın onaydan muaf olduğu (ePrivacy m.5/3, PECR, KVKK rehberi) hukuk danışmanıyla doğrulanmalıdır (L-5).",
        ),
      ),
    ],
  },
  en: {
    title: "Cookie and Browser Storage Policy",
    lead: "What Mağdurlar Oyun stores in your browser, why, and how you manage it. This is an information notice; no separate consent is requested, because we only store what is needed for the service to work or a setting you chose.",
    sections: [
      section(
        "summary",
        "Summary",
        ul(
          "We use first-party storage only (this site's own).",
          "There are no advertising, analytics or tracking cookies, and no third-party scripts or fonts.",
          "Because there is no optional storage, we show no cookie consent banner.",
        ),
      ),
      section(
        "list",
        "Storage we use",
        table(
          ["Name", "Purpose", "Lifetime", "Type", "Essential?"],
          [
            "magdurlar.session_token (__Secure-magdurlar.session_token over HTTPS)",
            "Remembers that you are signed in. HttpOnly, SameSite=Lax, Secure on HTTPS.",
            "30 days; extended while you use it. Removed when you sign out.",
            "Cookie, first party",
            "Yes: needed for the service you asked for",
          ],
          [
            "mg.prefs.v1",
            "Your sound, volume, turn sound, motion, vibration and move-confirmation settings. Never sent to the server.",
            "Until you delete it",
            "localStorage, first party",
            "Written when you choose a setting; no tracking purpose",
          ],
          [
            "In-memory state (for example the Okey rack arrangement)",
            "Convenience while the page is open.",
            "Gone when the page closes",
            "Page memory (not storage)",
            "—",
          ],
        ),
        p("We do not use sessionStorage, IndexedDB, service workers or any other persistent storage."),
      ),
      section(
        "cloudflare",
        "Cloudflare",
        p(
          "The site is served through Cloudflare. Depending on configuration Cloudflare may set its own security cookies (for example __cf_bm or cf_clearance); our application does not set them and we do not use their content. Whether the current Cloudflare configuration sets any such cookie was not verified when this text was prepared.",
        ),
        review(
          "Whether bot protection, Web Analytics or similar Cloudflare features are enabled must be verified; any cookie they set must be added to this table (L-5).",
        ),
      ),
      section(
        "browser",
        "Browser features",
        p(
          "Used only when you act: copying an invite link to the clipboard, playing sound and (if you turn it on) vibration. They do not read data from your device.",
        ),
      ),
      section(
        "manage",
        "How to manage it",
        ul(
          "Change game settings on the Profile page.",
          "Delete the site's data in your browser to remove the cookie and the settings; deleting the session cookie signs you out.",
          "Signing out removes the session cookie.",
        ),
      ),
      section(
        "consent",
        "Notice versus consent",
        p(
          "This text is a notice. The storage we use today is either needed for the service to work or stores a setting you chose, so we do not ask for explicit consent and show no decorative banner. If optional storage (for example analytics) is ever added: a new review comes first, the storage does not start until you agree, refusing is as easy as accepting, consent is requested separately from the Privacy Policy and can be withdrawn at any time.",
        ),
        review(
          "The exemption from consent for this storage (ePrivacy Art. 5(3), PECR, KVKK guidance) must be confirmed by counsel (L-5).",
        ),
      ),
    ],
  },
};
