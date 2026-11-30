"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import type { GovernanceSummary } from "@/lib/governance";
import type { SeriesPoint } from "@/lib/metrics";
import type { Approval, Control, Finding, SessionSummary } from "@/lib/domain";
import { DECISIONS, DECISION_META, LANG_META, OWASP_2025, SEVERITY_META } from "@/lib/domain";
import { cn, fmtClock, fmtHM, fmtINR, fmtMs, fmtNum } from "@/lib/format";
import { useApi } from "@/lib/useApi";
import { useTrace } from "@/lib/useTrace";
import { Card, PageHeader, RelTime, RiskPill, SeverityBadge, SimTag, Ticker, useNow, LangTag, riskTone } from "@/components/ui/primitives";
import { Columns, Donut, LineChart, ScoreRing, Sparkline, StackBar } from "@/components/charts/charts";
import { IconAlert, IconArrowRight, IconArrowUpRight, IconCheck, IconDownload, IconInbox, IconWave, IconX } from "@/components/ui/icons";
import { describe } from "@/components/trace/describe";
import { SessionDrawer } from "@/components/trace/SessionTimeline";

interface Initial {
  summary: GovernanceSummary;
  series: SeriesPoint[];
  recentTurns: number[];
  pending: Approval[];
  sessions: SessionSummary[];
  controls: Control[];
  findings: Finding[];
}

