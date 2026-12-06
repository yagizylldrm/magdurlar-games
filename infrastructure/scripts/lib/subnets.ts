/**
 * Fixed Docker subnets for Phase 2 worktree stacks. Every network of every isolated stack (dev, e2e,
 * smoke) gets an explicit /24 inside 10.93.0.0/16, so nothing is left to Docker's default address pools
 * (172.17-31.0.0/16, 192.168.0.0/16 in /20 blocks), which other projects draw from, and which once handed
 * an e2e stack's internal network the whole of 172.31.0.0/16.
 *
 * Third octet = track * 16 + kind * 4 + network (edge 0, internal 1, hostdev 2).
 *
 * CLI: bun subnets.ts <track> <kind>  → prints EDGE_SUBNET=… INTERNAL_SUBNET=… HOSTDEV_SUBNET=… lines.
 */
export const SUBNET_BASE = "10.93";
export const TRACKS = {
  int: 0,
  pisti: 1,
  satranc: 2,
  tavla: 3,
  dama: 4,
  okey: 5,
  batak: 6,
  ui: 7,
  uicards: 8,
  uiboards: 9,
  uitiles: 10,
  default: 15,
} as const;
export const KINDS = { dev: 0, e2e: 1, smoke: 2 } as const;
export const NETWORKS = { edge: 0, internal: 1, hostdev: 2 } as const;
export type Track = keyof typeof TRACKS;
export type Kind = keyof typeof KINDS;

export interface SubnetPlan {
  edge: string;
  internal: string;
  hostdev: string;
}

export function subnetPlan(track: Track, kind: Kind): SubnetPlan {
  const octet = (network: keyof typeof NETWORKS) => TRACKS[track] * 16 + KINDS[kind] * 4 + NETWORKS[network];
  const cidr = (network: keyof typeof NETWORKS) => `${SUBNET_BASE}.${octet(network)}.0/24`;
  return { edge: cidr("edge"), internal: cidr("internal"), hostdev: cidr("hostdev") };
}

/** Docker Engine's built-in default address pools (used when a network has no explicit subnet). */
export const DOCKER_DEFAULT_POOLS = [...Array.from({ length: 15 }, (_, i) => `172.${17 + i}.0.0/16`), "192.168.0.0/16"];

/**
 * Destinations of `netstat -rn -f inet` as CIDRs (macOS abbreviates: "192.168.1" is 192.168.1.0/24,
 * "127" is 127.0.0.0/8). Skips default routes, link-local, multicast and broadcast entries.
 */
export function routeCidrs(netstat: string): string[] {
  const out: string[] = [];
  for (const line of netstat.split("\n")) {
    const dest = line.trim().split(/\s+/)[0] ?? "";
    if (!/^\d+(\.\d+){0,3}(\/\d+)?$/.test(dest)) continue;
    const [addr = "", bits] = dest.split("/");
    const parts = addr.split(".").map(Number);
    if (parts[0] === 169 || (parts[0] ?? 0) >= 224) continue;
    const prefix = bits !== undefined ? Number(bits) : parts.length * 8;
    while (parts.length < 4) parts.push(0);
    out.push(`${parts.join(".")}/${prefix}`);
  }
  return out;
}

if (import.meta.main) {
  const [track, kind] = process.argv.slice(2);
  if (!track || !(track in TRACKS) || !kind || !(kind in KINDS)) {
    console.error(`usage: subnets.ts <${Object.keys(TRACKS).join("|")}> <${Object.keys(KINDS).join("|")}>`);
    process.exit(2);
  }
  const plan = subnetPlan(track as Track, kind as Kind);
  console.log(`EDGE_SUBNET=${plan.edge}\nINTERNAL_SUBNET=${plan.internal}\nHOSTDEV_SUBNET=${plan.hostdev}`);
}
