# RuntimeOS Python client

The runtimeos-client distribution is a transport-only Python client for the
canonical RuntimeOS execution API. It does not implement model selection,
provider routing, inference, credentials, or authorization policy.

## Install

From a source checkout:

```bash
python -m pip install ./sdks/python
```

## Execute a canonical request

```python
import os
from runtimeos import RuntimeOSClient

request = {
    "contractVersion": "1.1",
    "task": "summarization",
    "input": {"text": "Meeting transcript to summarize."},
    "tenant": {
        "organizationId": os.environ["RUNTIMEOS_ORGANIZATION_ID"],
        "applicationId": "meeting-intelligence",
    },
    "selection": {"mode": "automatic"},
}

with RuntimeOSClient(
    os.environ["RUNTIMEOS_URL"],
    get_access_token=load_application_access_token,
    timeout=180.0,
) as runtime:
    result = runtime.execute(request)
    print(result["output"].get("text", ""))
```

Use api_key for a static bearer credential, or get_access_token for a token
supplier evaluated for every request. Supply a stable request_id to correlate
application logs with RuntimeOS telemetry; otherwise the client generates a
UUID and sends it as x-request-id.

## Contract and governance

- Requests are posted unchanged to /v1/execute; the SDK does not add or rewrite
  tenant identity in the request body.
- RuntimeOS remains authoritative for authentication, tenant binding,
  authorization, budgets, model selection, provider health and execution.
  Caller tenant fields are assertions, not authentication evidence.
- Automatic routing is the default. Optional canonical selection fields are
  forwarded unchanged and remain subject to RuntimeOS policy.
- Errors are normalized to typed RuntimeOSHTTPError and RuntimeOSNetworkError
  instances with a request ID and retryable classification. No automatic
  retries occur.
- Lifecycle callbacks receive request metadata, status, duration and safe
  error codes only; they never receive credentials or request bodies.

## Validation

Run the SDK tests with:

```bash
python -m pip install -e ".[test]"
pytest
```