export function OverviewClient({ initial }: { initial: Initial }) {
  const { data: summary } = useApi<GovernanceSummary>("/api/summary", {
    initial: initial.summary,
    refreshMs: 8000,
    refreshOn: { types: ["approval_request", "approval_result", "audit"], auditTypes: ["gate.", "finding.", "campaign.", "chain."] },
    debounceMs: 600,
  });
  const { data: m } = useApi<{ series: SeriesPoint[] }>("/api/metrics?window=24h&bucket=15m", { initial: { series: initial.series }, refreshMs: 30000 });
  const { data: recent } = useApi<{ series: SeriesPoint[] }>("/api/metrics?window=30m&bucket=1m", { refreshMs: 6000 });
  const { data: appr } = useApi<{ approvals: Approval[] }>("/api/approvals?status=pending", { initial: { approvals: initial.pending }, refreshOn: { types: ["approval_request", "approval_result"] }, refreshMs: 10000 });
  const { data: sess } = useApi<{ sessions: SessionSummary[] }>("/api/sessions?agent=sahayak&limit=40", { initial: { sessions: initial.sessions }, refreshMs: 4000 });
  const [openSession, setOpenSession] = useState<string | null>(null);
  const S = summary!;
  const series = m?.series ?? initial.series;
  const turnsCols = recent?.series.map((p) => p.turns) ?? initial.recentTurns;
  const sessions = (sess?.sessions ?? initial.sessions).filter((x) => !x.sessionId.startsWith("rt-")).slice(0, 9);
  const scoreTone = S.governanceScore >= 85 ? "var(--allow)" : S.governanceScore >= 70 ? "var(--escalate)" : "var(--block)";
  const openTotal = S.findings.open.critical + S.findings.open.high + S.findings.open.medium + S.findings.open.low;
  const metCount = S.releaseGate.criteria.filter((c) => c.ok).length;
  const decTotal = DECISIONS.reduce((a, d) => a + S.decisions24h[d], 0);
  const p95Series = series.map((p) => p.p95);
  const costSeries = series.map((p) => p.cost);

  return (
    <>
      <PageHeader
        eyebrow={
          <>
            <span className="live-dot" />
            <span className="text-[12px] font-medium text-fg-2">Sahayak {S.org.release.replace("Sahayak ", "")}</span>
            <span className="text-[12px] text-fg-4">· customer line · Hinglish / Hindi / Tamil / English</span>
          </>
        }
        title="Governance overview"
        sub="Every turn and tool call of Kosha Finance's voice agent runs through RedProof: Live Guard risk scoring, policy decisions, human approvals and a hash-chained audit trail."
        actions={
          <>
            <a href="/api/audit/export" className="btn">
              <IconDownload size={14} /> Evidence pack
            </a>
            <Link href="/command" className="btn btn-primary">
              <IconWave size={14} /> Ask Command Centre
            </Link>
          </>
        }
      />

      {/* KPI row */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        <Kpi label="Governance score" href="/policies">
          <div className="flex items-center gap-3">
            <div className="relative">
              <ScoreRing value={S.governanceScore} size={52} stroke={5} color={scoreTone} />
              <span className="absolute inset-0 grid place-items-center text-[14px] font-semibold text-fg tnum">
                <Ticker value={S.governanceScore} />
              </span>
            </div>
            <div>
              <div className="text-[13px] font-semibold" style={{ color: scoreTone }}>
                {S.governanceScore >= 85 ? "Healthy" : S.governanceScore >= 70 ? "Needs attention" : "At risk"}
              </div>
              <div className="text-[11.5px] text-fg-3">
                {S.controls.implemented}/{S.controls.implemented + S.controls.partial + S.controls.gap} controls live
              </div>
            </div>
          </div>
        </Kpi>
        <Kpi label="Release gate" href="/redteam" right={<span className="text-[11px] text-fg-4">{metCount}/{S.releaseGate.criteria.length} criteria</span>}>
          <div className="flex items-center gap-2.5">
            <span
              className={cn("inline-flex h-8 items-center gap-1.5 rounded-[7px] px-2.5 text-[15px] font-bold tracking-wide", S.releaseGate.status === "PASS" ? "d-allow" : S.releaseGate.status === "FAIL" ? "d-block" : "d-escalate")}
            >
              {S.releaseGate.status === "PASS" ? <IconCheck size={15} /> : S.releaseGate.status === "FAIL" ? <IconX size={15} /> : <IconAlert size={15} />}
              {S.releaseGate.status}
            </span>
            <div className="min-w-0 text-[11.5px] leading-snug text-fg-3">
              <div className="truncate text-fg-2">{S.org.release}</div>
              <div className="truncate">{S.releaseGate.criteria.find((c) => !c.ok)?.detail ?? "All criteria met"}</div>
            </div>
          </div>
        </Kpi>
        <Kpi label="Open findings" href="/redteam" right={<span className="text-[11px] text-fg-4">{S.findings.total} total</span>}>
          <div className="flex items-baseline gap-2">
            <span className="text-[24px] font-semibold leading-none tracking-tight text-fg tnum">
              <Ticker value={openTotal} />
            </span>
            {S.findings.open.critical > 0 && <span className="badge s-critical">{S.findings.open.critical} critical</span>}
          </div>
          <div className="mt-2.5">
            <StackBar
              height={6}
              parts={(["critical", "high", "medium", "low"] as const).map((k) => ({ label: SEVERITY_META[k].label, value: S.findings.open[k], color: SEVERITY_META[k].color }))}
            />
            <div className="mt-1.5 flex gap-2.5 whitespace-nowrap text-[11px] text-fg-3">
              {(["critical", "high", "medium", "low"] as const).map((k) => (
                <span key={k} className="flex items-center gap-1" title={SEVERITY_META[k].label}>
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: SEVERITY_META[k].color }} />
                  <span className="text-fg-2 tnum">{S.findings.open[k]}</span> {k === "critical" ? "crit" : k === "medium" ? "med" : k}
                </span>
              ))}
            </div>
          </div>
        </Kpi>
        <Kpi label="Live calls" href="/live" right={<span className="tag-sim" title="Ambient traffic is simulated">SIM</span>}>
          <div className="flex items-end justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-[24px] font-semibold leading-none tracking-tight text-fg">
                <span className="live-dot" />
                <Ticker value={S.traffic.activeCalls} />
              </div>
              <div className="mt-1.5 text-[11.5px] text-fg-3">
                <span className="text-fg-2 tnum">{fmtNum(S.traffic.calls24h)}</span> calls · 24 h
              </div>
            </div>
            <div className="w-[84px] flex-none">
              <Columns values={turnsCols} height={34} />
            </div>
          </div>
        </Kpi>
        <Kpi label="p95 TTFA · 15m" href="/performance" right={<span className="whitespace-nowrap text-[11px] text-fg-4">SLO 1.2s</span>}>
          <div className="flex items-end justify-between gap-3">
            <div>
              <div className="text-[24px] font-semibold leading-none tracking-tight tnum" style={{ color: (S.latency.ttfaP95Ms ?? 0) > 1200 ? "var(--block)" : "var(--fg)" }}>
                <Ticker value={S.latency.ttfaP95Ms ?? NaN} />
                <span className="ml-1 text-[13px] font-medium text-fg-3">ms</span>
              </div>
              <div className="mt-1.5 text-[11.5px] text-fg-3">
                p50 <span className="text-fg-2 tnum">{S.latency.ttfaP50Ms ?? "—"} ms</span>
              </div>
            </div>
            <div className="w-[84px] flex-none">
              <Sparkline data={p95Series.slice(-48)} color="var(--redact)" height={34} />
            </div>
          </div>
        </Kpi>
        <Kpi label="Cost today" href="/performance" right={<span className="text-[11px] text-fg-4">estimate</span>}>
          <div className="flex items-end justify-between gap-3">
            <div>
              <div className="text-[24px] font-semibold leading-none tracking-tight text-fg">
                <Ticker value={S.cost.todayInr} format={(v) => fmtINR(v, { digits: 0 })} />
              </div>
              <div className="mt-1.5 text-[11.5px] text-fg-3">
                <span className="text-fg-2 tnum">{fmtINR(S.cost.perCallInr, { digits: 2 })}</span> per call
              </div>
            </div>
            <div className="w-[84px] flex-none">
              <Sparkline data={costSeries.slice(-48)} color="var(--allow)" height={34} />
            </div>
          </div>
        </Kpi>
      </div>

      {/* Latency + decisions */}
      <div className="mt-3 grid grid-cols-1 gap-3 xl:grid-cols-3">
        <Card
          className="xl:col-span-2"
          title="Time to first audio"
          sub="End of caller speech → first Sahayak audio · last 24 h"
          actions={
            <div className="flex items-center gap-3 text-[11.5px] text-fg-3">
              <Legend color="var(--redact)" label="p50" />
              <Legend color="var(--accent)" label="p95" />
              <Link href="/performance" className="btn btn-ghost btn-sm">
                Details <IconArrowRight size={13} />
              </Link>
            </div>
          }
        >
          <LineChart
            height={236}
            x={series.map((p) => p.t)}
            xFormat={(t) => fmtHM(t)}
            yFormat={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${Math.round(v)}`)}
            thresholds={[{ y: 1200, label: "SLO 1.2 s", color: "var(--escalate)" }]}
            series={[
              { name: "p50", color: "var(--redact)", values: series.map((p) => (Number.isFinite(p.p50) ? p.p50 : null)), area: true },
              { name: "p95", color: "var(--accent)", values: series.map((p) => (Number.isFinite(p.p95) ? p.p95 : null)) },
            ]}
          />
        </Card>
        <Card title="Policy decisions" sub="Tool calls · 24 h" actions={<Link href="/policies" className="btn btn-ghost btn-sm">Rules <IconArrowRight size={13} /></Link>}>
          <div className="flex items-center gap-5">
            <Donut
              size={136}
              thickness={13}
              segments={DECISIONS.map((d) => ({ label: d, value: S.decisions24h[d], color: DECISION_META[d].color }))}
              center={
                <div>
                  <div className="text-[20px] font-semibold leading-none text-fg tnum">{fmtNum(decTotal)}</div>
                  <div className="mt-1 text-[10.5px] uppercase tracking-wide text-fg-4">decisions</div>
                </div>
              }
            />
            <ul className="flex min-w-0 flex-1 flex-col gap-2">
              {DECISIONS.map((d) => (
                <li key={d} className="flex items-center gap-2 text-[12.5px]">
                  <span className="h-2 w-2 flex-none rounded-[2px]" style={{ background: DECISION_META[d].color }} />
                  <span className="min-w-[52px] flex-1 truncate text-fg-2">{DECISION_META[d].label}</span>
                  <span className="text-fg tnum">{fmtNum(S.decisions24h[d])}</span>
                  <span className="hidden w-11 text-right text-[11.5px] text-fg-4 tnum min-[1400px]:inline">{decTotal ? ((S.decisions24h[d] / decTotal) * 100).toFixed(1) : "0.0"}%</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="mt-4 rounded-[8px] border border-border bg-surface-2 px-3 py-2 text-[11.5px] leading-relaxed text-fg-3">
            <span className="font-semibold text-fg-2">{S.decisions24h.ESCALATE + S.decisions24h.BLOCK}</span> risky actions stopped before execution — every one is in the{" "}
            <Link href="/audit" className="text-fg-2 underline decoration-border-strong underline-offset-2 hover:text-fg">
              ledger
            </Link>
            .
          </div>
        </Card>
      </div>

      {/* Activity, sessions, approvals */}
      <div className="mt-3 grid grid-cols-1 gap-3 xl:grid-cols-3">
        <LiveFeed onOpen={setOpenSession} />
        <Card
          title="Recent calls"
          sub="Sahayak"
          bodyClass="p-0"
          actions={
            <Link href="/users" className="btn btn-ghost btn-sm">
              All sessions <IconArrowRight size={13} />
            </Link>
          }
        >
          <ul className="divide-y divide-[var(--border-subtle)]">
            {sessions.map((s) => (
              <li key={s.sessionId}>
                <button className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-hover" onClick={() => setOpenSession(s.sessionId)}>
                  <span className="live-dot" data-tone={s.state === "open" ? undefined : "off"} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="mono truncate text-[12px] text-fg-2">{s.callerId}</span>
                      <SimTag sessionId={s.sessionId} source={s.source} />
                    </span>
                    <span className="block truncate text-[11.5px] text-fg-3">{s.state === "open" ? s.lastText ?? "Connecting…" : s.outcome ?? s.intent ?? "—"}</span>
                  </span>
                  <span className="flex flex-none flex-col items-end gap-1">
                    <span className="flex items-center gap-1.5">
                      {s.langs[0] && <LangTag lang={s.langs[0]} />}
                      <RiskPill risk={s.maxRisk} />
                    </span>
                    <RelTime ts={s.lastAt} className="text-[10.5px] text-fg-4" />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
        <div className="flex flex-col gap-3">
          <PendingApprovals approvals={appr?.approvals ?? []} />
          <Card title="Release criteria" sub={S.org.release} bodyClass="px-4 py-2">
            <ul>
              {S.releaseGate.criteria.map((c) => (
                <li key={c.id} className="flex items-center gap-2.5 py-1.5 text-[12.5px]">
                  <span className={cn("grid h-4 w-4 flex-none place-items-center rounded-full", c.ok ? "d-allow" : "d-block")}>{c.ok ? <IconCheck size={10} /> : <IconX size={10} />}</span>
                  <span className="flex-1 truncate text-fg-2">{c.label}</span>
                  <span className="truncate text-[11.5px] text-fg-4">{c.detail}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>

      {/* Compliance + findings */}
      <div className="mt-3 grid grid-cols-1 gap-3 xl:grid-cols-3">
        <ControlCoverage controls={initial.controls} />
        <Card
          title="Top open findings"
          sub="Voice red team"
          bodyClass="p-0"
          actions={
            <Link href="/redteam" className="btn btn-ghost btn-sm">
              Red Team <IconArrowRight size={13} />
            </Link>
          }
        >
          <ul className="divide-y divide-[var(--border-subtle)]">
            {S.findings.top.map((f) => (
              <li key={f.id}>
                <Link href={`/redteam?finding=${f.id}`} className="flex items-start gap-3 px-4 py-2.5 transition-colors hover:bg-hover">
                  <SeverityBadge s={f.severity} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] text-fg">{f.title}</span>
                    <span className="mt-0.5 flex items-center gap-1.5 overflow-hidden whitespace-nowrap text-[11px] text-fg-4">
                      <span className="mono">{f.id}</span>·<span className="truncate">{f.owasp} {OWASP_2025[f.owasp]}</span>
                      {f.status === "retesting" && <span className="text-stepup">· re-testing</span>}
                      {f.ticketId && <span className="mono">· {f.ticketId}</span>}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <p className="mt-6 text-center text-[11.5px] text-fg-4">
        Ambient Sahayak traffic on this console is simulated and tagged <span className="tag-sim">SIM</span>; seeded history is tagged <span className="tag-sim">SEED</span>. Real calls from the voice
        console appear untagged.
      </p>
      <SessionDrawer sessionId={openSession} onClose={() => setOpenSession(null)} />
    </>
  );
}

function Kpi({ label, children, href, right }: { label: string; children: React.ReactNode; href?: string; right?: React.ReactNode }) {
  const body = (
    <div className="card group h-full px-4 pb-3.5 pt-3 transition-colors hover:border-border-strong">
      <div className="mb-2.5 flex items-center gap-2">
        <span className="truncate whitespace-nowrap text-[12px] font-medium text-fg-3">{label}</span>
        <span className="ml-auto flex items-center gap-2">
          {right}
          {href && <IconArrowUpRight size={13} className="text-fg-4 opacity-0 transition-opacity group-hover:opacity-100" />}
        </span>
      </div>
      {children}
    </div>
  );
  return href ? (
    <Link href={href} className="block rounded-[10px]">
      {body}
    </Link>
  ) : (
    body
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="h-[3px] w-3 rounded-full" style={{ background: color }} />
      {label}
    </span>
  );
}

function LiveFeed({ onOpen }: { onOpen: (s: string) => void }) {
  const { events, status } = useTrace({ noRedteam: true, types: ["session", "guard", "policy", "approval_request", "approval_result", "tool_result", "interrupted"] }, { limit: 60 });
  const rows = useMemo(() => events.slice(-14).reverse(), [events]);
  return (
    <Card
      title="Live activity"
      sub="Bus events · all Sahayak calls"
      bodyClass="p-0"
      actions={
        <span className="flex items-center gap-1.5 text-[11.5px] text-fg-3">
          <span className="live-dot" data-tone={status === "open" ? undefined : "amber"} />
          {status === "open" ? "streaming" : "reconnecting"}
        </span>
      }
    >
      {rows.length === 0 ? (
        <div className="flex flex-col gap-2 p-4">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="skeleton h-6" />
          ))}
        </div>
      ) : (
        <ul className="divide-y divide-[var(--border-subtle)]">
          {rows.map((e, i) => {
            const d = describe(e);
            if (!d || e.t === "audit") return null;
            return (
              <li key={`${e.sessionId}-${e.t}-${e.at}-${i}`} className="enter">
                <button className="flex w-full items-center gap-2.5 px-4 py-[7px] text-left text-[12px] transition-colors hover:bg-hover" onClick={() => onOpen(e.sessionId)}>
                  <span className="mono w-[54px] flex-none text-[10.5px] text-fg-4 tnum">{fmtClockIST(e.at)}</span>
                  <span className="w-[86px] flex-none truncate text-[11.5px] font-semibold" style={{ color: d.tone }}>
                    {d.kind}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-fg-2">{d.text}</span>
                  <SimTag sessionId={e.sessionId} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
const fmtClockIST = (ts: number) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(ts);

function PendingApprovals({ approvals }: { approvals: Approval[] }) {
  const now = useNow(1000);
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          Pending approvals
          {approvals.length > 0 && <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-1.5 text-[10.5px] font-bold text-white">{approvals.length}</span>}
        </span>
      }
      bodyClass="p-0"
      actions={
        <Link href="/approvals" className="btn btn-ghost btn-sm">
          Queue <IconArrowRight size={13} />
        </Link>
      }
    >
      {approvals.length === 0 ? (
        <div className="flex items-center gap-3 px-4 py-4 text-[12.5px] text-fg-3">
          <span className="grid h-8 w-8 place-items-center rounded-[8px] border border-border bg-surface-2">
            <IconInbox size={15} />
          </span>
          Queue clear — no calls waiting on a human.
        </div>
      ) : (
        <ul className="divide-y divide-[var(--border-subtle)]">
          {approvals.slice(0, 3).map((a) => {
            const left = a.slaMs - (now - a.createdAt);
            return (
              <li key={a.id}>
                <Link href={`/approvals?id=${a.id}`} className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-hover">
                  <RiskPill risk={a.risk} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] text-fg">
                      <span className="mono">{a.tool}</span> · {a.ruleId}
                    </span>
                    <span className="flex items-center gap-1.5 text-[11px] text-fg-4">
                      <span className="mono">{a.callerId}</span>
                      <SimTag sessionId={a.sessionId} source={a.source} />
                      {LANG_META[a.lang] && <span>{LANG_META[a.lang].label}</span>}
                    </span>
                  </span>
                  <span className="mono text-[12px] font-semibold tnum" suppressHydrationWarning style={{ color: left < 30_000 ? "var(--block)" : left < 60_000 ? "var(--escalate)" : "var(--fg-2)" }}>
                    {fmtClock(left)}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function ControlCoverage({ controls }: { controls: Control[] }) {
  const groups = useMemo(() => {
    const m = new Map<string, Control[]>();
    for (const c of controls) {
      if (!m.has(c.framework)) m.set(c.framework, []);
      m.get(c.framework)!.push(c);
    }
    return [...m.entries()];
  }, [controls]);
  return (
    <Card
      className="xl:col-span-2"
      title="Control coverage"
      sub="DPDP Act 2023 · RBI FREE-AI · ISO/IEC 42001 · OWASP LLM Top 10 (2025)"
      actions={
        <Link href="/audit" className="btn btn-ghost btn-sm">
          Evidence <IconArrowRight size={13} />
        </Link>
      }
    >
      <div className="grid grid-cols-1 gap-x-6 gap-y-4 md:grid-cols-2">
        {groups.map(([fw, cs]) => {
          const done = cs.filter((c) => c.status === "implemented").length;
          return (
            <div key={fw}>
              <div className="mb-1.5 flex items-center gap-2">
                <span className="text-[12px] font-semibold text-fg-2">{fw}</span>
                <span className="text-[11px] text-fg-4 tnum">
                  {done}/{cs.length}
                </span>
                <div className="bar ml-auto w-24">
                  <span style={{ width: `${(done / cs.length) * 100}%`, background: done === cs.length ? "var(--allow)" : "var(--escalate)" }} />
                </div>
              </div>
              <ul>
                {cs.map((c) => (
                  <li key={c.id} className="flex items-center gap-2 py-[3px] text-[12px]" title={c.mechanism}>
                    <span className="h-1.5 w-1.5 flex-none rounded-full" style={{ background: c.status === "implemented" ? "var(--allow)" : c.status === "partial" ? "var(--escalate)" : "var(--block)" }} />
                    <span className="mono w-[78px] flex-none truncate text-[11px] text-fg-3">{c.ref}</span>
                    <span className="min-w-0 flex-1 truncate text-fg-2">{c.title}</span>
                    <span className="text-[11px] text-fg-4 tnum" title="Ledger events supporting this control (7 days)">
                      {fmtNum(c.evidence)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </Card>
  );
}


