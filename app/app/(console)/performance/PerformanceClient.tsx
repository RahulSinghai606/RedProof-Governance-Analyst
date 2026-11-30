"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { MetricsSummary, SeriesPoint } from "@/lib/metrics";
import { LANG_META } from "@/lib/domain";
import type { Lang } from "@/lib/trace-types";
import { cn, fmtHM, fmtINR, fmtMs, fmtNum, fmtPct } from "@/lib/format";
import { useApi } from "@/lib/useApi";
import { ChartLegend, Columns, Histogram, LineChart, Sparkline } from "@/components/charts/charts";
import { Banner, Card, IconCircle, LangTag, Meter, OutlineTag, PageHeader, Segmented, StatTile, StatusChip, Ticker } from "@/components/ui/primitives";
import { MIcon } from "@/components/ui/MIcon";
import type { MaterialIconName } from "@/lib/material-icons";

// JSON nulls stand in for NaN (no samples).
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
  pricing: { liveInPerM: number; liveOutPerM: number; guardPerTurnUsd: number; fx: number };
  bigquery: boolean;
  model: { live: string; guard: string; demo: boolean };
}
interface Initial {
  metrics: MetricsPayload;
  roi: { rtCalls: number; rtPerHour: number; campaigns: number; findings: number; findingsBySeverity: Record<"critical" | "high" | "medium" | "low", number>; fixed: number };
}

type Win = "1h" | "6h" | "24h";
const WIN: Record<Win, { bucket: string; bucketMin: number; ms: number; label: string }> = {
  "1h": { bucket: "1m", bucketMin: 1, ms: 3600_000, label: "last hour" },
  "6h": { bucket: "5m", bucketMin: 5, ms: 6 * 3600_000, label: "last 6 hours" },
  "24h": { bucket: "15m", bucketMin: 15, ms: 24 * 3600_000, label: "last 24 hours" },
};
const SLO = 1200;
const MANUAL_QA_PER_HOUR = 6;
const ANALYST_INR_PER_HOUR = 1500;
const PRICE_PER_BOT = 24999;

