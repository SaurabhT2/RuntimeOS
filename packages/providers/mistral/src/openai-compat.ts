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
 * Mistral's `/openai/v1/chat/completions` request body — OpenAI-compatible
 * (architecture §12.3). Only the fields this adapter actually sends are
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
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
}

/** Builds the request body sent to Mistral's chat-completions endpoint from a `NormalizedInvocation`. */
export function toMistralRequestBody(
  req: NormalizedInvocation,
  includeUsageInStream: boolean,
): MistralChatCompletionRequest {
  const body: MistralChatCompletionRequest = {
    model: req.modelId,
    messages: req.messages.map((m) => ({
      role: m.role,
      content: m.content,
      ...(m.name ? { name: m.name } : {}),
    })),
    temperature: req.temperature,
    max_tokens: req.maxOutputTokens,
    stream: req.stream,
  };

  if (req.stream && includeUsageInStream) {
    body.stream_options = { include_usage: true };
  }
  if (req.responseFormat?.type === "json") {
    body.response_format = { type: "json_object" };
  }
  if (req.tools && req.tools.length > 0) {
    body.tools = req.tools.map(toMistralTool);
  }

  return body;
}

function toMistralTool(tool: ToolDefinition): MistralTool {
  return {
    type: "function",
    function: { name: tool.name, description: tool.description, parameters: tool.parameters },
  };
}

/** architecture §19.1's finish reasons, from Mistral's OpenAI-compatible `finish_reason` string. */
export function mapFinishReason(
  reason: string | null | undefined,
): ExecuteResponse["finishReason"] {
  switch (reason) {
    case "stop":
      return "stop";
    case "length":
      return "length";
    case "content_filter":
      return "content_filter";
    case "tool_calls":
      return "tool_call";
    default:
      // Mistral has not (yet) returned this finish_reason in this adapter's
      // testing — default to "stop" rather than throwing, since an
      // unrecognized-but-present finish_reason still means the model did
      // produce a completion.
      return "stop";
  }
}

function toToolCalls(toolCalls: MistralToolCall[] | undefined): ToolCall[] | undefined {
  if (!toolCalls || toolCalls.length === 0) return undefined;
  return toolCalls.map((tc) => ({
    id: tc.id,
    name: tc.function.name,
    arguments: tc.function.arguments,
  }));
}

/** Translates a full (non-streaming) Mistral response into a `NormalizedResult`. */
export function fromMistralResponse(response: MistralChatCompletionResponse): NormalizedResult {
  const choice = response.choices[0];
  return {
    text: choice?.message?.content ?? undefined,
    toolCalls: toToolCalls(choice?.message?.tool_calls),
    usage: {
      inputTokens: response.usage?.prompt_tokens ?? 0,
      outputTokens: response.usage?.completion_tokens ?? 0,
    },
    finishReason: mapFinishReason(choice?.finish_reason),
    raw: response,
  };
}

/** Translates one parsed SSE `data:` payload from Mistral's stream into a `NormalizedChunk`, or `undefined` for a chunk carrying no actionable delta. */
export function fromMistralStreamEvent(
  event: MistralChatCompletionResponse,
): NormalizedChunk | undefined {
  const choice = event.choices[0];
  const finishReason = choice?.finish_reason;

  if (finishReason) {
    return {
      delta: {},
      done: true,
      finishReason: mapFinishReason(finishReason),
      usage: event.usage
        ? { inputTokens: event.usage.prompt_tokens, outputTokens: event.usage.completion_tokens }
        : undefined,
    };
  }

  const text = choice?.delta?.content;
  if (text === undefined || text === null) {
    return undefined;
  }
  return { delta: { text }, done: false };
}
