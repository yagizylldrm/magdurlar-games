import { expect, test } from "bun:test";
import { overlaps } from "./subnet-overlap.ts";

test("detects overlapping and disjoint IPv4 subnets", () => {
  expect(overlaps("172.31.92.0/24", "172.31.92.0/24")).toBe(true);
  expect(overlaps("172.31.92.0/24", "172.31.0.0/16")).toBe(true);
  expect(overlaps("172.31.92.128/25", "172.31.92.0/24")).toBe(true);
  expect(overlaps("172.31.92.0/24", "172.31.93.0/24")).toBe(false);
  expect(overlaps("172.31.92.0/24", "172.17.0.0/16")).toBe(false);
  expect(overlaps("bogus", "172.17.0.0/16")).toBe(false);
});
