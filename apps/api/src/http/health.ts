import type { PrismaClient } from "@magdurlar/database";
import type { FastifyInstance } from "fastify";
import type { Redis } from "../infra/redis.ts";

interface HealthDeps {
  prisma: PrismaClient;
  redis: Redis;
  isShuttingDown: () => boolean;
  /** Why the API is refusing traffic (an unreconciled restore), or null. */
  maintenance: () => string | null;
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export function registerHealthRoutes(app: FastifyInstance, deps: HealthDeps): void {
  const opts = { config: { rateLimit: false }, logLevel: "warn" } as const;

  app.get("/api/health/live", opts, async () => ({ status: "ok" }));

  app.get("/api/health/ready", opts, async (_req, reply) => {
    if (deps.isShuttingDown()) {
      return reply.status(503).send({ status: "shutting_down" });
    }
    const maintenance = deps.maintenance();
    if (maintenance) return reply.status(503).send({ status: maintenance });
    const [db, redis] = await Promise.allSettled([
      withTimeout(deps.prisma.$queryRaw`SELECT 1`, 2_000),
      withTimeout(deps.redis.ping(), 2_000),
    ]);
    const checks = { database: db.status === "fulfilled", redis: redis.status === "fulfilled" };
    const ok = checks.database && checks.redis;
    return reply.status(ok ? 200 : 503).send({ status: ok ? "ok" : "degraded", checks });
  });
}
