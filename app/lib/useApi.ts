"use client";
// Tiny data hook: initial server data → client refresh on interval and/or on matching trace events.
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./client";
import { useTraceListener, type TraceFilter } from "./useTrace";
import type { TraceEvent } from "./trace-types";

export function useApi<T>(
  url: string | null,
  opts: { initial?: T; refreshMs?: number; refreshOn?: TraceFilter & { auditTypes?: string[] }; debounceMs?: number } = {},
) {
  const [data, setData] = useState<T | undefined>(opts.initial);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!opts.initial && !!url);
  const inflight = useRef(false);
  const refresh = useCallback(async () => {
    if (!url || inflight.current) return;
    inflight.current = true;
    try {
      const d = await api<T>(url);
      setData(d);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      inflight.current = false;
      setLoading(false);
    }
  }, [url]);

  // First mount: fetch only if no server data was provided. Later URL changes always refetch.
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      if (!opts.initial) void refresh();
      return;
    }
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh]);

  useEffect(() => {
    if (!opts.refreshMs) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, opts.refreshMs);
    return () => clearInterval(t);
  }, [opts.refreshMs, refresh]);

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const on = opts.refreshOn;
  const auditTypes = on?.auditTypes;
  useTraceListener(
    (e: TraceEvent) => {
      if (!on) return;
      if (auditTypes && e.t === "audit" && !auditTypes.some((t) => e.event.type.startsWith(t))) return;
      if (timer.current) return;
      timer.current = setTimeout(() => {
        timer.current = null;
        void refresh();
      }, opts.debounceMs ?? 350);
    },
    on ? { types: on.types, sessionId: on.sessionId, noRedteam: on.noRedteam, prefixes: on.prefixes } : { types: [] },
  );

  return { data, setData, error, loading, refresh };
}
