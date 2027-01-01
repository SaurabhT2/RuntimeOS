# R-17 — Additional provider adapter path

Date: 2027-01-01

## Acceptance

Provide a documented and tested adapter authoring path and at least one additional provider implementation beyond the previously shipped Groq, NVIDIA NIM and Ollama adapters.

## Implementation

- Added the separately packaged Mistral provider adapter under packages/providers/mistral.
- The adapter uses Mistral's native API base URL, Chat Completions endpoint, bearer credential, normalized request/response translation, incremental SSE parsing, timeout/abort handling and GatewayError mapping.
- Health discovery uses GET /models; cost estimation is configurable and defaults to Mistral Small 4's published standard input/output pricing.
- Optional token-bucket request/token limits are operator-configured; no account-specific RPM/TPM limits are assumed.
- Added Mistral Small 4 to the Model Registry with a provider-scoped alias, 256K context metadata, structured output/tool/streaming support and published standard pricing.
- The Mistral model entry is disabled by default until an operator provisions a Mistral credential and verifies access.
- Gateway bootstrap registers Mistral alongside Groq and NVIDIA NIM. The shared provider-sdk discovery and conformance contract applies unchanged.

## Validation

- Mistral package: 66 passed, 3 shared behavior-injection cases skipped.
- Tests cover request/response translation, auth, HTTP failures, timeout/abort, network errors, streaming, malformed/truncated frames, health, cost and rate-limiter behaviour.
- Shared conformance suite: 9 cases executed for Mistral.
- Gateway Runtime tests: 133/133 passed, including default adapter registration.
- Full workspace build, lint, typecheck, format check, dependency graph and test-coverage gates passed.

## Remote verification (2027-01-01)

- Published main implementation commit: `03b9b080276bcf433257c771ca812c8cb2d751dc`.
- GitHub Actions CI run [#399 / ID 53149655100](https://github.com/SaurabhT2/RuntimeOS/actions/runs/53149655100) passed on that exact commit.
- The workflow completed format check, workspace build, PostgreSQL migrations, dependency-graph check, lint, typecheck, full coverage suite, live Vault Transit R-07 verification and coverage artifact upload.

## Boundary

The adapter is implemented and registered, but the Mistral model remains disabled until a deployment supplies credentials and confirms provider access. The seeded latency/throughput values are planning estimates, not measured benchmarks.
