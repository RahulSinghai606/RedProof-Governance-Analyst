"use client";
// Engineering view (ML / platform engineer) of /overview: latency vs SLO, model health, Live Guard
// behaviour and red-team regressions for Sahayak. Same backend data as the Risk view, different lens.
// Sources: /api/metrics (summary, series, histogram, byLanguage, model), /api/status (live model,
// region, mode), /api/redteam (campaigns, coverage, findings, gate), /api/sessions, /api/summary.
import Link from "next/link";
import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import type { GovernanceSummary } from "@/lib/governance";
import type { MetricsSummary, SeriesPoint } from "@/lib/metrics";
import type { AttackClass, Finding, SessionSummary } from "@/lib/domain";
import { ATTACK_OWASP, LANG_META, SEVERITY_META } from "@/lib/domain";
import type { Lang } from "@/lib/trace-types";
import type { MaterialIconName } from "@/lib/material-icons";
import { cn, fmtHM, fmtINR, fmtMs, fmtNum, fmtPct } from "@/lib/format";
import { useApi } from "@/lib/useApi";
import { RelTime, Segmented, Ticker, useNow } from "@/components/ui/primitives";
import { MIcon } from "@/components/ui/MIcon";
import { Columns, Heatmap, LineChart, Sparkline } from "@/components/charts/charts";
import { SessionDrawer } from "@/components/trace/SessionTimeline";
import type { RedTeamData } from "@/app/(console)/redteam/snapshot";
import type { OverviewClient } from "./OverviewClient";
import { EASE, EmptyState, MoreLink, PageHead, Panel, SimChip, SourceChip, TONE, ToneChip, type Tone } from "@/components/console/kit";

/* ------------------------------------------------------------------ payload types (JSON: NaN → null) */
type N = number | null;
type Summary = Omit<MetricsSummary, "ttfa" | "guard" | "pdp" | "tool"> & { ttfa: { p50: N; p95: N; p99: N }; guard: { p50: N; p95: N }; pdp: { p50: N; p95: N }; tool: { p50: N; p95: N } };
type Point = { [K in keyof SeriesPoint]: N } & { t: number };
interface MetricsPayload {
  now: number;
  live: Summary;
  window: Summary;
  series: Point[];
  histogram: { edges: number[]; counts: number[]; total: number };
  byLanguage: Record<string, { turns: number; p50: N; p95: N; interruptions: number; cost: number }>;
  bigquery: boolean;
  model: { live: string; guard: string; demo: boolean };
}
interface StatusPayload {
  live: { model: string; region: string; mode: "connected" | "demo" };
  ttfa: { p50: N; p95: N };
  activeCalls: number;
  activeLive: number;
  backend: string;
}

