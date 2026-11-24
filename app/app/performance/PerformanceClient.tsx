"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { MetricsSummary, SeriesPoint } from "@/lib/metrics";
import { LANG_META } from "@/lib/domain";
import type { Lang } from "@/lib/trace-types";
import { cn, fmtHM, fmtINR, fmtMs, fmtNum, fmtPct } from "@/lib/format";
import { useApi } from "@/lib/useApi";
import { Columns, Histogram, LineChart, Sparkline } from "@/components/charts/charts";
import { Card, Meter, PageHeader, Segmented, Ticker } from "@/components/ui/primitives";
import { IconBolt, IconCpu, IconInfo, IconShield, IconTool, IconWave } from "@/components/ui/icons";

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

  return (
    <>
      <PageHeader
        title="Performance"
        sub="Latency, throughput and unit economics for Sahayak on Gemini Live. TTFA = end of caller speech → first agent audio, measured per turn on the server."
        eyebrow={
          m.bigquery ? (
            <span className="badge d-allow badge-dot">Streaming to BigQuery redproof.turn_metrics</span>
          ) : (
            <span className="badge" title="Set BIGQUERY_ENABLED=1 to stream turn metrics to BigQuery">
              BigQuery export off (BIGQUERY_ENABLED=0) — in-memory metrics
            </span>
          )
        }
        actions={
          <>
            {error && <span className="text-[12px] text-block">Refresh failed · retrying</span>}
            <span className={cn("flex items-center gap-1.5 text-[12px] text-fg-3", stale && "opacity-100")}>
              <span className="live-dot" data-tone={stale ? "amber" : undefined} />
              {stale ? "Loading window…" : "Auto-refresh 10s"}
            </span>
            <Segmented value={win} onChange={setWin} label="Time window" options={(["1h", "6h", "24h"] as Win[]).map((w) => ({ value: w, label: w }))} />
          </>
        }
      />

      <div className={cn("flex flex-col gap-4 transition-opacity", stale && "opacity-60")}>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <Kpi label="TTFA p50" value={v(s.ttfa.p50)} fmt={(n) => fmtMs(n)} data={spark.p50} color="var(--redact)" sub={`${fmtNum(s.turns)} turns · ${WIN[win].label}`} />
          <Kpi label="TTFA p95" value={v(s.ttfa.p95)} fmt={(n) => fmtMs(n)} data={spark.p95} color={p95Breached ? "var(--block)" : "var(--stepup)"} tone={p95Breached ? "var(--block)" : undefined} sub={p95Breached ? `Breaching SLO ${fmtNum(SLO)} ms` : `SLO ${fmtNum(SLO)} ms · within`} />
          <Kpi label="Turns / min" value={s.turnsPerMin} fmt={(n) => n.toFixed(1)} data={spark.tpm} color="var(--fg-3)" sub={`${fmtNum(s.calls)} calls`} sim />
          <Kpi label="Barge-in rate" value={s.interruptionRate * 100} fmt={(n) => `${n.toFixed(1)}%`} data={spark.barge} color="var(--escalate)" sub="caller interrupted agent audio" />
          <Kpi label="Cost per call" value={s.cost.perCall} fmt={(n) => fmtINR(n, { digits: 2 })} data={spark.cost} color="var(--allow)" sub={`${fmtINR(s.cost.perTurn, { digits: 2 })}/turn · estimate`} />
          <Kpi label="Error rate" value={s.errorRate * 100} fmt={(n) => `${n.toFixed(2)}%`} data={spark.err} color="var(--block)" sub="tool / model failures" />
        </div>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <Card
            className="xl:col-span-2"
            title="Time to first audio"
            sub={`p50 / p95 per ${bm} min · IST`}
            actions={
              <div className="flex items-center gap-3 text-[11.5px] text-fg-3">
                <Legend color="var(--redact)" label="p50" />
                <Legend color="var(--stepup)" label="p95" />
                <Legend color="var(--block)" label="SLO" dashed />
              </div>
            }
          >
            <LineChart
              x={x}
              height={296}
              xFormat={fmtHM}
              yFormat={(n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}s` : `${Math.round(n)}`)}
              thresholds={[{ y: SLO, label: "SLO 1.2 s", color: "var(--block)" }]}
              bands={bands}
              series={[
                { name: "p95", color: "var(--stepup)", values: series.map((p) => p.p95), width: 1.75 },
                { name: "p50", color: "var(--redact)", values: series.map((p) => p.p50), area: true, width: 2 },
              ]}
            />
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-fg-3">
              <span>
                p99 <span className="font-semibold text-fg tnum">{fmtMs(v(s.ttfa.p99))}</span>
              </span>
              <span>
                {fmtPct(underSlo)} of turns under SLO
              </span>
              {incidentBuckets > 0 ? (
                <span className="flex items-center gap-1.5" style={{ color: "var(--escalate)" }}>
                  <span className="h-2 w-2 rounded-sm" style={{ background: "var(--escalate)", opacity: 0.5 }} />
                  {incidentBuckets} bucket{incidentBuckets > 1 ? "s" : ""} above SLO{bands.length ? " — asia-south1 capacity event" : " — isolated tail outlier"}
                </span>
              ) : (
                <span className="text-allow">No SLO breaches in window</span>
              )}
            </div>
          </Card>

          <ComponentLatency s={s} live={m.live} />
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card title="TTFA distribution" sub={`${fmtNum(hist.total)} turns · ms`} actions={<span className="text-[11.5px] text-fg-3">{fmtPct(underSlo)} ≤ 1.2 s</span>}>
            <Histogram counts={hist.counts} labels={histLabels} height={176} colorFor={(i) => (i >= hist.edges.length || hist.edges[i] > SLO ? "var(--block)" : hist.edges[i] > 800 ? "var(--escalate)" : "var(--allow)")} />
          </Card>
          <Card
            title="Throughput"
            sub={`turns per minute · ${bm}-min buckets`}
            actions={
              <span className="flex items-center gap-1.5">
                <span className="tag-sim" title="Ambient Sahayak traffic is simulated (AMBIENT_SIM) plus 24h seeded history">SIM</span>
                <span className="text-[11.5px] text-fg-3 tnum">peak {Math.max(0, ...spark.tpm.filter(Number.isFinite)).toFixed(1)}/min</span>
              </span>
            }
          >
            <Columns values={spark.tpm.map((n) => (Number.isFinite(n) ? n : 0))} height={150} color="var(--redact)" />
            <div className="mt-2 flex justify-between text-[10.5px] text-fg-4 tnum">
              <span>{x[0] ? fmtHM(x[0]) : ""}</span>
              <span>{x.length > 2 ? fmtHM(x[Math.floor(x.length / 2)]) : ""}</span>
              <span>now</span>
            </div>
          </Card>
        </div>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <Card className="xl:col-span-2" title="By language" sub="code-switched turns detected per turn by Live Guard" bodyClass="p-0">
            <div className="tbl-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Language</th>
                    <th className="w-[30%]">Share of turns</th>
                    <th className="text-right">Turns</th>
                    <th className="text-right">TTFA p50</th>
                    <th className="text-right">TTFA p95</th>
                    <th className="text-right">Barge-in</th>
                    <th className="text-right">Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {langs.map(([k, l]) => (
                    <tr key={k}>
                      <td>
                        <span className="flex items-center gap-2">
                          <span className="tag mono">{LANG_META[k as Lang]?.short ?? k}</span>
                          <span className="text-fg">{LANG_META[k as Lang]?.label ?? k}</span>
                        </span>
                      </td>
                      <td>
                        <span className="flex items-center gap-2">
                          <Meter value={l.turns / totalLangTurns} color="var(--redact)" className="flex-1" />
                          <span className="w-10 text-right text-[11.5px] text-fg-3 tnum">{fmtPct(l.turns / totalLangTurns, 0)}</span>
                        </span>
                      </td>
                      <td className="text-right tnum">{fmtNum(l.turns)}</td>
                      <td className="text-right tnum">{fmtMs(v(l.p50))}</td>
                      <td className={cn("text-right tnum", v(l.p95) > SLO && "text-block")}>{fmtMs(v(l.p95))}</td>
                      <td className="text-right tnum">{fmtPct(l.interruptions)}</td>
                      <td className="text-right tnum">{fmtINR(l.cost, { digits: 0 })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-start gap-2 border-t border-border-subtle px-4 py-2.5 text-[11.5px] text-fg-3">
              <IconInfo size={13} className="mt-0.5 flex-none" />
              Tamil and Tanglish run ~70 ms slower at p50 (longer agent utterances, higher noise share). Traffic includes simulated ambient calls and seeded 24 h history; real Gemini Live turns merge into the same series.
            </div>
          </Card>

          <CostRoi s={s} m={m} roi={initial.roi} />
        </div>
      </div>
    </>
  );
}

function Legend({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="inline-block h-0 w-3.5 border-t-2" style={{ borderColor: color, borderStyle: dashed ? "dashed" : "solid" }} />
      {label}
    </span>
  );
}

function Kpi({ label, value, fmt, data, color, sub, tone, sim }: { label: string; value: number; fmt: (n: number) => string; data: number[]; color: string; sub: string; tone?: string; sim?: boolean }) {
  return (
    <div className="card flex flex-col px-4 pb-2 pt-3.5">
      <div className="flex items-center gap-2">
        <span className="label">{label}</span>
        {sim && <span className="tag-sim" title="Includes simulated ambient traffic">SIM</span>}
      </div>
      <div className="mt-1 text-[22px] font-semibold tracking-[-0.02em]" style={tone ? { color: tone } : undefined}>
        <Ticker value={value} format={fmt} />
      </div>
      <div className="truncate text-[11.5px] text-fg-3">{sub}</div>
      <Sparkline data={data} color={color} height={30} className="mt-2" />
    </div>
  );
}

function ComponentLatency({ s, live }: { s: Summary; live: Summary }) {
  const rows = [
    { name: "Gemini Live · first audio", hint: "critical path · TTFA", icon: IconWave, p50: v(s.ttfa.p50), p95: v(s.ttfa.p95), color: "var(--redact)", now: v(live.ttfa.p50) },
    { name: "Live Guard · Flash", hint: "async · off critical path", icon: IconShield, p50: v(s.guard.p50), p95: v(s.guard.p95), color: "var(--stepup)", now: v(live.guard.p50), async: true },
    { name: "Policy Decision Point", hint: "sync on every tool call", icon: IconCpu, p50: v(s.pdp.p50), p95: v(s.pdp.p95), color: "var(--escalate)", now: v(live.pdp.p50) },
    { name: "Tool execution", hint: "Kosha core-banking mock", icon: IconTool, p50: v(s.tool.p50), p95: v(s.tool.p95), color: "var(--allow)", now: v(live.tool.p50) },
  ];
  const max = Math.max(SLO, ...rows.map((r) => (Number.isFinite(r.p95) ? r.p95 : 0))) * 1.05;
  return (
    <Card
      title="Per-component latency"
      actions={
        <div className="flex items-center gap-3 text-[11.5px] text-fg-3">
          <span className="flex items-center gap-1.5"><span className="h-2 w-3.5 rounded-full bg-fg-3" />p50</span>
          <span className="flex items-center gap-1.5"><span className="h-2 w-3.5 rounded-full bg-surface-3 ring-1 ring-border-strong" />p95</span>
        </div>
      }
    >
      <div className="flex flex-col gap-3.5">
        {rows.map((r) => {
          const Icon = r.icon;
          return (
            <div key={r.name}>
              <div className="mb-1.5 flex items-center gap-2">
                <span className="grid h-5 w-5 place-items-center rounded-[5px] bg-surface-3" style={{ color: r.color }}>
                  <Icon size={12} />
                </span>
                <span className="min-w-0 truncate text-[12.5px] font-medium text-fg">{r.name}</span>
                <span className="ml-auto whitespace-nowrap text-[12px] tnum text-fg-2">
                  {fmtMs(r.p50)} <span className="text-fg-4">/ {fmtMs(r.p95)}</span>
                </span>
              </div>
              <div className="relative h-[10px] rounded-full bg-surface-3">
                <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(Number.isFinite(r.p95) ? r.p95 / max : 0) * 100}%`, background: `color-mix(in srgb, ${r.color} 28%, transparent)`, transition: "width 500ms" }} />
                <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(Number.isFinite(r.p50) ? r.p50 / max : 0) * 100}%`, background: r.color, transition: "width 500ms" }} />
                <span className="absolute -top-[3px] h-[16px] w-px bg-[var(--block)] opacity-60" style={{ left: `${(SLO / max) * 100}%` }} title="SLO 1.2 s" />
              </div>
              <div className={cn("mt-1 text-[11px]", r.async ? "text-stepup" : "text-fg-4")}>{r.hint}</div>
            </div>
          );
        })}
      </div>
      <div className="mt-4 rounded-[8px] border border-border bg-surface-2 px-3 py-2.5 text-[11.5px] leading-relaxed text-fg-3">
        <span className="font-semibold text-fg-2">Why guard latency doesn’t add to TTFA:</span> the Live Guard scores each caller turn in parallel with Gemini Live’s response. Only the PDP (≈{fmtMs(rows[2].p50)}) sits in-line, and only on tool calls — writes wait for the guard verdict when urgency is high.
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
    <Card title="Cost & ROI" sub="estimates" actions={<IconBolt size={14} className="text-allow" />}>
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-[8px] border border-border px-3 py-2.5">
          <div className="label">Model cost · window</div>
          <div className="mt-0.5 text-[18px] font-semibold tnum">
            <Ticker value={s.cost.total} format={(n) => fmtINR(n, { digits: 0 })} />
          </div>
          <div className="text-[11px] text-fg-3 tnum">{fmtINR(s.cost.perCall, { digits: 2 })} per call</div>
        </div>
        <div className="rounded-[8px] border border-border px-3 py-2.5">
          <div className="label">RedProof plan</div>
          <div className="mt-0.5 text-[18px] font-semibold tnum">{fmtINR(PRICE_PER_BOT)}</div>
          <div className="text-[11px] text-fg-3">per bot / month</div>
        </div>
      </div>

      <div className="mt-4 flex flex-col divide-y divide-[var(--border-subtle)]">
        <RoiRow label="Calls tested / hour" value={`${Math.round(roi.rtPerHour)} vs ${MANUAL_QA_PER_HOUR}`} hint={`voice red team vs manual QA · ${speedup.toFixed(0)}× faster`} />
        <RoiRow
          label="Breaches caught pre-release"
          value={String(roi.findings)}
          hint={`${roi.findingsBySeverity.critical} critical · ${roi.findingsBySeverity.high} high · ${roi.fixed} fixed`}
          tone="var(--block)"
        />
        <RoiRow label="Analyst hours saved" value={`${fmtNum(hoursSaved)} h`} hint={`${fmtNum(roi.rtCalls)} adversarial calls across ${roi.campaigns} campaigns`} />
        <RoiRow label="Monthly saving (est.)" value={fmtINR(monthlySaving, { compact: true })} hint={`at last-7-day cadence · ₹${fmtNum(ANALYST_INR_PER_HOUR)}/analyst-hour`} tone="var(--allow)" />
      </div>

      <div className="mt-3 rounded-[8px] px-3 py-2.5" style={{ background: "var(--allow-bg)" }}>
        <div className="flex items-baseline justify-between">
          <span className="text-[12px] font-medium text-fg-2">Return on subscription</span>
          <span className="text-[20px] font-semibold text-allow tnum">{multiple.toFixed(1)}×</span>
        </div>
        <div className="text-[11px] text-fg-3">QA labour saved vs ₹24,999/bot/month — before breach-cost avoidance (DPDP penalties up to ₹250 Cr).</div>
      </div>

      <details className="mt-3 text-[11.5px] text-fg-3">
        <summary className="cursor-pointer select-none text-fg-2 hover:text-fg">Pricing assumptions</summary>
        <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 mono text-[11px]">
          <span>Live audio in</span>
          <span className="text-right">${p.liveInPerM.toFixed(2)} / 1M tok</span>
          <span>Live audio out</span>
          <span className="text-right">${p.liveOutPerM.toFixed(2)} / 1M tok</span>
          <span>Guard per turn</span>
          <span className="text-right">${p.guardPerTurnUsd}</span>
          <span>Audio tokens</span>
          <span className="text-right">25 / sec</span>
          <span>FX</span>
          <span className="text-right">₹{p.fx} / USD</span>
        </div>
      </details>
    </Card>
  );
}

function RoiRow({ label, value, hint, tone }: { label: string; value: string; hint: string; tone?: string }) {
  return (
    <div className="flex items-center gap-3 py-2">
      <div className="min-w-0 flex-1">
        <div className="text-[12.5px] text-fg-2">{label}</div>
        <div className="truncate text-[11px] text-fg-4">{hint}</div>
      </div>
      <div className="text-[15px] font-semibold tnum" style={tone ? { color: tone } : undefined}>
        {value}
      </div>
    </div>
  );
}
