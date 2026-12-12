"use client";

import { useEffect, useState } from "react";

/**
 * A clock that re-renders every `intervalMs` (default 1 min) so relative time copy
 * ("Opens in 12 min", "Due today") stays fresh while a student leaves a page open.
 */
export function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}
