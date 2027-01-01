import { describe, expect, it, vi } from "vitest";
import { bootstrap } from "../src/bootstrap.js";
import { testRuntimeConfig } from "../src/testing/fixtures.js";

const quit = vi.fn().mockResolvedValue(undefined);
const connect = vi.fn().mockResolvedValue(undefined);

vi.mock("redis", () => ({
  createClient: vi.fn(() => ({
    on: vi.fn(),
    connect,
    isOpen: true,
    quit,
  })),
}));

describe("GatewayApp Redis lifecycle", () => {
  it("closes an open Redis connection when the app is closed", async () => {
    const config = testRuntimeConfig();
    config.redisUrl = "redis://localhost:6379";
    const app = await bootstrap(config);
    expect(connect).toHaveBeenCalledOnce();
    await app.close();
    expect(quit).toHaveBeenCalledOnce();
  });
});
