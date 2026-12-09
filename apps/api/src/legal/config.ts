import { readFileSync } from "node:fs";
import { type OperatorConfig, OperatorConfigSchema } from "@magdurlar/shared";

/** What start-up learned about the operator details file. Never carries values from the file. */
export type OperatorLoad =
  | { state: "unset" }
  | { state: "unreadable" }
  | { state: "invalid"; issues: string[] }
  | { state: "ok"; operator: OperatorConfig };

/**
 * Reads and validates the operator details (docs/phase6/LEGAL-CONFIGURATION.md). The result is safe to log: on
 * failure only schema paths and rule names are reported, never the text that was wrong, because the file holds
 * personal data of the operators.
 */
export function loadOperatorConfig(
  path: string,
  read: (path: string) => string = (p) => readFileSync(p, "utf8"),
): OperatorLoad {
  if (path === "") return { state: "unset" };
  let raw: string;
  try {
    raw = read(path);
  } catch {
    return { state: "unreadable" };
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { state: "invalid", issues: ["not valid JSON"] };
  }
  const parsed = OperatorConfigSchema.safeParse(json);
  if (!parsed.success) {
    return {
      state: "invalid",
      issues: parsed.error.issues.slice(0, 20).map((i) => `${i.path.join(".") || "(root)"}: ${i.code}`),
    };
  }
  return { state: "ok", operator: parsed.data };
}

/** The shape `launchBlockers` takes. */
export function operatorForBlockers(load: OperatorLoad): OperatorConfig | null | "invalid" {
  if (load.state === "ok") return load.operator;
  if (load.state === "invalid" || load.state === "unreadable") return "invalid";
  return null;
}
