"""Typed, provider-neutral client errors."""
from __future__ import annotations
from typing import Any

class RuntimeOSClientError(Exception):
    """Base error carrying safe request metadata, never credentials or payloads."""
    def __init__(self, message: str, *, code: str, request_id: str,
                 status_code: int | None = None, retryable: bool = False,
                 details: Any = None) -> None:
        super().__init__(message)
        self.code = code
        self.request_id = request_id
        self.status_code = status_code
        self.retryable = retryable
        self.details = details

class RuntimeOSHTTPError(RuntimeOSClientError):
    """RuntimeOS returned a non-success HTTP response."""

class RuntimeOSNetworkError(RuntimeOSClientError):
    """The request failed before a usable RuntimeOS response was received."""
