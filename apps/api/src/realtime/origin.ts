import type { IncomingHttpHeaders } from "node:http";

/**
 * Same-origin check for Socket.IO handshakes (CSWSH protection).
 * Browsers always send Origin on WebSocket upgrades and cross-origin requests, but omit it on
 * same-origin GETs (Engine.IO polling). An originless request is accepted only when Fetch Metadata
 * confirms it is same-origin.
 */
export function isAllowedSocketOrigin(headers: IncomingHttpHeaders, publicOrigin: string): boolean {
  const origin = headers.origin;
  if (origin !== undefined) return origin === publicOrigin;
  return headers["sec-fetch-site"] === "same-origin";
}
