import { useRef, useMemo, useState, useEffect } from "react";
import { impact, trace } from "./impact";
import type { Analysis } from "./analysis";
import { download } from "./timeline";
export default function Graph({
  text,
  update,
  result,
}: {
  text: string;
  update: (s: string) => void;
  result: Analysis;
}) {
  const [q, search] = useState(""),
    [only, filter] = useState(false),
    [focus, select] = useState(""),
    [page, move] = useState(0);
  const [zoom, scale] = useState(1),
    [xy, pan] = useState([0, 0]);
  const svg = useRef<SVGSVGElement>(null);
  const [columns, setColumns] = useState(3);
  useEffect(() => {
    const mobile = window.matchMedia("(max-width: 650px)");
    const tablet = window.matchMedia("(max-width: 900px)");
    const resize = () => {
      setColumns(mobile.matches ? 1 : tablet.matches ? 2 : 3);
      reset();
    };
    resize();
    mobile.addEventListener("change", resize);
    tablet.addEventListener("change", resize);
    return () => {
      mobile.removeEventListener("change", resize);
      tablet.removeEventListener("change", resize);
    };
  }, []);
  const width = columns * 300;
  const data = useMemo(() => {
    try {
      return impact(text, result.rows);
    } catch (e) {
      return String(e);
    }
  }, [text, result]);
  const model = typeof data === "string" ? null : data;
  const list = Array.from(model?.edges.keys() ?? []).filter(
    (k) =>
      k.toLowerCase().includes(q.toLowerCase()) &&
      (!only || model?.affected.has(k)),
  );
  const current = list.slice(page * 24, page * 24 + 24);
  const related = new Set(
    focus
      ? [
          ...trace(model?.affected ?? new Map(), focus).slice(-48),
          ...(model?.edges.get(focus) ?? []),
          ...list.filter((k) => model?.edges.get(k)?.has(focus)),
        ]
      : current,
  );
  const nodes = [...related].slice(0, 48);
  const point = (i: number) => [
    10 + (i % columns) * 300,
    18 + Math.floor(i / columns) * 78,
  ];
  const height = Math.max(180, Math.ceil(nodes.length / columns) * 78 + 42);
  function save(png: boolean) {
    if (!svg.current) return;
    const clone = svg.current.cloneNode(true) as SVGSVGElement;
    clone.querySelector("g")?.removeAttribute("transform");
    clone.removeAttribute("style");
    clone.setAttribute("width", String(width));
    clone.setAttribute("height", String(height));
    const source = new XMLSerializer().serializeToString(clone);
    if (!png) return download(source, "dependencies.svg", "image/svg+xml");
    const image = new Image();
    image.onload = () => {
      const c = document.createElement("canvas");
      c.width = width * 2;
      c.height = height * 2;
      c.getContext("2d")!.drawImage(image, 0, 0, c.width, c.height);
      const a = document.createElement("a");
      a.href = c.toDataURL();
      a.download = "dependencies.png";
      a.click();
    };
    image.src =
      "data:image/svg+xml;charset=utf-8," + encodeURIComponent(source);
  }
  function reset() {
    scale(1);
    pan([0, 0]);
  }
  return (
    <>
      <p>
        Declared dependencies only. Use /field, api:, endpoint:, service:, app:
        or consumer: names. One producer → consumer per line. Red marks
        potential impact from breaking paths.
      </p>
      <textarea
        aria-label="Dependency declarations"
        placeholder={"/data/id -> service:orders\nservice:orders -> app:portal"}
        value={text}
        onChange={(e) => {
          update(e.target.value);
          select("");
          move(0);
        }}
      />
      {model?.edges.size ? (
        <>
          <div className="tools">
            <strong>{model.consumers.length} potentially affected</strong>
            <input
              type="search"
              placeholder="Find node"
              aria-label="Find node"
              value={q}
              onChange={(e) => {
                search(e.target.value);
                move(0);
                select("");
              }}
            />
            <label>
              <input
                type="checkbox"
                checked={only}
                onChange={() => {
                  filter(!only);
                  move(0);
                  select("");
                }}
              />{" "}
              Affected
            </label>
            <button onClick={() => scale(Math.min(4, zoom * 1.25))}>
              Zoom in
            </button>
            <button onClick={() => scale(Math.max(0.3, zoom / 1.25))}>
              Zoom out
            </button>
            <button onClick={reset}>Fit</button>
            <button onClick={() => save(false)}>SVG</button>
            <button onClick={() => save(true)}>PNG</button>
          </div>
          {focus ? (
            <div>
              Dependency path · {trace(model.affected, focus).join(" → ")}{" "}
              <button onClick={() => select("")}>Overview</button>
            </div>
          ) : (
            <div className="tools">
              Showing {current.length} of {list.length}
              <button disabled={!page} onClick={() => move(page - 1)}>
                Previous cluster
              </button>
              <button
                disabled={(page + 1) * 24 >= list.length}
                onClick={() => move(page + 1)}
              >
                Next cluster
              </button>
            </div>
          )}
          <svg
            ref={svg}
            viewBox={"0 0 " + width + " " + height}
            style={{
              width: "100%",
              touchAction: columns === 1 && zoom === 1 ? "pan-y" : "none",
              background: "black",
            }}
            onPointerDown={(e) =>
              !(e.target as Element).closest('[role="button"]') &&
              e.currentTarget.setPointerCapture(e.pointerId)
            }
            onPointerMove={(e) => {
              if (e.buttons !== 1) return;
              const unit = width / e.currentTarget.clientWidth;
              const dx = e.movementX * unit,
                dy = e.movementY * unit;
              pan(([x, y]) => [x + dx, y + dy]);
            }}
          >
            <defs>
              <marker
                id="impact-tip"
                markerWidth="6"
                markerHeight="6"
                refX="5"
                refY="3"
                orient="auto"
              >
                <path d="M0 0L6 3L0 6Z" fill="#ddd" />
              </marker>
            </defs>
            <rect width="100%" height="100%" fill="#050505" />
            <g
              transform={"translate(" + xy.join(" ") + ") scale(" + zoom + ")"}
            >
              {nodes.map((k, i) => {
                const [x, y] = point(i);
                return Array.from(model.edges.get(k) ?? []).map((to) => {
                  const j = nodes.indexOf(to);
                  if (j < 0) return null;
                  const [u, v] = point(j);
                  return (
                    <path
                      key={k + " " + to}
                      markerEnd="url(#impact-tip)"
                      d={
                        columns === 1 && Math.abs(i - j) > 1
                          ? `M${x + 272} ${y + 20} H293 V${v + 20} H${u + 273}`
                          : y === v
                            ? `M${x + 136} ${y + 38} C${x + 136} ${y + 78} ${u + 136} ${v + 78} ${u + 136} ${v + 39}`
                            : y < v
                              ? `M${x + 136} ${y + 38} C${x + 136} ${y + 66} ${u + 136} ${v - 23} ${u + 136} ${v - 1}`
                              : `M${x + 136} ${y} C${x + 136} ${y - 30} ${u + 136} ${v + 66} ${u + 136} ${v + 39}`
                      }
                      stroke={model.affected.has(k) ? "#ff4856" : "#aaa"}
                      strokeWidth="2"
                      fill="none"
                    />
                  );
                });
              })}
              {nodes.map((k, i) => (
                <g
                  role="button"
                  aria-label={"Inspect " + k}
                  tabIndex={0}
                  style={{ cursor: "pointer" }}
                  onClick={() => {
                    select(k);
                    reset();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      select(k);
                      reset();
                    }
                  }}
                  key={k}
                  transform={"translate(" + point(i).join(" ") + ")"}
                >
                  <title>{k}</title>
                  <rect
                    width="272"
                    height="38"
                    rx="6"
                    fill="#121212"
                    stroke={model.affected.has(k) ? "#ff4856" : "#888"}
                  />
                  <text
                    x="12"
                    y="24"
                    fill="white"
                    fontSize="15"
                    fontFamily="monospace"
                  >
                    {k.length > 26 ? "…" + k.slice(-25) : k}
                  </text>
                </g>
              ))}
            </g>
          </svg>
          <p>
            Choose a node to inspect its immediate links and breaking path.
            Focus shows up to 48 nodes.
          </p>
          <div className="tools">
            {nodes.map((n) => (
              <button
                key={n}
                data-s={model.affected.has(n) ? "breaking" : ""}
                onClick={() => {
                  select(n);
                  reset();
                }}
              >
                {n} → {model.edges.get(n)?.size}
              </button>
            ))}
          </div>
        </>
      ) : (
        <p role="status">
          {typeof data === "string" ? data : "No declared relationships yet."}
        </p>
      )}
    </>
  );
}
