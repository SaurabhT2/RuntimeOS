export class RuntimeOSClientError extends Error {
  readonly status: number | undefined;
  readonly code: string;
  readonly requestId: string | undefined;
  readonly retryable: boolean;
  readonly details: unknown;

  constructor(options: {
    message: string;
    code?: string;
    status?: number;
    requestId?: string;
    retryable?: boolean;
    details?: unknown;
    cause?: unknown;
  }) {
    super(options.message, { cause: options.cause });
    this.name = "RuntimeOSClientError";
    this.code = options.code ?? "CLIENT_ERROR";
    this.status = options.status;
    this.requestId = options.requestId;
    this.retryable = options.retryable ?? false;
    this.details = options.details;
  }
}

export class RuntimeOSTimeoutError extends RuntimeOSClientError {
  constructor(timeoutMs: number, requestId?: string) {
    super({
      message: `RuntimeOS request timed out after ${timeoutMs}ms`,
      code: "REQUEST_TIMEOUT",
      requestId,
      retryable: true,
    });
    this.name = "RuntimeOSTimeoutError";
  }
}

export class RuntimeOSAbortError extends RuntimeOSClientError {
  constructor(requestId?: string) {
    super({
      message: "RuntimeOS request was cancelled",
      code: "REQUEST_ABORTED",
      requestId,
    });
    this.name = "RuntimeOSAbortError";
  }
}
