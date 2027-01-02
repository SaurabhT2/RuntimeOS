/** Bounded process-local execution lifecycle ledger. Not a distributed store. */
export const EXECUTION_STATES = [
  "accepted",
  "planning",
  "resolving",
  "executing",
  "retrying",
  "failing_over",
  "succeeded",
  "failed",
] as const;
export type ExecutionState = (typeof EXECUTION_STATES)[number];
export type TerminalExecutionState = "succeeded" | "failed";

export interface ExecutionLifecycleRecord {
  requestId: string;
  correlationId?: string;
  state: ExecutionState;
  createdAt: number;
  updatedAt: number;
  terminalAt?: number;
  errorCode?: string;
}

export interface ExecutionLifecycleOptions {
  maxEntries?: number;
  retentionMs?: number;
  now?: () => number;
}

/**
 * Process-local bounded lifecycle history. Entries expire after retentionMs and
 * oldest entries are evicted at maxEntries. Terminal records are immutable.
 * This ledger is diagnostic, not a distributed idempotency store: requestId is
 * a correlation/idempotency token for the caller, but replay suppression across
 * processes/restarts requires a shared durable store and is not claimed here.
 */
export class ExecutionLifecycleRegistry {
  private readonly records = new Map<string, ExecutionLifecycleRecord>();
  private readonly maxEntries: number;
  private readonly retentionMs: number;
  private readonly now: () => number;

  constructor(options: ExecutionLifecycleOptions = {}) {
    this.maxEntries = options.maxEntries ?? 2_000;
    this.retentionMs = options.retentionMs ?? 15 * 60_000;
    this.now = options.now ?? Date.now;
    if (!Number.isInteger(this.maxEntries) || this.maxEntries < 1) {
      throw new RangeError("maxEntries must be a positive integer");
    }
    if (!Number.isFinite(this.retentionMs) || this.retentionMs <= 0) {
      throw new RangeError("retentionMs must be > 0");
    }
  }

  start(requestId: string, correlationId?: string): ExecutionLifecycleRecord {
    this.prune();
    const existing = this.records.get(requestId);
    if (existing && existing.state !== "succeeded" && existing.state !== "failed") {
      return { ...existing };
    }
    const timestamp = this.now();
    const record: ExecutionLifecycleRecord = {
      requestId,
      ...(correlationId ? { correlationId } : {}),
      state: "accepted",
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    this.records.delete(requestId);
    this.records.set(requestId, record);
    this.evict();
    return { ...record };
  }

  transition(
    requestId: string,
    state: ExecutionState,
    errorCode?: string,
  ): ExecutionLifecycleRecord {
    const current = this.records.get(requestId);
    if (!current) {
      throw new Error(`Unknown execution lifecycle requestId: ${requestId}`);
    }
    if (current.state === "succeeded" || current.state === "failed") {
      if (current.state !== state) {
        throw new Error(`Terminal execution state ${current.state} cannot transition to ${state}`);
      }
      return { ...current };
    }
    const timestamp = this.now();
    const terminal = state === "succeeded" || state === "failed";
    const next: ExecutionLifecycleRecord = {
      ...current,
      state,
      updatedAt: timestamp,
      ...(terminal ? { terminalAt: timestamp } : {}),
      ...(errorCode ? { errorCode } : {}),
    };
    this.records.delete(requestId);
    this.records.set(requestId, next);
    return { ...next };
  }

  get(requestId: string): ExecutionLifecycleRecord | undefined {
    this.prune();
    const record = this.records.get(requestId);
    return record ? { ...record } : undefined;
  }

  snapshot(): ExecutionLifecycleRecord[] {
    this.prune();
    return [...this.records.values()].map((record) => ({ ...record }));
  }

  private prune(): void {
    const cutoff = this.now() - this.retentionMs;
    for (const [key, record] of this.records) {
      if (record.updatedAt < cutoff) this.records.delete(key);
    }
  }

  private evict(): void {
    while (this.records.size > this.maxEntries) {
      const oldest = this.records.keys().next().value as string | undefined;
      if (oldest === undefined) return;
      this.records.delete(oldest);
    }
  }
}
