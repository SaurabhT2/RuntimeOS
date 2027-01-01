# R-18 â€” Principal-aware policy enforcement

Date: 2027-01-01

## Acceptance

A trusted principal and tenant scope must be checked at the execution boundary. Missing or invalid authorization context must be denied by default, and policy denials must carry stable, auditable reason codes.

## Implementation

- Added PolicyAuthorizationContext and PolicyAuthorizationDecision to Policy Engine.
- Production gateway bootstrap enables requireAuthorizationContext. Missing context is denied with FORBIDDEN and reason missing_authorization_context.
- Policy Engine validates principal identity/type, inference.execute authorization, credential.resolve for application principals, exact organization/workspace/project scope, and user-principal attribution where applicable.
- Authenticated context is passed from middleware into the policy engine for non-streaming, streaming and multi-step pipeline execution. Pipeline steps reuse the same trusted context and cannot silently bypass the execution policy.
- AuthorizationService now attaches stable, non-sensitive denial reasons to FORBIDDEN errors for unknown actions, resource mismatch, invalid hierarchy/scope, missing grants, owner mismatch and role/scope mismatch.
- Middleware audit telemetry records the explicit denial reason, action, resource type, principal type and redacted key identifier.
- Policy Engine emits allow/deny decision telemetry and fails closed before model candidate selection when its required authorization context is absent ¶»§q«^