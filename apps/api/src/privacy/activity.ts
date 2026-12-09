import type { PrismaClient } from "@magdurlar/database";
import type { FastifyBaseLogger } from "fastify";

const DAY = 24 * 60 * 60 * 1000;
const RECHECK_MS = 60 * 60 * 1000;
const CACHE_MAX = 10_000;

/**
 * Records "meaningful authenticated activity": signing in, an authenticated HTTP request, opening a signed-in
 * socket, or sending a socket event. Heartbeats and unauthenticated visits do not count. The row is written at
 * most once a day, and the database is asked at most once an hour per user per process.
 */
export class ActivityTracker {
  private readonly checked = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaClient,
    private readonly log: FastifyBaseLogger,
    private readonly now: () => number = Date.now,
  ) {}

  /** Never throws and need not be awaited: failing to record activity must not fail the request. */
  async touch(userId: string): Promise<void> {
    const at = this.now();
    const last = this.checked.get(userId);
    if (last !== undefined && at - last < RECHECK_MS) return;
    if (this.checked.size >= CACHE_MAX) this.checked.clear();
    this.checked.set(userId, at);
    try {
      // Raw SQL so that `updatedAt` (a profile change marker) is left alone.
      await this.prisma.$executeRaw`
        UPDATE "user" SET "lastActiveAt" = ${new Date(at).toISOString()}::timestamp(3)
        WHERE id = ${userId} AND "lastActiveAt" < ${new Date(at - DAY).toISOString()}::timestamp(3)`;
    } catch (error) {
      this.checked.delete(userId);
      this.log.warn({ err: error }, "activity update failed");
    }
  }
}
