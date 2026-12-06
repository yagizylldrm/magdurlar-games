import { describe, expect, test } from "bun:test";
import { overlaps } from "./subnet-overlap.ts";
import { DOCKER_DEFAULT_POOLS, KINDS, type Kind, routeCidrs, subnetPlan, TRACKS, type Track } from "./subnets.ts";

const all = (Object.keys(TRACKS) as Track[]).flatMap((track) =>
  (Object.keys(KINDS) as Kind[]).flatMap((kind) => {
    const plan = subnetPlan(track, kind);
    return [plan.edge, plan.internal, plan.hostdev].map((cidr) => ({ track, kind, cidr }));
  }),
);

describe("phase 2 subnet plan", () => {
  test("every network of every track and stack kind gets a distinct, non-overlapping /24", () => {
    for (const [i, a] of all.entries()) {
      expect(a.cidr).toMatch(/^10\.93\.\d{1,3}\.0\/24$/);
      for (const b of all.slice(i + 1)) expect(overlaps(a.cidr, b.cidr), `${a.cidr} vs ${b.cidr}`).toBe(false);
    }
  });

  test("no planned subnet lies in Docker's default address pools", () => {
    for (const { cidr } of all) for (const pool of DOCKER_DEFAULT_POOLS) expect(overlaps(cidr, pool)).toBe(false);
  });

  test("the main stack's documented and actual subnets are not reused", () => {
    for (const { cidr } of all) {
      for (const main of ["172.31.89.0/24", "172.24.0.0/16", "172.25.0.0/16", "172.26.0.0/16"]) {
        expect(overlaps(cidr, main)).toBe(false);
      }
    }
  });

  test("known values stay stable (existing worktree .env files depend on them)", () => {
    expect(subnetPlan("int", "dev")).toEqual({
      edge: "10.93.0.0/24",
      internal: "10.93.1.0/24",
      hostdev: "10.93.2.0/24",
    });
    expect(subnetPlan("tavla", "e2e")).toEqual({
      edge: "10.93.52.0/24",
      internal: "10.93.53.0/24",
      hostdev: "10.93.54.0/24",
    });
    expect(subnetPlan("default", "smoke").edge).toBe("10.93.248.0/24");
  });
});

describe("routeCidrs", () => {
  test("expands macOS netstat destinations and skips non-routable entries", () => {
    const netstat = `Routing tables

Internet:
Destination        Gateway            Flags               Netif Expire
default            192.168.1.1        UGScg                 en0
127                127.0.0.1          UCS                   lo0
127.0.0.1          127.0.0.1          UH                    lo0
169.254            link#12            UCS                   en0      !
192.168.1          link#12            UCS                   en0      !
10.8/16            utun4              USc                   utun4
192.168.1.222/32   link#12            UCS                   en0      !
224.0.0/4          link#12            UmCS                  en0      !
255.255.255.255/32 link#12            UCS                   en0      !`;
    expect(routeCidrs(netstat)).toEqual([
      "127.0.0.0/8",
      "127.0.0.1/32",
      "192.168.1.0/24",
      "10.8.0.0/16",
      "192.168.1.222/32",
    ]);
  });

  test("a VPN route over the planned range would be detected", () => {
    const routes = routeCidrs("10.93/16  utun3  USc  utun3");
    expect(overlaps(subnetPlan("okey", "e2e").edge, routes[0] ?? "")).toBe(true);
  });
});
