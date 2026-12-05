import type { IncomingHttpHeaders } from "node:http";
import type { MeResponse } from "@magdurlar/shared";
import { fromNodeHeaders } from "better-auth/node";
import type { FastifyRequest } from "fastify";
import { DomainError } from "../errors.ts";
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
  constructor(private readonly auth: Auth) {}

  /** Resolve the session from request/handshake headers (session cookie). Null when absent or invalid. */
  async resolve(headers: IncomingHttpHeaders | Headers): Promise<AuthContext | null> {
    const h = headers instanceof Headers ? headers : fromNodeHeaders(headers);
    if (!h.get("cookie")) return null;
    const result = await this.auth.api.getSession({ headers: h });
    if (!result) return null;
    return {
      userId: result.user.id,
      sessionId: result.session.id,
      expiresAt: new Date(result.session.expiresAt),
      user: toMe(result.user),
    };
  }

  /** Fastify preHandler that rejects unauthenticated requests. */
  requireSession = async (request: FastifyRequest): Promise<void> => {
    const ctx = await this.resolve(request.headers);
    if (!ctx) throw new DomainError("UNAUTHENTICATED", "Oturum açmanız gerekiyor.");
    request.authContext = ctx;
  };
}

export function getAuthContext(request: FastifyRequest): AuthContext {
  if (!request.authContext) throw new DomainError("UNAUTHENTICATED", "Oturum açmanız gerekiyor.");
  return request.authContext;
}
