import { runConformanceSuite } from "@ai-gateway/provider-sdk/conformance";
import { OllamaAdapter } from "../src/ollama-adapter.js";
function fixtureFetch(): typeof fetch {
  return (async (input, init) => {
    if (String(input).endsWith("/api/tags")) return new Response('{"models":[]}');
    const body = JSON.parse(String(init?.body)) as { stream?: boolean };
    if (body.stream)
      return new Response(
        '{"message":{"content":"ok"},"done":false}\n{"done":true,"done_reason":"stop","prompt_eval_count":2,"eval_count":1}\n',
      );
    return new Response(
      '{"message":{"content":"ok"},"done":true,"done_reason":"stop","prompt_eval_count":2,"eval_count":1}',
    );
  }) as typeof fetch;
}
runConformanceSuite({
  createAdapter: () => new OllamaAdapter({ fetchImpl: fixtureFetch() }),
  credential: { key: "test-key", scope: "workspace" },
  invocation: {
    modelId: "qwen2.5:7b",
    messages: [{ role: "user", content: "hello" }],
    temperature: 0.2,
    maxOutputTokens: 64,
    stream: false,
    timeoutMs: 5000,
  },
});
