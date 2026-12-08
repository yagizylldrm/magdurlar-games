import { describeError, errorCode } from "./errors.ts";
import { accountStrings as t } from "./strings/account.ts";

/** Inside the account area the user is known: the sign-in wording of two codes would mislead. */
export function describeAccountError(error: unknown): string {
  const code = errorCode(error);
  if (code === "INVALID_CREDENTIALS") return t.wrongPassword;
  if (code === "USERNAME_TAKEN") return t.rename.unavailable;
  // The server says how long to wait.
  if (code === "RATE_LIMITED" && error instanceof Error) return error.message;
  return describeError(error);
}
