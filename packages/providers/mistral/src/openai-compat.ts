import type {
  ChatMessage,
  ExecuteResponse,
  JSONSchema,
  ToolCall,
} from "@ai-gateway/core-contracts";
import type {
  NormalizedChunk,
  NormalizedInvocation,
  NormalizedResult,
  ToolDefinition,
} from "@ai-gateway/provider-sdk";

export interface MistralTool {
  type: "function";
  function: { name: string; description?: string; parameters: JSONSchema };
}

export interface MistralToolCall {
  id: string;
  function: { name: string; arguments: string };
}

/**
 * Mistral's `/openai/v1/chat/completions` request body â€” OpenAI-compatible
 * (architecture Â§12.3). Only the fields this adapter actually sends are
 * modeled; Mistral accepts (and this adapter does not use) many more.
 */
export interface MistralChatCompletionRequest {
  model: string;
  messages: Array<{ role: ChatMessage["role"]; content: string; name?: string }>;
  temperature: number;
  max_tokens: number;
  stream: boolean;
  stream_options?: { include_usage: true };
  response_format?: { type: "json_object" };
  tools?: MistralTool[];
}

export interface MistralChatCompletionChoice {
  index: number;
  message?: {
    role: string;
    content: string | null;
    tool_calls?: MistralToolCall[];
  };
  delta?: {
    content?: string | null;
    tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: string } }>;
  };
  finish_reason: string | null;
}

export interface MistralChatCompletionResponse {
  id: string;
  choices: MistralChatCompletionChoice[];
  usage?: { prompt_tokens:¶»§q«^