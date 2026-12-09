import { msg } from "@/i18n/index.ts";
import { AppError, describeError, errorCode } from "./errors.ts";

/** Inside the account area the user is known: the sign-in wording of two codes would mislead. */
export function describeAccountError(error: unknown): string {
  const t = msg().account;
  const code = errorCode(error);
  if (code === "INVALID_CREDENTIALS") return t.wrongPassword;
  if (code === "USERNAME_TAKEN") return t.rename.unavailable;
  // The server names the limit; the wording is ours.
  if (code === "RATE_LIMITED" && error instanceof AppError) {
    const limit = error.details?.limit;
    if (typeof limit === "string" && Object.hasOwn(t.limits, limit)) return t.limits[limit as keyof typeof t.limits];
  }
  return describeError(error);
}
