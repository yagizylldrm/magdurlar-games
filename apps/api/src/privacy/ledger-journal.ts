/**
 * Deletion journal: an append-only file next to (not inside) the database, so that a deletion survives the
 * restore of an older database, and can be replayed against it. See docs/phase6/BACKUP-RUNBOOK.md.
 *
 * Every line is authenticated with a key derived from DELETION_LEDGER_KEY, so a line that was edited, cut or
 * written with another key is detected, not trusted. Lines hold the same pseudonymous HMAC the database
 * ledger holds (never a user id, name or address). Written after the erasure commits; whatever a crash loses
 * between the commit and the write is added again from the database ledger at the next start (`syncFrom`).
 *
 * The same directory holds the RESTORE_PENDING marker. It is a plain file, so restoring a database cannot
 * remove it; only a completed reconciliation does.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { join } from "node:path";

export const JOURNAL_FILE = "deletions.jsonl";
export const RESTORE_MARKER = "RESTORE_PENDING";

export interface JournalEntry {
  userIdHmac: string;
  deletedAt: string;
}

export interface JournalRead {
  entries: JournalEntry[];
  /** Latest heartbeat the API wrote: the journal is known to be complete up to here. */
  checkpoint: string | null;
  /** Lines that were not valid, not authentic, or written with another key. */
  invalid: number;
  /** The last line was cut short (a crash while writing). */
  incompleteTail: boolean;
  /** Every authenticated-looking line failed: this is not the key the journal was written with. */
  keyMismatch: boolean;
}

export function macKey(ledgerKey: string): Buffer {
  return createHmac("sha256", ledgerKey).update("magdurlar:ledger-file-mac:v1").digest();
}

export function mac(ledgerKey: string, text: string): string {
  return createHmac("sha256", macKey(ledgerKey)).update(text).digest("hex");
}

export function macMatches(ledgerKey: string, text: string, given: string): boolean {
  const want = Buffer.from(mac(ledgerKey, text), "hex");
  const have = Buffer.from(given, "hex");
  return have.length === want.length && timingSafeEqual(have, want);
}

/** Each line signs the previous line's MAC too, so a removed, reordered or inserted line breaks the chain. */
const GENESIS = "";
const entryText = (e: JournalEntry, prev: string) => `${prev}|d|${e.userIdHmac}|${e.deletedAt}`;
const checkpointText = (at: string, prev: string) => `${prev}|c|${at}`;

/** Pure: parse and authenticate journal text. */
export function parseJournal(text: string, ledgerKey: string): JournalRead {
  const out: JournalRead = { entries: [], checkpoint: null, invalid: 0, incompleteTail: false, keyMismatch: false };
  const lines = text.split("\n");
  const endsClean = text === "" || text.endsWith("\n");
  if (lines.at(-1) === "") lines.pop();
  let authentic = 0;
  let prev = GENESIS;
  lines.forEach((line, index) => {
    if (!line) return;
    try {
      const row = JSON.parse(line) as {
        v?: number;
        t?: string;
        userIdHmac?: string;
        deletedAt?: string;
        at?: string;
        mac?: string;
      };
      if (row.v !== 2 || typeof row.mac !== "string" || !/^[0-9a-f]{64}$/.test(row.mac)) throw new Error("shape");
      if (row.t === "checkpoint" && typeof row.at === "string") {
        const good = macMatches(ledgerKey, checkpointText(row.at, prev), row.mac);
        prev = row.mac; // continue the chain from what the line claims, so one bad line does not condemn the rest
        if (!good) throw new Error("mac");
        if (!out.checkpoint || row.at > out.checkpoint) out.checkpoint = row.at;
      } else if (
        row.t === "deletion" &&
        typeof row.userIdHmac === "string" &&
        /^[0-9a-f]{64}$/.test(row.userIdHmac) &&
        typeof row.deletedAt === "string"
      ) {
        const entry = { userIdHmac: row.userIdHmac, deletedAt: row.deletedAt };
        const good = macMatches(ledgerKey, entryText(entry, prev), row.mac);
        prev = row.mac;
        if (!good) throw new Error("mac");
        out.entries.push(entry);
      } else {
        throw new Error("shape");
      }
      authentic++;
    } catch {
      if (index === lines.length - 1 && !endsClean) out.incompleteTail = true;
      else out.invalid++;
    }
  });
  out.keyMismatch = authentic === 0 && out.invalid + (out.incompleteTail ? 1 : 0) > 0;
  return out;
}

