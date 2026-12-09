import type { ErrorCode } from "@magdurlar/shared";

/** An error from the API (HTTP or socket ack) with its machine-readable code. */
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly status = 0,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "AppError";
  }
}

/** Turkish wording for codes whose server message is generic or absent. */
const MESSAGES: Partial<Record<ErrorCode, string>> = {
  UNAUTHENTICATED: "Oturumunuz sona erdi. Lütfen yeniden giriş yapın.",
  FORBIDDEN: "Bu işlem için yetkiniz yok.",
  RATE_LIMITED: "Çok hızlı işlem yapıyorsunuz. Biraz bekleyip tekrar deneyin.",
  ROOM_FULL: "Oda dolu.",
  ALREADY_IN_ROOM: "Zaten bir odadasınız. Önce o odadan ayrılın.",
  NOT_IN_ROOM: "Bir odada değilsiniz.",
  NOT_OWNER: "Bu işlemi yalnızca oda sahibi yapabilir.",
  NOT_ALL_READY: "Tüm oyuncular hazır olmadan oyun başlamaz.",
  GAME_NOT_AVAILABLE: "Bu oyun henüz oynanabilir değil.",
  STALE_VERSION: "Masa güncellendi; son durum yükleniyor.",
  DUPLICATE_ACTION: "Bu hamle zaten işlendi.",
  NOT_YOUR_TURN: "Sıra sizde değil.",
  REGISTRATION_CLOSED: "Kayıtlar şu anda kapalı.",
  USERNAME_TAKEN: "Bu kullanıcı adı alınmış.",
  INVALID_CREDENTIALS: "Kullanıcı adı veya şifre hatalı.",
  TERMS_NOT_ACCEPTED: "Devam etmek için Kullanım Koşulları'nı kabul etmelisin.",
  ADULT_DECLARATION_REQUIRED: "Devam etmek için en az 18 yaşında olduğunu beyan etmelisin.",
  POLICY_VERSION_MISMATCH: "Metinler güncellendi. Güncel hâllerini gözden geçirip yeniden dene.",
  TERMS_REQUIRED:
    "Masa kurmak veya masaya katılmak için güncel Kullanım Koşulları'nı kabul etmen gerekiyor. Profil sayfasındaki Yasal metinler bölümünden kabul edebilirsin.",
  TERMS_NOT_EFFECTIVE: "Bu koşullar henüz yürürlükte değil.",
  INTERNAL: "Beklenmeyen bir hata oluştu. Lütfen tekrar deneyin.",
};

export function describeError(error: unknown): string {
  if (error instanceof AppError) return MESSAGES[error.code] ?? error.message;
  if (error instanceof TypeError) return "Sunucuya ulaşılamadı. Bağlantınızı kontrol edin.";
  return "Beklenmeyen bir hata oluştu. Lütfen tekrar deneyin.";
}

export function errorCode(error: unknown): ErrorCode | null {
  return error instanceof AppError ? error.code : null;
}
