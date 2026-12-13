"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Layers } from "lucide-react";
import { useBatches } from "@/components/providers/BatchProvider";
import { formatBatchTiming } from "@/utils/batch";

/**
 * Batch switcher for students in more than one batch (F20 follow-up), shown in a slim
 * "Showing: <batch>" row under the app bar. A pill button showing the current batch; opens a bottom sheet on phones and a drop-down on
 * wider screens with "All batches" + every batch (class time, ✓ on the active one).
 * Same BatchProvider state the student lists filter on. Tailwind, like the app shell.
 */
export function BatchSwitcher() {
  const { batches, activeBatchId, setActiveBatchId } = useBatches();
  const [open, setOpen] = React.useState(false);
  const active = batches.find((b) => b.id === activeBatchId) ?? null;

  // Close on Esc.
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const choose = (id: string | null) => {
    setActiveBatchId(id);
    setOpen(false);
  };

  const options: { id: string | null; name: string; hint: string | null }[] = [
    { id: null, name: "All batches", hint: `${batches.length} batches` },
    ...batches.map((b) => ({
      id: b.id,
      name: b.name ?? "Batch",
      hint: formatBatchTiming(b.start_time, b.end_time),
    })),
  ];

  const list = (
    <ul role="listbox" aria-label="Choose batch" className="max-h-[60vh] overflow-y-auto py-1 md:max-h-80">
      {options.map((o) => {
        const selected = (o.id ?? null) === (activeBatchId ?? null);
        return (
          <li key={o.id ?? "all"}>
            <button
              type="button"
              role="option"
              aria-selected={selected}
              onClick={() => choose(o.id)}
              className={`tap flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted ${
                selected ? "text-primary" : "text-foreground"
              }`}
            >
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                  selected ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                }`}
              >
                <Layers className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{o.name}</span>
                {o.hint && <span className="block truncate text-xs text-muted-foreground">{o.hint}</span>}
              </span>
              {selected && <Check className="h-4 w-4 shrink-0" />}
            </button>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="relative min-w-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Batch: ${active?.name ?? "All batches"}. Change batch`}
        className="tap flex h-8 max-w-[15rem] items-center gap-1.5 rounded-full border border-border bg-background pl-2.5 pr-2 text-sm font-medium text-foreground hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:max-w-[22rem]"
      >
        <Layers className="h-4 w-4 shrink-0 text-primary" />
        <span className="truncate">{active?.name ?? "All batches"}</span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <>
          {/* Wider screens: drop-down under the button (inside the header). */}
          <div className="absolute left-0 z-50 mt-2 hidden w-72 overflow-hidden rounded-xl border border-border bg-card shadow-lg md:block">
            <p className="px-4 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Show content for
            </p>
            {list}
          </div>
          {/* Scrims + phone sheet render at <body>: the header's backdrop-blur would
              otherwise make `fixed` children position relative to the header. */}
          {createPortal(
            <>
              {/* Desktop: invisible click-away, below the header so the drop-down works. */}
              <div className="fixed inset-0 z-40 hidden md:block" onClick={() => setOpen(false)} aria-hidden />
              {/* Phones: dimmed scrim + bottom sheet above everything. */}
              <div className="fixed inset-0 z-[55] bg-black/40 md:hidden" onClick={() => setOpen(false)} aria-hidden />
              <div
                className="fixed inset-x-0 bottom-0 z-[60] rounded-t-2xl border-t border-border bg-card shadow-2xl md:hidden"
                style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
              >
                <div className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-muted" aria-hidden />
                <p className="px-4 pb-1 pt-3 text-sm font-semibold text-foreground">Show content for</p>
                {list}
              </div>
            </>,
            document.body
          )}
        </>
      )}
    </div>
  );
}
