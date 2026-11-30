"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { GovernanceSummary } from "@/lib/governance";
import type { SeriesPoint } from "@/lib/metrics";
import type { Approval, Control, Finding, SessionSummary } from "@/lib/domain";
import { DECISIONS, DECISION_META, LANG_META, OWASP_2025, SEVERITY_META } from "@/lib/domain";
import type { MaterialIconName } from "@/lib/material-icons";
import { cn, fmtClock, fmtHM, fmtINR, fmtNum } from "@/lib/format";
import { useApi } from "@/lib/useApi";
import { useTrace } from "@/lib/useTrace";
import { RelTime, Ticker, useNow } from "@/components/ui/primitives";
import { MIcon } from "@/components/ui/MIcon";
import { Columns, Donut, LineChart, Sparkline } from "@/components/charts/charts";
import { describe, eventKey } from "@/components/trace/describe";
import { SessionDrawer } from "@/components/trace/SessionTimeline";
import { EASE, EmptyState, IconTile, MoreLink, PageHead, Panel, RiskMeter, Ring, SimChip, SourceChip, TONE, ToneChip } from "@/components/console/kit";

interface Initial {
  summary: GovernanceSummary;
  series: SeriesPoint[];
  recentTurns: number[];
  pending: Approval[];
  sessions: SessionSummary[];
  controls: Control[];
  findings: Finding[];
}

