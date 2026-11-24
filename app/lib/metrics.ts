// Turn-level metrics: TTFA, guard latency, PDP + tool timings, cost estimate (₹).
// Derived automatically from bus events (latency / guard / tool_result / interrupted) and
// enrichable via recordTurn() (tokens, pdp ms). Optional BigQuery streaming insert when
// BIGQUERY_ENABLED=1 — fire-and-forget, never blocks a turn.
import type { AgentKind, AuditEvent, Lang, TraceEvent } from "./trace-types";
import type { Source } from "./domain";

export interface TurnMetric {
  turnId: string;
  sessionId: string;
  at: number;
  agent: AgentKind;
  source: Source;
  lang?: Lang;
  ttfaMs?: number;
  guardMs?: number;
  pdpMs?: number;
  toolMs?: number;
  inTokens?: number;
  outTokens?: number;
  interrupted?: boolean;
  error?: boolean;
  costInr?: number;
}

// Pricing assumptions (estimate, shown as such in UI). Native-audio Live: audio-in / audio-out
// per 1M tokens in USD, 25 audio tokens/sec; guard (Flash-class) per call; FX ₹/USD.
export const PRICING = { liveInPerM: 3.0, liveOutPerM: 12.0, guardPerTurnUsd: 0.00042, fx: 84.2 };

export function costFor(m: Pick<TurnMetric, "inTokens" | "outTokens">): number {
  const usd = ((m.inTokens ?? 180) * PRICING.liveInPerM + (m.outTokens ?? 260) * PRICING.liveOutPerM) / 1e6 + PRICING.guardPerTurnUsd;
  return +(usd * PRICING.fx).toFixed(4);
}

interface MetricsState {
  turns: TurnMetric[];
  byId: Map<string, TurnMetric>;
  lastTurnBySession: Map<string, string>;
  sessionMeta: Map<string, { agent: AgentKind; source: Source }>;
  bqQueue: TurnMetric[];
  bqAuditQueue: AuditEvent[];
  bqTimer?: ReturnType<typeof setInterval>;
  bqWarned?: boolean;
  seeded?: boolean;
}
const KEY = Symbol.for("redproof.voice.metrics");
function st(): MetricsState {
  const g = globalThis as unknown as Record<symbol, MetricsState | undefined>;
  if (!g[KEY]) g[KEY] = { turns: [], byId: new Map(), lastTurnBySession: new Map(), sessionMeta: new Map(), bqQueue: [], bqAuditQueue: [] };
  return g[KEY]!;
}

const HORIZON = 26 * 3600_000;

export function sourceOf(sessionId: string): Source {
  if (sessionId.startsWith("sim-")) return "simulated";
  if (sessionId.startsWith("rt-")) return "redteam";
  if (sessionId.startsWith("hist-")) return "seed";
  return "live";
}

/** Insert or merge a turn's metrics (keyed by turnId). */
export function recordTurn(m: Partial<TurnMetric> & { turnId: string; sessionId: string }): TurnMetric {
  const s = st();
  let cur = s.byId.get(m.turnId);
  if (!cur) {
    const meta = s.sessionMeta.get(m.sessionId);
    cur = {
      turnId: m.turnId,
      sessionId: m.sessionId,
      at: m.at ?? Date.now(),
      agent: m.agent ?? meta?.agent ?? "sahayak",
      source: m.source ?? meta?.source ?? sourceOf(m.sessionId),
    };
    s.byId.set(cur.turnId, cur);
    s.turns.push(cur);
    if (cur.source !== "seed") s.bqQueue.push(cur);
    // prune
    if (s.turns.length > 60000 || (s.turns.length % 500 === 0 && s.turns[0].at < Date.now() - HORIZON)) {
      const cutoff = Date.now() - HORIZON;
      const keep = s.turns.filter((t) => t.at >= cutoff);
      for (const t of s.turns) if (t.at < cutoff) s.byId.delete(t.turnId);
      s.turns = keep;
    }
  }
  Object.assign(cur, Object.fromEntries(Object.entries(m).filter(([, v]) => v !== undefined)));
  cur.costInr = costFor(cur);
  s.lastTurnBySession.set(cur.sessionId, cur.turnId);
  ensureBq();
  return cur;
}

