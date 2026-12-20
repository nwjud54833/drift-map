import type { Analysis } from "./analysis";
export function summary(
  result: Analysis,
  baseline: string,
  candidate: string,
  affected: string[],
) {
  const changes = result.rows
    .filter((r) => r.severity !== "unchanged")
    .map(({ pointer, severity, title, fix }) => ({
      pointer,
      severity,
      title,
      fix,
    }));
  const counts = ["breaking", "warning", "safe", "info"]
    .map(
      (level) =>
        changes.filter((c) => c.severity === level).length + " " + level,
    )
    .join(", ");
  return {
    baseline,
    candidate,
    counts,
    score: result.score,
    formula: result.formula,
    changes,
    possibleRenames: result.suggestions,
    searchLimited: result.truncated,
    affected,
    checklist: [...new Set(changes.map((c) => c.fix))],
  };
}
type Report = ReturnType<typeof summary>;
const escape = (x: string) =>
  x.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const md = (x: string) =>
  escape(x)
    .replace(/[\r\n]/g, " ")
    .replace(/[\\*_\[\]#`|!]/g, "\\$&");
const csv = (x: string) =>
  '"' + (/^[\s=+@-]/.test(x) ? "'" : "") + x.replaceAll('"', '""') + '"';
export function format(r: Report, kind: string) {
  if (kind === "json") return JSON.stringify(r, null, 2);
  const rows = [
    ["DriftMap", r.baseline, r.candidate, r.counts],
    ["Compatibility", String(r.score ?? "N/A"), r.formula, ""],
    ["Severity", "Path", "Change", "Recommended fix"],
    ...r.changes.map((c) => [c.severity, c.pointer, c.title, c.fix]),
    ...r.possibleRenames.map((c) => [
      "Possible rename",
      c.from,
      c.to,
      c.confidence + "% · confirm before mapping",
    ]),
    ...r.affected.map((a) => ["Potential impact", a, "", ""]),
    ...r.checklist.map((c) => ["Checklist", c, "", ""]),
  ];
  if (kind === "csv")
    return rows.map((row) => row.map(csv).join(",")).join("\r\n");
  if (kind === "html")
    return (
      '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>DriftMap compatibility report</title><style>body{font:16px system-ui;max-width:880px;margin:3em auto;overflow-wrap:anywhere}p{border-bottom:1px solid #bbb;padding:.6em 0}</style>' +
      rows
        .map((row, i) =>
          i
            ? "<p>" + row.map(escape).join(" · ") + "</p>"
            : "<h1>" + row.map(escape).join(" · ") + "</h1>",
        )
        .join("")
    );
  return rows
    .map(
      (row, i) =>
        (!i ? "# " : row[0] === "Checklist" ? "- [ ] " : "- ") +
        row.map(md).join(" · "),
    )
    .join("\n");
}
