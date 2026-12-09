import { z } from "zod";
import { LegalDeclarationShape, type PresentedVersions } from "./legal.ts";

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;
export const DISPLAY_NAME_MAX = 32;
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

const RESERVED_USERNAMES = new Set([
  "admin",
  "administrator",
  "root",
  "system",
  "moderator",
  "magdurlar",
  "support",
  "null",
  "undefined",
]);

/** ASCII-only lowercase: avoids locale-sensitive casing (e.g. Turkish dotted/dotless i). */
export function normalizeUsername(raw: string): string {
  return raw.trim().replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));
}

export function isValidUsername(value: string): boolean {
  return (
    value.length >= USERNAME_MIN &&
    value.length <= USERNAME_MAX &&
    /^[a-z0-9][a-z0-9_.]*$/.test(value) &&
    !value.endsWith(".") &&
    !value.includes("..") &&
    !RESERVED_USERNAMES.has(value)
  );
}

export const UsernameSchema = z
  .string()
  .max(64)
  .transform(normalizeUsername)
  .refine(isValidUsername, { message: "username_invalid" });

/** Letters (any script, incl. Turkish), marks, digits, spaces and a little punctuation. No control/format chars. */
const DISPLAY_NAME_RE = /^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} _.'!?-]*$/u;

export function normalizeDisplayName(raw: string): string {
  return raw.normalize("NFC").trim().replace(/\s+/g, " ");
}

export const DisplayNameSchema = z
  .string()
  .max(128)
  .transform(normalizeDisplayName)
  .refine((v) => [...v].length >= 1 && [...v].length <= DISPLAY_NAME_MAX && DISPLAY_NAME_RE.test(v), {
    message: "display_name_invalid",
  });

export const PasswordSchema = z.string().min(PASSWORD_MIN).max(PASSWORD_MAX);

export const RegisterSchema = z.strictObject({
  username: UsernameSchema,
  displayName: DisplayNameSchema,
  password: PasswordSchema,
  ...LegalDeclarationShape,
});
export type RegisterInput = z.input<typeof RegisterSchema>;

export const LoginSchema = z.strictObject({
  username: UsernameSchema,
  password: z.string().min(1).max(PASSWORD_MAX),
});
export type LoginInput = z.input<typeof LoginSchema>;

export const UpdateProfileSchema = z.strictObject({
  displayName: DisplayNameSchema,
});
export type UpdateProfileInput = z.input<typeof UpdateProfileSchema>;

export const ChangePasswordSchema = z.strictObject({
  currentPassword: z.string().min(1).max(PASSWORD_MAX),
  newPassword: PasswordSchema,
});
export type ChangePasswordInput = z.input<typeof ChangePasswordSchema>;

export type RegistrationMode = "open" | "closed";

export interface MeResponse {
  id: string;
  username: string;
  displayName: string;
  createdAt: string;
}

export interface PublicConfig {
  registrationMode: RegistrationMode;
  /** The document versions the registration form presents; they are sent back and checked. */
  legal: PresentedVersions;
}
