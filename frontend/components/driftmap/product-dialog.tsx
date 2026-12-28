"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { enter } from "@/lib/motion/native";

export function ProductDialog({ titleId, onClose, children, className = "" }: {
  titleId: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    const cancel = enter(dialog, { opacity: 0, transform: "translateY(10px) scale(.985)" }, 240);
    return () => {
      cancel?.();
      dialog.close();
    };
  }, []);

  return (
    <dialog ref={ref} aria-labelledby={titleId} className={`dm-dialog ${className}`}
      onKeyDown={event => {
        if (event.key !== "Tab" || event.defaultPrevented) return;
        const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
          'button, a[href], input, select, textarea, [tabindex]',
        )).filter(el => el.tabIndex >= 0 && !el.matches(":disabled") && el.getClientRects().length);
        const first = controls[0], last = controls.at(-1);
        if (first && last && document.activeElement === (event.shiftKey ? first : last)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      }}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => {
        if (event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
      }}>
      {children}
    </dialog>
  );
}