const SEV_ORDER = ["critical", "high", "medium", "low"] as const;
const SEV_COLOR = { critical: "#C5221F", high: "var(--g-red)", medium: "var(--g-yellow)", low: "var(--outline)" } as const;
// Chart palette: Google colours for decisions (status text colours are too dark for fills).
const DEC_COLOR = { ALLOW: "var(--g-green)", REDACT: "var(--g-blue)", STEP_UP: "#A142F4", ESCALATE: "var(--g-yellow)", BLOCK: "var(--g-red)" } as const;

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
  const sessions = (sess?.sessions ?? initial.sessions).filter((x) => !x.sessionId.startsWith("rt-")).slice(0, 6);
  const openTotal = SEV_ORDER.reduce((a, k) => a + S.findings.open[k], 0);
  const metCount = S.releaseGate.criteria.filter((c) => c.ok).length;
  const decTotal = DECISIONS.reduce((a, d) => a + S.decisions24h[d], 0);
  const p95Series = series.map((p) => p.p95).filter((v) => Number.isFinite(v));
  const costSeries = series.map((p) => p.cost).filter((v) => Number.isFinite(v));
  const p95 = S.latency.ttfaP95Ms;

  return (
    <>
      <PageHead
        eyebrow={
          <span className="truncate">
            {S.org.release} · Customer line · Hinglish, Hindi, Tamil, English
          </span>
        }
        title="Governance overview"
        description="Every turn and tool call of Kosha Finance's voice agent runs through RedProof: Live Guard risk scoring, policy decisions, human approvals and a hash-chained audit trail."
        actions={
          <>
            <a href="/api/audit/export" className="btn btn-outline">
              <MIcon name="download" size={18} /> Evidence pack
            </a>
            <Link href="/command" className="btn btn-primary">
              <MIcon name="graphic_eq" size={18} /> Ask Command Centre
            </Link>
          </>
        }
      />

      {/* ---------------------------------------------------------------- KPI band */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <GovernanceTile S={S} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:col-span-8 xl:grid-cols-6">
          {/* release gate */}
          <Tile className="xl:col-span-3" icon="rocket_launch" label="Release gate" href="/redteam" delay={0.04} right={<span className="text-[12px] text-[var(--muted)] tnum">{metCount}/{S.releaseGate.criteria.length} criteria met</span>}>
            <div className="flex items-center gap-3">
              <GateChip status={S.releaseGate.status} />
              <span className="truncate text-[14px] text-[var(--on-surface-var)]">{S.org.release}</span>
            </div>
            <p className="mt-4 line-clamp-2 text-[14px] leading-5 text-[var(--on-surface-var)]">{S.releaseGate.reason || (S.releaseGate.criteria.find((c) => !c.ok)?.detail ?? "All release criteria are met.")}</p>
            <div className="mt-auto flex items-center gap-1.5 pt-3 text-[12px] text-[var(--muted)]">
              <MIcon name="person" size={16} />
              <span className="truncate">
                Set by <span className="mono">{S.releaseGate.setBy}</span> · <RelTime ts={Date.parse(S.releaseGate.at)} />
              </span>
            </div>
          </Tile>
          {/* findings */}
          <Tile className="xl:col-span-3" icon="target" label="Open findings" href="/redteam" delay={0.08} right={<span className="text-[12px] text-[var(--muted)] tnum">{S.findings.total} total</span>}>
            <div className="flex items-baseline gap-3">
              <span className="text-[36px] leading-[44px] text-[var(--on-surface)] tnum">
                <Ticker value={openTotal} />
              </span>
              {S.findings.open.critical > 0 && <ToneChip tone="error" icon="report">{S.findings.open.critical} critical</ToneChip>}
            </div>
            <div className="mt-3 flex h-2 w-full gap-[3px] overflow-hidden rounded-full">
              {SEV_ORDER.filter((k) => S.findings.open[k] > 0).map((k) => (
                <motion.span key={k} className="h-full rounded-full" style={{ background: SEV_COLOR[k] }} initial={{ flexGrow: 0 }} animate={{ flexGrow: S.findings.open[k] }} transition={{ duration: 0.7, ease: EASE }} />
              ))}
              {openTotal === 0 && <span className="h-full flex-1 rounded-full bg-[var(--surface-2x)]" />}
            </div>
            <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-[var(--muted)]">
              {SEV_ORDER.map((k) => (
                <span key={k} className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ background: SEV_COLOR[k] }} />
                  {SEVERITY_META[k].label} <span className="font-medium text-[var(--on-surface)] tnum">{S.findings.open[k]}</span>
                </span>
              ))}
            </div>
          </Tile>
          {/* live calls */}
          <Tile className="xl:col-span-2" icon="phone_in_talk" label="Live calls" href="/live" delay={0.12} right={<SimChip title="Ambient traffic is simulated" />}>
            <div className="flex items-center gap-2.5 text-[36px] leading-[44px] text-[var(--on-surface)]">
              <Ticker value={S.traffic.activeCalls} />
              <span className="live-dot" />
            </div>
            <div className="mt-1 text-[12px] text-[var(--muted)]">
              <span className="text-[var(--on-surface-var)] tnum">{fmtNum(S.traffic.calls24h)}</span> calls in 24 h
            </div>
            <div className="mt-3">
              <Columns values={turnsCols} height={32} color="color-mix(in srgb, var(--g-blue) 35%, transparent)" />
            </div>
          </Tile>
          {/* p95 */}
          <Tile className="xl:col-span-2" icon="timer" label="p95 time to first audio" href="/performance" delay={0.16}>
            <div className="flex items-baseline gap-1 leading-[44px]">
              <span className="text-[36px] tnum" style={{ color: (p95 ?? 0) > 1200 ? "var(--error)" : "var(--on-surface)" }}>
                <Ticker value={p95 ?? NaN} />
              </span>
              <span className="text-[16px] text-[var(--muted)]">ms</span>
            </div>
            <div className="mt-1 flex items-center gap-2 text-[12px] text-[var(--muted)]">
              <span>
                p50 <span className="text-[var(--on-surface-var)] tnum">{S.latency.ttfaP50Ms ?? "—"} ms</span>
              </span>
              <span>·</span>
              <span>SLO 1.2 s</span>
            </div>
            <div className="mt-3">
              <Sparkline data={p95Series.slice(-48)} color="var(--g-blue)" height={32} strokeWidth={2} />
            </div>
          </Tile>
          {/* cost */}
          <Tile className="xl:col-span-2" icon="payments" label="Cost today" href="/performance" delay={0.2} right={<span className="text-[12px] text-[var(--muted)]">estimate</span>}>
            <div className="text-[36px] leading-[44px] text-[var(--on-surface)]">
              <Ticker value={S.cost.todayInr} format={(v) => fmtINR(v, { digits: 0 })} />
            </div>
            <div className="mt-1 text-[12px] text-[var(--muted)]">
              <span className="text-[var(--on-surface-var)] tnum">{fmtINR(S.cost.perCallInr, { digits: 2 })}</span> per call
            </div>
            <div className="mt-3">
              <Sparkline data={costSeries.slice(-48)} color="var(--g-green)" height={32} strokeWidth={2} />
            </div>
          </Tile>
        </div>
      </div>

      {/* ---------------------------------------------------------------- charts */}
      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Panel
          className="xl:col-span-8"
          icon="monitoring"
          title="Time to first audio"
          sub="End of caller speech to first Sahayak audio · last 24 h"
          delay={0.1}
          actions={
            <div className="flex items-center gap-4">
              <Legend color="var(--g-blue)" label="p50" />
              <Legend color="var(--tertiary)" label="p95" />
              <span className="hidden sm:block">
                <MoreLink href="/performance">Details</MoreLink>
              </span>
            </div>
          }
        >
          <LineChart
            height={260}
            x={series.map((p) => p.t)}
            xFormat={(t) => fmtHM(t)}
            yFormat={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${Math.round(v)}`)}
            thresholds={[{ y: 1200, label: "SLO 1.2 s", color: "var(--g-red)" }]}
            series={[
              { name: "p50", color: "var(--g-blue)", values: series.map((p) => (Number.isFinite(p.p50) ? p.p50 : null)), area: true, width: 2 },
              { name: "p95", color: "var(--tertiary)", values: series.map((p) => (Number.isFinite(p.p95) ? p.p95 : null)), width: 2 },
            ]}
          />
        </Panel>
        <Panel className="xl:col-span-4" icon="policy" title="Policy decisions" sub="Checked before any tool runs · 24 h" delay={0.14} actions={<MoreLink href="/policies">Rules</MoreLink>}>
          <div className="flex items-center gap-6">
            <Donut
              size={152}
              thickness={16}
              segments={DECISIONS.map((d) => ({ label: d, value: S.decisions24h[d], color: DEC_COLOR[d] }))}
              center={
                <div>
                  <div className="text-[28px] leading-9 text-[var(--on-surface)] tnum">{fmtNum(decTotal)}</div>
                  <div className="text-[12px] text-[var(--muted)]">decisions</div>
                </div>
              }
            />
            <ul className="flex min-w-0 flex-1 flex-col gap-3">
              {DECISIONS.map((d) => (
                <li key={d} className="flex items-center gap-2.5 text-[14px]">
                  <span className="h-2.5 w-2.5 flex-none rounded-full" style={{ background: DEC_COLOR[d] }} />
                  <span className="min-w-0 flex-1 truncate text-[var(--on-surface-var)]">{DECISION_META[d].label}</span>
                  <span className="text-[var(--on-surface)] tnum">{fmtNum(S.decisions24h[d])}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="mt-6 flex items-start gap-3 rounded-[16px] bg-[var(--rp-nest,var(--surface-1))] p-4">
            <MIcon name="verified_user" size={20} className="mt-px text-[var(--primary)]" />
            <p className="text-[14px] leading-5 text-[var(--on-surface-var)]">
              <b className="font-medium text-[var(--on-surface)] tnum">{fmtNum(S.decisions24h.ESCALATE + S.decisions24h.BLOCK)}</b> risky actions were stopped before execution. Every one is in the{" "}
              <Link href="/audit" className="font-medium text-[var(--primary)] hover:underline">
                audit ledger
              </Link>
              .
            </p>
          </div>
        </Panel>
      </div>

      {/* ---------------------------------------------------------------- activity + queue */}
      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-12">
        <LiveFeed onOpen={setOpenSession} />
        <div className="flex min-w-0 flex-col gap-4 xl:col-span-5">
          <PendingApprovals approvals={appr?.approvals ?? []} />
          <ReleaseCriteria S={S} />
        </div>
      </div>

      {/* ---------------------------------------------------------------- calls + findings */}
      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Panel className="xl:col-span-7" icon="headset_mic" title="Recent calls" sub="Sahayak · customer line" bodyClass="pb-3" actions={<MoreLink href="/users">All sessions</MoreLink>}>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th className="!pl-6">Caller</th>
                  <th>Latest</th>
                  <th>Language</th>
                  <th>Risk</th>
                  <th className="!pr-6 text-right">When</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.sessionId} data-click onClick={() => setOpenSession(s.sessionId)}>
                    <td className="!pl-6">
                      <span className="flex items-center gap-2.5">
                        <span className="live-dot" data-tone={s.state === "open" ? undefined : "off"} />
                        <span className="mono text-[13px] text-[var(--on-surface)]">{s.callerId}</span>
                        <SourceChip sessionId={s.sessionId} source={s.source} />
                      </span>
                    </td>
                    <td className="max-w-[260px] truncate text-[var(--muted)]">{s.state === "open" ? s.lastText ?? "Connecting…" : s.outcome ?? s.intent ?? "—"}</td>
                    <td>{s.langs[0] ? <span className="text-[var(--on-surface-var)]">{LANG_META[s.langs[0]]?.label ?? s.langs[0]}</span> : <span className="text-[var(--faint)]">—</span>}</td>
                    <td>
                      <RiskMeter risk={s.maxRisk} />
                    </td>
                    <td className="!pr-6 text-right">
                      <RelTime ts={s.lastAt} className="text-[12px] text-[var(--muted)]" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel className="xl:col-span-5" icon="target" tone="error" title="Top open findings" sub="Voice red team" bodyClass="px-3 pb-3" actions={<MoreLink href="/redteam">Red Team</MoreLink>}>
          {S.findings.top.length === 0 ? (
            <EmptyState icon="task_alt" tone="success" title="No open findings" body="Every red-team finding is fixed or accepted." />
          ) : (
            <ul>
              {S.findings.top.map((f) => (
                <li key={f.id}>
                  <Link href={`/redteam?finding=${f.id}`} className="flex items-start gap-3 rounded-[16px] px-3 py-3 transition-colors hover:bg-[var(--rp-nest,var(--surface-1))]">
                    <SevChip s={f.severity} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] leading-5 text-[var(--on-surface)]">{f.title}</span>
                      <span className="mt-0.5 flex items-center gap-1.5 overflow-hidden whitespace-nowrap text-[12px] leading-4 text-[var(--muted)]">
                        <span className="mono">{f.id}</span>
                        <span>·</span>
                        <span className="truncate">
                          {f.owasp} {OWASP_2025[f.owasp]}
                        </span>
                        {f.status === "retesting" && <span className="text-[var(--tertiary)]">· re-testing</span>}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <ControlCoverage controls={initial.controls} />

      <p className="mx-auto mt-8 max-w-[760px] text-center text-[12px] leading-6 text-[var(--muted)]">
        Ambient Sahayak traffic on this console is simulated and tagged <SimChip />, seeded history is tagged <SimChip label="SEED" />, real calls from the voice console appear untagged.
      </p>
      <SessionDrawer sessionId={openSession} onClose={() => setOpenSession(null)} />
    </>
  );
}

/* ================================================================== tiles */
function Tile({ icon, label, href, right, children, className, delay = 0 }: { icon: MaterialIconName; label: string; href?: string; right?: React.ReactNode; children: React.ReactNode; className?: string; delay?: number }) {
  const body = (
    <div className="group flex h-full flex-col p-6">
      <div className="mb-4 flex items-center gap-2">
        <MIcon name={icon} size={20} className="text-[var(--muted)]" />
        <span className="truncate text-[14px] font-medium leading-5 text-[var(--on-surface-var)]">{label}</span>
        <span className="ml-auto flex items-center gap-2">
          {right}
          {href && <MIcon name="arrow_outward" size={18} className="text-[var(--muted)] opacity-0 transition-opacity group-hover:opacity-100" />}
        </span>
      </div>
      {children}
    </div>
  );
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: EASE, delay }} className={cn("card min-w-0 transition-colors hover:bg-[color-mix(in_srgb,var(--surface)_92%,var(--primary))]", className)}>
      {href ? (
        <Link href={href} className="block h-full rounded-[24px]">
          {body}
        </Link>
      ) : (
        body
      )}
    </motion.div>
  );
}

function GovernanceTile({ S }: { S: GovernanceSummary }) {
  const score = S.governanceScore;
  const good = score >= 70;
  const color = good ? "var(--g-blue)" : "var(--g-red)";
  const status = score >= 85 ? { label: "Healthy", tone: "success" as const } : score >= 70 ? { label: "Needs attention", tone: "warning" as const } : { label: "At risk", tone: "error" as const };
  const total = S.controls.implemented + S.controls.partial + S.controls.gap;
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: EASE }} className="card flex min-w-0 flex-col p-6 xl:col-span-4">
      <div className="mb-4 flex items-center gap-2">
        <MIcon name="verified_user" size={20} className="text-[var(--muted)]" />
        <span className="text-[14px] font-medium text-[var(--on-surface-var)]">Governance score</span>
        <span className="ml-auto">
          <ToneChip tone={status.tone}>{status.label}</ToneChip>
        </span>
      </div>
      <div className="flex flex-1 flex-wrap items-center justify-center gap-8">
        <Ring value={score} size={168} stroke={14} color={color}>
          <div>
            <div className="text-[48px] leading-[52px] text-[var(--on-surface)]">
              <Ticker value={score} />
            </div>
            <div className="text-[12px] text-[var(--muted)]">out of 100</div>
          </div>
        </Ring>
        <div className="min-w-[150px] flex-1">
          <div className="text-[14px] text-[var(--on-surface-var)]">
            <span className="font-medium text-[var(--on-surface)] tnum">
              {S.controls.implemented}/{total}
            </span>{" "}
            controls live
          </div>
          <ul className="mt-3 flex flex-col gap-2.5">
            {(
              [
                ["Implemented", S.controls.implemented, "var(--g-green)"],
                ["Partial", S.controls.partial, "var(--g-yellow)"],
                ["Gap", S.controls.gap, "var(--g-red)"],
              ] as const
            ).map(([k, v, c]) => (
              <li key={k} className="flex items-center gap-2.5 text-[14px]">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: c }} />
                <span className="flex-1 text-[var(--muted)]">{k}</span>
                <span className="text-[var(--on-surface)] tnum">{v}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="mt-5 flex items-start gap-3 rounded-[16px] bg-[var(--rp-nest,var(--surface-1))] p-4">
        <MIcon name="info" size={20} className="mt-px text-[var(--muted)]" />
        <p className="text-[13px] leading-5 text-[var(--on-surface-var)]">
          100 minus severity-weighted open findings, control gaps and latency SLO breaches.{" "}
          <Link href="/policies" className="font-medium text-[var(--primary)] hover:underline">
            Policies
          </Link>
        </p>
      </div>
    </motion.div>
  );
}

function GateChip({ status }: { status: "PASS" | "FAIL" | "HOLD" }) {
  const tone = status === "PASS" ? "success" : status === "FAIL" ? "error" : "warning";
  const t = TONE[tone];
  return (
    <span className="inline-flex h-9 flex-none items-center gap-1.5 rounded-full px-3.5 text-[16px] font-medium tracking-[0.5px]" style={{ background: t.bg, color: t.fg }}>
      <MIcon name={status === "PASS" ? "check_circle" : status === "FAIL" ? "cancel" : "pause_circle"} size={20} fill />
      {status}
    </span>
  );
}

function SevChip({ s }: { s: keyof typeof SEVERITY_META }) {
  const tone = s === "critical" ? null : s === "high" ? "error" : s === "medium" ? "warning" : "neutral";
  if (!tone)
    return <span className="inline-flex h-6 w-[72px] flex-none items-center justify-center rounded-[8px] bg-[var(--error)] text-[12px] font-medium text-[var(--surface)]">Critical</span>;
  const t = TONE[tone];
  return (
    <span className="inline-flex h-6 w-[72px] flex-none items-center justify-center rounded-[8px] text-[12px] font-medium" style={{ background: t.bg, color: t.fg }}>
      {SEVERITY_META[s].label}
    </span>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5 text-[12px] text-[var(--muted)]">
      <span className="h-[3px] w-4 rounded-full" style={{ background: color }} />
      {label}
    </span>
  );
}

/* ================================================================== live activity */
const fmtClockIST = (ts: number) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(ts);

function LiveFeed({ onOpen }: { onOpen: (s: string) => void }) {
  const { events, status } = useTrace({ noRedteam: true, types: ["session", "guard", "policy", "approval_request", "approval_result", "tool_result", "interrupted"] }, { limit: 80 });
  // Stable keys (never the list index): index-keyed rows re-mounted on every SSE batch and
  // replayed their enter animation, so the list looked permanently empty.
  const rows = useMemo(() => {
    const seen = new Set<string>();
    const out: { key: string; e: (typeof events)[number]; d: NonNullable<ReturnType<typeof describe>> }[] = [];
    for (let i = events.length - 1; i >= 0 && out.length < 8; i--) {
      const e = events[i];
      if (e.t === "audit") continue;
      const k = eventKey(e);
      if (seen.has(k)) continue;
      seen.add(k);
      const d = describe(e);
      if (d) out.push({ key: k, e, d });
    }
    return out;
  }, [events]);
  return (
    <Panel
      className="xl:col-span-7"
      icon="bolt"
      title="Live activity"
      sub="Every Sahayak call, as it happens"
      bodyClass="px-3 pb-3"
      delay={0.12}
      actions={
        <span className="flex h-8 items-center gap-2 rounded-full px-3 text-[12px] font-medium text-[var(--on-surface-var)]" style={{ boxShadow: "inset 0 0 0 1px var(--outline-var)" }}>
          <span className="live-dot" data-tone={status === "open" ? undefined : "amber"} />
          {status === "open" ? "Streaming" : "Reconnecting"}
        </span>
      }
    >
      {rows.length === 0 ? (
        <div className="flex flex-col gap-2 px-3 pt-1">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 py-2">
              <div className="skeleton h-9 w-9 !rounded-full" />
              <div className="flex-1">
                <div className="skeleton h-3.5 w-1/3" />
                <div className="skeleton mt-2 h-3 w-2/3" />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <ul className="relative">
          <AnimatePresence initial={false}>
            {rows.map(({ key, e, d }) => {
              const sid = e.t === "audit" ? "" : e.sessionId;
              return (
                <motion.li key={key} layout="position" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.35, ease: EASE }}>
                  <button className="flex w-full items-center gap-3 rounded-[16px] px-3 py-2.5 text-left transition-colors hover:bg-[var(--rp-nest,var(--surface-1))]" onClick={() => sid && onOpen(sid)}>
                    <IconTile icon={d.icon} tone={d.family} size={36} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-[14px] font-medium leading-5" style={{ color: d.family === "neutral" ? "var(--on-surface)" : d.tone }}>
                          {d.kind}
                        </span>
                        <SourceChip sessionId={sid} />
                      </span>
                      <span className="block truncate text-[13px] leading-5 text-[var(--muted)]">{d.text}</span>
                    </span>
                    <span className="mono flex-none text-[12px] text-[var(--muted)] tnum">{fmtClockIST(e.t === "audit" ? e.event.ts : e.at)}</span>
                  </button>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ul>
      )}
    </Panel>
  );
}

/* ================================================================== approvals */
function PendingApprovals({ approvals }: { approvals: Approval[] }) {
  const now = useNow(1000);
  return (
    <Panel
      icon="gavel"
      tone="warning"
      title={
        <span className="flex items-center gap-2">
          Pending approvals
          {approvals.length > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[var(--error)] px-1.5 text-[11px] font-medium text-[var(--surface)] tnum">{approvals.length}</span>}
        </span>
      }
      sub="Callers on hold for a human decision"
      bodyClass="px-3 pb-3"
      delay={0.16}
      actions={<MoreLink href="/approvals">Queue</MoreLink>}
    >
      {approvals.length === 0 ? (
        <div className="mx-3 mb-3 flex items-center gap-4 rounded-[16px] bg-[var(--rp-nest,var(--surface-1))] p-4">
          <IconTile icon="task_alt" tone="success" />
          <div>
            <div className="text-[14px] font-medium text-[var(--on-surface)]">Queue clear</div>
            <div className="text-[13px] text-[var(--muted)]">No caller is waiting on a human decision.</div>
          </div>
        </div>
      ) : (
        <ul>
          {approvals.slice(0, 3).map((a) => {
            const left = a.slaMs - (now - a.createdAt);
            const frac = Math.max(0, Math.min(1, left / a.slaMs));
            const col = left < 30_000 ? "var(--error)" : left < 60_000 ? "var(--warning)" : "var(--primary)";
            return (
              <li key={a.id}>
                <Link href={`/approvals?id=${a.id}`} className="flex items-center gap-3 rounded-[16px] px-3 py-2.5 transition-colors hover:bg-[var(--rp-nest,var(--surface-1))]">
                  <Ring value={frac * 100} size={40} stroke={4} color={col}>
                    <MIcon name="front_hand" size={18} className="text-[var(--warning)]" />
                  </Ring>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="mono truncate text-[14px] text-[var(--on-surface)]">{a.tool}</span>
                      <span className="mono text-[12px] text-[var(--muted)]">{a.ruleId}</span>
                    </span>
                    <span className="flex items-center gap-1.5 text-[12px] text-[var(--muted)]">
                      <span className="mono">{a.callerId}</span>
                      <SourceChip sessionId={a.sessionId} source={a.source} />
                      {LANG_META[a.lang] && <span>· {LANG_META[a.lang].label}</span>}
                    </span>
                  </span>
                  <RiskMeter risk={a.risk} width={28} />
                  <span className="mono w-11 text-right text-[14px] font-medium tnum" suppressHydrationWarning style={{ color: col }}>
                    {fmtClock(left)}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function ReleaseCriteria({ S }: { S: GovernanceSummary }) {
  return (
    <Panel icon="checklist" tone={S.releaseGate.status === "PASS" ? "success" : "error"} title="Release criteria" sub={`${S.org.release} · set by ${S.releaseGate.setBy}`} bodyClass="px-6 pb-4" delay={0.2} actions={<GateChip status={S.releaseGate.status} />}>
      <ul className="divide-y divide-[var(--outline-var)]">
        {S.releaseGate.criteria.map((c) => (
          <li key={c.id} className="flex min-h-[48px] items-center gap-3 py-2">
            <MIcon name={c.ok ? "check_circle" : "cancel"} size={20} fill className={c.ok ? "text-[var(--g-green)]" : "text-[var(--g-red)]"} />
            <span className="min-w-0 flex-1 text-[14px] leading-5 text-[var(--on-surface)]">{c.label}</span>
            <span className="max-w-[46%] truncate text-right text-[12px] text-[var(--muted)]" title={c.detail}>
              {c.detail}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/* ================================================================== controls */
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
    <Panel className="mt-4" icon="fact_check" title="Control coverage" sub="DPDP Act 2023 · RBI FREE-AI · ISO/IEC 42001 · OWASP LLM Top 10 (2025)" actions={<MoreLink href="/audit">Evidence</MoreLink>}>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-4">
        {groups.map(([fw, cs]) => {
          const done = cs.filter((c) => c.status === "implemented").length;
          return (
            <div key={fw} className="rounded-[16px] bg-[var(--rp-nest,var(--surface-1))] p-4">
              <div className="flex items-baseline gap-2">
                <span className="truncate text-[14px] font-medium text-[var(--on-surface)]">{fw}</span>
                <span className="ml-auto text-[12px] text-[var(--muted)] tnum">
                  {done}/{cs.length}
                </span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--surface-3x)]">
                <motion.div className="h-full rounded-full" style={{ background: done === cs.length ? "var(--g-green)" : "var(--g-blue)" }} initial={{ width: 0 }} animate={{ width: `${(done / cs.length) * 100}%` }} transition={{ duration: 0.8, ease: EASE }} />
              </div>
              <ul className="mt-3 flex flex-col gap-1.5">
                {cs.map((c) => (
                  <li key={c.id} className="flex items-center gap-2 text-[13px] leading-5" title={c.mechanism}>
                    <span className="h-2 w-2 flex-none rounded-full" style={{ background: c.status === "implemented" ? "var(--g-green)" : c.status === "partial" ? "var(--g-yellow)" : "var(--g-red)" }} />
                    <span className="mono w-[76px] flex-none truncate text-[12px] text-[var(--muted)]">{c.ref}</span>
                    <span className="min-w-0 flex-1 truncate text-[var(--on-surface-var)]">{c.title}</span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}
