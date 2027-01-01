# R-16 — Provider discovery and conformance

Date: 2027-01-01

## Acceptance

Every provider adapter must satisfy the shared ProviderAdapter contract, including health, cost, streaming and normalized error behaviour. Hosts must be able to discover provider health and feed the result into the common health monitor used by automatic routing.

## Implementation

- Added provider-sdk discoverProviderHealth. It accepts the registered adapters, a host-supplied credential resolver and a health reporter; provider-sdk remains independent of secret-store and reliability implementations.
- Discovery validates unique adapter IDs and health snapshot shape, probes each adapter's own healthCheck endpoint, records success latency, and reports unhealthy or failed probes to the shared health monitor.
- Credential-resolution/probe failures fail closed and use a sanitized diagnostic marker rather than forwarding exception text that might contain sensitive values.
- The shared conformance suite continues to assert invocation, streaming terminal-chunk, health snapshot and cost-estimate contracts.
- Conformance packages now exist for Groq, NVIDIA NIM, Ollama and Mistral. Provider-specific integration suites additionally exercise HTTP failures, timeouts, malformed/truncated streams and health endpoints.

## Validation

- Provider SDK: 47 passed, 3 intentionally skipped behavior-injection cases.
- Groq: 66 passed, 3 skipped behavior-injection cases.
- NVIDIA NIM: 52 passed, 3 skipped behavior-injection cases.
- Ollama: 15 passed, 3 skipped behavior-injection cases.
- Mistral: 66 passed, 3 skipped behavior-injection cases.
- Provider discovery tests cover healthy, unhealthy, credential/probe failure and duplicate-ID cases.
- Full workspace build, lint, typecheck, format check, dependency graph and test-coverage gates passed.

## Boundary

CI uses fixture-backed HTTP responses and does not claim that a live provider endpoint is reachable. A deployment invokes discovery with its real credential resolver to refresh live health state.
