import type { PrismaClient } from "@magdurlar/database";
import type { FastifyBaseLogger } from "fastify";
import type { Env } from "../env.ts";
import { runRetention } from "./runner.ts";

const FIRST_RUN_MS = 60_000;

/**
 * Periodic retention inside the API. Safety does not depend on this timer: runs are guarded by a database lock
 * and are idempotent, so a restart or a second instance only repeats a count or finds nothing left to do.
 */
export class RetentionScheduler {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> | null = null;
  private stopped = false;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly env: Pick<Env, "RETENTION_MODE" | "RETENTION_EXECUTE_POLICIES" | "RETENTION_INTERVAL_MIN">,
    private readonly log: FastifyBaseLogger,
  ) {}

  /** True once a run is scheduled (never while the API is in maintenance). */
  isScheduled(): boolean {
    return this.timer !== null;
  }

  start(): void {
    if (this.env.RETENTION_MODE === "off") return;
    this.schedule(FIRST_RUN_MS);
  }

  /** One run; a call while one is in progress joins it. Logs counts only. */
  runOnce(): Promise<void> {
    this.running ??= this.run().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    await this.running;
  }

  private schedule(delay: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      void this.runOnce().then(() => this.schedule(this.env.RETENTION_INTERVAL_MIN * 60_000));
    }, delay);
    this.timer.unref();
  }

  private async run(): Promise<void> {
    try {
      const execute = this.env.RETENTION_MODE === "execute" ? this.env.RETENTION_EXECUTE_POLICIES : [];
      const reports = await runRetention(this.prisma, { execute });
      this.log.info({ retention: reports }, "retention run");
    } catch (error) {
      this.log.error({ err: error }, "retention run failed");
    }
  }
}
