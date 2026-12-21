import type { Analysis } from "./analysis";
// Each line is an explicit producer → consumer edge. Never infer external systems.
export function impact(text: string, rows: Analysis["rows"]) {
  if (text.length > 100000)
    throw Error("Declaration limit is 100,000 characters.");
  const edges = new Map<string, Set<string>>(),
    affected = new Map<string, string | null>();
  const paths = new Set<string>(),
    ancestors = new Set<string>();
  for (const r of rows) {
    if (r.severity !== "breaking") continue;
    paths.add(r.pointer);
    for (
      let pos = r.pointer.indexOf("/", 1);
      pos > 0 && pos <= 240;
      pos = r.pointer.indexOf("/", pos + 1)
    )
      ancestors.add(r.pointer.slice(0, pos));
  }
  function matches(path: string) {
    if (ancestors.has(path)) return true;
    for (
      let pos = path.length;
      pos >= 0;
      pos = pos > 0 ? path.lastIndexOf("/", pos - 1) : -1
    )
      if (paths.has(path.slice(0, pos))) return true;
    return false;
  }
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const pair = line.split(" -> ").map((x) => x.trim());
    if (
      pair.length !== 2 ||
      pair.some(
        (n) =>
          !n ||
          n.length > 240 ||
          !(
            /^(api|endpoint|service|app|consumer):\S/.test(n) ||
            n.startsWith("/")
          ),
      )
    )
      throw Error(
        "Use /field -> service:name or service:name -> app:name, one link per line.",
      );
    const [a, b] = pair;
    if (a === b) throw Error("A dependency cannot refer to itself.");
    if (!edges.has(a)) edges.set(a, new Set());
    if (!edges.has(b)) edges.set(b, new Set());
    edges.get(a)!.add(b);
    if (edges.size > 2000)
      throw Error("Limit the graph to 2,000 declared nodes.");
  }
  const queue: string[] = [];
  for (const key of edges.keys())
    if (key.startsWith("/") && matches(key)) {
      affected.set(key, null);
      queue.push(key);
    }
  for (const source of queue)
    for (const target of edges.get(source)!)
      if (!affected.has(target)) {
        queue.push(target);
        affected.set(target, source);
      }
  return {
    edges,
    affected,
    consumers: queue.filter((x) => /^(consumer|app|service):/.test(x)),
  };
}
export function trace(map: Map<string, string | null>, key: string) {
  const nodes = [key];
  while (map.get(key)) {
    key = map.get(key)!;
    nodes.unshift(key);
  }
  return nodes;
}
