"use client";
// Full event history for one session: backfilled from /api/sessions?id= then live from SSE.
import { useEffect, useRef, useState } from "react";
import type { TraceEvent } from "@/lib/trace-types";
import type { SessionSummary } from "@/lib/domain";
import { api } from "@/lib/client";
import { useTraceListener } from "@/lib/useTrace";

const key = (e: TraceEvent) => (e.t === "audit" ? `a${e.event.seq}` : `${e.t}|${e.at}|${"turnId" in e ? e.turnId : ""}|${"callId" in e ? e.callId : ""}|${"approvalId" in e ? e.approvalId : ""}|${"role" in e ? e.role : ""}`);

export function useSessionEvents(sessionId: string | null) {
  const [events, setEvents] = useState<TraceEvent[]>([]);
  const [summary, setSummary] = useState<SessionSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const seen = useRef(new Set<string>());
  useEffect(() => {
    seen.current = new Set();
    setEvents([]);
    setSummary(null);
    if (!sessionId) return;
    let alive = true;
    setLoading(true);
    const load = (attempt = 0) =>
      api<{ session: SessionSummary & { events: TraceEvent[] } }>(`/api/sessions?id=${encodeURIComponent(sessionId)}`)
        .then((r) => {
          if (!alive) return;
          const { events: evs, ...sum } = r.session;
          setSummary(sum);
          setEvents((cur) => {
            const m = new Map<string, TraceEvent>();
            for (const e of evs) m.set(key(e), e);
            for (const e of cur) m.set(key(e), e);
            for (const k of m.keys()) seen.current.add(k);
            return [...m.values()].sort((a, b) => (a.t === "audit" || b.t === "audit" ? 0 : a.at - b.at));
          });
        })
        .catch(() => {
          // session may not exist yet (scenario just launched) — retry briefly
          if (alive && attempt < 6) setTimeout(() => load(attempt + 1), 700);
        })
        .finally(() => alive && setLoading(false));
    load();
    return () => {
      alive = false;
    };
  }, [sessionId]);
  useTraceListener(
    (e) => {
      if (e.t === "audit") return;
      const k = key(e);
      if (seen.current.has(k)) return;
      seen.current.add(k);
      setEvents((xs) => [...xs, e]);
      setSummary((s) => {
        if (!s) return s;
        const n = { ...s, lastAt: Math.max(s.lastAt, e.at) };
        if (e.t === "session") n.state = e.state;
        if (e.t === "guard") n.maxRisk = Math.max(n.maxRisk, e.verdict.risk);
        return n;
      });
    },
    sessionId ? { sessionId } : { types: [] },
  );
  return { events, summary, loading };
}
