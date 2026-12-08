/**
 * All wording of the account and privacy screens, Turkish only for now. A later English set is another object
 * of type `AccountStrings`; the translation system itself is not part of this phase.
 */
import { PRIVACY_CONTACT } from "@magdurlar/shared";

export const accountTr = {
  pageTitle: "Profil",
  username: "Kullanıcı adı",
  memberSince: "Üyelik",
  password: "Şifren",
  wrongPassword: "Şifre hatalı.",
  sections: { account: "Hesap", sessions: "Oturumlar", data: "Verilerin ve gizlilik", prefs: "Bu cihaz" },
  rename: {
    title: "Kullanıcı adını değiştir",
    help: "Girişte yeni adını kullanırsın. Eski adın başkası tarafından alınabilir. Günde en fazla 5 deneme.",
    label: "Yeni kullanıcı adı",
    submit: "Kullanıcı adını değiştir",
    done: "Kullanıcı adın değiştirildi.",
    invalid: "3–20 karakter: küçük harf, rakam ve alt çizgi.",
    unavailable: "Bu kullanıcı adı kullanılamıyor.",
    needPassword: "Şifreni gir.",
  },
  sessions: {
    title: "Açık oturumlar",
    help: "Hesabına giriş yapılmış cihazlar. Tanımadığın bir oturum varsa kapat ve şifreni değiştir.",
    current: "Bu cihaz",
    unknownDevice: "Bilinmeyen cihaz",
    unknownBrowser: "Tarayıcı",
    signedIn: (date: string) => `Giriş: ${date}`,
    refreshed: (date: string) => `Son yenileme: ${date}`,
    ip: (ip: string) => `IP: ${ip}`,
    revoke: "Oturumu kapat",
    revokeLabel: (device: string) => `${device} oturumunu kapat`,
    revokeOthers: "Diğer cihazlardan çıkış yap",
    signOut: "Bu cihazdan çıkış yap",
    revoked: "Oturum kapatıldı.",
    onlyThis: "Başka açık oturum yok.",
  },
  export: {
    title: "Verilerini indir",
    help: "Hesap bilgilerin, açık oturumların, açtığın odalar ve oynadığın oyunlar tek bir JSON dosyasında. Diğer oyuncuların bilgileri ve kapalı kartlar ya da taşlar dosyada yer almaz. Saatte en fazla 3 kez.",
    scope: `Bu dosya, yasal erişim hakkının tamamı yerine geçmez. Daha fazlası için ${PRIVACY_CONTACT} adresine yaz.`,
    submit: "Verilerimi indir",
    done: "Dosya indirildi.",
    partial: `Listelerin çok uzun olduğu için dosya kısaltıldı. Tamamı için ${PRIVACY_CONTACT} adresine yaz.`,
    needPassword: "Şifreni gir.",
  },
  remove: {
    title: "Hesabı sil",
    help: "Hesabını kalıcı olarak siler. Geri alınamaz.",
    open: "Hesabımı sil",
    dialogTitle: "Hesabı kalıcı olarak sil",
    effects: [
      "Hesabın, şifren ve tüm oturumların silinir; her cihazdan çıkış yapılır.",
      "Oynadığın oyunların kayıtları diğer oyuncular için kalır; senin yerine her oyunda rastgele bir yer tutucu yazılır. Bu, tam anonimlik garantisi değildir.",
      "Yedekler ve sunucu günlükleri hemen silinmez; süreleri dolunca yok olur.",
      "Bu işlem geri alınamaz. Verilerini saklamak istiyorsan önce indir.",
    ],
    inGame: (room: string) => `"${room}" masasında devam eden oyundasın: oyun herkes için yarıda biter.`,
    waitingOwner: (room: string) => `"${room}" masasının sahibisin: masa başka bir oyuncuya geçer.`,
    waitingAlone: (room: string) => `"${room}" masasında tek başınasın: masa kapanır.`,
    waitingMember: (room: string) => `"${room}" masasından çıkarılırsın.`,
    previewFailed: "Masa durumun okunamadı. Devam edersen bulunduğun masadan çıkarılırsın; süren oyun yarıda biter.",
    confirmLabel: (username: string) => `Onaylamak için kullanıcı adını yaz: ${username}`,
    submit: "Hesabı kalıcı olarak sil",
    cancel: "Vazgeç",
    mismatch: "Kullanıcı adını aynen yaz ve şifreni gir.",
  },
  contact: {
    title: "Veri talepleri",
    intro: "Kişisel verilerinle ilgili her talep için bize e-postayla ulaşabilirsin.",
    email: PRIVACY_CONTACT,
    kinds: [
      "Verilerine erişim",
      "Yanlış bilginin düzeltilmesi",
      "Silme",
      "İşlemenin kısıtlanması",
      "İşlemeye itiraz",
      "Kanunun tanıdığı diğer haklar",
    ],
    lockedOutTitle: "Hesabına giremiyor musun?",
    lockedOut:
      "Şifre sıfırlama yoktur. Yine de aynı adrese yazabilirsin; kullanıcı adını belirt. Talebi yerine getirmeden önce hesabın sana ait olduğunu anlamak için yalnızca hesapla ilgili birkaç soru sorabiliriz. Kimlik belgesi gönderme; istemiyoruz. Doğrulayamazsak bunu sana söyleriz.",
    never: "Şifreni hiçbir zaman e-postayla gönderme.",
    link: "Veri talepleri",
  },
  deletedNotice: "Hesabın silindi.",
};

export type AccountStrings = typeof accountTr;
export const accountStrings: AccountStrings = accountTr;
