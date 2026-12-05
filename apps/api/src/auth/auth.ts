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
import type { Redis } from "../infra/redis.ts";

const SESSION_TTL_SEC = 60 * 60 * 24 * 30;
const SESSION_REFRESH_SEC = 60 * 60 * 24;

export function createAuth({ env, prisma, redis }: { env: Env; prisma: PrismaClient; redis: Redis }) {
  return betterAuth({
    appName: "Mağdurlar Oyun",
    baseURL: env.PUBLIC_ORIGIN,
    basePath: "/api/auth",
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.PUBLIC_ORIGIN],
    database: prismaAdapter(prisma, { provider: "postgresql" }),
    secondaryStorage: {
      get: (key) => redis.get(`ba:${key}`),
      set: async (key, value, ttl) => {
        if (ttl) await redis.set(`ba:${key}`, value, "EX", ttl);
        else await redis.set(`ba:${key}`, value);
      },
      delete: async (key) => {
        await redis.del(`ba:${key}`);
      },
      getAndDelete: (key) => redis.getdel(`ba:${key}`),
      increment: async (key, ttl) => {
        // INCR + EXPIRE NX in one round trip: TTL applies only when the counter is created.
        const result = await redis.multi().incr(`ba:${key}`).expire(`ba:${key}`, ttl, "NX").exec();
        const value = result?.[0]?.[1];
        if (typeof value !== "number") throw new Error("secondary storage increment failed");
        return value;
      },
    },
    session: {
      // Postgres stays the source of truth so sessions survive a Redis flush.
      storeSessionInDatabase: true,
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
