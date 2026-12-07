/**
 * When a disconnected member's grace runs out. The only inputs are the persisted `disconnectedAt`, the
 * configured grace and the time this process booted, so a restart never extends an absent member's deadline,
 * while everyone still gets a short window to reconnect after it.
 */
const BOOT_WINDOW_MS = 30_000;

export class PresencePolicy {
  private readonly bootWindowMs: number;
  private bootedAt = 0;

  constructor(
    private readonly graceMs: number,
    private readonly clock: () => number = Date.now,
  ) {
    this.bootWindowMs = Math.min(BOOT_WINDOW_MS, graceMs);
  }

  now(): Date {
    return new Date(this.clock());
  }

  markBoot(): void {
    this.bootedAt = this.clock();
  }

  /** Epoch milliseconds at which a member disconnected at `disconnectedAt` expires. */
  deadline(disconnectedAt: Date): number {
    return Math.max(disconnectedAt.getTime() + this.graceMs, this.bootedAt + this.bootWindowMs);
  }

  /** Members disconnected at or before this have expired; null while the post-boot window is still open. */
  expiredCutoff(): Date | null {
    const now = this.clock();
    return now < this.bootedAt + this.bootWindowMs ? null : new Date(now - this.graceMs);
  }
}
