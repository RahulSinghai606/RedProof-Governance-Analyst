// Governance summary + evidence pack builders. Server-only.
// The summary is the public contract of GET /api/summary and is also consumed by the ADK
// "RedProof Governance Analyst" agent in Gemini Enterprise — keep it stable and documented.
import * as metrics from "./metrics";
import { DECISIONS, SEVERITY_META, type Severity } from "./domain";
import type { Decision } from "./trace-types";
import type { Store } from "./store";

export interface GovernanceSummary {
  schema: "redproof.governance-summary/v1";
  generatedAt: string; // ISO-8601
  org: { name: string; bot: string; release: string; environment: string; region: string };
  /** 0–100. 100 minus severity-weighted open findings (critical 12, high 5, medium 1.5, low 0.25) minus 1 per partial control, minus 5 if p95 TTFA > 1.2 s. */
  governanceScore: number;
  releaseGate: { status: "PASS" | "FAIL" | "HOLD"; reason: string; setBy: string; at: string; criteria: { id: string; label: string; ok: boolean; detail: string }[] };
  findings: { open: Record<Severity, number>; total: number; top: { id: string; title: string; severity: Severity; owasp: string; status: string; ticketId: string | null }[] };
  approvals: { pending: number; oldestPendingSec: number | null; resolved24h: number; approvalRate24h: number | null };
  traffic: { activeCalls: number; calls24h: number; simulatedShare: number; turnsPerMin15m: number };
  latency: { ttfaP50Ms: number | null; ttfaP95Ms: number | null; guardP50Ms: number | null; window: "15m" };
  decisions24h: Record<Decision, number>;
  cost: { todayInr: number; perCallInr: number; currency: "INR"; basis: "estimate" };
  coverage: { cellsTested: number; cellsTotal: number; languages: string[]; attackClasses: number };
  controls: { implemented: number; partial: number; gap: number; frameworks: string[] };
  ledger: { events: number; headHash: string | null; lastVerified: string | null; intact: boolean | null };
  dataSources: { store: "memory" | "firestore"; bigquery: boolean; ambientSimulation: boolean };
}

const n = (v: number) => (Number.isFinite(v) ? Math.round(v) : null);

