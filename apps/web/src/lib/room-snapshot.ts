import type { RoomSnapshot } from "@magdurlar/shared";

/**
 * Whether `incoming` is older than `current`. Acks and pushes can arrive out of order; presence does not always
 * change the version, so equal versions are ordered by server time (which an older API does not send).
 */
export function isOlderSnapshot(incoming: RoomSnapshot, current: RoomSnapshot): boolean {
  if (incoming.version !== current.version) return incoming.version < current.version;
  return (incoming.serverNow ?? 0) < (current.serverNow ?? 0);
}
