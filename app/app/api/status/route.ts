// GET /api/status — lightweight shell heartbeat: Live model status, p50/p95 TTFA (15m), pending approvals, active calls.
import { json } from "@/lib/api";
import * as metrics from "@/lib/metrics";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const s = getStore();
  await s.ready;
  const m = metrics.summary(15 * 60_000);
  const pending = (await s.approvals.list({ status: "pending" })).length;
  const sessions = await s.sessions.list({ limit: 400 });
  const active = sessions.filter((x) => x.state === "open" && x.lastAt > Date.now() - 90_000 && !x.sessionId.startsWith("rt-"));
  const hasCreds = !!process.env.GOOGLE_CLOUD_PROJECT && process.env.DEMO_MODE !== "1";
  return json({
    now: Date.now(),
    live: { model: process.env.LIVE_MODEL ?? "gemini-3.8-live", region: process.env.GOOGLE_CLOUD_LOCATION ?? "asia-south1", mode: hasCreds ? "connected" : "demo" },
    ttfa: { p50: Number.isFinite(m.ttfa.p50) ? Math.round(m.ttfa.p50) : null, p95: Number.isFinite(m.ttfa.p95) ? Math.round(m.ttfa.p95) : null },
    pendingApprovals: pending,
    activeCalls: active.length,
    activeLive: active.filter((x) => x.source === "live").length,
    backend: s.backend,
  });
}
