import { runConformanceSuite } from "@ai-gateway/provider-sdk/conformance";
import { MistralAdapter } from "../src/mistral-adapter.js";
import { TokenBucketRateLimiter } from "../src/rate-limiter.js";

/**
 * Runs `provider-sdk`'s shared conformance suite (architecture Â§12.4,
 * Â§24) against a real `MistralAdapter`, wired to a fixture-scripted
 * `fetchImpl` â€” the second real adapter to validate the harness against
 * something other than the Mock Adapter itself (per `provider-sdk`'s own
 * `conformance.ts` EM-1 scope note).
 *
 * `configureBehavior` is intentionally omitted: `MistralAdapter` has no
 * equivalent of `MockAdapter.setBehavior` (it is a real HTTP client, not a
 * configurable simulator) â€” the suite's `configureBehavior`-gated
 * scenarios (`.skipIf(!configureBehavior)`) correctly skip themselves,
 * exactly as `provider-sdk`'s own `ConformanceOptions` doc comment
 * describes for "an adapter that can't yet simulate every failure mode."
 * Those specific failure paths (error/timeout/malformed-stream
 * translation) are instead covered directly in `mistral-adapter.test.ts`
 * against fixture-scripted fetch responses.
 */
function conformanceFetch(): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/models")) {
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }

    const body = init?.body ? (JSON.parse(init.body as string) as { stream?: boolean¶»§q«^