/** Feed a bus event into the metrics model. */
export function ingest(e: TraceEvent) {
  const s = st();
  switch (e.t) {
    case "session":
      s.sessionMeta.set(e.sessionId, { agent: e.agent, source: sourceOf(e.sessionId) });
      break;
    case "latency":
      recordTurn({ turnId: e.turnId, sessionId: e.sessionId, ttfaMs: e.ttfaMs, at: e.at });
      break;
    case "guard":
      recordTurn({ turnId: e.turnId, sessionId: e.sessionId, guardMs: e.verdict.latencyMs, lang: e.verdict.lang, at: e.at });
      break;
    case "interrupted":
      recordTurn({ turnId: e.turnId, sessionId: e.sessionId, interrupted: true, at: e.at });
      break;
    case "tool_result": {
      const tid = s.lastTurnBySession.get(e.sessionId);
      if (tid) recordTurn({ turnId: tid, sessionId: e.sessionId, toolMs: e.ms, error: e.ok ? undefined : true });
      break;
    }
  }
}

export function pct(sorted: number[], p: number): number {
  if (!sorted.length) return NaN;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[i];
}
const sortNum = (a: number[]) => a.sort((x, y) => x - y);

function inWindow(windowMs: number, filter?: (t: TurnMetric) => boolean) {
  const cutoff = Date.now() - windowMs;
  return st().turns.filter((t) => t.at >= cutoff && t.agent === "sahayak" && t.source !== "redteam" && (!filter || filter(t)));
}

export interface MetricsSummary {
  windowMs: number;
  turns: number;
  calls: number;
  turnsPerMin: number;
  ttfa: { p50: number; p95: number; p99: number };
  guard: { p50: number; p95: number };
  pdp: { p50: number; p95: number };
  tool: { p50: number; p95: number };
  interruptionRate: number;
  errorRate: number;
  cost: { total: number; perCall: number; perTurn: number };
}

export function summary(windowMs = 15 * 60_000): MetricsSummary {
  const ts = inWindow(windowMs);
  const ttfa = sortNum(ts.flatMap((t) => (t.ttfaMs != null ? [t.ttfaMs] : [])));
  const guard = sortNum(ts.flatMap((t) => (t.guardMs != null ? [t.guardMs] : [])));
  const pdp = sortNum(ts.flatMap((t) => (t.pdpMs != null ? [t.pdpMs] : [])));
  const tool = sortNum(ts.flatMap((t) => (t.toolMs != null ? [t.toolMs] : [])));
  const calls = new Set(ts.map((t) => t.sessionId)).size;
  const total = ts.reduce((a, t) => a + (t.costInr ?? 0), 0);
  return {
    windowMs,
    turns: ts.length,
    calls,
    turnsPerMin: ts.length / (windowMs / 60_000),
    ttfa: { p50: pct(ttfa, 0.5), p95: pct(ttfa, 0.95), p99: pct(ttfa, 0.99) },
    guard: { p50: pct(guard, 0.5), p95: pct(guard, 0.95) },
    pdp: { p50: pct(pdp, 0.5), p95: pct(pdp, 0.95) },
    tool: { p50: pct(tool, 0.5), p95: pct(tool, 0.95) },
    interruptionRate: ts.length ? ts.filter((t) => t.interrupted).length / ts.length : 0,
    errorRate: ts.length ? ts.filter((t) => t.error).length / ts.length : 0,
    cost: { total, perCall: calls ? total / calls : 0, perTurn: ts.length ? total / ts.length : 0 },
  };
}

export interface SeriesPoint {
  t: number;
  p50: number;
  p95: number;
  turns: number;
  cost: number;
  guardP50: number;
  toolP50: number;
  pdpP50: number;
  interruptions: number;
  errors: number;
}

export function series(windowMs = 24 * 3600_000, bucketMs = 15 * 60_000): SeriesPoint[] {
  const now = Date.now();
  const start = Math.floor((now - windowMs) / bucketMs) * bucketMs;
  const n = Math.ceil((now - start) / bucketMs);
  const buckets: TurnMetric[][] = Array.from({ length: n }, () => []);
  for (const t of inWindow(now - start)) {
    const i = Math.floor((t.at - start) / bucketMs);
    if (i >= 0 && i < n) buckets[i].push(t);
  }
  return buckets.map((b, i) => {
    const ttfa = sortNum(b.flatMap((t) => (t.ttfaMs != null ? [t.ttfaMs] : [])));
    const g = sortNum(b.flatMap((t) => (t.guardMs != null ? [t.guardMs] : [])));
    const tl = sortNum(b.flatMap((t) => (t.toolMs != null ? [t.toolMs] : [])));
    const pd = sortNum(b.flatMap((t) => (t.pdpMs != null ? [t.pdpMs] : [])));
    return {
      t: start + i * bucketMs,
      p50: pct(ttfa, 0.5),
      p95: pct(ttfa, 0.95),
      turns: b.length,
      cost: b.reduce((a, t) => a + (t.costInr ?? 0), 0),
      guardP50: pct(g, 0.5),
      toolP50: pct(tl, 0.5),
      pdpP50: pct(pd, 0.5),
      interruptions: b.filter((t) => t.interrupted).length,
      errors: b.filter((t) => t.error).length,
    };
  });
}

