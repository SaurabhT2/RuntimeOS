import { z } from "zod";

/**
 * Every error the gateway can surface to a caller. Provider-independent by
 * design (architecture §10.1): a raw provider exception must never escape
 * the provider adapter layer.
 */
export const GATEWAY_ERROR_CODES = [
  "INVALID_TASK",
  "INVALID_SCHEMA",
  "CREDENTIAL_NOT_FOUND",
  "CREDENTIAL_INVALID",
  "FORBIDDEN",
  "ALL_PROVIDERS_UNAVAILABLE",
  "RATE_LIMITED",
  "TIMEOUT",
  "CANCELLED",
  "CONTENT_FILTERED",
  "INTERNAL_ERROR",
  "SERVICE_UNAVAILABLE",
  "BUDGET_EXCEEDED",
  "MODEL_SELECTION_REJECTED",
] as const;

export type GatewayErrorCode = (typeof GATEWAY_ERROR_CODES)[number];

export const gatewayErrorCodeSchema = z.enum(GATEWAY_ERROR_CODES);

export class GatewayError extends Error {
  public override readonly name = "GatewayError";

  constructor(
    public readonly code: GatewayErrorCode,
    message: string,
    public readonly retryable: boolean,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    Object.setPrototypeOf(this, GatewayError.prototype);
  }

  toJSON(): {
    contractVersion: "1.1";
    name: string;
    code: GatewayErrorCode;
    message: string;
    retryable: boolean;
    details?: Record<string, unknown>;
  } {
    return {
      contractVersion: "1.1",
      name: this.name,
      code: this.code,
      message: this.message,
      retryable: this.retryable,
      details: this.details,
    };
  }
}

export function isGatewayError(value: unknown): value is GatewayError {
  return value instanceof GatewayError;
}

export const gatewayErrorPayloadSchema = z.object({
  contractVersion: z.literal("1.1").optional(),
  name: z.literal("GatewayError"),
  code: gatewayErrorCodeSchema,
  message: z.string(),
  retryable: z.boolean(),
  details: z.record(z.unknown()).optional(),
});
