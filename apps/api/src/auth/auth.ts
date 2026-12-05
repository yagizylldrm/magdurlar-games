import type { PrismaClient } from "@magdurlar/database";
import {
  isValidUsername,
  normalizeUsername,
  PASSWORD_MAX,
  PASSWORD_MIN,
  USERNAME_MAX,
  USERNAME_MIN,
} from "@magdurlar/shared";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { username } from "better-auth/plugins";
import type { Env } from "../env.ts";

const SESSION_TTL_SEC = 60 * 60 * 24 * 30;
const SESSION_REFRESH_SEC = 60 * 60 * 24;

/**
 * Sessions live only in Postgres (no secondary storage), so every check sees revocations immediately.
 * Redis is used for rate limiting only (see docs/DECISIONS.md D9, D11).
 */
export function createAuth({ env, prisma }: { env: Env; prisma: PrismaClient }) {
  return betterAuth({
    appName: "Mağdurlar Oyun",
    baseURL: env.PUBLIC_ORIGIN,
    basePath: "/api/auth",
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.PUBLIC_ORIGIN],
    // Transactions keep user + credential creation atomic.
    database: prismaAdapter(prisma, { provider: "postgresql", transaction: true }),
    session: {
      expiresIn: SESSION_TTL_SEC,
      updateAge: SESSION_REFRESH_SEC,
      // No cookie cache: revocation must take effect immediately.
      cookieCache: { enabled: false },
    },
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
      requireEmailVerification: false,
      minPasswordLength: PASSWORD_MIN,
      maxPasswordLength: PASSWORD_MAX,
    },
    user: { changeEmail: { enabled: false } },
    plugins: [
      username({
        minUsernameLength: USERNAME_MIN,
        maxUsernameLength: USERNAME_MAX,
        usernameNormalization: normalizeUsername,
        usernameValidator: isValidUsername,
        validationOrder: { username: "post-normalization" },
      }),
    ],
    // Only reached via the HTTP handler, which this app does not expose; routes add their own limits.
    rateLimit: { enabled: false },
    advanced: {
      cookiePrefix: "magdurlar",
      useSecureCookies: env.NODE_ENV === "production",
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax", path: "/" },
      ipAddress: { ipAddressHeaders: ["x-real-ip"] },
    },
    telemetry: { enabled: false },
    logger: { disabled: env.LOG_LEVEL === "silent", level: "error" },
  });
}

export type Auth = ReturnType<typeof createAuth>;
