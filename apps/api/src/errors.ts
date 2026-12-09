import type { AppErrorPayload, ErrorCode } from "@magdurlar/shared";
import type { z } from "zod";

const STATUS: Partial<Record<ErrorCode, number>> = {
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  FORBIDDEN: 403,
  NOT_OWNER: 403,
  REGISTRATION_CLOSED: 403,
  NOT_FOUND: 404,
  VALIDATION_ERROR: 400,
  ILLEGAL_ACTION: 400,
  RATE_LIMITED: 429,
  DELETION_FAILED: 503,
  TERMS_NOT_ACCEPTED: 400,
  ADULT_DECLARATION_REQUIRED: 400,
  TERMS_REQUIRED: 403,
  INTERNAL: 500,
};

/** Expected, client-facing failure. Message is safe to show; never include secrets. */
export class DomainError extends Error {
  readonly code: ErrorCode;
  readonly details: Record<string, unknown> | undefined;

  constructor(code: ErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "DomainError";
    this.code = code;
    this.details = details;
  }

  get statusCode(): number {
    return STATUS[this.code] ?? 409;
  }

  toPayload(): AppErrorPayload {
    return this.details
      ? { code: this.code, message: this.message, details: this.details }
      : { code: this.code, message: this.message };
  }
}

export function parseOrThrow<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new DomainError("VALIDATION_ERROR", "Geçersiz istek.", {
      issues: result.error.issues.slice(0, 10).map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  return result.data;
}