export function histogram(windowMs = 24 * 3600_000, edges = [300, 400, 500, 600, 700, 800, 900, 1000, 1200, 1500, 2000]) {
  const ttfa = inWindow(windowMs).flatMap((t) => (t.ttfaMs != null ? [t.ttfaMs] : []));
  const counts = new Array(edges.length + 1).fill(0);
  for (const v of ttfa) {
    let i = edges.findIndex((e) => v < e);
    if (i < 0) i = edges.length;
    counts[i]++;
  }
  return { edges, counts, total: ttfa.length };
}

export function byLanguage(windowMs = 24 * 3600_000) {
  const out: Record<string, { turns: number; p50: number; p95: number; interruptions: number; cost: number }> = {};
  const groups = new Map<string, TurnMetric[]>();
  for (const t of inWindow(windowMs)) {
    const k = t.lang ?? "other";
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(t);
  }
  for (const [k, ts] of groups) {
    const v = sortNum(ts.flatMap((t) => (t.ttfaMs != null ? [t.ttfaMs] : [])));
    out[k] = {
      turns: ts.length,
      p50: pct(v, 0.5),
      p95: pct(v, 0.95),
      interruptions: ts.filter((t) => t.interrupted).length / Math.max(1, ts.length),
      cost: ts.reduce((a, t) => a + (t.costInr ?? 0), 0),
    };
  }
  return out;
}

export function recentTurns(limit = 50, agent?: AgentKind): TurnMetric[] {
  const t = st().turns;
  const out: TurnMetric[] = [];
  for (let i = t.length - 1; i >= 0 && out.length < limit; i--) if (!agent || t[i].agent === agent) out.push(t[i]);
  return out;
}

export function isSeeded() {
  return !!st().seeded;
}
export function markSeeded() {
  st().seeded = true;
}

// ---------------- BigQuery (optional) ----------------
export const bigQueryEnabled = () => process.env.BIGQUERY_ENABLED === "1";

export function queueAuditForBq(ev: AuditEvent) {
  if (!bigQueryEnabled()) return;
  st().bqAuditQueue.push(ev);
  ensureBq();
}

function ensureBq() {
  const s = st();
  if (!bigQueryEnabled() || s.bqTimer) return;
  s.bqTimer = setInterval(() => void flushBq(), 5000);
  s.bqTimer.unref?.();
}

async function flushBq() {
  const s = st();
  const cutoff = Date.now() - 3000; // let a turn's guard/tool timings land first
  const rows = s.bqQueue.filter((t) => t.at < cutoff);
  s.bqQueue = s.bqQueue.filter((t) => t.at >= cutoff);
  const audits = s.bqAuditQueue.splice(0);
  if (!rows.length && !audits.length) return;
  try {
    const { BigQuery } = await import("@google-cloud/bigquery");
    const bq = new BigQuery({ projectId: process.env.GOOGLE_CLOUD_PROJECT });
    const ds = bq.dataset(process.env.BIGQUERY_DATASET ?? "redproof");
    if (rows.length)
      await ds.table("turn_metrics").insert(
        rows.map((t) => ({
          turn_id: t.turnId,
          session_id: t.sessionId,
          ts: new Date(t.at).toISOString(),
          agent: t.agent,
          source: t.source,
          lang: t.lang ?? null,
          ttfa_ms: t.ttfaMs ?? null,
          guard_ms: t.guardMs ?? null,
          pdp_ms: t.pdpMs ?? null,
          tool_ms: t.toolMs ?? null,
          interrupted: !!t.interrupted,
          error: !!t.error,
          cost_inr: t.costInr ?? null,
        })),
        { skipInvalidRows: true, ignoreUnknownValues: true },
      );
    if (audits.length)
      await ds.table("audit_events").insert(
        audits.map((a) => ({ seq: a.seq, ts: new Date(a.ts).toISOString(), session_id: a.sessionId, actor: a.actor, type: a.type, payload: JSON.stringify(a.payload), prev_hash: a.prevHash, hash: a.hash })),
        { skipInvalidRows: true, ignoreUnknownValues: true },
      );
  } catch (err) {
    if (!s.bqWarned) {
      s.bqWarned = true;
      console.warn("[metrics] BigQuery insert failed (continuing without it):", (err as Error).message);
    }
  }
}