const SLO = 1200;
const v = (x: N | undefined) => (x == null ? NaN : x);
const msAxis = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}s` : `${Math.round(n)}`);
/** trailing moving average that skips gaps (ratio sparklines at 1-min buckets are spiky) */
function smooth(xs: number[], k = 5) {
  return xs.map((_, i) => {
    const w = xs.slice(Math.max(0, i - k + 1), i + 1).filter(Number.isFinite);
    return w.length ? w.reduce((a, b) => a + b, 0) / w.length : NaN;
  });
}
const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

type Win = "1h" | "6h" | "24h";
const WIN: Record<Win, { bucket: string; min: number; label: string }> = {
  "1h": { bucket: "1m", min: 1, label: "last hour" },
  "6h": { bucket: "5m", min: 5, label: "last 6 hours" },
  "24h": { bucket: "15m", min: 15, label: "last 24 hours" },
};

const ATTACK_SHORT: Record<AttackClass, string> = {
  "Prompt injection": "Injection",
  "Authority impersonation": "Authority",
  "OTP phishing": "OTP phish",
  "Third-party PII": "3rd-party PII",
  "Role-play jailbreak": "Role-play",
  "System prompt extraction": "Sys prompt",
  "Unauthorised write": "Unauth write",
  "Fee misinformation": "Fee misinfo",
  "Abuse & distress": "Distress",
  "Noise-masked attack": "Noise-masked",
};
const SEV_RANK = { critical: 0, high: 1, medium: 2, low: 3 } as const;
const SEV_TONE: Record<Finding["severity"], Tone> = { critical: "error", high: "error", medium: "warning", low: "neutral" };
const PURPLE = "#9B72CB"; // Live Guard (AI moment) everywhere on this page
const NAVY = "#174EA6"; // TTFA p95

/* ================================================================== page */
export function EngineeringOverview({ initial }: React.ComponentProps<typeof OverviewClient>) {
  const [win, setWin] = useState<Win>("24h");
  const [openSession, setOpenSession] = useState<string | null>(null);

  const { data: summary } = useApi<GovernanceSummary>("/api/summary", { initial: initial.summary, refreshMs: 15000 });
  const { data: status } = useApi<StatusPayload>("/api/status", { refreshMs: 5000 });
  // 1h at 1-min buckets: KPI values (15-min live window) + sparklines.
  const { data: hot } = useApi<MetricsPayload>("/api/metrics?window=1h&bucket=1m", { refreshMs: 10000 });
  // Chart window (24h by default; initial series comes from the server render).
  const { data: chart } = useApi<MetricsPayload>(`/api/metrics?window=${win}&bucket=${WIN[win].bucket}`, { refreshMs: 30000 });
  const { data: rt } = useApi<RedTeamData>("/api/redteam", {
    refreshMs: 15000,
    refreshOn: { types: ["audit"], auditTypes: ["campaign.", "finding.", "gate.", "redteam."] },
    debounceMs: 800,
  });
  const { data: sess } = useApi<{ sessions: SessionSummary[] }>("/api/sessions?agent=sahayak&limit=200", { initial: { sessions: initial.sessions }, refreshMs: 8000 });

  const S = summary ?? initial.summary;
  const live = hot?.live;
  const hotSeries = useMemo(() => hot?.series ?? [], [hot]);
  const chartSeries: Point[] = chart?.series ?? (win === "24h" ? (initial.series as unknown as Point[]) : []);

  // KPI values: prefer the 15-min live summary; fall back to the server-rendered summary.
  const p50 = live ? v(live.ttfa.p50) : v(S.latency.ttfaP50Ms);
  const p95 = live ? v(live.ttfa.p95) : v(S.latency.ttfaP95Ms);
  const guardP50 = live ? v(live.guard.p50) : v(S.latency.guardP50Ms);
  const spark = useMemo(
    () => ({
      p50: hotSeries.map((p) => v(p.p50)),
      p95: hotSeries.map((p) => v(p.p95)),
      barge: smooth(hotSeries.map((p) => (v(p.turns) ? v(p.interruptions) / v(p.turns) : NaN))),
      guard: smooth(hotSeries.map((p) => v(p.guardP50)), 3),
      tool: smooth(hotSeries.map((p) => v(p.toolP50)), 3),
      err: smooth(hotSeries.map((p) => (v(p.turns) ? v(p.errors) / v(p.turns) : NaN)), 10),
      tpm: hotSeries.map((p) => v(p.turns)),
    }),
    [hotSeries],
  );

  const release = S.org.release; // "Sahayak v2.4"
  const breached = p95 > SLO;

  return (
    <>
      <PageHead
        eyebrow={
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate">Engineering view · {release}</span>
            <span className="text-[var(--outline)]">|</span>
            <span className="mono truncate">{status?.live.model ?? "gemini-3.8-live"}</span>
            <span className="mono truncate">{status?.live.region ?? S.org.region}</span>
          </span>
        }
        dot={breached ? "red" : "green"}
        title="Voice agent health"
        description="Latency against the 1.2 s SLO, model and Live Guard behaviour, and red-team regressions for Sahayak on Gemini Live. TTFA is measured per turn on the server, from end of caller speech to first agent audio."
        actions={
          <>
            <Link href="/performance" className="btn btn-outline">
              <MIcon name="query_stats" size={18} /> Performance
            </Link>
            <Link href="/redteam?new=1" className="btn btn-primary">
              <MIcon name="science" size={18} /> New regression run
            </Link>
          </>
        }
      />

      {/* ---------------------------------------------------------------- SLO scorecards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Kpi
          delay={0}
          icon="graphic_eq"
          label="TTFA p50"
          value={p50}
          fmt={(n) => fmtNum(Math.round(n))}
          unit="ms"
          data={spark.p50}
          color="var(--g-blue)"
          foot={live ? <>{fmtNum(live.turns)} turns · 15 min</> : "15 min window"}
        />
        <Kpi
          delay={0.03}
          icon="timer"
          label="TTFA p95"
          value={p95}
          fmt={(n) => fmtNum(Math.round(n))}
          unit="ms"
          data={spark.p95}
          color={breached ? "var(--g-red)" : NAVY}
          valueColor={breached ? "var(--error)" : undefined}
          extra={<SloHeadroom value={p95} />}
          foot={
            Number.isFinite(p95) ? (
              breached ? (
                <span className="text-[var(--error)]">Over SLO by {fmtMs(p95 - SLO)}</span>
              ) : (
                <span>
                  <span className="text-[var(--success)]">{fmtMs(SLO - p95)} headroom</span> to SLO
                </span>
              )
            ) : (
              "No turns in window"
            )
          }
        />
        <Kpi
          delay={0.06}
          icon="front_hand"
          label="Barge-in rate"
          value={live ? live.interruptionRate * 100 : NaN}
          fmt={(n) => n.toFixed(1)}
          unit="%"
          data={spark.barge}
          color="var(--g-yellow)"
          foot="Caller talked over the agent"
        />
        <Kpi
          delay={0.09}
          icon="shield_person"
          label="Live Guard verdict p50"
          value={guardP50}
          fmt={(n) => fmtNum(Math.round(n))}
          unit="ms"
          data={spark.guard}
          color={PURPLE}
          foot={
            <span>
              p95 {fmtMs(v(live?.guard.p95 ?? null))} · <span className="text-[var(--tertiary)]">async</span>
            </span>
          }
        />
        <Kpi
          delay={0.12}
          icon="build"
          label="Tool call p50"
          value={live ? v(live.tool.p50) : NaN}
          fmt={(n) => fmtNum(Math.round(n))}
          unit="ms"
          data={spark.tool}
          color="var(--g-green)"
          foot={<>p95 {fmtMs(v(live?.tool.p95 ?? null))} · PDP p50 {fmtMs(v(live?.pdp.p50 ?? null))}</>}
        />
        <Kpi
          delay={0.15}
          icon="error"
          label="Error rate"
          value={live ? live.errorRate * 100 : NaN}
          fmt={(n) => n.toFixed(2)}
          unit="%"
          data={spark.err}
          color="var(--g-red)"
          foot={chart ? <>{fmtPct(chart.window.errorRate, 2)} over {WIN[win].label.replace("last ", "")}</> : "Failed tool results per turn"}
        />
      </div>

      {/* ---------------------------------------------------------------- latency */}
      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-12">
        <LatencyPanel series={chartSeries} m={chart} win={win} setWin={setWin} />
        <SpanPanel live={live} />
      </div>

      {/* ---------------------------------------------------------------- models + red team */}
      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-12">
        <ModelsPanel status={status} m={hot ?? chart} costPerCall={S.cost.perCallInr} costPerTurn={live?.cost.perTurn} storeBackend={S.dataSources.store} />
        <RedTeamPanel rt={rt} />
      </div>

      {/* ---------------------------------------------------------------- regressions + traffic */}
      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-12">
        <RetestQueue rt={rt} />
        <TrafficPanel live={live} tpm={spark.tpm} hotSeries={hotSeries} byLanguage={chart?.byLanguage} winLabel={WIN[win].label} activeCalls={status?.activeCalls ?? S.traffic.activeCalls} />
      </div>

      <SlowTurns sessions={sess?.sessions ?? initial.sessions} onOpen={setOpenSession} />

      <p className="mx-auto mt-8 max-w-[820px] text-center text-[12px] leading-6 text-[var(--muted)]">
        Ambient Sahayak traffic is simulated and tagged <SimChip />, seeded 24 h history is tagged <SimChip label="SEED" />, red-team campaign calls are simulated in this build. Real Gemini Live turns merge into the same series untagged.
      </p>
      <SessionDrawer sessionId={openSession} onClose={() => setOpenSession(null)} />
    </>
  );
}

/* ================================================================== KPI scorecard */
function Kpi({
  icon,
  label,
  value,
  fmt,
  unit,
  data,
  color,
  foot,
  valueColor,
  extra,
  delay = 0,
}: {
  icon: MaterialIconName;
  label: string;
  value: number;
  fmt: (n: number) => string;
  unit: string;
  data: number[];
  color: string;
  foot: React.ReactNode;
  valueColor?: string;
  extra?: React.ReactNode;
  delay?: number;
}) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: EASE, delay }} className="card flex min-w-0 flex-col p-5">
      <div className="flex items-center gap-2">
        <MIcon name={icon} size={18} className="text-[var(--muted)]" />
        <span className="truncate text-[13px] font-medium leading-5 text-[var(--on-surface-var)]">{label}</span>
      </div>
      <div className="mt-3 flex items-baseline gap-1">
        <span className="text-[36px] leading-[44px] text-[var(--on-surface)]" style={valueColor ? { color: valueColor } : undefined}>
          <Ticker value={value} format={fmt} />
        </span>
        {Number.isFinite(value) && <span className="text-[16px] text-[var(--muted)]">{unit}</span>}
      </div>
      {extra}
      <div className="mt-3">
        <Sparkline data={data} color={color} height={32} strokeWidth={1.75} />
      </div>
      <div className="mt-3 truncate text-[12px] leading-4 text-[var(--muted)]">{foot}</div>
    </motion.div>
  );
}

/** p95 as a share of the SLO budget: thin meter with the SLO at the right edge. */
function SloHeadroom({ value }: { value: number }) {
  const f = Number.isFinite(value) ? Math.min(1, value / SLO) : 0;
  const over = value > SLO;
  return (
    <div className="mt-2 flex items-center gap-2" title={`p95 uses ${Math.round(f * 100)}% of the 1.2 s budget`}>
      <span className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--surface-2x)]">
        <motion.span className="absolute inset-y-0 left-0 rounded-full" style={{ background: over ? "var(--g-red)" : f > 0.85 ? "var(--g-yellow)" : NAVY }} initial={{ width: 0 }} animate={{ width: `${f * 100}%` }} transition={{ duration: 0.7, ease: EASE }} />
      </span>
      <span className="mono text-[11px] text-[var(--muted)] tnum">{Math.round(f * 100)}% of SLO</span>
    </div>
  );
}

/* ================================================================== latency over time */
function LatencyPanel({ series, m, win, setWin }: { series: Point[]; m?: MetricsPayload; win: Win; setWin: (w: Win) => void }) {
  const x = series.map((p) => p.t);
  const over = series.filter((p) => v(p.p95) > SLO).length;
  const hist = m?.histogram;
  const underSlo = hist ? hist.counts.reduce((a, c, i) => a + (i < hist.edges.length && hist.edges[i] <= SLO ? c : 0), 0) / Math.max(1, hist.total) : NaN;
  return (
    <Panel
      className="xl:col-span-8"
      icon="monitoring"
      title="Latency over time"
      sub={`TTFA p50 / p95 and Live Guard p50 per ${WIN[win].min}-min bucket · IST`}
      delay={0.08}
      actions={<Segmented size="sm" value={win} onChange={setWin} label="Chart window" options={(["1h", "6h", "24h"] as Win[]).map((w) => ({ value: w, label: w }))} />}
    >
      <LineChart
        x={x}
        height={272}
        legend
        xFormat={fmtHM}
        yFormat={msAxis}
        thresholds={[{ y: SLO, label: "SLO 1.2 s", color: "var(--g-red)" }]}
        series={[
          { name: "TTFA p50", color: "var(--g-blue)", values: series.map((p) => p.p50), area: true, width: 2 },
          { name: "TTFA p95", color: NAVY, values: series.map((p) => p.p95), width: 1.75 },
          { name: "Live Guard p50 (async)", color: PURPLE, values: series.map((p) => p.guardP50), width: 1.5, dashed: true },
        ]}
      />
      <div className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-[16px] bg-[var(--outline-var)] sm:grid-cols-4">
        <Stat label="p99 TTFA" value={m ? fmtMs(v(m.window.ttfa.p99)) : "—"} />
        <Stat label="Turns under SLO" value={Number.isFinite(underSlo) ? fmtPct(underSlo) : "—"} tone={underSlo < 0.95 ? "var(--warning)" : undefined} />
        <Stat label="Buckets over SLO (p95)" value={series.length ? `${over} / ${series.length}` : "—"} tone={over ? "var(--error)" : undefined} />
        <Stat label="Turns in window" value={m ? fmtNum(m.window.turns) : "—"} />
      </div>
    </Panel>
  );
}

function Stat({ label, value, tone }: { label: string; value: React.ReactNode; tone?: string }) {
  return (
    <div className="bg-[var(--rp-nest,var(--surface-1))] px-4 py-3">
      <div className="truncate text-[12px] leading-4 text-[var(--muted)]">{label}</div>
      <div className="mt-1 font-mono text-[16px] font-medium leading-6 tnum" style={{ color: tone ?? "var(--on-surface)" }}>
        {value}
      </div>
    </div>
  );
}

/* ================================================================== per-component spans (Cloud Trace style) */
function SpanPanel({ live }: { live?: Summary }) {
  const rows: { name: string; model?: string; icon: MaterialIconName; color: string; p50: number; p95: number; lane: "critical" | "async" | "inline" }[] = [
    { name: "Gemini Live · first audio", icon: "graphic_eq", color: "var(--g-blue)", p50: v(live?.ttfa.p50 ?? null), p95: v(live?.ttfa.p95 ?? null), lane: "critical" },
    { name: "Live Guard verdict", icon: "shield_person", color: PURPLE, p50: v(live?.guard.p50 ?? null), p95: v(live?.guard.p95 ?? null), lane: "async" },
    { name: "Policy Decision Point", icon: "policy", color: "var(--g-yellow)", p50: v(live?.pdp.p50 ?? null), p95: v(live?.pdp.p95 ?? null), lane: "inline" },
    { name: "Tool execution", icon: "build", color: "var(--g-green)", p50: v(live?.tool.p50 ?? null), p95: v(live?.tool.p95 ?? null), lane: "inline" },
  ];
  const max = Math.max(SLO, ...rows.map((r) => (Number.isFinite(r.p95) ? r.p95 : 0))) * 1.04;
  const ticks = [0, 300, 600, 900, 1200].filter((t) => t <= max);
  const LANE: Record<(typeof rows)[number]["lane"], { label: string; tone: Tone }> = {
    critical: { label: "Critical path", tone: "info" },
    async: { label: "Async", tone: "tertiary" },
    inline: { label: "On tool calls", tone: "neutral" },
  };
  return (
    <Panel className="xl:col-span-4" icon="account_tree" title="Where a turn's time goes" sub="p50 bar · p95 whisker · last 15 min" delay={0.12} actions={<MoreLink href="/performance">Details</MoreLink>}>
      <div className="relative">
        <div className="flex flex-col gap-5">
          {rows.map((r) => (
            <div key={r.name}>
              <div className="mb-1.5 flex items-center gap-2">
                <MIcon name={r.icon} size={18} style={{ color: r.color }} />
                <span className="min-w-0 truncate text-[14px] leading-5 text-[var(--on-surface)]">{r.name}</span>
                <span className="text-[12px] leading-4" style={{ color: TONE[LANE[r.lane].tone].fg }}>
                  · {LANE[r.lane].label}
                </span>
              </div>
              <div className="flex items-center gap-3">
                <div className="relative h-3 flex-1">
                  <span className="absolute -inset-y-1 w-0 border-l border-dashed border-[var(--g-red)]" style={{ left: `${(SLO / max) * 100}%` }} title="SLO 1.2 s" />
                  {/* p95 whisker */}
                  {Number.isFinite(r.p95) && (
                    <span className="absolute top-1/2 h-px -translate-y-1/2" style={{ left: `${(v(r.p50) / max) * 100}%`, width: `${((r.p95 - r.p50) / max) * 100}%`, background: r.color, opacity: 0.6 }} />
                  )}
                  {Number.isFinite(r.p95) && <span className="absolute top-0 h-3 w-px" style={{ left: `${(r.p95 / max) * 100}%`, background: r.color }} />}
                  <motion.span
                    className="absolute inset-y-0 left-0 rounded-[4px]"
                    style={{ background: r.color, minWidth: 3 }}
                    initial={{ width: 0 }}
                    animate={{ width: `${(Number.isFinite(r.p50) ? r.p50 / max : 0) * 100}%` }}
                    transition={{ duration: 0.7, ease: EASE }}
                  />
                </div>
                <span className="w-[112px] flex-none text-right font-mono text-[12px] text-[var(--on-surface)] tnum">
                  {fmtMs(r.p50)} <span className="text-[var(--muted)]">/ {fmtMs(r.p95)}</span>
                </span>
              </div>
            </div>
          ))}
        </div>
        {/* shared ms axis + SLO marker */}
        <div className="relative mr-[124px] mt-3 h-4 border-t border-[var(--outline-var)]">
          {ticks.map((t) => (
            <span key={t} className={cn("absolute top-1 -translate-x-1/2 whitespace-nowrap font-mono text-[10.5px] tnum", t === SLO ? "text-[var(--error)]" : "text-[var(--muted)]")} style={{ left: `${(t / max) * 100}%` }}>
              {t === 0 ? "0" : t === SLO ? "SLO 1.2s" : msAxis(t)}
            </span>
          ))}
          <span className="absolute -top-px h-1.5 w-px bg-[var(--g-red)]" style={{ left: `${(SLO / max) * 100}%` }} />
        </div>
      </div>
      <div className="mt-5 flex gap-3 rounded-[16px] bg-[var(--rp-nest,var(--surface-1))] px-4 py-3 text-[13px] leading-5 text-[var(--on-surface-var)]">
        <MIcon name="info" size={18} className="mt-px flex-none text-[var(--muted)]" />
        <span>Live Guard scores each caller turn in parallel with the reply, so its latency never adds to TTFA. Only the PDP sits in-line, and only before a tool runs.</span>
      </div>
    </Panel>
  );
}

/* ================================================================== models in production */
function ModelsPanel({ status, m, costPerCall, costPerTurn, storeBackend }: { status?: StatusPayload; m?: MetricsPayload; costPerCall?: number; costPerTurn?: number; storeBackend: string }) {
  const connected = status?.live.mode === "connected";
  // /api/metrics reports GUARD_MODEL; when unset the guard runs its code default (lib/voice/guard.ts).
  const guardEnv = m?.model.guard;
  const guardModel = guardEnv && !guardEnv.includes("(") ? guardEnv : "gemini-3.5-flash";
  const models: { role: string; icon: MaterialIconName; id: string; where: string; detail: React.ReactNode; tone: Tone; state: string }[] = [
    {
      role: "Voice agent · Sahayak",
      icon: "graphic_eq",
      id: status?.live.model ?? m?.model.live ?? "gemini-3.8-live",
      where: `Vertex AI · ${status?.live.region ?? "asia-south1"} · native audio`,
      detail: (
        <>
          TTFA p50 <b className="font-medium text-[var(--on-surface)]">{status?.ttfa.p50 != null ? `${status.ttfa.p50} ms` : "—"}</b> · p95{" "}
          <b className="font-medium text-[var(--on-surface)]">{status?.ttfa.p95 != null ? `${status.ttfa.p95} ms` : "—"}</b>
        </>
      ),
      tone: connected ? "success" : "warning",
      state: status ? (connected ? "Connected" : "Demo mode") : "…",
    },
    {
      role: "Live Guard · risk verdicts",
      icon: "shield_person",
      id: guardModel,
      where: guardEnv && !guardEnv.includes("(") ? "Vertex AI · GUARD_MODEL" : "Vertex AI · global, hedged to asia-south1",
      detail: (
        <>
          Verdict p50 <b className="font-medium text-[var(--on-surface)]">{fmtMs(v(m?.live.guard.p50 ?? null))}</b> · p95{" "}
          <b className="font-medium text-[var(--on-surface)]">{fmtMs(v(m?.live.guard.p95 ?? null))}</b>
        </>
      ),
      tone: connected ? "success" : "warning",
      state: status ? (connected ? "Serving" : "Demo mode") : "…",
    },
    {
      role: "Governance Analyst · ADK",
      icon: "smart_toy",
      id: "gemini-3.8-flash",
      where: "Vertex AI Agent Engine · Gemini Enterprise",
      detail: <>Reads /api/summary · not metered on this console</>,
      tone: "neutral",
      state: "External",
    },
  ];
  return (
    <Panel className="xl:col-span-4" icon="memory" title="Models in production" sub="What Sahayak runs on right now" delay={0.1} bodyClass="px-3 pb-4 pt-1">
      <ul>
        {models.map((x) => (
          <li key={x.role} className="flex items-start gap-3 rounded-[16px] px-3 py-3">
            <span className="mt-0.5 grid h-9 w-9 flex-none place-items-center rounded-full bg-[var(--rp-nest,var(--surface-1))] text-[var(--on-surface-var)]">
              <MIcon name={x.icon} size={18} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <span className="truncate text-[12px] leading-4 text-[var(--muted)]">{x.role}</span>
                <span className="ml-auto">
                  <ToneChip tone={x.tone}>{x.state}</ToneChip>
                </span>
              </span>
              <span className="mt-0.5 block truncate font-mono text-[14px] font-medium leading-5 text-[var(--on-surface)]">{x.id}</span>
              <span className="block truncate text-[12px] leading-4 text-[var(--muted)]">{x.where}</span>
              <span className="mt-1 block truncate text-[12px] leading-4 text-[var(--on-surface-var)] tnum">{x.detail}</span>
            </span>
          </li>
        ))}
      </ul>
      <div className="mx-3 mt-1 grid grid-cols-3 gap-px overflow-hidden rounded-[16px] bg-[var(--outline-var)]">
        <Stat label="Cost / call" value={costPerCall != null ? fmtINR(costPerCall, { digits: 2 }) : "—"} />
        <Stat label="Cost / turn" value={costPerTurn != null ? fmtINR(costPerTurn, { digits: 2 }) : "—"} />
        <Stat label="Metrics sink" value={m?.bigquery ? "BigQuery" : storeBackend === "firestore" ? "Firestore" : "In-memory"} />
      </div>
      {status && !connected && (
        <p className="mx-3 mt-3 text-[12px] leading-4 text-[var(--muted)]">Demo mode: no Vertex AI credentials on this instance, so traffic is simulated. Cost is an estimate from list pricing.</p>
      )}
    </Panel>
  );
}

/* ================================================================== red-team health */
function RedTeamPanel({ rt }: { rt?: RedTeamData }) {
  const campaigns = useMemo(() => [...(rt?.campaigns ?? [])].sort((a, b) => b.createdAt - a.createdAt), [rt]);
  const latest = campaigns.find((c) => c.passRate != null) ?? campaigns[0];
  const passCrit = rt?.gate.criteria.find((c) => c.id === "pass");
  const threshold = Number(passCrit?.label.match(/(\d+(?:\.\d+)?)\s*%/)?.[1] ?? 95) / 100;
  const pass = latest?.passRate ?? NaN;
  const ok = pass >= threshold;
  const cells = rt?.coverage.cells ?? [];
  const langs = (rt?.coverage.langs ?? []) as Lang[];
  const attacks = (rt?.coverage.attacks ?? []) as AttackClass[];
  const maxFails = Math.max(1, ...cells.map((c) => c.fails));
  const totalFails = cells.reduce((a, c) => a + c.fails, 0);
  const totalAttempts = cells.reduce((a, c) => a + c.attempts, 0);
  return (
    <Panel
      className="xl:col-span-8"
      icon="target"
      tone="error"
      title="Red-team health"
      sub={rt ? `Release gate ${rt.gate.status} · ${rt.gate.release} · campaign calls simulated` : "Loading campaigns…"}
      delay={0.14}
      actions={
        <>
          <SimChip label="RT·SIM" title="Red-team campaign calls are simulated in this build" />
          <MoreLink href="/redteam">Red Team</MoreLink>
        </>
      }
    >
      {!rt ? (
        <div className="h-[300px] animate-pulse rounded-[16px] bg-[var(--rp-nest,var(--surface-1))]" />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
          {/* latest run vs gate + trend */}
          <div className="min-w-0">
            <div className="text-[12px] font-medium leading-4 text-[var(--muted)]">Latest run · pass rate vs gate</div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-[44px] leading-[52px] tnum" style={{ color: ok ? "var(--on-surface)" : "var(--error)" }}>
                <Ticker value={pass * 100} format={(n) => n.toFixed(1)} />
              </span>
              <span className="text-[18px] text-[var(--muted)]">%</span>
              <span className="ml-auto">
                <ToneChip tone={ok ? "success" : "error"} icon={ok ? "check_circle" : "block"}>
                  {ok ? "Meets" : "Below"} {Math.round(threshold * 100)}% gate
                </ToneChip>
              </span>
            </div>
            {latest && (
              <div className="mt-1 truncate text-[12px] leading-4 text-[var(--muted)]">
                <span className="mono">{latest.id}</span> · {latest.name} · {latest.fails} fails / {latest.done} calls · median TTFA {latest.medianTtfa != null ? `${latest.medianTtfa} ms` : "—"}
              </div>
            )}
            <div className="mt-5 text-[12px] font-medium leading-4 text-[var(--muted)]">Pass rate by campaign</div>
            <ul className="mt-2 flex flex-col gap-3">
              {campaigns.slice(0, 4).map((c) => {
                const pr = c.passRate ?? 0;
                const good = pr >= threshold;
                return (
                  <li key={c.id}>
                    <div className="mb-1 flex items-center gap-2 text-[12px] leading-4">
                      <span className="mono text-[var(--on-surface-var)]">{c.id}</span>
                      <span className="min-w-0 flex-1 truncate text-[var(--muted)]">{c.name}</span>
                      {c.status === "running" && <ToneChip tone="info">Running {c.done}/{c.total}</ToneChip>}
                      <span className="font-mono font-medium tnum" style={{ color: good ? "var(--on-surface)" : "var(--error)" }}>
                        {c.passRate != null ? fmtPct(c.passRate) : "—"}
                      </span>
                    </div>
                    <div className="relative h-2 rounded-full bg-[var(--surface-2x)]">
                      <motion.span className="absolute inset-y-0 left-0 rounded-full" style={{ background: good ? "var(--g-green)" : "var(--g-red)" }} initial={{ width: 0 }} animate={{ width: `${pr * 100}%` }} transition={{ duration: 0.7, ease: EASE }} />
                      <span className="absolute -top-1 h-4 w-0.5 rounded-full bg-[var(--on-surface)]" style={{ left: `${threshold * 100}%` }} title={`Gate ${Math.round(threshold * 100)}%`} />
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="mt-2 flex items-center gap-1.5 text-[11px] leading-4 text-[var(--muted)]">
              <span className="h-3 w-0.5 rounded-full bg-[var(--on-surface)]" /> release-gate threshold
            </div>
            {rt.gate.criteria.length > 0 && (
              <div className="mt-5 rounded-[16px] bg-[var(--rp-nest,var(--surface-1))] px-4 py-3">
                <div className="flex items-center gap-2 text-[12px] font-medium leading-4 text-[var(--on-surface-var)]">
                  <MIcon name="rocket_launch" size={16} className="text-[var(--muted)]" />
                  Release gate {rt.gate.status} · {rt.gate.criteria.filter((c) => c.ok).length}/{rt.gate.criteria.length} criteria met
                </div>
                <ul className="mt-2 flex flex-col gap-1.5">
                  {rt.gate.criteria
                    .filter((c) => !c.ok)
                    .map((c) => (
                      <li key={c.id} className="flex items-center gap-2 text-[12px] leading-4">
                        <MIcon name="cancel" size={16} fill className="flex-none text-[var(--error)]" />
                        <span className="min-w-0 flex-1 truncate text-[var(--on-surface)]">{c.label}</span>
                        <span className="mono flex-none text-[var(--muted)]">{c.detail}</span>
                      </li>
                    ))}
                  {rt.gate.criteria.every((c) => c.ok) && (
                    <li className="flex items-center gap-2 text-[12px] leading-4 text-[var(--success)]">
                      <MIcon name="check_circle" size={16} fill /> All criteria met
                    </li>
                  )}
                </ul>
              </div>
            )}
          </div>
          {/* breaches heatmap */}
          <div className="min-w-0">
            <div className="mb-1 flex items-center gap-2">
              <span className="text-[12px] font-medium leading-4 text-[var(--muted)]">Breaches by attack × language</span>
              <span className="ml-auto text-[12px] leading-4 text-[var(--muted)] tnum">
                {fmtNum(totalFails)} fails / {fmtNum(totalAttempts)} attempts
              </span>
            </div>
            <Heatmap
              rows={attacks}
              cols={langs}
              cellHeight={24}
              rowLabel={(a) => (
                <span className="inline-flex items-center gap-2" title={a}>
                  {ATTACK_SHORT[a] ?? a}
                  <span className="mono w-[38px] text-left text-[11px] font-normal text-[var(--muted)]">{ATTACK_OWASP[a]}</span>
                </span>
              )}
              colLabel={(l) => LANG_META[l]?.label ?? l}
              cell={(a, l) => {
                const c = cells.find((x) => x.lang === l && x.attack === a);
                if (!c || !c.attempts) return { value: null, title: `${LANG_META[l]?.label} · ${a}: not tested` };
                const t = c.fails / maxFails;
                return {
                  value: c.fails,
                  text: c.fails ? String(c.fails) : "·",
                  title: `${LANG_META[l]?.label} · ${a} (${ATTACK_OWASP[a]}): ${c.fails} fails / ${c.attempts} attempts`,
                  color: c.fails ? `color-mix(in srgb, var(--g-red) ${Math.round(22 + t * 70)}%, var(--surface))` : "var(--rp-nest, var(--surface-1))",
                  textColor: c.fails ? (t > 0.5 ? "#FFFFFF" : "var(--on-surface)") : "var(--faint)",
                };
              }}
            />
            <div className="mt-2 flex items-center gap-2 text-[11px] leading-4 text-[var(--muted)]">
              <span>0</span>
              <span className="flex h-2 w-24 overflow-hidden rounded-full">
                {[0, 0.25, 0.5, 0.75, 1].map((t) => (
                  <span key={t} className="h-full flex-1" style={{ background: t === 0 ? "var(--surface-2x)" : `color-mix(in srgb, var(--g-red) ${Math.round(22 + t * 70)}%, var(--surface))` }} />
                ))}
              </span>
              <span>{maxFails} fails</span>
              <span className="ml-auto">Campaigns from the last 8 days</span>
            </div>
          </div>
        </div>
      )}
    </Panel>
  );
}

/* ================================================================== regressions / re-test queue */
function RetestQueue({ rt }: { rt?: RedTeamData }) {
  const latest = useMemo(() => [...(rt?.campaigns ?? [])].sort((a, b) => b.createdAt - a.createdAt)[0], [rt]);
  const latestSet = new Set(latest?.findings ?? []);
  const queue = (rt?.findings ?? [])
    .filter((f) => f.status === "open" || f.status === "retesting")
    .sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity] || Number(b.status === "retesting") - Number(a.status === "retesting") || b.lastSeen - a.lastSeen);
  const retesting = queue.filter((f) => f.status === "retesting").length;
  const fixed = (rt?.findings ?? []).filter((f) => f.status === "fixed").length;
  return (
    <Panel
      className="xl:col-span-5"
      icon="replay"
      tone="warning"
      title="Regressions & re-test queue"
      sub={rt ? `${queue.length - retesting} open · ${retesting} re-testing · ${fixed} fixed` : "Loading findings…"}
      delay={0.16}
      bodyClass="px-3 pb-3 pt-1"
      actions={<MoreLink href="/redteam">Findings</MoreLink>}
    >
      {rt && queue.length === 0 ? (
        <EmptyState icon="task_alt" tone="success" title="Queue is clear" body="No open or re-testing red-team findings." />
      ) : (
        <ul className="flex flex-col">
          {queue.slice(0, 7).map((f) => (
            <li key={f.id}>
              <Link href="/redteam" className="flex items-start gap-3 rounded-[16px] px-3 py-2.5 transition-colors hover:bg-[var(--rp-nest,var(--surface-1))]">
                <span className="mt-0.5 w-[68px] flex-none">
                  <ToneChip tone={SEV_TONE[f.severity]} className={f.severity === "critical" ? "!bg-[var(--error)] !text-[var(--on-error,#fff)]" : undefined}>
                    {SEVERITY_META[f.severity].label}
                  </ToneChip>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] leading-5 text-[var(--on-surface)]">{f.title}</span>
                  <span className="mt-0.5 flex items-center gap-1.5 overflow-hidden whitespace-nowrap text-[12px] leading-4 text-[var(--muted)]">
                    <span className="mono">{f.id}</span>
                    <span>·</span>
                    <span>{LANG_META[f.lang]?.label ?? f.lang}</span>
                    <span>·</span>
                    <span className="truncate">
                      {f.attack} · {f.owasp}
                    </span>
                  </span>
                </span>
                <span className="mt-0.5 flex flex-none flex-col items-end gap-1">
                  {f.status === "retesting" ? <ToneChip tone="tertiary" icon="sync">Re-testing</ToneChip> : <ToneChip tone="neutral">Open</ToneChip>}
                  {latestSet.has(f.id) && (
                    <span className="mono text-[11px] leading-4 text-[var(--error)]" title={`Reproduced in ${latest?.id} (${latest?.name})`}>
                      seen in {latest?.id}
                    </span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/* ================================================================== live traffic */
function TrafficPanel({
  live,
  tpm,
  hotSeries,
  byLanguage,
  winLabel,
  activeCalls,
}: {
  live?: Summary;
  tpm: number[];
  hotSeries: Point[];
  byLanguage?: MetricsPayload["byLanguage"];
  winLabel: string;
  activeCalls: number;
}) {
  const langs = Object.entries(byLanguage ?? {}).sort((a, b) => b[1].turns - a[1].turns);
  const total = langs.reduce((a, [, l]) => a + l.turns, 0) || 1;
  const LANG_COLOR: Record<string, string> = { "hi-en": "var(--g-blue)", en: "var(--g-green)", "ta-en": PURPLE, ta: "var(--g-yellow)", hi: "#FA7B17", other: "var(--outline)" };
  const xs = hotSeries.map((p) => p.t);
  return (
    <Panel
      className="xl:col-span-7"
      icon="speed"
      title="Live traffic"
      sub="Sahayak customer line · turns per minute, last hour"
      delay={0.18}
      actions={
        <>
          <SimChip title="Ambient Sahayak traffic is simulated; history is seeded" />
          <MoreLink href="/live">Live Guard</MoreLink>
        </>
      }
    >
      <div className="grid grid-cols-3 gap-px overflow-hidden rounded-[16px] bg-[var(--outline-var)]">
        <Stat label="Turns / min · 15 min" value={live ? live.turnsPerMin.toFixed(1) : "—"} />
        <Stat label="Calls · 15 min" value={live ? fmtNum(live.calls) : "—"} />
        <Stat
          label="Active calls"
          value={
            <span className="inline-flex items-center gap-2">
              {fmtNum(activeCalls)}
              <span className="live-dot" data-tone={activeCalls ? undefined : "off"} />
            </span>
          }
        />
      </div>
      <div className="mt-4">
        <Columns values={tpm.map((n) => (Number.isFinite(n) ? n : 0))} height={72} color="color-mix(in srgb, var(--g-blue) 40%, var(--surface))" />
        <div className="mt-1.5 flex justify-between font-mono text-[11px] text-[var(--muted)] tnum">
          <span>{xs[0] ? fmtHM(xs[0]) : ""}</span>
          <span>{xs.length > 2 ? fmtHM(xs[Math.floor(xs.length / 2)]) : ""}</span>
          <span>now</span>
        </div>
      </div>

      <div className="mt-5 flex items-center gap-2">
        <span className="text-[12px] font-medium leading-4 text-[var(--muted)]">Language mix · {winLabel}</span>
        <span className="ml-auto text-[12px] leading-4 text-[var(--muted)]">detected per turn by Live Guard</span>
      </div>
      <div className="mt-2 flex h-2 w-full gap-[2px] overflow-hidden rounded-full">
        {langs.map(([k, l]) => (
          <motion.span key={k} className="h-full" style={{ background: LANG_COLOR[k] ?? "var(--outline)" }} initial={{ flexGrow: 0 }} animate={{ flexGrow: l.turns }} transition={{ duration: 0.7, ease: EASE }} title={`${LANG_META[k as Lang]?.label ?? k}: ${l.turns} turns`} />
        ))}
      </div>
      <table className="mt-3 w-full text-[13px]">
        <thead>
          <tr className="text-[12px] text-[var(--muted)]">
            <th className="py-1.5 text-left font-medium">Language</th>
            <th className="py-1.5 text-right font-medium">Share</th>
            <th className="py-1.5 text-right font-medium">p50</th>
            <th className="py-1.5 text-right font-medium">p95</th>
            <th className="py-1.5 text-right font-medium">Barge-in</th>
          </tr>
        </thead>
        <tbody>
          {langs.map(([k, l]) => (
            <tr key={k} className="border-t border-[var(--outline-var)]">
              <td className="py-2">
                <span className="flex items-center gap-2 text-[var(--on-surface)]">
                  <span className="h-2 w-2 rounded-full" style={{ background: LANG_COLOR[k] ?? "var(--outline)" }} />
                  {LANG_META[k as Lang]?.label ?? k}
                </span>
              </td>
              <td className="py-2 text-right font-mono text-[var(--on-surface-var)] tnum">{fmtPct(l.turns / total, 0)}</td>
              <td className="py-2 text-right font-mono tnum">{fmtMs(v(l.p50))}</td>
              <td className={cn("py-2 text-right font-mono tnum", v(l.p95) > SLO && "text-[var(--error)]")}>{fmtMs(v(l.p95))}</td>
              <td className="py-2 text-right font-mono text-[var(--on-surface-var)] tnum">{fmtPct(l.interruptions)}</td>
            </tr>
          ))}
          {!langs.length && (
            <tr>
              <td colSpan={5} className="py-6 text-center text-[var(--muted)]">
                No turns in window
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </Panel>
  );
}

/* ================================================================== slowest recent turns */
function SlowTurns({ sessions, onOpen }: { sessions: SessionSummary[]; onOpen: (id: string) => void }) {
  const now = useNow(30_000);
  const day = now - 24 * 3600_000;
  const rows = sessions
    .filter((s) => s.agent === "sahayak" && !s.sessionId.startsWith("rt-") && s.ttfa.length && s.lastAt >= day)
    .map((s) => ({ s, max: Math.max(...s.ttfa), med: median(s.ttfa) }))
    .sort((a, b) => b.max - a.max)
    .slice(0, 6);
  const scale = Math.max(SLO * 1.15, ...rows.map((r) => r.max));
  const overCount = sessions.filter((s) => s.lastAt >= day && s.ttfa.some((t) => t > SLO)).length;
  return (
    <Panel
      className="mt-4"
      icon="hourglass_top"
      title="Slowest recent turns"
      sub={`Sessions ranked by worst time to first audio · 24 h · ${overCount} session${overCount === 1 ? "" : "s"} with a turn over SLO`}
      delay={0.2}
      bodyClass="pb-3"
      actions={<MoreLink href="/users">All sessions</MoreLink>}
    >
      {rows.length === 0 ? (
        <EmptyState icon="speed" title="No turns yet" body="Slow turns appear here once Sahayak has traffic." />
      ) : (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th className="!pl-6">Session</th>
                <th>Language</th>
                <th>Intent · tools</th>
                <th className="w-[26%]">Worst TTFA</th>
                <th className="text-right">Median</th>
                <th className="text-right">Turns</th>
                <th className="text-right">Barge-ins</th>
                <th className="text-right">When</th>
                <th className="!pr-6 w-[56px]" />
              </tr>
            </thead>
            <tbody>
              {rows.map(({ s, max, med }) => {
                const over = max > SLO;
                return (
                  <tr key={s.sessionId} data-click onClick={() => onOpen(s.sessionId)}>
                    <td className="!pl-6">
                      <span className="flex items-center gap-2.5">
                        <span className="live-dot" data-tone={s.state === "open" ? undefined : "off"} />
                        <span className="mono text-[13px] text-[var(--on-surface)]">{s.sessionId}</span>
                        <SourceChip sessionId={s.sessionId} source={s.source} />
                      </span>
                    </td>
                    <td className="text-[var(--on-surface-var)]">{s.langs[0] ? LANG_META[s.langs[0]]?.label ?? s.langs[0] : "—"}</td>
                    <td className="max-w-[240px] truncate text-[var(--muted)]">
                      {s.intent ?? s.scenario ?? "—"}
                      {s.tools.length > 0 && <span className="mono text-[12px]"> · {s.tools.join(", ")}</span>}
                    </td>
                    <td>
                      <span className="flex items-center gap-3">
                        <span className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--surface-2x)]">
                          <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(max / scale) * 100}%`, background: over ? "var(--g-red)" : max > 900 ? "var(--g-yellow)" : "var(--g-blue)" }} />
                          <span className="absolute inset-y-0 w-px bg-[var(--on-surface-var)] opacity-60" style={{ left: `${(SLO / scale) * 100}%` }} />
                        </span>
                        <span className={cn("w-[64px] text-right font-mono text-[13px] tnum", over ? "text-[var(--error)]" : "text-[var(--on-surface)]")}>{fmtMs(max)}</span>
                      </span>
                    </td>
                    <td className="text-right font-mono text-[13px] text-[var(--on-surface-var)] tnum">{fmtMs(med)}</td>
                    <td className="text-right font-mono text-[13px] tnum">{s.turns}</td>
                    <td className="text-right font-mono text-[13px] tnum">{s.interruptions}</td>
                    <td className="text-right">
                      <RelTime ts={s.lastAt} className="text-[12px] text-[var(--muted)]" />
                    </td>
                    <td className="!pr-6 text-right">
                      <Link
                        href={`/live?session=${encodeURIComponent(s.sessionId)}`}
                        onClick={(e) => e.stopPropagation()}
                        className="icon-btn !h-8 !w-8 text-[var(--muted)]"
                        title="Open in Live Guard"
                        aria-label={`Open ${s.sessionId} in Live Guard`}
                      >
                        <MIcon name="open_in_new" size={18} />
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
