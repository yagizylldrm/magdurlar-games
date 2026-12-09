export const ERROR_CODES = [
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "VALIDATION_ERROR",
  "RATE_LIMITED",
  "NOT_FOUND",
  "ROOM_FULL",
  "ALREADY_IN_ROOM",
  "NOT_IN_ROOM",
  "NOT_OWNER",
  "NOT_ALL_READY",
  "NOT_ENOUGH_PLAYERS",
  "GAME_NOT_AVAILABLE",
  "INVALID_STATE",
  "STALE_VERSION",
  "DUPLICATE_ACTION",
  "NOT_YOUR_TURN",
  "ILLEGAL_ACTION",
  "REGISTRATION_CLOSED",
  "USERNAME_TAKEN",
  "INVALID_CREDENTIALS",
  "DELETION_RESTRICTED",
  "DELETION_FAILED",
  "TERMS_NOT_ACCEPTED",
  "ADULT_DECLARATION_REQUIRED",
  "POLICY_VERSION_MISMATCH",
  "TERMS_REQUIRED",
  "TERMS_NOT_EFFECTIVE",
  "INTERNAL",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export interface AppErrorPayload {
  code: ErrorCode;
  message: string;
  /** Machine-readable extras (e.g. Zod issue paths, current version). Never contains secrets. */
  details?: Record<string, unknown>;
}

export type Ack<T> = { ok: true; data: T } | { ok: false; error: AppErrorPayload };
export type AckFn<T> = (response: Ack<T>) => void;

export function ackOk<T>(data: T): Ack<T> {
  return { ok: true, data };
}

export function ackError(code: ErrorCode, message: string, details?: Record<string, unknown>): Ack<never> {
  return { ok: false, error: details ? { code, message, details } : { code, message } };
}
