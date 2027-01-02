import { describe, expect, it, vi } from "vitest";
import { InvalidPluginError } from "../src/errors.js";
import { PluginHost } from "../src/plugin-host.js";

describe("PluginHost permission grants", () => {
  it("rejects registration without an explicit grant when enforcement is enabled", () => {
    const host = new PluginHost({ permissionGrants: {} });
    expect(() => host.register({ name: "ungranted" })).toThrow(InvalidPluginError);
  });

  it("invokes only hooks covered by exact-name grants", async () => {
    const onRequest = vi.fn(async (req: never) => req);
    const onResponse = vi.fn(async (res: never) => res);
    const onProviderRegistered = vi.fn();
    const host = new PluginHost({
      permissionGrants: { "request-only": ["request:transform"] },
    });
    host.register({ name: "request-only", onRequest, onResponse, onProviderRegistered });
    await host.runOnRequest({} as never);
    await host.runOnResponse({} as never);
    host.notifyProviderRegistered({ id: "provider" } as never);
    expect(onRequest).toHaveBeenCalledOnce();
    expect(onResponse).not.toHaveBeenCalled();
    expect(onProviderRegistered).not.toHaveBeenCalled();
  });

  it("rejects unknown permission names", () => {
    const host = new PluginHost({
      permissionGrants: { invalid: ["filesystem:read" as never] },
    });
    expect(() => host.register({ name: "invalid" })).toThrow(InvalidPluginError);
  });

  it("does not invoke hooks after unregistration", async () => {
    const onRequest = vi.fn(async (req: never) => req);
    const host = new PluginHost({
      permissionGrants: { plugin: ["request:transform"] },
    });
    host.register({ name: "plugin", onRequest });
    host.unregister("plugin");
    await host.runOnRequest({} as never);
    expect(onRequest).not.toHaveBeenCalled();
  });
});
