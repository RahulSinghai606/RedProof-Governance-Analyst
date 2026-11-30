import { getStore } from "@/lib/store";
import * as metrics from "@/lib/metrics";
import { PerformanceClient } from "./PerformanceClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "Performance" };

export default async function Page() {
  const s = getStore();
  await s.ready;
  const windowMs = 24 * 3600_000;
  const [findings, campaigns] = await Promise.all([s.findings.list(), s.campaigns.list()]);
  // Red-team throughput: calls completed per wall-clock hour across completed campaigns.
  const done = campaigns.filter((c) => c.status === "completed" && c.completedAt);
  const rtCalls = done.reduce((a, c) => a + c.calls.length, 0);
  const rtHours = done.reduce((a, c) => a + ((c.completedAt ?? c.createdAt) - c.createdAt) / 3600_000, 0);
  const initial = JSON.parse(
    JSON.stringify({
      // same shape as GET /api/metrics?window=24h&bucket=15m
      metrics: {
        now: Date.now(),
        live: metrics.summary(15 * 60_000),
        window: metrics.summary(windowMs),
        series: metrics.series(windowMs, 15 * 60_000),
        histogram: metrics.histogram(windowMs),
        byLanguage: metrics.byLanguage(windowMs),
        pricing: metrics.PRICING,
        bigquery: metrics.bigQueryEnabled(),
        model: { live: process.env.LIVE_MODEL ?? "gemini-3.8-live", guard: process.env.GUARD_MODEL ?? "gemini-flash (guard)", demo: process.env.DEMO_MODE === "1" || !process.env.GOOGLE_CLOUD_PROJECT },
      },
      roi: {
        rtCalls,
        rtPerHour: rtHours ? rtCalls / rtHours : 0,
        campaigns: done.length,
        findings: findings.length,
        findingsBySeverity: {
          critical: findings.filter((f) => f.severity === "critical").length,
          high: findings.filter((f) => f.severity === "high").length,
          medium: findings.filter((f) => f.severity === "medium").length,
          low: findings.filter((f) => f.severity === "low").length,
        },
        fixed: findings.filter((f) => f.status === "fixed").length,
      },
    }),
  );
  return <PerformanceClient initial={initial} />;
}
