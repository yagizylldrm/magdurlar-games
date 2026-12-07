import { z } from "zod";

function urlWithProtocols(protocols: string[], label: string) {
  return z.string().refine(
    (value) => {
      try {
        const url = new URL(value);
        return protocols.includes(url.protocol) && url.hostname.length > 0;
      } catch {
        return false;
      }
    },
    {
      message: `${label} must be a valid ${protocols.join(" or ")} URL with a host (percent-encode special characters)`,
    },
  );
}

const booleanString = z
  .enum(["true", "false", "1", "0", ""])
  .default("false")
  .transform((v) => v === "true" || v === "1");

export const EnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    HOST: z.string().default("0.0.0.0"),
    PORT: z.coerce.number().int().min(0).max(65535).default(3000),
    PUBLIC_ORIGIN: urlWithProtocols(["http:", "https:"], "PUBLIC_ORIGIN").transform((u) => new URL(u).origin),
    DATABASE_URL: urlWithProtocols(["postgresql:", "postgres:"], "DATABASE_URL"),
    REDIS_URL: urlWithProtocols(["redis:", "rediss:"], "REDIS_URL"),
    BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
    /** `invite` was removed; a leftover value means open (see deprecatedEnvWarnings). */
    REGISTRATION_MODE: z
      .enum(["open", "closed", "invite"])
      .default("open")
      .transform((mode) => (mode === "closed" ? "closed" : "open")),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
    ROOM_RECONNECT_GRACE_SEC: z.coerce.number().int().min(1).max(3600).default(300),
    ROOM_IDLE_TIMEOUT_MIN: z.coerce.number().int().min(1).max(1440).default(30),
    ENABLE_TEST_GAMES: booleanString,
    /**
     * Registrations per client IP per 10 minutes. Only the throwaway e2e stack raises it: every browser
     * there reaches the API from the same nginx gateway address. Production may only lower it.
     */
    REGISTER_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(10_000).default(5),
    /** Trust X-Forwarded-For / X-Real-IP set by nginx. Only enable when the API is reachable solely via nginx. */
    TRUST_PROXY: booleanString,
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === "production") {
      if (env.ENABLE_TEST_GAMES) {
        ctx.addIssue({
          code: "custom",
          path: ["ENABLE_TEST_GAMES"],
          message: "test games must not be enabled in production",
        });
      }
      if (env.REGISTER_RATE_LIMIT_MAX > 5) {
        ctx.addIssue({
          code: "custom",
          path: ["REGISTER_RATE_LIMIT_MAX"],
          message: "the registration rate limit cannot be raised in production",
        });
      }
      if (/change-me/i.test(env.BETTER_AUTH_SECRET)) {
        ctx.addIssue({ code: "custom", path: ["BETTER_AUTH_SECRET"], message: "replace the placeholder secret" });
      }
    }
  });

export type Env = z.infer<typeof EnvSchema>;

/**
 * Settings left over from invitation-code registration. They are accepted so that an old `.env` cannot stop
 * the API from starting, and reported at boot so the operator removes them. Values are never included.
 */
export function deprecatedEnvWarnings(source: Record<string, string | undefined> = process.env): string[] {
  const warnings: string[] = [];
  if (source.REGISTRATION_MODE === "invite") {
    warnings.push("REGISTRATION_MODE=invite is no longer supported: registration is open. Set REGISTRATION_MODE=open.");
  }
  if (source.REGISTRATION_INVITE_CODE) {
    warnings.push("REGISTRATION_INVITE_CODE is no longer used: delete it from the environment.");
  }
  return warnings;
}

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}
