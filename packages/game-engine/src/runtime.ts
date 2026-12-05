import type { ErrorCode, GameOutcome } from "@magdurlar/shared";
import type { Rng } from "./rng.ts";
import type { AnyGameDefinition, EngineEvent, SeatInfo } from "./types.ts";

export interface CommitRequest {
  previousVersion: number;
  version: number;
  seat: number;
  actionId: string;
  action: unknown;
  state: unknown;
  events: EngineEvent[];
  outcome: GameOutcome | null;
  /** Opaque caller context from `SubmitRequest.context` (e.g. the server-derived auth session id). */
  context?: Readonly<Record<string, string>>;
}

/** Thrown by persistence when the stored version moved on (another writer or an abort). */
export class StaleStateError extends Error {
  constructor(message = "stored game state changed") {
    super(message);
    this.name = "StaleStateError";
  }
}

/** Thrown by persistence when the actionId was already recorded. */
export class DuplicateActionError extends Error {
  constructor() {
    super("duplicate action");
    this.name = "DuplicateActionError";
  }
}

export interface RuntimePersistence {
  /** Atomically persist state + history if and only if the stored version equals `previousVersion`. */
  commit(request: CommitRequest): Promise<void>;
}

export interface SubmitRequest {
  actionId: string;
  expectedVersion: number;
  action: unknown;
  /**
   * Optional precondition evaluated inside the serialized queue, immediately before processing
   * (e.g. "the caller's session is still valid"). Returning false rejects with UNAUTHENTICATED.
   */
  guard?: () => Promise<boolean>;
  /** Passed through unchanged to `CommitRequest.context` so persistence can re-check it atomically. */
  context?: Readonly<Record<string, string>>;
}

export type SubmitResult =
  | { ok: true; version: number; events: EngineEvent[]; outcome: GameOutcome | null }
  | { ok: false; code: ErrorCode; message: string; version: number };

export interface RuntimeInit {
  state: unknown;
  version: number;
  seats: readonly SeatInfo[];
  rng: Rng;
  persistence: RuntimePersistence;
  /** Recently accepted actions (e.g. loaded from history after a restart), scoped per seat like the DB constraint. */
  recentActions?: Iterable<{ seat: number; actionId: string }>;
}

const RECENT_ACTION_LIMIT = 512;

function actionKey(seat: number, actionId: string): string {
  return `${seat}:${actionId}`;
}

/** JSON round-trip: the in-memory state is always exactly what persistence stores. */
function cloneState(state: unknown): unknown {
  return JSON.parse(JSON.stringify(state));
}

/**
 * Server-authoritative runtime for one game session. Submissions are processed strictly one at a
 * time; each is validated against a private copy and only becomes visible after persistence commits.
 * Any failure leaves the state and version untouched.
 */
export class GameRuntime {
  private state: unknown;
  private currentVersion: number;
  private readonly recent: string[] = [];
  private readonly recentSet = new Set<string>();
  private queue: Promise<unknown> = Promise.resolve();
  private stale = false;

  constructor(
    readonly definition: AnyGameDefinition,
    private readonly init: RuntimeInit,
  ) {
    this.state = cloneState(init.state);
    this.currentVersion = init.version;
    for (const entry of init.recentActions ?? []) this.remember(actionKey(entry.seat, entry.actionId));
  }

  get version(): number {
    return this.currentVersion;
  }

  get seats(): readonly SeatInfo[] {
    return this.init.seats;
  }

  /** True once persistence reported that the stored state moved on; callers should reload. */
  get isStale(): boolean {
    return this.stale;
  }

  outcome(): GameOutcome | null {
    return this.definition.outcome(this.state);
  }

  projectFor(seat: number | null): unknown {
    return seat === null
      ? this.definition.projectForSpectator(this.state)
      : this.definition.projectForPlayer(this.state, seat);
  }

  activeSeats(): readonly number[] {
    return this.definition.activeSeats(this.state);
  }

  submit(seat: number, request: SubmitRequest): Promise<SubmitResult> {
    const run = this.queue.then(() => this.process(seat, request));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private fail(code: ErrorCode, message: string): SubmitResult {
    return { ok: false, code, message, version: this.currentVersion };
  }

  private remember(key: string): void {
    if (this.recentSet.has(key)) return;
    this.recent.push(key);
    this.recentSet.add(key);
    if (this.recent.length > RECENT_ACTION_LIMIT) {
      const evicted = this.recent.shift();
      if (evicted !== undefined) this.recentSet.delete(evicted);
    }
  }

  private async process(seat: number, request: SubmitRequest): Promise<SubmitResult> {
    const def = this.definition;
    if (this.stale) return this.fail("STALE_VERSION", "Oyun durumu güncellendi; yeniden senkronize edin.");
    if (!this.init.seats.some((s) => s.seat === seat)) return this.fail("FORBIDDEN", "Bu oyunda koltuğunuz yok.");
    if (request.guard && !(await request.guard())) return this.fail("UNAUTHENTICATED", "Oturum sona erdi.");
    const key = actionKey(seat, request.actionId);
    if (this.recentSet.has(key)) return this.fail("DUPLICATE_ACTION", "Bu hamle zaten işlendi.");
    if (request.expectedVersion !== this.currentVersion) {
      return this.fail("STALE_VERSION", "Oyun durumu değişti; yeniden senkronize edin.");
    }
    if (def.outcome(this.state) !== null) return this.fail("INVALID_STATE", "Oyun bitti.");

    const parsed = def.actionSchema.safeParse(request.action);
    if (!parsed.success) return this.fail("VALIDATION_ERROR", "Geçersiz hamle biçimi.");
    if (!def.activeSeats(this.state).includes(seat)) return this.fail("NOT_YOUR_TURN", "Sıra sizde değil.");
    const check = def.validate(this.state, seat, parsed.data);
    if (!check.ok) return this.fail(check.code, check.message);

    let next: { state: unknown; events: EngineEvent[] };
    try {
      next = def.apply(cloneState(this.state), seat, parsed.data, { rng: this.init.rng });
    } catch {
      return this.fail("ILLEGAL_ACTION", "Hamle uygulanamadı.");
    }
    const nextState = cloneState(next.state);
    const outcome = def.outcome(nextState);
    const version = this.currentVersion + 1;

    try {
      await this.init.persistence.commit({
        previousVersion: this.currentVersion,
        version,
        seat,
        actionId: request.actionId,
        action: parsed.data,
        state: nextState,
        events: next.events,
        outcome,
        ...(request.context ? { context: request.context } : {}),
      });
    } catch (error) {
      if (error instanceof DuplicateActionError) {
        this.remember(key);
        return this.fail("DUPLICATE_ACTION", "Bu hamle zaten işlendi.");
      }
      if (error instanceof StaleStateError) {
        this.stale = true;
        return this.fail("STALE_VERSION", "Oyun durumu güncellendi; yeniden senkronize edin.");
      }
      throw error;
    }

    this.state = nextState;
    this.currentVersion = version;
    this.remember(key);
    return { ok: true, version, events: next.events, outcome };
  }
}
