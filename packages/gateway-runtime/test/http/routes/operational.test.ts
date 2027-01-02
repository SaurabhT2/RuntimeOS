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
    const wrongMethod = await fetch(`${server.baseUrl}/live`, { method: "POST" });
    expect(wrongMethod.status).toBe(405);
  });
});
