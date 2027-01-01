/** Records every request the adapter under test made, for assertions. */
export interface RecordedRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
  signal?: AbortSignal;
}

export type FakeFetchScript = Array<
  | { kind: "json"; status: number; body: unknown }
  | { kind: "sse"; status: number; frames: string[] }
  | { kind: "hang" }
  | { kind: "throw"; error: Error }
>;

/**
 * A minimal `fetch`-compatible fake, scripted with a queue of canned
 * responses (one consumed per call) â€” this package's own tests never make
 * a live network call (this package's README, Testing strategy: "recorded
 * fixtures, not live calls, in CI").
 */
export function createFakeFetch(script: FakeFetchScript): {
  fetch: typeof fetch;
  requests: RecordedRequest[];
} {
  const requests: RecordedRequest[] = [];
  let callIndex = 0;

  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const step = script[callIndex];
    callIndex++;
    if (!step) {
      throw new Error(
        `Fake fetch called more times (${callIndex}) than the script has steps (${script.length}).`,
      );
    }

    const headers: Record<string, string> = {};
    if (init?.headers) {
      for (const [k, v] of Object.entries(init.headers as Record<string, string>)) {
        headers[k] = v;
      }
    }
    requests.push({
      url: String(input),
      method: init?.method ?? "GET",
      headers,
      body: init?.body ? JSON.parse(init.b¶»§q«^