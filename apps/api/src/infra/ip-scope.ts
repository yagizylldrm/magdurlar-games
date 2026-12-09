import { isIP } from "node:net";

/**
 * The part of a client address that one party can realistically rotate through: the address itself for IPv4,
 * the /64 network for IPv6 (a single subscriber normally owns a whole /64). IPv4-mapped IPv6 counts as IPv4.
 * Anything unparseable falls into one shared "unknown" bucket, so a missing address never means "no limit".
 */
export function ipScope(address: string | undefined): string {
  if (!address) return "unknown";
  const bare = address.split("%")[0]?.toLowerCase() ?? "";
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(bare);
  const candidate = mapped?.[1] ?? bare;
  const family = isIP(candidate);
  if (family === 4) return candidate;
  if (family !== 6) return "unknown";
  const [head = "", tail = ""] = candidate.split("::");
  const front = head ? head.split(":") : [];
  const back = tail ? tail.split(":") : [];
  const groups = candidate.includes("::")
    ? [...front, ...Array<string>(Math.max(0, 8 - front.length - back.length)).fill("0"), ...back]
    : front;
  return `${groups
    .slice(0, 4)
    .map((g) => g.padStart(4, "0"))
    .join(":")}::/64`;
}
