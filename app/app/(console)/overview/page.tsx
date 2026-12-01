import { getStore } from "@/lib/store";
import { buildSummary } from "@/lib/governance";
import * as metrics from "@/lib/metrics";
import { OverviewByRole } from "./_overview/OverviewByRole";

export const dynamic = "force-dynamic";

export default async function Page() {
  const s = getStore();
  await s.ready;
  const [summary, pending, sessions, findings] = await Promise.all([
    buildSummary(s),
    s.approvals.list({ status: "pending" }),
    s.sessions.list({ agent: "sahayak", limit: 40 }),
    s.findings.list(),
  ]);
  const initial = {
    summary,
    series: metrics.series(24 * 3600_000, 15 * 60_000),
    recentTurns: metrics.series(30 * 60_000, 60_000).map((p) => p.turns),
    pending,
    sessions: sessions.filter((x) => !x.sessionId.startsWith("rt-")).slice(0, 14),
    controls: s.controls(),
    findings: findings.filter((f) => f.status === "open" || f.status === "retesting").slice(0, 6),
  };
  return <OverviewByRole initial={JSON.parse(JSON.stringify(initial))} />;
}
