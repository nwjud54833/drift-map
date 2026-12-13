import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

export function ControlDisclosure({ label, compact, children }: { label: string; compact?: ReactNode; children: ReactNode }) {
  const root = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) root.current.open = false;
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  return (
    <details ref={root} className="dm-disclosure" onToggle={event => setOpen(event.currentTarget.open)}
      onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
      }}
      onKeyDown={event => {
        if (event.key === "Escape" && root.current?.open) {
          root.current.open = false;
          root.current.querySelector("summary")?.focus();
          event.stopPropagation();
        }
      }}>
      <summary aria-label={compact ? label : undefined} title={compact ? label : undefined}>{compact ? <><span className="disclosure-text">{label}</span><span className="disclosure-icon">{compact}</span></> : label}<ChevronDown size={13} aria-hidden="true" /></summary>
      <div className="dm-disclosure-content" onClick={event => {
        if ((event.target as Element).closest("a,button") && root.current) {
          root.current.open = false;
          root.current.querySelector("summary")?.focus();
        }
      }}>{children}</div>
    </details>
  );
}
