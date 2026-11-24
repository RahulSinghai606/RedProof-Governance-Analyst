// GET /api/metrics?window=15m|1h|24h&bucket=5m|15m — TTFA percentiles, component timings, cost (₹ estimate), series.
import { json } from "@/lib/api";
import * as metrics from "@/lib/metrics";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const dur = (s: string | null, d: number) => {
  const m = s?.match(/^(\d+)(m|h)$/);
  return m ? Number(m[1]) * (m[2] === "h" ? 3600_000 : 60_000) : d;
};

export async function GET(req: Request) {
  await getStore().ready;
  const p = new URL(req.url).searchParams;
  const windowMs = dur(p.get("window"), 24 * 3600_000);
  const bucketMs = dur(p.get("bucket"), windowMs <= 3600_000 ? 60_000 : 15 * 60_000);
  return json({
    now: Date.now(),
    live: metrics.summary(15 * 60_000),
    window: metrics.summary(windowMs),
    series: metrics.series(windowMs, bucketMs),
    histogram: metrics.histogram(windowMs),
    byLanguage: metrics.byLanguage(windowMs),
    pricing: metrics.PRICING,
    bigquery: metrics.bigQueryEnabled(),
    model: { live: process.env.LIVE_MODEL ?? "gemini-3.8-live", guard: process.env.GUARD_MODEL ?? "gemini-flash (guard)", demo: process.env.DEMO_MODE === "1" || !process.env.GOOGLE_CLOUD_PROJECT },
  });
}
