import { Fragment } from "react";

/** Wrap at pointer boundaries without changing copied text or escaped keys. */
export function FindingPath({ pointer }: { pointer: string }) {
  const segments = pointer.split("/");
  return <span className="finding-path" title={pointer || "root"}>
    {pointer === "" ? "root" : segments.map((part,i) => (
      <Fragment key={i}>{i > 0 && <><wbr/>/</>}{part}</Fragment>
    ))}
  </span>;
}