export class LedgerJournal {
  constructor(
    readonly dir: string,
    private readonly ledgerKey: string,
  ) {}

  private get file(): string {
    return join(this.dir, JOURNAL_FILE);
  }

  /** Text of the file, with a torn last line (a crash mid-write, never acknowledged) cut off. */
  private readRepaired(): string {
    if (!existsSync(this.file)) return "";
    const text = readFileSync(this.file, "utf8");
    if (text === "" || text.endsWith("\n")) return text;
    const kept = text.slice(0, text.lastIndexOf("\n") + 1);
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, kept, { mode: 0o600 });
    renameSync(tmp, this.file);
    return kept;
  }

  /** MAC of the last line, which the next line signs. */
  private lastMac(text: string): string {
    const last = text.trimEnd().split("\n").at(-1);
    if (!last) return GENESIS;
    try {
      const row = JSON.parse(last) as { mac?: unknown };
      return typeof row.mac === "string" ? row.mac : GENESIS;
    } catch {
      return GENESIS;
    }
  }

  private appendLine(build: (prev: string) => Record<string, unknown>): void {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const row = build(this.lastMac(this.readRepaired()));
    const fd = openSync(this.file, "a", 0o600);
    try {
      writeSync(fd, `${JSON.stringify(row)}\n`);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  }

  append(entry: JournalEntry): void {
    this.appendLine((prev) => ({
      v: 2,
      t: "deletion",
      ...entry,
      mac: mac(this.ledgerKey, entryText(entry, prev)),
    }));
  }

  checkpoint(at: Date = new Date()): void {
    const iso = at.toISOString();
    this.appendLine((prev) => ({
      v: 2,
      t: "checkpoint",
      at: iso,
      mac: mac(this.ledgerKey, checkpointText(iso, prev)),
    }));
  }

  /**
   * Sets a damaged journal aside (kept for evidence, never deleted) and starts a new chain holding every line that
   * still verified. Used by the operator after deciding how to treat the damage.
   */
  quarantine(now: Date = new Date()): { moved: string | null; kept: number } {
    if (!existsSync(this.file)) return { moved: null, kept: 0 };
    const keep = this.read().entries;
    const moved = `${this.file}.damaged-${now.toISOString().replace(/[:.]/g, "")}`;
    renameSync(this.file, moved);
    for (const entry of keep) this.append(entry);
    return { moved, kept: keep.length };
  }

  read(): JournalRead {
    const text = existsSync(this.file) ? readFileSync(this.file, "utf8") : "";
    return parseJournal(text, this.ledgerKey);
  }

  /** Adds the entries the journal lacks; returns how many were added. */
  syncFrom(entries: readonly JournalEntry[]): number {
    const have = new Set(this.read().entries.map((e) => e.userIdHmac));
    let added = 0;
    for (const entry of entries) {
      if (have.has(entry.userIdHmac)) continue;
      this.append(entry);
      have.add(entry.userIdHmac);
      added++;
    }
    return added;
  }

  restorePending(): { at: string; reason: string } | null {
    const path = join(this.dir, RESTORE_MARKER);
    if (!existsSync(path)) return null;
    try {
      const parsed = JSON.parse(readFileSync(path, "utf8")) as { at?: string; reason?: string };
      return { at: parsed.at ?? "unknown", reason: parsed.reason ?? "unknown" };
    } catch {
      return { at: "unknown", reason: "unreadable marker" };
    }
  }

  markRestorePending(reason: string, at: Date = new Date()): void {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const tmp = join(this.dir, `.${RESTORE_MARKER}.tmp`);
    writeFileSync(tmp, JSON.stringify({ at: at.toISOString(), reason }), { mode: 0o600 });
    renameSync(tmp, join(this.dir, RESTORE_MARKER));
  }

  clearRestorePending(): void {
    rmSync(join(this.dir, RESTORE_MARKER), { force: true });
  }
}
