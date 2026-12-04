"""HTTP middleware: request correlation and access logging."""

from __future__ import annotations

import time
import uuid
from collections.abc import Awaitable, Callable
from typing import Any

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response

from app.core.context import clear_request_id, set_request_id
from app.core.logging import get_logger

REQUEST_ID_HEADER = "X-Request-ID"

_logger = get_logger("app.api.access")


class RequestContextMiddleware(BaseHTTPMiddleware):
    """Assigns a request id, logs the outcome, and returns the id to the caller."""

    async def dispatch(
        self,
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        request_id = request.headers.get(REQUEST_ID_HEADER) or uuid.uuid4().hex
        set_request_id(request_id)
        started = time.perf_counter()
        try:
            response = await call_next(request)
        except Exception:
            duration_ms = round((time.perf_counter() - started) * 1000, 2)
            _logger.exception(
                "request failed",
                extra={
                    "method": request.method,
                    "path": request.url.path,
                    "duration_ms": duration_ms,
                },
            )
            clear_request_id()
            raise
        duration_ms = round((time.perf_counter() - started) * 1000, 2)
        _logger.info(
            "request completed",
            extra={
                "method": request.method,
                "path": request.url.path,
                "status_code": response.status_code,
                "duration_ms": duration_ms,
            },
        )
        response.headers[REQUEST_ID_HEADER] = request_id
        clear_request_id()
        return response


DEPLOYMENT_MODE_HEADER = "X-Deployment-Mode"


class DeploymentModeHeaderMiddleware:
    """Stamp every HTTP response with the deployment mode (WP1).

    A client reading the API directly - not through the interface's banner -
    still learns from every response, including errors, that it is talking to
    the synthetic Research Demo. Pure ASGI, so streaming responses (the live
    event stream) pass through untouched apart from one header.
    """

    def __init__(self, app: Any, *, mode: str) -> None:
        self._app = app
        self._header = (DEPLOYMENT_MODE_HEADER.lower().encode("latin-1"), mode.encode("latin-1"))

    async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
        if scope["type"] != "http":
            await self._app(scope, receive, send)
            return

        async def stamped(message: Any) -> None:
            if message["type"] == "http.response.start":
                message = {**message, "headers": [*message.get("headers", []), self._header]}
            await send(message)

        await self._app(scope, receive, stamped)


_API_SECURITY_HEADERS: tuple[tuple[bytes, bytes], ...] = (
    (b"x-content-type-options", b"nosniff"),
    (b"x-frame-options", b"DENY"),
    (b"referrer-policy", b"no-referrer"),
    (b"cross-origin-opener-policy", b"same-origin"),
    (b"cross-origin-resource-policy", b"same-origin"),
    (b"permissions-policy", b"camera=(), microphone=(), geolocation=(), payment=()"),
    (b"cache-control", b"no-store"),
)
_STRICT_CSP = (b"content-security-policy", b"default-src 'none'; frame-ancestors 'none'")
_DOCS_PATHS = ("/docs", "/redoc", "/openapi.json")
"""The interactive API documentation loads its own scripts and styles, so the
strict JSON-only policy is not applied there; every other header still is."""


class SecurityHeadersMiddleware:
    """Defensive response headers on every API response (v1.0.0, local hardening).

    The API returns JSON only, so the content-security policy forbids
    everything: a response rendered as a page by mistake can load nothing and
    cannot be framed. Responses are never cached, because they carry account
    and position figures. Pure ASGI, so streams pass through untouched.
    """

    def __init__(self, app: Any) -> None:
        self._app = app

    async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
        if scope["type"] != "http":
            await self._app(scope, receive, send)
            return
        path: str = scope.get("path", "")
        extra = list(_API_SECURITY_HEADERS)
        if not any(marker in path for marker in _DOCS_PATHS):
            extra.append(_STRICT_CSP)

        async def secured(message: Any) -> None:
            if message["type"] == "http.response.start":
                present = {name.lower() for name, _ in message.get("headers", [])}
                added = [item for item in extra if item[0] not in present]
                message = {**message, "headers": [*message.get("headers", []), *added]}
            await send(message)

        await self._app(scope, receive, secured)


def _host_name(header: str) -> str:
    """The host part of a Host header: `[::1]:8000` -> `[::1]`, `a:1` -> `a`."""
    value = header.strip().lower()
    if value.startswith("["):
        end = value.find("]")
        return value[: end + 1] if end != -1 else value
    return value.split(":", 1)[0]


class HostAllowlistMiddleware:
    """Refuse any Host header that is not a loopback name (v1.0.0).

    The API has no authentication by design - it is a local, single-user,
    loopback-bound application. The remaining browser risk is DNS rebinding:
    a hostile page whose own name resolves to 127.0.0.1 could otherwise reach
    it. Such a request carries the hostile name in its Host header and is
    refused here with a typed 403.

    The live and shadow routers already enforce a stricter local-request
    policy with their own codes, so their paths are left to it.
    """

    def __init__(self, app: Any, *, allowed: tuple[str, ...], delegated: tuple[str, ...]) -> None:
        self._app = app
        self._allowed = frozenset(name.lower() for name in allowed)
        self._delegated = delegated

    async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
        if scope["type"] != "http" or scope.get("path", "").startswith(self._delegated):
            await self._app(scope, receive, send)
            return
        host = ""
        for name, value in scope.get("headers", []):
            if name == b"host":
                host = value.decode("latin-1")
                break
        if _host_name(host) in self._allowed:
            await self._app(scope, receive, send)
            return
        body = (
            b'{"detail":{"code":"HOST_REFUSED","detail":"this local service answers only '
            b'loopback host names"}}'
        )
        await send(
            {
                "type": "http.response.start",
                "status": 403,
                "headers": [
                    (b"content-type", b"application/json"),
                    (b"content-length", str(len(body)).encode()),
                ],
            }
        )
        await send({"type": "http.response.body", "body": body})
