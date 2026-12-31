import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";

const { buildGatewayRouterMock, dispatchGatewayRequestMock } = vi.hoisted(() => ({
  buildGatewayRouterMock: vi.fn(() => ({})),
  dispatchGatewayRequestMock: vi.fn(),
}));

vi.mock("@ai-gateway/gateway-runtime", () => ({
  buildGatewayRouter: buildGatewayRouterMock,
  dispatchGatewayRequest: dispatchGatewayRequestMock,
}));

import type { GatewayApp } from "@ai-gateway/gateway-runtime";
import { createHttpServer } from "../src/http/server.js";

const servers: ReturnType<typeof createHttpServer>[] = [];

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        }),
    ),
  );
  vi.clearAllMocks();
});

describe("createHttpServer", () => {
  it("returns a 500 response when the shared dispatcher rejects", async () => {
    dispatchGatewayRequestMock.mockRejectedValueOnce(new Error("dispatcher failure"));
    const server = createHttpServer({} as GatewayApp);
    servers.push(server);

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${address.port}/v1/health`);

    expect(buildGatewayRouterMock).toHaveBeenCalledOnce();
    expect(dispatchGatewayRequestMock).toHaveBeenCalledOnce();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: { message: "Error: dispatcher failure" } });
  });
});
