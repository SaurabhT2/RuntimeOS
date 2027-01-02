/** A provider request's combined caller-cancellation and request-timeout signal. */
export interface ProviderAbortContext {
  readonly signal: AbortSignal;
  /** True only when the adapter's own timeout expired. */
  timedOut(): boolean;
  /** True only when the caller or stream manager cancelled the request. */
  cancelled(): boolean;
  /** Abort the underlying provider operation, including on early stream close. */
  abort(): void;
  /** Release timer and event-listener resources. */
  cleanup(): void;
}

/**
 * Combine a caller-owned AbortSignal with RuntimeOS's per-request timeout.
 * Cancellation and timeout remain distinguishable even though both abort fetch.
 */
export function createProviderAbortContext(
  timeoutMs: number,
  callerSignal?: AbortSignal,
): ProviderAbortContext {
  const controller = new AbortController();
  let timeoutExpired = false;
  let callerCancelled = false;

  const onCallerAbort = () => {
    callerCancelled = true;
    if (!controller.signal.aborted) controller.abort(callerSignal?.reason);
  };

  if (callerSignal?.aborted) {
    onCallerAbort();
  } else {
    callerSignal?.addEventListener("abort", onCallerAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timeoutExpired = true;
    if (!controller.signal.aborted) {
      controller.abort(new DOMException(`Exceeded timeoutMs=${timeoutMs}`, "TimeoutError"));
    }
  }, timeoutMs);
  timer.unref?.();

  return {
    signal: controller.signal,
    timedOut: () => timeoutExpired,
    cancelled: () => callerCancelled,
    abort: () => {
      callerCancelled = true;
      if (!controller.signal.aborted) controller.abort();
    },
    cleanup: () => {
      clearTimeout(timer);
      callerSignal?.removeEventListener("abort", onCallerAbort);
    },
  };
}
