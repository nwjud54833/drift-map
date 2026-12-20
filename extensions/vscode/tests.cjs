const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { inspect, review, indexKeys, limit } = require("./dist/check.cjs");
const a = '{"id":1,"status":"ok"}',
  b = '{"id":1}';
test("same engine flags removal and supplies remediation", () => {
  const r = inspect(a, b);
  assert.equal(r.summary.breaking, 1);
  assert.ok(r.items[0].fix);
  assert.equal(indexKeys(a)("/status"), 8);
});
test("handoff does not send a query string", () => {
  const url = new URL(review(a, b));
  assert.equal(url.search, "");
  assert.ok(url.hash.startsWith("#review=z."));
  const data = JSON.parse(
    require("node:zlib").gunzipSync(
      Buffer.from(url.hash.slice(10), "base64url"),
    ),
  );
  assert.deepEqual(data.baseline.document, JSON.parse(a));
});
test("invalid or oversized documents never compare", () => {
  assert.throws(() => inspect(a, "{"));
  assert.throws(() => inspect(a, " ".repeat(limit + 1)));
});
