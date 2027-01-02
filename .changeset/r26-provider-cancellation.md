---
"@ai-gateway/provider-sdk": minor
"@ai-gateway/streaming": patch
"@ai-gateway/orchestrator": patch
"@ai-gateway/groq": patch
"@ai-gateway/mistral": patch
"@ai-gateway/nvidia-nim": patch
"@ai-gateway/ollama": patch
---

Add optional AbortSignal support to provider adapter calls, distinguish caller cancellation from request timeouts, and abort in-flight provider streaming work when a stream is cancelled or its consumer disconnects.
