import { GatewayError } from "@ai-gateway/core-contracts";
import type {
  NormalizedChunk,
  NormalizedInvocation,
  ProviderAdapter,
  ScopedCredential,
} from "@ai-gateway/provider-sdk";
import type { StreamManager } from "./types.js";

interface StreamState {
  cancelled: boolean;
  controller: AbortController;
}

/**
 * Default `StreamManager` (architecture §11, adapted per `types.ts`'s doc
 * comment / ADR-0007). Tracks one in-flight stream per `requestId` so a
 * later `cancel(requestId)` call can reach it.
 *
 * Cancellation is propagated to the provider through the optional AbortSignal
 * added under ADR-0004. Explicit cancellation aborts an in-flight fetch, and
 * consumer iterator closure aborts upstream work in this generator's finally
 * block. Adapters classify caller cancellation separately from request timeout.
 */
export class DefaultStreamManager implements StreamManager {
  private readonly active = new Map<string, StreamState>();

  openStream(
    adapter: ProviderAdapter,
    invocation: NormalizedInvocation,
    cred: ScopedCredential,
    requestId: string,
  ): AsyncGenerator<NormalizedChunk> {
    const state: StreamState = { cancelled: false, controller: new AbortController() };
    const iterator = this.runStream(adapter, invocation, cred, requestId, state);
    let started = false;

    const start = () => {
      if (started) return;
      if (this.active.has(requestId)) {
        throw new GatewayError(
          "INVALID_SCHEMA",
          'A stream is already open for requestId "' +
            requestId +
            '"; each requestId may have at most one open stream.',
          false,
          { requestId },
        );
      }
      this.active.set(requestId, state);
      started = true;
    };

    const wrapped: AsyncGenerator<NormalizedChunk> = {
      next: async (value?: unknown) => {
        start();
        return iterator.next(value as never);
      },
      return: async (value?: unknown) => {
        state.cancelled = true;
        state.controller.abort();
        try {
          return await iterator.return(value as never);
        } finally {
          if (started) this.active.delete(requestId);
        }
      },
      throw: async (error?: unknown) => {
        state.cancelled = true;
        state.controller.abort();
        try {
          return await iterator.throw(error);
        } finally {
          if (started) this.active.delete(requestId);
        }
      },
      [Symbol.asyncIterator]() {
        return this;
      },
    };

    return wrapped;
  }

  private async *runStream(
    adapter: ProviderAdapter,
    invocation: NormalizedInvocation,
    cred: ScopedCredential,
    requestId: string,
    state: StreamState,
  ): AsyncGenerator<NormalizedChunk> {
    try {
      for await (const chunk of adapter.invokeStream(invocation, cred, state.controller.signal)) {
        if (state.cancelled) {
          yield { delta: {}, done: true, finishReason: "cancelled" };
          return;
        }
        yield chunk;
        if (chunk.done) return;
      }
    } catch (error) {
      if (!state.cancelled) throw error;
      yield { delta: {}, done: true, finishReason: "cancelled" };
    } finally {
      state.controller.abort();
      this.active.delete(requestId);
    }
  }

  cancel(requestId: string): void {
    const state = this.active.get(requestId);
    if (state) {
      state.cancelled = true;
      state.controller.abort();
    }
  }

  /** Test/observability seam: whether a stream for `requestId` is currently tracked as open. Not part of the `StreamManager` interface itself. */
  isOpen(requestId: string): boolean {
    return this.active.has(requestId);
  }
}
