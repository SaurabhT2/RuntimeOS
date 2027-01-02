import { readFile } from "node:fs/promises";
import { afterEach, describe, expect, it } from "vitest";
import { fakeAdapter } from "../../../src/testing/fixtures.js";
import {
  startTestDispatchServer,
  type TestDispatchServer,
} from "../../../src/testing/test-server.js";

let server: TestDispatchServer | undefined;

afterEach(async () => {
  await server?.close();
  server = undefined;
});

describe("operational endpoints", () => {
  it("exposes liveness without provider checks or API-key authentication", async () => {
    server = await startTestDispatchServer();
    const response = await fetch(`${server.baseUrl}/live`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({ status: "alive" });
  });

  it("exposes readiness after the shared gateway composition is initialized", async () => {
    server = await startTestDispatchServer();
    const response = await fetch(`${server.baseUrl}/ready`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ready" });
  });

  it("keeps readiness independent of provider health", async () => {
    server = await startTestDispatchServer(
      {},
      {
        adapters: [
          fakeAdapter({ id: "groq", behavior: "unhealthy" }),
          fakeAdapter({ id: "nvidia-nim", behavior: "unhealthy" }),
        ],
      },
    );
    const readiness = await fetch(`${server.baseUrl}/ready`);
    expect(readiness.status).toBe(200);
    expect(await readiness.json()).toEqual({ status: "ready" });

    const health = await fetch(`${server.baseUrl}/v1/health`);
    expect(health.status).toBe(503);
  });

  it("returns 404 for unknown paths and 405 for the wrong method", async () => {
    server = await startTestDispatchServer();
    const missing = await fetch(`${server.baseUrl}/not-a-route`);
    expect(missing.status).toBe(404);
    const wrongLiveMethod = await fetch(`${server.baseUrl}/live`, { method: "POST" });
    expect(wrongLiveMethod.status).toBe(405);
    const wrongReadyMethod = await fetch(`${server.baseUrl}/ready`, { method: "POST" });
    expect(wrongReadyMethod.status).toBe(405);
  });
});

describe("R-33 OpenAPI contract", () => {
  it("documents both operational probes with their exact response payloads and no API-key security", async () => {
    const spec = await readFile(
      new URL("../../../../../docs/api/openapi.yaml", import.meta.url),
      "utf8",
    );

    expect(spec).toMatch(/openapi:\s*3\.1\.0/);
    expect(spec).toMatch(/\/live:\s*\n\s+get:\s*\n\s+operationId:\s*getLiveness/);
    expect(spec).toMatch(/\/ready:\s*\n\s+get:\s*\n\s+operationId:\s*getReadiness/);

    const live = spec.split("  /live:\n")[1]?.split("  /ready:\n")[0] ?? "";
    const ready = spec.split("  /ready:\n")[1]?.split("  /v1/health:\n")[0] ?? "";
    expect(live).toContain('const: alive');
    expect(ready).toContain('const: ready');
    expect(ready).toContain('"503"');
    expect(live).not.toContain("security:");
    expect(ready).not.toContain("security:");
  });

  it("keeps execution and usage operations explicitly protected by API-key security", async () => {
    const spec = await readFile(
      new URL("../../../../../docs/api/openapi.yaml", import.meta.url),
      "utf8",
    );
    const protectedPaths = [
      "/v1/execute:",
      "/v1/execute/stream:",
      "/v1/execute/pipeline:",
      "/v1/usage:",
      "/v1/usage/summary:",
    ];

    for (const path of protectedPaths) {
      const pathBlock = spec.split(`  ${path}\n`)[1] ?? "";
      const section = pathBlock.split(/\n  \/[^\n]+:\n/)[0] ?? "";
      expect(section, `${path} must declare API-key security`).toContain(
        "security: [{ ApiKeyAuth: [] }]",
      );
    }
  });
});
