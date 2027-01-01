"""Explicit HTTPS operations and a separate local-only CLI bridge."""
from __future__ import annotations

import json
import math
import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
import time
from typing import Any, Literal, TypedDict
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from uuid import UUID

DEFAULT_BASE_URL = "https://driftmap.in"


def compare_schema(baseline: str, candidate: str, *, cli: str,
                   mode: Literal["sql", "validator", "schema", "samples"] = "sql",
                   fail_on: Literal["breaking", "warning"] = "breaking") -> dict[str, Any]:
    """Compare inline metadata through a trusted local Phase 7 CLI bundle."""
    if mode not in ("sql", "validator", "schema", "samples") or fail_on not in ("breaking", "warning"):
        raise DriftError("options")
    if any(len(text.encode("utf8")) > 524288 for text in (baseline, candidate)):
        raise DriftError("size")
    env = {k:v for k,v in os.environ.items() if k.upper() in ("PATH","SYSTEMROOT","WINDIR","TEMP","TMP")}
    try:
        with TemporaryDirectory() as temp:
            paths = [Path(temp, f"{n}.json") for n in range(2)]
            for path, text in zip(paths, (baseline, candidate)):
                path.write_text(text, encoding="utf8")
            args = ["schema"] if mode == "sql" else ["mongo", mode]
            result = subprocess.run(["node", str(Path(cli).resolve()), "connectors", *args,
                                     *map(str,paths), fail_on], env=env, timeout=10,
                                    capture_output=True, encoding="utf8")
            if result.returncode not in (0,1):
                raise DriftError("comparison")
            report = json.loads(result.stdout)
            if report.get("layer") != "database" or report.get("passed") is not (result.returncode == 0):
                raise DriftError("response")
            return report
    except (OSError, ValueError, subprocess.TimeoutExpired):
        raise DriftError("runtime") from None
MAX_DOCUMENT_BYTES = 2 * 1024 * 1024
_TOKEN_RE = re.compile(r"^[A-Za-z0-9_.-]{1,4096}$")
_COMMIT_SHA_RE = re.compile(r"^[0-9a-fA-F]{7,64}$")
_ACTOR_RE = re.compile(r"^[A-Za-z0-9_.\[\]-]{1,100}$")
_IDEMPOTENCY_KEY_RE = re.compile(r"^[\x21-\x7e]{1,256}$")
_VALID_DIRECTIONS = ("request", "response", "event")
_VALID_FAIL_ON = ("breaking", "warning", "off")
_VALID_SEVERITIES = ("breaking", "warning", "safe", "info")
_MAX_RETRY_AFTER_SECONDS = 10.0


class DriftError(Exception):
    """Structured error raised by DriftMap client and local CLI bridge calls."""

    def __init__(
        self,
        code: str,
        status: int | None = None,
        *,
        message: str | None = None,
        server_code: str | None = None,
        retry_after: int | None = None,
        rate_limit_limit: int | None = None,
        rate_limit_remaining: int | None = None,
        rate_limit_reset: int | None = None,
    ):
        self.code = code
        self.status = status
        self.server_code = server_code
        self.retry_after = retry_after
        self.rate_limit_limit = rate_limit_limit
        self.rate_limit_remaining = rate_limit_remaining
        self.rate_limit_reset = rate_limit_reset
        default = f"DriftMap {code}" + (f" ({status})" if status else "")
        super().__init__(message or default)


class Baseline(TypedDict):
    workspaceId: str
    workspaceName: str
    direction: str
    versionLabel: str
    snapshotId: str
    contract: dict[str, Any]
    samples: list[Any]


class Snapshot(TypedDict):
    id: str
    versionLabel: str
    createdAt: str


class Promotion(TypedDict):
    status: Literal["promoted"]
    snapshot: Snapshot


class Change(TypedDict):
    pointer: str
    kind: str
    severity: Literal["breaking", "warning", "safe", "info"]
    rule: str
    before: str
    after: str


class DiffSummary(TypedDict):
    breaking: int
    warning: int
    safe: int
    info: int


class Diff(TypedDict):
    summary: DiffSummary
    changes: list[Change]


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args: Any, **kwargs: Any) -> None:
        return None


def _normalize_base_url(base_url: str) -> str:
    parsed = urlsplit(base_url)
    host = (parsed.hostname or "").lower()
    is_loopback = host in ("localhost", "127.0.0.1", "::1")
    if parsed.scheme != "https" and not (parsed.scheme == "http" and is_loopback):
        raise DriftError("options", message="DriftMap base_url must use HTTPS (HTTP allowed on loopback only).")
    if not host or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise DriftError("options", message="DriftMap base_url must not contain credentials, query, or fragment.")
    return f"{parsed.scheme}://{parsed.netloc}{parsed.path}".rstrip("/")


