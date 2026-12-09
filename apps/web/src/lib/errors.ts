import type { ErrorCode } from "@magdurlar/shared";
import { msg } from "@/i18n/index.ts";

/** Client-side failures that never reached the server's answer. The text is chosen at display time. */
export type LocalFailure = "not_connected" | "no_answer";

/** An error from the API (HTTP or socket ack) with its machine-readable code. The server's text is never shown. */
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

  static local(failure: LocalFailure): AppError {
    return new AppError("INTERNAL", failure, 0, { local: failure });
  }
}

/**
 * Localized wording for any failure. It depends on the error code (and typed details) only, never on the server's
 * message text, so changing or translating a server message cannot change behaviour. Unknown codes get a generic
 * message; stack traces and internal details are never shown.
 */
export function describeError(error: unknown): string {
  const m = msg();
  if (error instanceof AppError) {
    const local = error.details?.local;
    if (local === "not_connected") return m.app.notConnected;
    if (local === "no_answer") return m.app.noAnswer;
    return Object.hasOwn(m.app.errors, error.code)
      ? m.app.errors[error.code as keyof typeof m.app.errors]
      : m.app.unknownError;
  }
  if (error instanceof TypeError) return m.app.unreachable;
  return m.app.unknownError;
}

export function errorCode(error: unknown): ErrorCode | null {
  return error instanceof AppError ? error.code : null;
}
