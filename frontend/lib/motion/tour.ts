// Server-only synthetic inputs. Ship a compact projection of the results, not
// the GraphQL parser, the contract engine or a browser-side customer fixture.
import { compareExample } from "@/lib/workbench/landing-comparison";
import { inferContract } from "@/lib/contract/infer";
import { parsePayloadText } from "@/lib/contract/parse";
import { compareContracts } from "@/lib/contract/compare";
import { toFindings } from "@/lib/driftmap/presentation";
import { analyze } from "@/components/studio/analysis";
import { compareGraphql } from "@/components/studio/graphql";
import { impact, trace } from "@/components/studio/impact";
import { mock } from "@/components/studio/mock";
import { local } from "@/lib/intelligence/local";
import { prepare } from "@/lib/intelligence/context";

export function buildTour() {
  const before = { order_id: "ord_381", currency: "USD", total: 1299, customer_id: 12 };
  const after = { order_id: "ord_381", total: "12.99", customerId: 12 };
  const sample = (input: unknown) => JSON.stringify(input, null, 2);
  const a = sample(before), b = sample(after);
  const left = inferContract(parsePayloadText(a)), right = inferContract(parsePayloadText(b));
  const analysis = analyze(left, right, "response");
  const diff = compareExample(a, b, "response");
  const findings = toFindings(compareContracts(left, right, "response"), { direction: "response", candidateVersion: "v2" });
  const removed = findings.find(f => f.pointer === "/currency")!;
  const advice = local(removed, findings, prepare(findings, removed, "response"), {
    action: "Suggest Fix", language: "TypeScript", framework: "Vitest", audience: "Developer", question: "",
  });
  const graph = impact("/currency -> service:checkout\nservice:checkout -> app:receipts", analysis.rows);
  const gql = "type Query { order: Order } type Order { total: Int! currency: String! }";
  const query = compareGraphql(gql, gql.replace("currency: String!", ""));
  const schema = { type: "object", properties: { currency: { type: "string", enum: ["USD"] }, total: { type: "integer", minimum: 1 } } };
  return {
    before: a, after: b, patch: sample({ ...after, currency: before.currency }),
    summary: diff.summary, report: diff.markdown, rename: analysis.suggestions[0],
    rows: analysis.rows.filter(row => row.severity !== "unchanged").map(({pointer, severity, title, fix}) => ({pointer, severity, title, fix})),
    history: [diff.summary, compareExample(a, sample({ ...after, currency: before.currency }), "response").summary],
    guidance: advice.split("## Compatibility")[1]?.trim().split("\n\n")[0] || removed.explanation,
    paths: graph.consumers.map(name => trace(graph.affected,name)),
    graphql: query.rows[0], sample: sample(mock(schema)), schema: sample(schema.properties),
  };
}
export type Tour = ReturnType<typeof buildTour>;