def _parse_retry_after(header_value: str | None) -> int | None:
    if not header_value:
        return None
    try:
        value = int(header_value.strip())
        return value if value >= 0 else None
    except ValueError:
        return None


def _extract_error_details(error: HTTPError) -> tuple[str | None, str | None, int | None, int | None, int | None, int | None]:
    headers = error.headers
    retry_after = _parse_retry_after(headers.get("Retry-After") if headers else None)
    rl_limit = _parse_retry_after(headers.get("RateLimit-Limit") if headers else None)
    rl_remaining = _parse_retry_after(headers.get("RateLimit-Remaining") if headers else None)
    rl_reset = _parse_retry_after(headers.get("RateLimit-Reset") if headers else None)
    message: str | None = None
    server_code: str | None = None
    try:
        raw = error.read(16384)
        if raw:
            parsed = json.loads(raw.decode("utf-8", errors="replace"))
            if isinstance(parsed, dict):
                if isinstance(parsed.get("error"), str) and parsed["error"].strip():
                    message = parsed["error"].strip()
                if isinstance(parsed.get("code"), str) and parsed["code"].strip():
                    server_code = parsed["code"].strip()
    except Exception:
        pass
    return message, server_code, retry_after, rl_limit, rl_remaining, rl_reset


def _detect_suffix(document: str) -> str:
    stripped = document.lstrip("\ufeff \t\r\n")
    if stripped.startswith("{") or stripped.startswith("["):
        return ".json"
    return ".yaml"


class Workspace:
    """Explicit HTTPS client for one DriftMap workspace baseline endpoint."""

    def __init__(
        self,
        workspace_id: str,
        timeout: float = 15,
        retries: int = 0,
        *,
        base_url: str = DEFAULT_BASE_URL,
    ):
        try:
            key = UUID(workspace_id)
        except (ValueError, AttributeError, TypeError):
            raise DriftError("workspace", message="Invalid workspace UUID.") from None
        if not math.isfinite(timeout) or not 0 < timeout <= 120 or retries not in (0, 1, 2):
            raise DriftError("options", message="timeout must be in (0, 120] and retries in (0, 1, 2).")
        normalized = _normalize_base_url(base_url)
        self._url = f"{normalized}/api/v1/workspaces/{key}/baseline"
        self._timeout = timeout
        self._retries = retries

    def _call(
        self,
        token: str,
        body: dict[str, str] | None = None,
        *,
        idempotency_key: str | None = None,
    ) -> dict[str, Any]:
        if not _TOKEN_RE.fullmatch(token or ""):
            raise DriftError("auth", message="Supply a valid workspace-scoped bearer token.")
        headers = {
            "Accept": "application/json",
            "Authorization": f"Bearer {token}",
        }
        encoded_body: bytes | None = None
        if body is not None:
            headers["Content-Type"] = "application/json"
            if idempotency_key is not None:
                headers["Idempotency-Key"] = idempotency_key
            encoded_body = json.dumps(body).encode("utf-8")

        req = Request(self._url, data=encoded_body, headers=headers, method="POST" if body is not None else "GET")
        attempts = 1 if body is not None else self._retries + 1
        for attempt in range(attempts):
            try:
                with build_opener(_NoRedirect()).open(req, timeout=self._timeout) as response:
                    data = json.load(response)
                    if not isinstance(data, dict):
                        raise DriftError("response", message="Invalid JSON response object.")
                    return data
            except HTTPError as error:
                message, server_code, retry_after, rl_limit, rl_remaining, rl_reset = _extract_error_details(error)
                error.close()
                if error.code not in (502, 503, 504) or attempt + 1 == attempts:
                    raise DriftError(
                        "http",
                        error.code,
                        message=message,
                        server_code=server_code,
                        retry_after=retry_after,
                        rate_limit_limit=rl_limit,
                        rate_limit_remaining=rl_remaining,
                        rate_limit_reset=rl_reset,
                    ) from None
                delay = min(float(retry_after), _MAX_RETRY_AFTER_SECONDS) if retry_after is not None else 0.25 * (2 ** attempt)
            except (URLError, OSError):
                if attempt + 1 == attempts:
                    raise DriftError("network", message="Unable to reach DriftMap endpoint.") from None
                delay = 0.25 * (2 ** attempt)
            except ValueError:
                raise DriftError("response", message="DriftMap returned invalid JSON.") from None
            time.sleep(delay)
        raise DriftError("network", message="Unable to reach DriftMap endpoint.")

    def read(self, token: str) -> Baseline:
        data = self._call(token).get("baseline")
        if not isinstance(data, dict) or "contract" not in data:
            raise DriftError("response", message="Invalid baseline payload.")
        return data  # type: ignore[return-value]

    def promote(
        self,
        token: str,
        document: str,
        *,
        version_label: str | None = None,
        commit_sha: str | None = None,
        actor: str | None = None,
        idempotency_key: str | None = None,
    ) -> Promotion:
        if not isinstance(document, str) or not document:
            raise DriftError("input", message="Promotion document must be a non-empty string.")
        if len(document.encode("utf-8")) > MAX_DOCUMENT_BYTES:
            raise DriftError("input", message="Promotion document exceeds the 2 MiB limit.")

        payload: dict[str, str] = {"document": document}
        if version_label is not None:
            trimmed = version_label.strip()
            if not trimmed or len(trimmed) > 100:
                raise DriftError("options", message="version_label must be 1–100 characters.")
            payload["versionLabel"] = trimmed
        if commit_sha is not None:
            trimmed = commit_sha.strip()
            if not _COMMIT_SHA_RE.fullmatch(trimmed):
                raise DriftError("options", message="commit_sha must be 7–64 hexadecimal characters.")
            payload["commitSha"] = trimmed
        if actor is not None:
            trimmed = actor.strip()
            if not _ACTOR_RE.fullmatch(trimmed):
                raise DriftError("options", message="actor contains unsupported characters.")
            payload["actor"] = trimmed
        if idempotency_key is not None and not _IDEMPOTENCY_KEY_RE.fullmatch(idempotency_key):
            raise DriftError("options", message="idempotency_key must be 1–256 printable non-space ASCII characters.")

        data = self._call(token, payload, idempotency_key=idempotency_key)
        if data.get("status") != "promoted" or not isinstance(data.get("snapshot"), dict):
            raise DriftError("response", message="Invalid promotion response.")
        return Promotion(status="promoted", snapshot=data["snapshot"])  # type: ignore[typeddict-item]


