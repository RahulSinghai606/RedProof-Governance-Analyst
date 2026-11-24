/**
 * GET /api/summary — Governance summary for Kosha Finance · Sahayak.
 *
 * Schema `redproof.governance-summary/v1` (see GovernanceSummary in lib/governance.ts):
 *   governanceScore      0–100 (severity-weighted open findings, partial controls, latency SLO)
 *   releaseGate          { status PASS|FAIL|HOLD, reason, setBy, at, criteria[] }
 *   findings             { open: {critical,high,medium,low}, total, top[≤5] }
 *   approvals            { pending, oldestPendingSec, resolved24h, approvalRate24h }
 *   traffic              { activeCalls, calls24h, simulatedShare, turnsPerMin15m }
 *   latency              { ttfaP50Ms, ttfaP95Ms, guardP50Ms, window:"15m" }
 *   decisions24h         { ALLOW, REDACT, STEP_UP, ESCALATE, BLOCK }
 *   cost                 { todayInr, perCallInr, currency:"INR", basis:"estimate" }
 *   coverage / controls / ledger / dataSources
 *
 * Consumed by the console Overview and by the ADK "RedProof Governance Analyst" agent in Gemini Enterprise.
 */
import { json } from "@/lib/api";
import { buildSummary } from "@/lib/governance";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return json(await buildSummary(getStore()), { headers: { "Access-Control-Allow-Origin": "*" } });
}
