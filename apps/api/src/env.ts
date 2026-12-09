import {
  type LaunchBlocker,
  LEGAL_REGISTRY,
  launchBlockers,
  type OperatorConfig,
  type PolicyRegistry,
} from "@magdurlar/shared";
import { z } from "zod";
import { loadOperatorConfig, type OperatorLoad, operatorForBlockers } from "./legal/config.ts";
import { EXECUTABLE_POLICIES } from "./retention/policies.ts";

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
    /**
     * Closed unless set to `open`. In production `open` also needs COMPLIANCE_LAUNCH_APPROVED (see
     * effectiveRegistrationMode). `invite` was removed; a leftover value means closed.
     */
    REGISTRATION_MODE: z
      .enum(["open", "closed", "invite"])
      .default("closed")
      .transform((mode) => (mode === "open" ? "open" : "closed")),
    /** Set only after the owner approves the compliance release (docs/phase6/REGISTRATION-FREEZE.md). */
    COMPLIANCE_LAUNCH_APPROVED: booleanString,
    /**
     * Path of the JSON file with the operators' legal identity (docs/phase6/LEGAL-CONFIGURATION.md). Public
     * registration stays closed in production while it is missing, invalid or still holds placeholders.
     */
    LEGAL_CONFIG_FILE: z.string().default(""),
    /** Retention: `dry-run` only counts. `execute` also needs RETENTION_EXECUTE_POLICIES. */
    RETENTION_MODE: z.enum(["off", "dry-run", "execute"]).default("dry-run"),
    RETENTION_EXECUTE_POLICIES: z
      .string()
      .default("")
      .transform((raw) =>
        raw
          .split(",")
          .map((id) => id.trim())
          .filter(Boolean),
      )
      .pipe(z.array(z.enum(EXECUTABLE_POLICIES))),
    RETENTION_INTERVAL_MIN: z.coerce.number().int().min(5).max(1440).default(60),
    /** HMAC key for the account-deletion ledger. Account deletion refuses to run without it. */
    DELETION_LEDGER_KEY: z
      .string()
      .default("")
      .refine((v) => v === "" || v.length >= 32, "DELETION_LEDGER_KEY must be at least 32 characters"),
    /** Directory for the deletion journal and the restore marker (a volume apart from the database). Empty: off. */
    LEDGER_JOURNAL_DIR: z.string().default(""),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
    ROOM_RECONNECT_GRACE_SEC: z.coerce.number().int().min(1).max(3600).default(300),
    ROOM_IDLE_TIMEOUT_MIN: z.coerce.number().int().min(1).max(1440).default(30),
    ENABLE_TEST_GAMES: booleanString,
    /**
     * Registrations per client IP per 10 minutes. Only the throwaway e2e stack raises it: every browser
     * there reaches the API from the same nginx gateway address. Production may only lower it.
     */
    REGISTER_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(10_000).default(5),
    /**
     * Requests per client IP per minute across the API. Only the throwaway e2e stack raises it (every browser
     * there shares one address); production may only keep or lower the default.
     */
    GLOBAL_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(100_000).default(300),
    /** Trust X-Forwarded-For / X-Real-IP set by nginx. Only enable when the API is reachable solely via nginx. */
    TRUST_PROXY: booleanString,
  })
  .transform((env) => ({
    ...env,
    REGISTRATION_MODE: effectiveRegistrationMode(env),
  }))
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === "production") {
      if (env.ENABLE_TEST_GAMES) {
        ctx.addIssue({
          code: "custom",
          path: ["ENABLE_TEST_GAMES"],
          message: "test games must not be enabled in production",
        });
      }
      if (env.GLOBAL_RATE_LIMIT_MAX > 300) {
        ctx.addIssue({
          code: "custom",
          path: ["GLOBAL_RATE_LIMIT_MAX"],
          message: "the request rate limit cannot be raised in production",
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

export type Env = z.infer<typeof EnvSchema> & {
  /** Operator details and the reasons registration cannot open; codes only. */
  LEGAL: LegalRuntime;
};

export interface LegalRuntime {
  load: OperatorLoad["state"];
  issues: string[];
  /** Present only when the file is valid. */
  operator: OperatorConfig | null;
  blockers: LaunchBlocker[];
}

function effectiveRegistrationMode(env: {
  NODE_ENV: string;
  REGISTRATION_MODE: "open" | "closed";
  COMPLIANCE_LAUNCH_APPROVED: boolean;
}): "open" | "closed" {
  if (env.NODE_ENV === "production" && !env.COMPLIANCE_LAUNCH_APPROVED) return "closed";
  return env.REGISTRATION_MODE;
}

/**
 * Settings left over from invitation-code registration. They are accepted so that an old `.env` cannot stop
 * the API from starting, and reported at boot so the operator removes them. Values are never included.
 */
export function deprecatedEnvWarnings(source: Record<string, string | undefined> = process.env): string[] {
  const warnings: string[] = [];
  if (source.REGISTRATION_MODE === "invite") {
    warnings.push("REGISTRATION_MODE=invite is no longer supported: registration is closed. Set REGISTRATION_MODE.");
  }
  const approved = source.COMPLIANCE_LAUNCH_APPROVED === "true" || source.COMPLIANCE_LAUNCH_APPROVED === "1";
  if (source.NODE_ENV === "production" && source.REGISTRATION_MODE === "open" && !approved) {
    warnings.push("REGISTRATION_MODE=open is ignored until COMPLIANCE_LAUNCH_APPROVED=true: registration is closed.");
  }
  if (source.REGISTRATION_INVITE_CODE) {
    warnings.push("REGISTRATION_INVITE_CODE is no longer used: delete it from the environment.");
  }
  return warnings;
}

export interface LegalLoadOptions {
  registry?: PolicyRegistry;
  now?: Date;
  readFile?: (path: string) => string;
}

export function loadEnv(source: Record<string, string | undefined> = process.env, legal: LegalLoadOptions = {}): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const data = parsed.data;
  const load = loadOperatorConfig(data.LEGAL_CONFIG_FILE, legal.readFile);
  const blockers = launchBlockers(legal.registry ?? LEGAL_REGISTRY, operatorForBlockers(load), legal.now ?? new Date());
  const runtime: LegalRuntime = {
    load: load.state,
    issues: load.state === "invalid" ? load.issues : [],
    operator: load.state === "ok" ? load.operator : null,
    blockers,
  };
  // Production opens registration only when the owner approved the launch AND the legal documents and operator
  // details are ready. Outside production the gate is not applied, so development and tests can exercise the form.
  const closedForLegal = data.NODE_ENV === "production" && blockers.length > 0;
  // Without the ledger key an erasure cannot be recorded, so accounts must not be created that cannot be erased.
  const closedForLedger = data.NODE_ENV === "production" && !data.DELETION_LEDGER_KEY;
  return {
    ...data,
    REGISTRATION_MODE: closedForLegal || closedForLedger ? "closed" : data.REGISTRATION_MODE,
    LEGAL: runtime,
  };
}

/** Boot-time warning when production asked for open registration but legal readiness keeps it closed. */
export function legalLaunchWarnings(env: Env): string[] {
  if (env.NODE_ENV !== "production") return [];
  const warnings: string[] = [];
  if (env.COMPLIANCE_LAUNCH_APPROVED && env.LEGAL.blockers.length > 0) {
    warnings.push(`Registration stays closed: legal readiness blockers: ${env.LEGAL.blockers.join(", ")}`);
  }
  if (!env.DELETION_LEDGER_KEY) {
    warnings.push("DELETION_LEDGER_KEY is not set: account deletion is unavailable and registration stays closed.");
  }
  if (!env.LEDGER_JOURNAL_DIR) {
    warnings.push("LEDGER_JOURNAL_DIR is not set: deletions are not journaled outside the database (BACKUP-RUNBOOK).");
  }
  return warnings;
}
