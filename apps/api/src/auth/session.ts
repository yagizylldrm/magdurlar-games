import type { IncomingHttpHeaders } from "node:http";
import type { PrismaClient } from "@magdurlar/database";
import type { MeResponse } from "@magdurlar/shared";
import { fromNodeHeaders } from "better-auth/node";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { DomainError } from "../errors.ts";
import type { ActivityTracker } from "../privacy/activity.ts";
import type { Auth } from "./auth.ts";

export interface AuthContext {
  userId: string;
  sessionId: string;
  expiresAt: Date;
  user: MeResponse;
}

declare module "fastify" {
  interface FastifyRequest {
    authContext: AuthContext | null;
    /** Refreshed session cookies to forward on the response. */
    sessionCookies: string[] | null;
  }
}

interface SessionUser {
  id: string;
  name: string;
  username?: string | null;
  createdAt: Date | string;
}

export function toMe(user: SessionUser): MeResponse {
  return {
    id: user.id,
    username: user.username ?? "",
    displayName: user.name,
    createdAt: new Date(user.createdAt).toISOString(),
  };
}

export class SessionResolver {
  constructor(
    private readonly auth: Auth,
    private readonly prisma: PrismaClient,
    private readonly activity: ActivityTracker,
  ) {}

  /**
   * Resolve the session from request/handshake headers. Null when absent, invalid, revoked or expired.
   * `refresh: false` (socket handshakes) never extends the session, because there is no response to carry a cookie.
   */
  async resolve(
    headers: IncomingHttpHeaders | Headers,
    options: { refresh?: boolean } = {},
  ): Promise<{ ctx: AuthContext; setCookies: string[] } | null> {
    const h = headers instanceof Headers ? headers : fromNodeHeaders(headers);
    if (!h.get("cookie")) return null;
    const result = await this.auth.api.getSession({
      headers: h,
      query: { disableRefresh: options.refresh === false },
      returnHeaders: true,
    });
    if (!result.response) return null;
    const { user, session } = result.response;
    return {
      ctx: {
        userId: user.id,
        sessionId: session.id,
        expiresAt: new Date(session.expiresAt),
        user: toMe(user),
      },
      setCookies: result.headers.getSetCookie(),
    };
  }

  /** Cheap revocation check by session id (primary key lookup). Returns the expiry or null if revoked/expired. */
  async currentExpiry(sessionId: string): Promise<Date | null> {
    const row = await this.prisma.session.findUnique({ where: { id: sessionId }, select: { expiresAt: true } });
    if (!row || row.expiresAt.getTime() <= Date.now()) return null;
    return row.expiresAt;
  }

  /** Fastify preHandler that rejects unauthenticated requests. */
  requireSession = async (request: FastifyRequest): Promise<void> => {
    const resolved = await this.resolve(request.headers);
    if (!resolved) throw new DomainError("UNAUTHENTICATED", "Oturum açmanız gerekiyor.");
    request.authContext = resolved.ctx;
    await this.activity.touch(resolved.ctx.userId);
    if (resolved.setCookies.length > 0) request.sessionCookies = resolved.setCookies;
  };

  /** Forward refreshed session cookies (sliding expiry) on authenticated responses. */
  register(app: FastifyInstance): void {
    app.decorateRequest("authContext", null);
    app.decorateRequest("sessionCookies", null);
    app.addHook("onSend", async (request, reply, payload) => {
      const ctx = request.authContext;
      if (request.sessionCookies && ctx && !reply.hasHeader("set-cookie")) {
        // Don't resurrect a session that was revoked (e.g. by a concurrent password change) mid-request.
        if (await this.currentExpiry(ctx.sessionId)) reply.header("set-cookie", request.sessionCookies);
      }
      return payload;
    });
  }
}

export function getAuthContext(request: FastifyRequest): AuthContext {
  if (!request.authContext) throw new DomainError("UNAUTHENTICATED", "Oturum açmanız gerekiyor.");
  return request.authContext;
}
