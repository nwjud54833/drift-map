# DriftMap Python client · private local candidate

From the repository root, install locally with Python 3.10+:

```sh
python -m pip install ./packages/python
```

No third-party runtime dependencies are required. Cloud requests use a 15-second timeout by default and never follow HTTP redirects. Reads allow `0`, `1`, or `2` opt-in retries on network errors or HTTP 502–504 (honoring bounded `Retry-After` headers). Each retry can consume an allowance. Promotions never retry automatically.

```python
from driftmap import Workspace, compare, DriftError

result = compare(
    '{"id":1,"currency":"USD"}',
    '{"id":1}',
    cli="packages/driftmap/dist/cli.js",
    rules={"RULE_REQUIRED_FIELD_REMOVED": "warning"},
)
print(result["summary"])
```

Local comparisons require Node.js 20+ and a trusted bundle built with `npm run build` inside `packages/driftmap`. Cloud operations are explicit:

```python
ws = Workspace("6f9619ff-8b86-4d3a-a5a5-6d2a7e5b6c10")
baseline = ws.read(read_token)
promotion = ws.promote(promote_token, candidate_text, version_label="main 2026-12-19")
```

Run tests from `packages/python`:

```sh
python -m unittest discover -s tests
```

> This package is a private local candidate (`driftmap-client-local`). Confirm PyPI namespace ownership, approved package name, semantic version, `twine check`, and release approval before publishing.
