# @ai-gateway/gateway-server

The EM-5 composition root: the first deployable AI Gateway MVP (v1.0). A
single `node dist/index.js` process that constructs every platform
package built in EM-0–EM-4 exactly once and wires them into a running
HTTP/SSE server (architecture §6.4, §9, §10; Engineering Blueprint §7
EM-5).

## Scope verification

Blueprint §7 EM-5's own "Features delivered" line: a publicly-callable
`POST /v1/execute` and `POST /v1/execute/stream`, "fully matching
architecture §10." Architecture §10.2's full REST contract additionally
lists `GET /v1/tasks`, `GET /v1/usage`, and `POST|DELETE /v1/credentials`
— **none of those three are implemented in this milestone.** This is a
deliberate scope decision, not an oversight:

- Blueprint §7 EM-5's own literal scope line names only `/v1/execute` and
  `/v1/execute/stream` as "Features delivered" — the "fully matching
  architecture §10" qualifier reads most naturally as "matching §10's
  request/response/error contract for those two routes," not "implement
  every route §10 lists," especially given this milestone's own explicit
  instruction: "do NOT implement... future middleware capabilities" /
  "if future functionality is required, create extension points only."
- `POST /v1/credentials` specifically would require a live-validation
  registration flow. `credential-resolver`'s own `resolver.ts` doc
  comment already names `orchestrator` (not `apps/gateway-server`) as
  the natural owner of that flow and���q�^