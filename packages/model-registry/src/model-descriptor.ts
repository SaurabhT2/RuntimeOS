import { z } from "zod";

/**
 * architecture Â§14.1, verbatim shape. One entry per `(providerId, modelId)`
 * pair â€” the unit of data the registry stores, serves, and lets an
 * operator update without a redeploy (architecture Â§14.2).
 */
export const MODEL_MODALITIES = ["text", "image", "audio", "video", "document"] as const;
export type ModelModality = (typeof MODEL_MODALITIES)[number];

export interface ModelDescriptor {
  /** e.g. "groq" */
  providerId: string;
  /** The provider's native model identifier. */
  modelId: string;
  /** e.g. "fast-extraction" | "complex-reasoning" | "creative" | ... */
  modelClass: string;
  /** Provider-scoped operator-approved aliases; never globally unique. */
  aliases?: string[];
  /** Supported normalized generation-parameter envelope (not arbitrary provider options). */
  parameters?: {
    temperature?: { min: number; max: number; default?: number };
    topP?: { min: number; max: number; default?: number };
    topK?: { min: number; max: number; default?: number };
    repeatPenalty?: { min: number; max: number; default?: number };
    maxOutputTokens?: number;
  };
  /** Hardware/runtime prerequisites for locally hosted models. */
  runtimeConstraints?: {
    runtime: "ollama";
    parameterSizeB: number;
    quantization: string;
    minRamGb: number;
    recommendedRamGb: number;
    minVramGb?: number;
    modalities: "text"[];
  };
  capabilities: {
    contextWindow: number;
    structuredOutput: boolean;
    streaming: ¶»§q«^