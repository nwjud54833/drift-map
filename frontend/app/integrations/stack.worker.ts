import {
  compareApi,
  compareSchemas,
  parseSchema,
} from "@/lib/connectors/catalog";
import { compareMongo } from "@/lib/connectors/mongo";
self.onmessage = ({
  data: {
    pair: [a, b],
    selected,
    mode,
    scope,
  },
}) => {
  try {
    if (mode === "database") {
      const first = parseSchema(a);
      if (first.connector !== selected || first.schema !== scope) throw Error();
    }
    const result =
      mode === "database"
        ? compareSchemas(a, b)
        : mode === "api"
          ? compareApi(selected, a, b)
          : compareMongo(a, b, mode);
    const findings =
      "changes" in result
        ? result.changes.map((c) => ({
            path: c.pointer,
            rule: c.rule,
            severity: c.severity,
            recommendation: c.explanation,
          }))
        : result.findings;
    self.postMessage({
      ok: true,
      result: {
        layer: result.layer,
        summary: result.summary,
        findings: findings.slice(0, 100),
      },
    });
  } catch {
    self.postMessage({ ok: false });
  }
};
