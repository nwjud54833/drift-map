import { connect } from "./client.mjs";
const start = performance.now();
const { client, call, pid } = await connect(process.argv[2]);
console.log("STDIO server PID", pid);
console.log("Handshake + discovery ms", Math.round(performance.now() - start));
try {
  for (const fields of [100, 1000, 5000, 10000]) {
    const a = Object.fromEntries(
      Array.from({ length: fields }, (_, i) => ["field" + i, i]),
    );
    const baseline = JSON.stringify(a);
    delete a.field0;
    const candidate = JSON.stringify(a);
    const measurements = [];
    for (let i = 0; i < 7; i++) {
      const t = performance.now();
      const res = await call("compare_contracts", { baseline, candidate });
      if (res.structuredContent?.summary.breaking !== 1)
        throw Error("Benchmark failed");
      measurements.push(Math.round(performance.now() - t));
    }
    measurements.sort((a, b) => a - b);
    console.log({
      fields,
      bytes: Buffer.byteLength(baseline),
      medianMs: measurements[3],
      maxMs: measurements[6],
    });
  }
} finally {
  await client.close();
}