def compare(
    baseline: str,
    candidate: str,
    *,
    cli: str,
    direction: Literal["request", "response", "event"] = "response",
    fail_on: Literal["breaking", "warning", "off"] = "off",
    rules: dict[str, str] | None = None,
    timeout: float = 30,
) -> Diff:
    """Run a trusted checkout CLI bundle using UTF-8 documents, never remote URLs."""
    if direction not in _VALID_DIRECTIONS:
        raise DriftError("options", message="direction must be request, response, or event.")
    if fail_on not in _VALID_FAIL_ON:
        raise DriftError("options", message="fail_on must be breaking, warning, or off.")
    if not math.isfinite(timeout) or timeout <= 0:
        raise DriftError("options", message="timeout must be a positive number.")
    if rules is not None:
        if not isinstance(rules, dict):
            raise DriftError("options", message="rules must be a dict mapping RULE_* IDs to severities.")
        for rule_id, severity in rules.items():
            if not isinstance(rule_id, str) or not isinstance(severity, str) or severity not in _VALID_SEVERITIES:
                raise DriftError("options", message="Invalid rule override entry.")

    env = {k: v for k, v in os.environ.items() if k.upper() in ("PATH", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "HOME")}
    try:
        with TemporaryDirectory() as directory:
            old_path = Path(directory, "baseline" + _detect_suffix(baseline))
            new_path = Path(directory, "candidate" + _detect_suffix(candidate))
            old_path.write_text(baseline, encoding="utf-8")
            new_path.write_text(candidate, encoding="utf-8")
            args = [
                "node",
                str(Path(cli).resolve()),
                "diff",
                str(old_path),
                str(new_path),
                "--direction",
                direction,
                "--format",
                "json",
                "--fail-on",
                fail_on,
                "--color",
                "never",
            ]
            if rules is not None:
                config_path = Path(directory, "rules.json")
                config_path.write_text(json.dumps({"rules": rules}), encoding="utf-8")
                args.extend(["--config", str(config_path)])

            result = subprocess.run(
                args,
                env=env,
                capture_output=True,
                timeout=timeout,
            )
            if result.returncode not in (0, 1):
                detail = result.stderr.decode("utf-8", errors="replace").strip().splitlines()
                hint = detail[0][:240] if detail else "CLI comparison failed."
                raise DriftError("comparison", message=hint)
            if result.returncode == 1 and fail_on == "off":
                raise DriftError("comparison", message="Unexpected failing exit code.")
            parsed = json.loads(result.stdout)
            if not isinstance(parsed, dict) or "summary" not in parsed or "changes" not in parsed:
                raise DriftError("response", message="Unexpected CLI JSON output.")
            return parsed  # type: ignore[return-value]
    except DriftError:
        raise
    except (OSError, ValueError, subprocess.TimeoutExpired):
        raise DriftError("runtime", message="Unable to execute local DriftMap CLI bundle.") from None
