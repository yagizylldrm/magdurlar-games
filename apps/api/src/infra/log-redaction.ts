/**
 * What routine application logs may contain (docs/phase6/LOGGING-AND-BACKUPS.md).
 *
 * Requests are logged by method and path only: no query string, no headers, no body, no client address (the
 * reverse proxy's access log is the place for addresses). Room codes, which work as invitations, are cut from
 * any path. Errors are logged by type, code and stack frames; their message is dropped when it can carry
 * values (database errors quote the failing query's arguments).
 */
const ROOM_CODE_PATH = /\/oda\/[^/?#\s]+/gi;
const LONG_TOKEN = /\b[A-Za-z0-9_-]{32,}\b/g;

/** Path of a URL without query or fragment, with room codes removed. */
export function redactPath(url: string | undefined): string {
  if (!url) return "";
  const path = url.split(/[?#]/, 1)[0] ?? "";
  return path.replace(ROOM_CODE_PATH, "/oda/-");
}

interface RequestLike {
  method?: string;
  url?: string;
}

export function serializeRequest(req: RequestLike): { method: string; path: string } {
  return { method: req.method ?? "", path: redactPath(req.url) };
}

export function serializeResponse(res: { statusCode?: number }): { statusCode: number | undefined } {
  return { statusCode: res.statusCode };
}

interface ErrorLike {
  name?: string;
  message?: string;
  code?: unknown;
  stack?: string;
  clientVersion?: unknown;
  meta?: { modelName?: unknown; target?: unknown };
  cause?: unknown;
}

function isDatabaseError(err: ErrorLike): boolean {
  return (
    typeof err.clientVersion === "string" ||
    /^Prisma/.test(err.name ?? "") ||
    /^(P\d{4}|ECONN|\d{5})$/.test(String(err.code ?? ""))
  );
}

/** Frames only: the first stack line repeats the message. Paths stay, they hold no user data. */
function frames(stack: string | undefined): string | undefined {
  if (!stack) return undefined;
  return stack
    .split("\n")
    .filter((line) => /^\s+at /.test(line))
    .slice(0, 12)
    .join("\n");
}

export function serializeError(error: unknown): Record<string, unknown> {
  if (!(error instanceof Error)) return { type: typeof error };
  const err = error as Error & ErrorLike;
  const out: Record<string, unknown> = {
    type: err.name,
    ...(err.code !== undefined ? { code: String(err.code) } : {}),
  };
  if (isDatabaseError(err)) {
    // Database messages quote query arguments; keep the shape of the failure only.
    if (typeof err.meta?.modelName === "string") out.model = err.meta.modelName;
  } else if (err.message) {
    out.message = err.message.replace(LONG_TOKEN, "[redacted]").slice(0, 300);
  }
  const stack = frames(err.stack);
  if (stack) out.stack = stack;
  return out;
}

/** Header and body paths that are removed even if some future serializer lets them through. */
export const LOG_REDACT_PATHS = [
  "req.headers.cookie",
  "req.headers.authorization",
  'res.headers["set-cookie"]',
  "req.body",
  "*.password",
  "*.currentPassword",
  "*.newPassword",
  "*.token",
  "*.ledgerKey",
  "*.cookie",
];

export const logSerializers = { req: serializeRequest, res: serializeResponse, err: serializeError };
