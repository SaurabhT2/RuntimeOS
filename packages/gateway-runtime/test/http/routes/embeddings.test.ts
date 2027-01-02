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

function embeddingAdapter(dimensions = 3, id = "groq") {
  return {
    ...fakeAdapter({ id }),
    embed: async (request: { input: string[] }) => ({
      embeddings: request.input.map((_item, index) =>
        Array.from({ length: dimensions }, (_value, i) => (index + i + 1) / 10),
      ),
      dimensions,
    }),
  };
}

function request(
  input: string | string[] = "meeting transcript",
  tenant: Record<string, string> = { organizationId: "org-1" },
) {
  return fetch(`${server!.baseUrl}/v1/embeddings`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer test-key-org-1" },
    body: JSON.stringify({ input, tenant }),
  });
}

describe("POST /v1/embeddings", () => {
  it("authenticates, resolves a tenant-owned model route and returns vectors", async () => {
    server = await startTestDispatchServer(
      {
        embeddingRoutes: [
          {
            organizationId: "org-1",
            workspaceId: "ws-1",
            providerId: "groq",
            modelId: "embed-v1",
            expectedDimensions: 3,
          },
        ],
      },
      { adapters: [embeddingAdapter()] },
    );
    const response = await request(["first", "second"]);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.model).toBe("embed-v1");
    expect(typeof body.requestId).toBe("string");
    expect(body.providerId).toBe("groq");
    expect(body.dimensions).toBe(3);
    expect(body.data).toHaveLength(2);
    expect(body.data[0].embedding).toHaveLength(3);
  });

  it("supports credential-free local Ollama embeddings when explicitly configured", async () => {
    server = await startTestDispatchServer(
      {
        embeddingRoutes: [
          {
            organizationId: "org-1",
            workspaceId: "ws-1",
            providerId: "ollama",
            modelId: "nomic-embed-text",
            expectedDimensions: 3,
            credentialMode: "none",
          },
        ],
      },
      { adapters: [embeddingAdapter(3, "ollama")] },
    );
    const response = await request("local embedding");
    expect(response.status).toBe(200);
    expect((await response.json()).model).toBe("nomic-embed-text");
  });

  it("rejects credential-free embedding routes for non-Ollama providers", async () => {
    await expect(
      startTestDispatchServer(
        {
          embeddingRoutes: [
            {
              organizationId: "org-1",
              providerId: "groq",
              modelId: "embed-v1",
              credentialMode: "none",
            },
          ],
        },
        { adapters: [embeddingAdapter()] },
      ),
    ).rejects.toThrow(/restricted to the local Ollama adapter/);
  });

  it("uses an organization-level route when no workspace-specific route exists", async () => {
    server = await startTestDispatchServer(
      {
        embeddingRoutes: [{ organizationId: "org-1", providerId: "groq", modelId: "org-embed-v1" }],
      },
      { adapters: [embeddingAdapter()] },
    );
    const response = await request("org route");
    expect(response.status).toBe(200);
    expect((await response.json()).model).toBe("org-embed-v1");
  });

  it("denies embedding use when the tenant capability policy does not grant embeddings", async () => {
    server = await startTestDispatchServer(
      {
        requireCapabilityAccessPolicy: true,
        capabilityAccessPolicies: [
          {
            organizationId: "org-1",
            principalType: "user",
            role: "member",
            allowedCapabilities: ["input_text", "output_text"],
          },
        ],
        embeddingRoutes: [
          {
            organizationId: "org-1",
            workspaceId: "ws-1",
            providerId: "groq",
            modelId: "embed-v1",
          },
        ],
      },
      { adapters: [embeddingAdapter()] },
    );
    const response = await request();
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("FORBIDDEN");
  });

  it("allows embeddings only when the explicit capability grant includes embeddings", async () => {
    server = await startTestDispatchServer(
      {
        requireCapabilityAccessPolicy: true,
        capabilityAccessPolicies: [
          {
            organizationId: "org-1",
            principalType: "user",
            allowedCapabilities: ["embeddings"],
          },
        ],
        embeddingRoutes: [
          {
            organizationId: "org-1",
            workspaceId: "ws-1",
            providerId: "groq",
            modelId: "embed-v1",
          },
        ],
      },
      { adapters: [embeddingAdapter()] },
    );
    expect((await request()).status).toBe(200);
  });

  it("rejects unauthenticated requests before provider execution", async () => {
    server = await startTestDispatchServer(
      {
        embeddingRoutes: [
          {
            organizationId: "org-1",
            workspaceId: "ws-1",
            providerId: "groq",
            modelId: "embed-v1",
          },
        ],
      },
      { adapters: [embeddingAdapter()] },
    );
    const response = await fetch(`${server.baseUrl}/v1/embeddings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ input: "text", tenant: { organizationId: "org-1" } }),
    });
    expect(response.status).toBe(401);
  });

  it("rejects cross-tenant assertions", async () => {
    server = await startTestDispatchServer(
      {
        embeddingRoutes: [
          {
            organizationId: "org-1",
            workspaceId: "ws-1",
            providerId: "groq",
            modelId: "embed-v1",
          },
        ],
      },
      { adapters: [embeddingAdapter()] },
    );
    expect((await request("text", { organizationId: "org-2" })).status).toBe(403);
  });

  it("does not accept caller-selected provider or model fields", async () => {
    server = await startTestDispatchServer();
    const response = await fetch(`${server.baseUrl}/v1/embeddings`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer test-key-org-1" },
      body: JSON.stringify({
        input: "text",
        model: "caller-model",
        tenant: { organizationId: "org-1" },
      }),
    });
    expect(response.status).toBe(400);
  });

  it("enforces configured vector dimensions", async () => {
    server = await startTestDispatchServer(
      {
        embeddingRoutes: [
          {
            organizationId: "org-1",
            workspaceId: "ws-1",
            providerId: "groq",
            modelId: "embed-v1",
            expectedDimensions: 4,
          },
        ],
      },
      { adapters: [embeddingAdapter(3)] },
    );
    const response = await request();
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("INVALID_SCHEMA");
  });

  it("fails closed when no tenant embedding route exists", async () => {
    server = await startTestDispatchServer({}, { adapters: [embeddingAdapter()] });
    const response = await request();
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("MODEL_SELECTION_REJECTED");
  });
});
