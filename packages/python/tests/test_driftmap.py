import json
from pathlib import Path
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer

from driftmap import DriftError, Workspace, compare, compare_schema

WORKSPACE_ID = "6f9619ff-8b86-4d3a-a5a5-6d2a7e5b6c10"
CLI_BUNDLE = Path(__file__).resolve().parents[2] / "driftmap" / "dist" / "cli.js"


class ConnectorTests(unittest.TestCase):
    def test_validator_gate(self):
        report = compare_schema('{"properties":{"id":{"type":"string"}}}',
                                '{"required":["id"],"properties":{"id":{"type":"string"}}}',
                                cli=str(CLI_BUNDLE), mode="schema")
        self.assertFalse(report["passed"])
        self.assertEqual(report["summary"]["breaking"], 1)


class _StubHandler(BaseHTTPRequestHandler):
    calls: list[dict] = []
    mode: str = "ok"
    attempt: int = 0

    def log_message(self, format, *args):  # noqa: A002
        return

    def _send_json(self, code: int, payload: dict, headers: dict[str, str] | None = None):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        if headers:
            for k, v in headers.items():
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):  # noqa: N802
        type(self).attempt += 1
        type(self).calls.append({
            "method": "GET",
            "path": self.path,
            "auth": self.headers.get("Authorization"),
            "content_type": self.headers.get("Content-Type"),
        })
        if type(self).mode == "flaky" and type(self).attempt == 1:
            self._send_json(503, {"error": "Transient", "code": "unavailable"}, {"Retry-After": "0"})
            return
        if type(self).mode == "rate_limit":
            self._send_json(
                429,
                {"error": "Quota exhausted", "code": "quota"},
                {
                    "Retry-After": "15",
                    "RateLimit-Limit": "30",
                    "RateLimit-Remaining": "0",
                    "RateLimit-Reset": "15",
                },
            )
            return
        self._send_json(200, {
            "baseline": {
                "workspaceId": WORKSPACE_ID,
                "workspaceName": "Orders",
                "direction": "response",
                "snapshotId": WORKSPACE_ID,
                "versionLabel": "v1",
                "contract": {"rootKinds": ["object"], "nodes": [], "fingerprint": "abc", "generatedAt": "2026-12-19T00:00:00Z", "inferenceVersion": 1},
                "samples": [{"id": 1}],
            }
        })

    def do_POST(self):  # noqa: N802
        length = int(self.headers.get("Content-Length", "0"))
        body = json.loads(self.rfile.read(length).decode("utf-8"))
        type(self).calls.append({
            "method": "POST",
            "path": self.path,
            "auth": self.headers.get("Authorization"),
            "idempotency": self.headers.get("Idempotency-Key"),
            "body": body,
        })
        if type(self).mode == "post_503":
            self._send_json(503, {"error": "Unavailable", "code": "unavailable"})
            return
        self._send_json(200, {
            "status": "promoted",
            "snapshot": {"id": WORKSPACE_ID, "versionLabel": body.get("versionLabel", "main"), "createdAt": "2026-12-19T00:00:00Z"},
        })


class DriftMapPythonSdkTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = HTTPServer(("127.0.0.1", 0), _StubHandler)
        cls.base_url = f"http://127.0.0.1:{cls.server.server_address[1]}"
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self):
        _StubHandler.calls = []
        _StubHandler.mode = "ok"
        _StubHandler.attempt = 0

    def test_validation_guards(self):
        with self.assertRaises(DriftError) as ctx:
            Workspace("not-a-uuid")
        self.assertEqual(ctx.exception.code, "workspace")

        with self.assertRaises(DriftError) as ctx:
            Workspace(WORKSPACE_ID, base_url="http://example.com")
        self.assertEqual(ctx.exception.code, "options")

        ws = Workspace(WORKSPACE_ID, base_url=self.base_url)
        with self.assertRaises(DriftError) as ctx:
            ws.read("bad token!")
        self.assertEqual(ctx.exception.code, "auth")

        with self.assertRaises(DriftError) as ctx:
            ws.promote("valid_token", "x" * (2 * 1024 * 1024 + 1))
        self.assertEqual(ctx.exception.code, "input")

    def test_read_omits_content_type_and_supports_retry(self):
        _StubHandler.mode = "flaky"
        ws = Workspace(WORKSPACE_ID, retries=1, base_url=self.base_url)
        baseline = ws.read("read_token_abc")
        self.assertEqual(baseline["workspaceName"], "Orders")
        self.assertEqual(len(_StubHandler.calls), 2)
        self.assertEqual(_StubHandler.calls[0]["auth"], "Bearer read_token_abc")
        self.assertIsNone(_StubHandler.calls[0]["content_type"])

    def test_rate_limit_preserves_error_metadata(self):
        _StubHandler.mode = "rate_limit"
        ws = Workspace(WORKSPACE_ID, retries=2, base_url=self.base_url)
        with self.assertRaises(DriftError) as ctx:
            ws.read("read_token_abc")
        self.assertEqual(ctx.exception.status, 429)
        self.assertEqual(ctx.exception.server_code, "quota")
        self.assertEqual(ctx.exception.retry_after, 15)
        self.assertEqual(ctx.exception.rate_limit_limit, 30)
        self.assertEqual(ctx.exception.rate_limit_remaining, 0)
        self.assertEqual(ctx.exception.rate_limit_reset, 15)
        self.assertEqual(len(_StubHandler.calls), 1)

    def test_promote_sends_metadata_and_never_retries(self):
        ws = Workspace(WORKSPACE_ID, retries=2, base_url=self.base_url)
        result = ws.promote(
            "promote_token_xyz",
            '{"id": 1}',
            version_label="main 2026-12-19",
            commit_sha="030827cd",
            actor="github-actions[bot]",
            idempotency_key="idem-1",
        )
        self.assertEqual(result["status"], "promoted")
        self.assertEqual(_StubHandler.calls[0]["idempotency"], "idem-1")
        self.assertEqual(_StubHandler.calls[0]["body"]["commitSha"], "030827cd")

        _StubHandler.calls = []
        _StubHandler.mode = "post_503"
        with self.assertRaises(DriftError) as ctx:
            ws.promote("promote_token_xyz", '{"id": 1}')
        self.assertEqual(ctx.exception.status, 503)
        self.assertEqual(len(_StubHandler.calls), 1)

    @unittest.skipUnless(CLI_BUNDLE.exists(), "packages/driftmap/dist/cli.js is not built")
    def test_local_compare_bridge_json_openapi_and_rules(self):
        report = compare('{"id": 1, "currency": "USD"}', '{"id": 1}', cli=str(CLI_BUNDLE))
        self.assertEqual(report["summary"]["breaking"], 1)

        overridden = compare(
            '{"id": 1, "currency": "USD"}',
            '{"id": 1}',
            cli=str(CLI_BUNDLE),
            rules={"RULE_REQUIRED_FIELD_REMOVED": "warning"},
        )
        self.assertEqual(overridden["summary"]["breaking"], 0)
        self.assertEqual(overridden["summary"]["warning"], 1)

        with self.assertRaises(DriftError) as ctx:
            compare(
                '{"id": 1}',
                '{"id": 1}',
                cli=str(CLI_BUNDLE),
                rules={"RULE_UNKNOWN": "warning"},
            )
        self.assertEqual(ctx.exception.code, "comparison")

        yaml_a = "openapi: 3.0.3\ninfo:\n  title: A\n  version: '1'\npaths:\n  /a:\n    get:\n      responses:\n        '200':\n          description: ok\n"
        yaml_b = "openapi: 3.0.3\ninfo:\n  title: A\n  version: '1'\npaths:\n  /b:\n    get:\n      responses:\n        '200':\n          description: ok\n"
        oa = compare(yaml_a, yaml_b, cli=str(CLI_BUNDLE))
        self.assertGreaterEqual(oa["summary"]["breaking"], 1)


if __name__ == "__main__":
    unittest.main()