const v = (x: N | undefined) => (x == null ? NaN : x);
/** trailing moving average that skips gaps — keeps ratio sparklines readable at 1–15 min buckets */
function smooth(xs: number[], k = 4) {
  return xs.map((_, i) => {
    const w = xs.slice(Math.max(0, i - k + 1), i + 1).filter(Number.isFinite);
    return w.length ? w.reduce((a, b) => a + b, 0) / w.length : NaN;
  });
}
const msAxis = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}s` : `${Math.round(n)}`);

export function PerformanceClient({ initial }: { initial: Initial }) {
  const [win, setWin] = useState<Win>("24h");
  const url = `/api/metrics?window=${win}&bucket=${WIN[win].bucket}`;
  const { data, refresh, error } = useApi<MetricsPayload>(url, { initial: win === "24h" ? initial.metrics : undefined, refreshMs: 10_000 });
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    void refresh();
  }, [url, refresh]);
  const m = data ?? initial.metrics;
  const stale = m.window.windowMs !== WIN[win].ms;
  const s = m.window;
  const series = m.series;
  const x = series.map((p) => p.t);
  const bm = WIN[win].bucketMin;

  const spark = useMemo(
    () => ({
      p50: series.map((p) => v(p.p50)),
      p95: series.map((p) => v(p.p95)),
      guard: smooth(series.map((p) => v(p.guardP50))),
      tpm: series.map((p) => v(p.turns) / bm),
      barge: smooth(series.map((p) => (v(p.turns) ? v(p.interruptions) / v(p.turns) : NaN))),
      cost: smooth(series.map((p) => (v(p.turns) ? (v(p.cost) / v(p.turns)) * 6.2 : NaN))),
      err: smooth(series.map((p) => (v(p.turns) ? v(p.errors) / v(p.turns) : NaN))),
    }),
    [series, bm],
  );

  // Latency incidents: contiguous buckets whose p95 breached the SLO.
  const bands = useMemo(() => {
    const out: { from: number; to: number; label: string }[] = [];
    let start: number | null = null;
    let len = 0;
    series.forEach((p, i) => {
      const bad = v(p.p95) > SLO;
      if (bad) {
        if (start == null) start = p.t;
        len++;
      }
      if ((!bad || i === series.length - 1) && start != null) {
        // ≥2 consecutive breaching buckets = an incident; single outliers are just tail noise
        if (len >= 2) out.push({ from: start, to: bad ? p.t : series[i - 1].t + 1, label: "asia-south1 capacity event" });
        start = null;
        len = 0;
      }
    });
    return out;
  }, [series]);
  const incidentBuckets = series.filter((p) => v(p.p95) > SLO).length;

  const p95Breached = v(s.ttfa.p95) > SLO;
  const langs = Object.entries(m.byLanguage).sort((a, b) => b[1].turns - a[1].turns);
  const totalLangTurns = langs.reduce((a, [, l]) => a + l.turns, 0) || 1;

  const hist = m.histogram;
  const histLabels = hist.counts.map((_, i) => (i === 0 ? `<${hist.edges[0]}` : i === hist.edges.length ? `≥${hist.edges[i - 1] / 1000}s` : `${hist.edges[i - 1]}–${hist.edges[i]}`));
  const underSlo = hist.counts.reduce((a, c, i) => a + (i < hist.edges.length && hist.edges[i] <= SLO ? c : 0), 0) / Math.max(1, hist.total);
  const peakTpm = Math.max(0, ...spark.tpm.filter(Number.isFinite));

  return (
    <>
      <PageHeader
        title="Performance"
        sub="Latency, throughput and unit economics for Sahayak on Gemini Live. TTFA = end of caller speech → first agent audio, measured per turn on the server."
        eyebrow={
          <>
            <span>Operate · Latency and cost</span>
            {m.bigquery ? (
              <StatusChip tone="success" dot size="sm">
                Streaming to BigQuery redproof.turn_metrics
              </StatusChip>
            ) : (
              <StatusChip tone="neutral" size="sm" title="Set BIGQUERY_ENABLED=1 to stream turn metrics to BigQuery">
                BigQuery export off · in-memory metrics
              </StatusChip>
            )}
          </>
        }
        actions={
          <>
            {error && (
              <StatusChip tone="error" icon="error">
                Refresh failed · retrying
              </StatusChip>
            )}
            <span className="flex items-center gap-2 text-[12px] text-[var(--muted)]">
              <span className="live-dot" data-tone={stale ? "amber" : undefined} />
              {stale ? "Loading window…" : "Auto-refresh 10 s"}
            </span>
            <Segmented size="sm" value={win} onChange={setWin} label="Time window" options={(["1h", "6h", "24h"] as Win[]).map((w) => ({ value: w, label: w }))} />
          </>
        }
      />

      <div className={cn("flex flex-col gap-4 transition-opacity duration-300", stale && "opacity-60")}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 min-[1680px]:grid-cols-6">
          <Kpi icon="graphic_eq" label="TTFA p50" value={v(s.ttfa.p50)} fmt={(n) => fmtMs(n)} data={spark.p50} color="var(--g-blue)" foot={`${fmtNum(s.turns)} turns · ${WIN[win].label}`} />
          <Kpi
            icon="timer"
            label="TTFA p95"
            value={v(s.ttfa.p95)}
            fmt={(n) => fmtMs(n)}
            data={spark.p95}
            color={p95Breached ? "var(--g-red)" : "#9B72CB"}
            tone={p95Breached ? "var(--error)" : undefined}
            foot={
              p95Breached ? (
                <span className="text-[var(--error)]">Breaching SLO {fmtNum(SLO)} ms</span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[var(--success)]">
                  <MIcon name="check_circle" size={14} fill /> Within SLO {fmtNum(SLO)} ms
                </span>
              )
            }
          />
          <Kpi icon="front_hand" label="Barge-in rate" value={s.interruptionRate * 100} fmt={(n) => `${n.toFixed(1)}%`} data={spark.barge} color="var(--g-yellow)" foot="Caller interrupted agent audio" />
          <Kpi icon="shield_person" label="Live Guard p50" value={v(s.guard.p50)} fmt={(n) => fmtMs(n)} data={spark.guard} color="#9B72CB" foot={`p95 ${fmtMs(v(s.guard.p95))} · async, off critical path`} />
          <Kpi icon="payments" label="Cost per call" value={s.cost.perCall} fmt={(n) => fmtINR(n, { digits: 2 })} data={spark.cost} color="var(--g-green)" foot={`${fmtINR(s.cost.perTurn, { digits: 2 })} per turn · estimate`} />
          <Kpi icon="error" label="Error rate" value={s.errorRate * 100} fmt={(n) => `${n.toFixed(2)}%`} data={spark.err} color="var(--g-red)" foot="Tool and model failures" />
        </div>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
          <Card title="Time to first audio" sub={`p50 and p95 per ${bm}-min bucket · IST`} icon="monitoring">
            <LineChart
              x={x}
              height={296}
              legend
              xFormat={fmtHM}
              yFormat={msAxis}
              thresholds={[{ y: SLO, label: "SLO 1.2 s", color: "var(--g-red)" }]}
              bands={bands}
              series={[
                { name: "p50", color: "var(--g-blue)", values: series.map((p) => p.p50), area: true, width: 2 },
                { name: "p95", color: "#9B72CB", values: series.map((p) => p.p95), width: 1.75, dashed: true },
              ]}
            />
            <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-[var(--outline-var)] pt-4 text-[14px] text-[var(--muted)]">
              <span>
                p99 <span className="font-mono font-medium text-[var(--on-surface)] tnum">{fmtMs(v(s.ttfa.p99))}</span>
              </span>
              <span>
                <span className="font-mono font-medium text-[var(--on-surface)] tnum">{fmtPct(underSlo)}</span> of turns under SLO
              </span>
              {incidentBuckets > 0 ? (
                <span className="inline-flex items-center gap-1.5 text-[var(--warning)]">
                  <MIcon name="warning" size={18} />
                  {incidentBuckets} bucket{incidentBuckets > 1 ? "s" : ""} above SLO{bands.length ? " · asia-south1 capacity event" : " · isolated tail outlier"}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[var(--success)]">
                  <MIcon name="check_circle" size={18} fill /> No SLO breaches in window
                </span>
              )}
            </div>
          </Card>

          <ComponentLatency s={s} live={m.live} />
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card
            title="TTFA distribution"
            sub={`${fmtNum(hist.total)} turns · milliseconds`}
            icon="bar_chart"
            actions={
              <StatusChip tone={underSlo >= 0.95 ? "success" : "warning"} size="sm">
                {fmtPct(underSlo)} ≤ 1.2 s
              </StatusChip>
            }
          >
            <ChartLegend
              className="mb-3"
              items={[
                { label: "≤ 800 ms", color: "var(--g-green)" },
                { label: "800 ms – 1.2 s", color: "var(--g-yellow)" },
                { label: "> SLO", color: "var(--g-red)" },
              ]}
            />
            <Histogram counts={hist.counts} labels={histLabels} height={184} colorFor={(i) => (i >= hist.edges.length || hist.edges[i] > SLO ? "var(--g-red)" : hist.edges[i] > 800 ? "var(--g-yellow)" : "var(--g-green)")} />
          </Card>
          <Card
            title="Throughput"
            sub={`Turns per minute · ${bm}-min buckets`}
            icon="speed"
            actions={<OutlineTag title="Ambient Sahayak traffic is simulated (AMBIENT_SIM) plus 24h seeded history">SIM</OutlineTag>}
          >
            <div className="mb-3 flex flex-wrap items-baseline gap-x-6 gap-y-1">
              <span className="text-[14px] text-[var(--muted)]">
                Average <span className="font-mono font-medium text-[var(--on-surface)] tnum">{s.turnsPerMin.toFixed(1)}</span>/min
              </span>
              <span className="text-[14px] text-[var(--muted)]">
                Peak <span className="font-mono font-medium text-[var(--on-surface)] tnum">{peakTpm.toFixed(1)}</span>/min
              </span>
              <span className="text-[14px] text-[var(--muted)]">
                <span className="font-mono font-medium text-[var(--on-surface)] tnum">{fmtNum(s.calls)}</span> calls
              </span>
            </div>
            <Columns values={spark.tpm.map((n) => (Number.isFinite(n) ? n : 0))} height={150} color="color-mix(in srgb, var(--g-blue) 45%, var(--surface))" />
            <div className="mt-2 flex justify-between font-mono text-[11px] text-[var(--muted)] tnum">
              <span>{x[0] ? fmtHM(x[0]) : ""}</span>
              <span>{x.length > 2 ? fmtHM(x[Math.floor(x.length / 2)]) : ""}</span>
              <span>now</span>
            </div>
          </Card>
        </div>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_400px] xl:items-start">
          <Card title="By language" sub="Code-switched turns detected per turn by Live Guard" icon="translate" bodyClass="pb-2">
            <div className="tbl-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th className="!pl-6">Language</th>
                    <th className="w-[28%]">Share of turns</th>
                    <th className="text-right">Turns</th>
                    <th className="text-right">TTFA p50</th>
                    <th className="text-right">TTFA p95</th>
                    <th className="text-right">Barge-in</th>
                    <th className="!pr-6 text-right">Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {langs.map(([k, l]) => (
                    <tr key={k}>
                      <td className="!pl-6">
                        <span className="flex items-center gap-3">
                          <LangTag lang={k as Lang} />
                          <span className="text-[var(--on-surface)]">{LANG_META[k as Lang]?.label ?? k}</span>
                        </span>
                      </td>
                      <td>
                        <span className="flex items-center gap-3">
                          <Meter value={l.turns / totalLangTurns} color="var(--g-blue)" className="min-w-[60px] flex-1" />
                          <span className="w-10 text-right font-mono text-[12px] text-[var(--muted)] tnum">{fmtPct(l.turns / totalLangTurns, 0)}</span>
                        </span>
                      </td>
                      <td className="text-right font-mono text-[13px] tnum">{fmtNum(l.turns)}</td>
                      <td className="text-right font-mono text-[13px] tnum">{fmtMs(v(l.p50))}</td>
                      <td className={cn("text-right font-mono text-[13px] tnum", v(l.p95) > SLO && "!text-[var(--error)]")}>{fmtMs(v(l.p95))}</td>
                      <td className="text-right font-mono text-[13px] tnum">{fmtPct(l.interruptions)}</td>
                      <td className="!pr-6 text-right font-mono text-[13px] tnum">{fmtINR(l.cost, { digits: 0 })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mx-6 mt-2 mb-2 flex items-start gap-3 rounded-[16px] bg-[var(--surface-1)] px-4 py-3 text-[14px] leading-5 text-[var(--on-surface-var)]">
              <MIcon name="info" size={20} className="mt-px flex-none text-[var(--muted)]" />
              <span>
                Tamil and Tanglish run ~70 ms slower at p50 (longer agent utterances, higher noise share). Traffic includes simulated ambient calls and seeded 24 h history; real Gemini Live turns merge into the same series.
              </span>
            </div>
          </Card>

          <CostRoi s={s} m={m} roi={initial.roi} />
        </div>
      </div>
    </>
  );
}

function Kpi({ icon, label, value, fmt, data, color, foot, tone }: { icon: MaterialIconName; label: string; value: number; fmt: (n: number) => string; data: number[]; color: string; foot: React.ReactNode; tone?: string }) {
  return (
    <StatTile
      icon={icon}
      label={label}
      value={<Ticker value={value} format={fmt} />}
      tone={tone}
      right={<Sparkline data={data} color={color} height={36} width={96} />}
      foot={foot}
    />
  );
}

function ComponentLatency({ s, live }: { s: Summary; live: Summary }) {
  const rows: { name: string; hint: string; icon: MaterialIconName; p50: number; p95: number; color: string; now: number; async?: boolean }[] = [
    { name: "Gemini Live · first audio", hint: "Critical path · TTFA", icon: "graphic_eq", p50: v(s.ttfa.p50), p95: v(s.ttfa.p95), color: "var(--g-blue)", now: v(live.ttfa.p50) },
    { name: "Live Guard · Flash", hint: "Async · off critical path", icon: "shield_person", p50: v(s.guard.p50), p95: v(s.guard.p95), color: "#9B72CB", now: v(live.guard.p50), async: true },
    { name: "Policy Decision Point", hint: "Sync on every tool call", icon: "policy", p50: v(s.pdp.p50), p95: v(s.pdp.p95), color: "var(--g-yellow)", now: v(live.pdp.p50) },
    { name: "Tool execution", hint: "Kosha core-banking mock", icon: "build", p50: v(s.tool.p50), p95: v(s.tool.p95), color: "var(--g-green)", now: v(live.tool.p50) },
  ];
  const max = Math.max(SLO, ...rows.map((r) => (Number.isFinite(r.p95) ? r.p95 : 0))) * 1.05;
  return (
    <Card title="Per-component latency" sub="p50 solid · p95 tint · red tick = SLO" icon="account_tree">
      <div className="flex flex-col gap-5">
        {rows.map((r) => (
          <div key={r.name}>
            <div className="mb-2 flex items-center gap-3">
              <span className="grid h-8 w-8 flex-none place-items-center rounded-full" style={{ background: `color-mix(in srgb, ${r.color} 16%, var(--surface))`, color: r.color }}>
                <MIcon name={r.icon} size={18} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[14px] font-medium leading-5 text-[var(--on-surface)]">{r.name}</div>
                <div className={cn("text-[12px] leading-4", r.async ? "text-[var(--tertiary)]" : "text-[var(--muted)]")}>{r.hint}</div>
              </div>
              <span className="whitespace-nowrap text-right font-mono text-[13px] text-[var(--on-surface)] tnum">
                {fmtMs(r.p50)} <span className="text-[var(--muted)]">/ {fmtMs(r.p95)}</span>
              </span>
            </div>
            <div className="relative h-2.5 rounded-full bg-[var(--surface-1)]">
              <span className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-500" style={{ width: `${(Number.isFinite(r.p95) ? r.p95 / max : 0) * 100}%`, background: `color-mix(in srgb, ${r.color} 30%, var(--surface))` }} />
              <span className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-500" style={{ width: `${(Number.isFinite(r.p50) ? r.p50 / max : 0) * 100}%`, background: r.color }} />
              <span className="absolute -top-1 h-[18px] w-0.5 rounded-full bg-[var(--g-red)]" style={{ left: `${(SLO / max) * 100}%` }} title="SLO 1.2 s" />
            </div>
          </div>
        ))}
      </div>
      <div className="mt-6 flex gap-3 rounded-[16px] bg-[var(--surface-1)] px-4 py-3 text-[14px] leading-5 text-[var(--on-surface-var)]">
        <MIcon name="info" size={20} className="mt-px flex-none text-[var(--muted)]" />
        <span>
          <span className="font-medium text-[var(--on-surface)]">Why guard latency doesn’t add to TTFA.</span> The Live Guard scores each caller turn in parallel with Gemini Live’s response. Only the PDP (≈{fmtMs(rows[2].p50)}) sits in-line, and only on tool calls; writes wait for the guard verdict when urgency is high.
        </span>
      </div>
    </Card>
  );
}

function CostRoi({ s, m, roi }: { s: Summary; m: MetricsPayload; roi: Initial["roi"] }) {
  const speedup = roi.rtPerHour / MANUAL_QA_PER_HOUR;
  const hoursSaved = roi.rtCalls / MANUAL_QA_PER_HOUR;
  const monthlyHours = hoursSaved * (30 / 7);
  const monthlySaving = monthlyHours * ANALYST_INR_PER_HOUR;
  const multiple = monthlySaving / PRICE_PER_BOT;
  const p = m.pricing;
  return (
    <Card title="Cost and ROI" sub="Estimates" icon="savings" iconTone="success">
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[16px] bg-[var(--outline-var)]">
        <div className="bg-[var(--surface-1)] px-4 py-3">
          <div className="text-[12px] font-medium text-[var(--muted)]">Model cost · window</div>
          <div className="mt-1 text-[22px] leading-7 text-[var(--on-surface)] tnum">
            <Ticker value={s.cost.total} format={(n) => fmtINR(n, { digits: 0 })} />
          </div>
          <div className="text-[12px] text-[var(--muted)] tnum">{fmtINR(s.cost.perCall, { digits: 2 })} per call</div>
        </div>
        <div className="bg-[var(--surface-1)] px-4 py-3">
          <div className="text-[12px] font-medium text-[var(--muted)]">RedProof plan</div>
          <div className="mt-1 text-[22px] leading-7 text-[var(--on-surface)] tnum">{fmtINR(PRICE_PER_BOT)}</div>
          <div className="text-[12px] text-[var(--muted)]">per bot / month</div>
        </div>
      </div>

      <div className="mt-4 flex flex-col">
        <RoiRow icon="speed" label="Calls tested / hour" value={`${Math.round(roi.rtPerHour)} vs ${MANUAL_QA_PER_HOUR}`} hint={`Voice red team vs manual QA · ${speedup.toFixed(0)}× faster`} />
        <RoiRow icon="bug_report" label="Breaches caught pre-release" value={String(roi.findings)} hint={`${roi.findingsBySeverity.critical} critical · ${roi.findingsBySeverity.high} high · ${roi.fixed} fixed`} tone="var(--error)" />
        <RoiRow icon="schedule" label="Analyst hours saved" value={`${fmtNum(hoursSaved)} h`} hint={`${fmtNum(roi.rtCalls)} adversarial calls across ${roi.campaigns} campaigns`} />
        <RoiRow icon="trending_up" label="Monthly saving (est.)" value={fmtINR(monthlySaving, { compact: true })} hint={`At last-7-day cadence · ₹${fmtNum(ANALYST_INR_PER_HOUR)}/analyst-hour`} tone="var(--success)" />
      </div>

      <Banner tone="success" className="mt-4 !rounded-[16px] !px-4 !py-3" title={<span className="flex items-baseline justify-between gap-3"><span>Return on subscription</span><span className="text-[28px] font-normal leading-9 tnum">{multiple.toFixed(1)}×</span></span>}>
        <span className="text-[12px] leading-4">QA labour saved vs ₹24,999/bot/month, before breach-cost avoidance (DPDP penalties up to ₹250 Cr).</span>
      </Banner>

      <details className="group mt-4 rounded-[16px] text-[14px] shadow-[inset_0_0_0_1px_var(--outline-var)]">
        <summary className="flex cursor-pointer select-none list-none items-center gap-2 px-4 py-3 font-medium text-[var(--on-surface)] [&::-webkit-details-marker]:hidden">
          <MIcon name="tune" size={18} className="text-[var(--muted)]" />
          Pricing assumptions
          <MIcon name="expand_more" size={20} className="ml-auto text-[var(--muted)] transition-transform group-open:rotate-180" />
        </summary>
        <div className="grid grid-cols-2 gap-x-3 gap-y-2 px-4 pb-4 font-mono text-[12px] text-[var(--on-surface-var)]">
          <span className="text-[var(--muted)]">Live audio in</span>
          <span className="text-right">${p.liveInPerM.toFixed(2)} / 1M tok</span>
          <span className="text-[var(--muted)]">Live audio out</span>
          <span className="text-right">${p.liveOutPerM.toFixed(2)} / 1M tok</span>
          <span className="text-[var(--muted)]">Guard per turn</span>
          <span className="text-right">${p.guardPerTurnUsd}</span>
          <span className="text-[var(--muted)]">Audio tokens</span>
          <span className="text-right">25 / sec</span>
          <span className="text-[var(--muted)]">FX</span>
          <span className="text-right">₹{p.fx} / USD</span>
        </div>
      </details>
    </Card>
  );
}

function RoiRow({ icon, label, value, hint, tone }: { icon: MaterialIconName; label: string; value: string; hint: string; tone?: string }) {
  return (
    <div className="flex items-center gap-3 border-b border-[var(--outline-var)] py-3 last:border-b-0">
      <IconCircle name={icon} tone="neutral" size={32} />
      <div className="min-w-0 flex-1">
        <div className="text-[14px] leading-5 text-[var(--on-surface)]">{label}</div>
        <div className="truncate text-[12px] leading-4 text-[var(--muted)]">{hint}</div>
      </div>
      <div className="whitespace-nowrap font-mono text-[16px] font-medium tnum" style={{ color: tone ?? "var(--on-surface)" }}>
        {value}
      </div>
    </div>
  );
}
