#!/usr/bin/env node

const baseUrl = (process.env.RUNTIMEOS_BASE_URL ?? "http://127.0.0.1:3000").replace(/\/$/, "");
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

async function request(path, options) {
  const response = await fetch(new URL(path, baseUrl), options);
  const contentType = response.headers.get("content-type") ?? "";
  const body = contentType.includes("application/json")
    ? await response.json()
    : await response.text();
  return { response, contentType, body };
}

async function main() {
  for (const [path, expected] of [
    ["/live", { status: "alive" }],
    ["/ready", { status: "ready" }],
  ]) {
    const { response, contentType, body } = await request(path);
    assert(response.status === 200, `${path}: expected 200, received ${response.status}`);
    assert(contentType.includes("application/json"), `${path}: expected JSON content type`);
    assert(
      JSON.stringify(body) === JSON.stringify(expected),
      `${path}: unexpected body ${JSON.stringify(body)}`,
    );
    console.log(`PASS ${path} -> HTTP 200`);
  }

  const health = await request("/v1/health");
  assert(
    [200, 503].includes(health.response.status),
    `/v1/health: unexpected HTTP ${health.response.status}`,
  );
  assert(health.contentType.includes("application/json"), "/v1/health: expected JSON");
  assert(
    ["ok", "degraded", "unhealthy"].includes(health.body?.status),
    "/v1/health: invalid status",
  );
  console.log(`PASS /v1/health -> HTTP ${health.response.status} (${health.body.status})`);

  const unauthenticated = await request("/v1/execute", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      task: "summarization",
      input: { text: "smoke" },
      tenant: { organizationId: "r34-smoke-org" },
    }),
  });
  assert(
    unauthenticated.response.status === 401,
    `unauthenticated execute: expected 401, received ${unauthenticated.response.status}`,
  );
  console.log("PASS unauthenticated POST /v1/execute -> HTTP 401");

  const wrongMethod = await request("/v1/execute");
  assert(
    wrongMethod.response.status === 405,
    `GET /v1/execute: expected 405, received ${wrongMethod.response.status}`,
  );
  console.log("PASS GET /v1/execute -> HTTP 405");

  const unknown = await request("/r34-smoke-unknown-route");
  assert(
    unknown.response.status === 404,
    `unknown route: expected 404, received ${unknown.response.status}`,
  );
  console.log("PASS unknown route -> HTTP 404");
}

main().catch((error) => {
  console.error("Deployment smoke test failed:", error);
  process.exitCode = 1;
});
