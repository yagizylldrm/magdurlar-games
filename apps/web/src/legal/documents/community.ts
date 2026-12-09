import { contact, p, review, section, ul } from "../dsl.ts";
import type { VersionContent } from "../types.ts";

/** Community Guidelines, first draft. Does not describe moderation tools: the product has none (docs/phase6/DATA-INVENTORY.md D17). */
export const community: VersionContent = {
  tr: {
    title: "Topluluk Kuralları",
    lead: "Masada herkesin keyif alması için. Bu kurallar Kullanım Koşulları'nın parçasıdır.",
    sections: [
      section(
        "saygi",
        "Saygılı ol",
        ul(
          "Taciz, tehdit, hakaret, nefret söylemi ve ayrımcılık yapma.",
          "Başkalarının kişisel bilgilerini (adı, adresi, telefonu, başka hesapları) paylaşma.",
          "Görünen adın ve masa adın herkese görünür; uygunsuz içerik kullanma.",
        ),
      ),
      section(
        "adil",
        "Adil oyna",
        ul(
          "Otomasyon, betik veya hata sömürme kullanma; oyunun gizli bilgilerine (başkalarının elleri, deste sırası) yetkisiz yoldan erişmeye çalışma.",
          "Danışıklı oyun yapma: takım oyunları dâhil, başka kanallardan gizli bilgi paylaşarak rakiplerin aleyhine avantaj sağlama.",
          "Birden çok hesapla aynı oyunu manipüle etme.",
          "Oyunu bilerek terk etme veya geciktirme yoluyla başkalarının oyununu bozma.",
        ),
      ),
      section(
        "para",
        "Para ve değerli şeyler yok",
        ul(
          "Gerçek para, bahis, kumar veya değerli bir şey karşılığı oynama; sonuç üzerinden anlaşma yapma.",
          "Hesap, oturum veya oyun sonucu satma, devretme ya da satın alma.",
        ),
      ),
      section(
        "hesap",
        "Hesabın",
        ul(
          "Hesabını ve şifreni başkasına verme; başkasının hesabını kullanma.",
          "Kullanıcı adı kuralları Kullanım Koşulları'nda yazılıdır.",
        ),
      ),
      section(
        "sonuc",
        "Kurallar çiğnenirse",
        p(
          "Şu anda hizmette şikâyet etme, otomatik denetim veya moderatör aracı yoktur. İşletenler bir ihlali fark ederse veya ihlal bildirilirse hesabı elle kısıtlayabilir veya kapatabilir; her davranışın izlendiği anlamına gelmez. Bir sorun bildirmek için aşağıdaki adrese yazabilirsin; bu adres şu an kişisel veri konularına ayrılmıştır.",
        ),
        contact,
        review(
          "Şikâyet/bildirim kanalı ve ihlallere yanıt süreci sahibi tarafından belirlenmelidir (O-2); platform yükümlülükleri (DSA, 5651, OSA) hukuk danışmanıyla değerlendirilecek (L-8, L-12, L-13).",
        ),
      ),
    ],
  },
  en: {
    title: "Community Guidelines",
    lead: "So that everyone at the table enjoys playing. These guidelines are part of the Terms of Service.",
    sections: [
      section(
        "respect",
        "Be respectful",
        ul(
          "Do not harass, threaten, insult, use hate speech or discriminate.",
          "Do not share other people's personal information (name, address, phone, other accounts).",
          "Your display name and table name are visible to everyone; do not use inappropriate content.",
        ),
      ),
      section(
        "fair",
        "Play fair",
        ul(
          "Do not use automation, scripts or bugs, and do not try to reach a game's hidden information (others' hands, deck order) by unauthorised means.",
          "Do not collude: including in team games, do not give yourself an advantage against opponents by sharing hidden information through other channels.",
          "Do not manipulate a game with several accounts.",
          "Do not spoil others' games by deliberately abandoning or stalling.",
        ),
      ),
      section(
        "money",
        "No money or valuables",
        ul(
          "Do not play for real money, bets, gambling or anything of value; do not agree on results.",
          "Do not sell, transfer or buy accounts, sessions or game results.",
        ),
      ),
      section(
        "account",
        "Your account",
        ul(
          "Do not give your account or password to anyone and do not use anyone else's account.",
          "The username rules are in the Terms of Service.",
        ),
      ),
      section(
        "consequences",
        "If the rules are broken",
        p(
          "At present the service has no in-app reporting, automated moderation or moderator tool. If the operators notice a violation, or one is reported to them, they may restrict or close the account manually; this does not mean all behaviour is monitored. To report a problem, write to the address below; for now it is dedicated to personal-data matters.",
        ),
        contact,
        review(
          "The reporting channel and the process for responding to violations must be set by the owner (O-2); platform duties (DSA, Law 5651, OSA) are to be assessed with counsel (L-8, L-12, L-13).",
        ),
      ),
    ],
  },
};