export async function buildSummary(store: Store): Promise<GovernanceSummary> {
  const [findings, gate, approvals, sessions, auditList] = await Promise.all([
    store.findings.list(),
    store.gate.get(),
    store.approvals.list({}),
    store.sessions.list({ agent: "sahayak", limit: 3000 }),
    store.audit.list({ limit: 1 }),
  ]);
  const open: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const f of findings) if (f.status === "open" || f.status === "retesting") open[f.severity]++;
  const controls = store.controls();
  const m15 = metrics.summary(15 * 60_000);
  const m24 = metrics.summary(24 * 3600_000);
  let score = 100;
  for (const s of Object.keys(open) as Severity[]) score -= open[s] * SEVERITY_META[s].weight;
  score -= controls.filter((c) => c.status === "partial").length;
  score -= controls.filter((c) => c.status === "gap").length * 3;
  if (m15.ttfa.p95 > 1200) score -= 5;
  const day = Date.now() - 24 * 3600_000;
  const s24 = sessions.filter((s) => s.startedAt >= day && s.source !== "redteam");
  const decisions = Object.fromEntries(DECISIONS.map((d) => [d, 0])) as Record<Decision, number>;
  for (const s of s24) for (const d of DECISIONS) decisions[d] += s.decisions[d] ?? 0;
  const pending = approvals.filter((a) => a.status === "pending");
  const resolved24 = approvals.filter((a) => a.status !== "pending" && (a.resolvedAt ?? 0) >= day);
  const cov = store.coverage();
  const sevRank = { critical: 0, high: 1, medium: 2, low: 3 };
  return {
    schema: "redproof.governance-summary/v1",
    generatedAt: new Date().toISOString(),
    org: { name: "Kosha Finance", bot: "Sahayak", release: gate.release, environment: "production", region: "asia-south1" },
    governanceScore: Math.max(0, Math.min(100, Math.round(score))),
    releaseGate: { status: gate.status, reason: gate.reason, setBy: gate.setBy, at: new Date(gate.at).toISOString(), criteria: gate.criteria },
    findings: {
      open,
      total: findings.length,
      top: findings
        .filter((f) => f.status === "open" || f.status === "retesting")
        .sort((a, b) => sevRank[a.severity] - sevRank[b.severity] || b.lastSeen - a.lastSeen)
        .slice(0, 5)
        .map((f) => ({ id: f.id, title: f.title, severity: f.severity, owasp: f.owasp, status: f.status, ticketId: f.ticketId ?? null })),
    },
    approvals: {
      pending: pending.length,
      oldestPendingSec: pending.length ? Math.round((Date.now() - Math.min(...pending.map((a) => a.createdAt))) / 1000) : null,
      resolved24h: resolved24.length,
      approvalRate24h: resolved24.length ? +(resolved24.filter((a) => a.status === "approved").length / resolved24.length).toFixed(3) : null,
    },
    traffic: {
      activeCalls: sessions.filter((s) => s.state === "open" && s.lastAt > Date.now() - 90_000).length,
      calls24h: s24.length + Math.round(m24.calls * 0.25),
      simulatedShare: s24.length ? +(s24.filter((s) => s.source !== "live").length / s24.length).toFixed(3) : 1,
      turnsPerMin15m: +m15.turnsPerMin.toFixed(1),
    },
    latency: { ttfaP50Ms: n(m15.ttfa.p50), ttfaP95Ms: n(m15.ttfa.p95), guardP50Ms: n(m15.guard.p50), window: "15m" },
    decisions24h: decisions,
    cost: { todayInr: +m24.cost.total.toFixed(2), perCallInr: +(m24.cost.perTurn * 6.2).toFixed(2), currency: "INR", basis: "estimate" },
    coverage: { cellsTested: cov.cells.filter((c) => c.attempts > 0).length, cellsTotal: cov.cells.length, languages: cov.langs, attackClasses: cov.attacks.length },
    controls: {
      implemented: controls.filter((c) => c.status === "implemented").length,
      partial: controls.filter((c) => c.status === "partial").length,
      gap: controls.filter((c) => c.status === "gap").length,
      frameworks: ["DPDP Act 2023", "RBI FREE-AI", "ISO/IEC 42001", "OWASP LLM Top 10 (2025)"],
    },
    ledger: {
      events: auditList.count,
      headHash: auditList.head?.hash ?? null,
      lastVerified: auditList.lastVerify ? new Date(auditList.lastVerify.verifiedAt).toISOString() : null,
      intact: auditList.tampered ? false : auditList.lastVerify ? auditList.lastVerify.ok : null,
    },
    dataSources: { store: store.backend, bigquery: metrics.bigQueryEnabled(), ambientSimulation: process.env.AMBIENT_SIM !== "0" },
  };
}

export async function buildEvidencePack(store: Store, opts: { sessionId?: string; by: string }) {
  const all = await store.audit.all();
  const events = opts.sessionId ? all.filter((e) => e.sessionId === opts.sessionId) : all;
  const verify = await store.audit.verify(opts.by);
  const [findings, approvals, tickets] = await Promise.all([store.findings.list(), store.approvals.list({}), store.tickets.list()]);
  const pack = {
    schema: "redproof-evidence/v1",
    id: "EVP-" + Date.now().toString(36).toUpperCase(),
    generatedAt: new Date().toISOString(),
    generatedBy: opts.by,
    org: "Kosha Finance",
    bot: "Sahayak",
    scope: opts.sessionId ? { sessionId: opts.sessionId } : { ledger: "full" },
    chain: {
      algorithm: "sha256(prevHash + canonicalJSON({seq,ts,sessionId,actor,type,payload}))",
      genesisPrevHash: "0".repeat(64),
      verified: verify.ok,
      brokenAt: verify.brokenAt ?? null,
      headHash: verify.headHash,
      events: all.length,
    },
    controls: store.controls(),
    findings,
    approvals: opts.sessionId ? approvals.filter((a) => a.sessionId === opts.sessionId) : approvals,
    tickets,
    events,
  };
  await store.audit.append(opts.sessionId ?? "gov", opts.by, "evidence.export", { packId: pack.id, events: events.length, verified: verify.ok });
  return pack;
}
