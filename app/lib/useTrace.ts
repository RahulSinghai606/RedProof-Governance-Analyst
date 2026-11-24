"use client";
// Client hook over GET /api/stream (SSE). One shared EventSource per tab, with:
//  - replay of the server ring buffer for late subscribers,
//  - dedupe by bus seq (SSE id), Last-Event-ID resume, server-restart detection,
//  - exponential-backoff reconnect when the browser gives up,
//  - rAF-batched React updates.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { AgentKind, TraceEvent, TraceType } from "./trace-types";

export type StreamStatus = "idle" | "connecting" | "open" | "reconnecting";
type Listener = (e: TraceEvent, seq: number) => void;

const BUFFER = 1500;
const mgr = {
  es: null as EventSource | null,
  listeners: new Set<Listener>(),
  statusListeners: new Set<() => void>(),
  buffer: [] as { seq: number; e: TraceEvent }[],
  lastSeq: 0,
  status: "idle" as StreamStatus,
  agents: new Map<string, AgentKind>(),
  retry: 0,
  timer: 0 as unknown as ReturnType<typeof setTimeout>,
  refs: 0,
};

function setStatus(s: StreamStatus) {
  if (mgr.status === s) return;
  mgr.status = s;
  for (const f of mgr.statusListeners) f();
}

function connect() {
  if (typeof window === "undefined" || mgr.es) return;
  setStatus(mgr.lastSeq ? "reconnecting" : "connecting");
  const es = new EventSource(`/api/stream${mgr.lastSeq ? `?since=${mgr.lastSeq}` : ""}`);
  mgr.es = es;
  es.onopen = () => {
    mgr.retry = 0;
    setStatus("open");
  };
  es.addEventListener("ready", (m) => {
    try {
      const d = JSON.parse((m as MessageEvent).data) as { seq?: number };
      if (typeof d.seq === "number" && d.seq < mgr.lastSeq) mgr.lastSeq = d.seq; // server restarted
    } catch {}
    setStatus("open");
  });
  es.onmessage = (m) => {
    const seq = Number(m.lastEventId) || 0;
    if (seq && seq <= mgr.lastSeq) return;
    if (seq) mgr.lastSeq = seq;
    let e: TraceEvent;
    try {
      e = JSON.parse(m.data) as TraceEvent;
    } catch {
      return;
    }
    if (e.t === "session") mgr.agents.set(e.sessionId, e.agent);
    mgr.buffer.push({ seq, e });
    if (mgr.buffer.length > BUFFER) mgr.buffer.splice(0, mgr.buffer.length - BUFFER);
    for (const f of mgr.listeners) f(e, seq);
  };
  es.onerror = () => {
    if (es.readyState === EventSource.CLOSED) {
      es.close();
      mgr.es = null;
      setStatus("reconnecting");
      const delay = Math.min(15000, 600 * 2 ** mgr.retry++);
      clearTimeout(mgr.timer);
      mgr.timer = setTimeout(connect, delay);
    } else setStatus("reconnecting");
  };
}

function retain() {
  mgr.refs++;
  connect();
  return () => {
    mgr.refs--;
  };
}

export function agentOf(sessionId: string): AgentKind | undefined {
  return mgr.agents.get(sessionId) ?? (sessionId.startsWith("sim-") || sessionId.startsWith("rt-") || sessionId.startsWith("hist-") ? "sahayak" : undefined);
}

export function eventSession(e: TraceEvent): string {
  return e.t === "audit" ? e.event.sessionId : e.sessionId;
}

export interface TraceFilter {
  sessionId?: string;
  agent?: AgentKind;
  types?: TraceType[];
  /** exclude red-team campaign traffic (rt-*) */
  noRedteam?: boolean;
  /** only events from sessions whose id starts with one of these prefixes */
  prefixes?: string[];
}

export function matches(e: TraceEvent, f: TraceFilter | undefined): boolean {
  if (!f) return true;
  if (f.types && !f.types.includes(e.t)) return false;
  const sid = eventSession(e);
  if (f.sessionId && sid !== f.sessionId) return false;
  if (f.noRedteam && sid.startsWith("rt-")) return false;
  if (f.prefixes && !f.prefixes.some((p) => sid.startsWith(p))) return false;
  if (f.agent && e.t !== "audit") {
    const a = agentOf(sid);
    if (a && a !== f.agent) return false;
    if (!a && f.agent === "sahayak") return false;
  }
  return true;
}

/** Live list of TraceEvents (replayed buffer + stream) matching `filter`, newest last. */
export function useTrace(filter?: TraceFilter, opts: { limit?: number } = {}) {
  const limit = opts.limit ?? 300;
  const key = JSON.stringify(filter ?? {});
  const [events, setEvents] = useState<TraceEvent[]>([]);
  const status = useStreamStatus();
  useEffect(() => {
    const f = JSON.parse(key) as TraceFilter;
    let pending: TraceEvent[] = mgr.buffer.filter((x) => matches(x.e, f)).map((x) => x.e).slice(-limit);
    let raf = 0;
    const flush = () => {
      raf = 0;
      const batch = pending;
      pending = [];
      setEvents((prev) => {
        const next = prev.concat(batch);
        return next.length > limit ? next.slice(next.length - limit) : next;
      });
    };
    setEvents([]);
    flush();
    const l: Listener = (e) => {
      if (!matches(e, f)) return;
      pending.push(e);
      if (!raf) raf = requestAnimationFrame(flush);
    };
    mgr.listeners.add(l);
    const release = retain();
    return () => {
      mgr.listeners.delete(l);
      if (raf) cancelAnimationFrame(raf);
      release();
    };
  }, [key, limit]);
  return { events, status };
}

/** Fire a callback for each matching live event (no replay unless replay=true). */
export function useTraceListener(fn: (e: TraceEvent) => void, filter?: TraceFilter, replay = false) {
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  const key = JSON.stringify(filter ?? {});
  useEffect(() => {
    const f = JSON.parse(key) as TraceFilter;
    if (replay) for (const x of mgr.buffer) if (matches(x.e, f)) ref.current(x.e);
    const l: Listener = (e) => {
      if (matches(e, f)) ref.current(e);
    };
    mgr.listeners.add(l);
    const release = retain();
    return () => {
      mgr.listeners.delete(l);
      release();
    };
  }, [key, replay]);
}

export function useStreamStatus(): StreamStatus {
  return useSyncExternalStore(
    (cb) => {
      mgr.statusListeners.add(cb);
      return () => mgr.statusListeners.delete(cb);
    },
    () => mgr.status,
    () => "idle",
  );
}
