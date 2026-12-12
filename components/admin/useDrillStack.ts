"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * A tiny in-component navigation stack for the batch-first admin drill-downs (D29):
 * Tests, Homework (batch grid → items) and Study Material (batch grid → subjects →
 * notes). The current view is the top of the stack; `push` descends a level, `back`
 * climbs one, and `jumpTo` collapses to an absolute depth (breadcrumb jumps).
 *
 * State is kept in-component (not in the URL): `useSearchParams` would force a
 * Suspense boundary in these `"use client"` pages, and touching `history.state`
 * risks clobbering the Next App Router's own routing state.
 *
 * Optional `storageKey` (F22 / D42): the stack is mirrored to `sessionStorage` so Back
 * from a detail route returns to the same level. Call `restore(isValid)` once the
 * page's data has loaded — restoring then (not in the initial state) keeps the server
 * render and first client render identical, and `isValid` drops levels whose
 * batch/subject no longer exists.
 */
export function useDrillStack<T>(root: T, storageKey?: string) {
  const [stack, setStack] = useState<T[]>([root]);
  const restored = useRef(!storageKey);

  // Mirror to sessionStorage (only after a restore attempt, so we never overwrite a
  // saved path with the initial root before reading it).
  useEffect(() => {
    if (!storageKey || !restored.current) return;
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify(stack));
    } catch {
      /* storage unavailable — the drill just won't be remembered */
    }
  }, [stack, storageKey]);

  const restore = useCallback(
    (isValid: (view: T) => boolean = () => true) => {
      if (!storageKey || restored.current) return;
      restored.current = true;
      try {
        const raw = window.sessionStorage.getItem(storageKey);
        const saved = raw ? (JSON.parse(raw) as T[]) : null;
        if (!Array.isArray(saved) || saved.length < 2) return;
        // Keep the longest still-valid prefix (root is always valid).
        const keep: T[] = [saved[0]];
        for (const v of saved.slice(1)) {
          if (!isValid(v)) break;
          keep.push(v);
        }
        if (keep.length > 1) setStack(keep);
      } catch {
        /* corrupt/unavailable — start at the root */
      }
    },
    [storageKey]
  );

  const push = useCallback((view: T) => {
    setStack((s) => [...s, view]);
  }, []);

  const back = useCallback(() => {
    setStack((s) => (s.length > 1 ? s.slice(0, -1) : s));
  }, []);

  // Jump to an absolute depth in the stack (0 = root). No-op if out of range.
  const jumpTo = useCallback((index: number) => {
    setStack((s) => (index >= 0 && index < s.length - 1 ? s.slice(0, index + 1) : s));
  }, []);

  const current = stack[stack.length - 1];
  return { stack, current, depth: stack.length - 1, push, back, jumpTo, restore };
}
