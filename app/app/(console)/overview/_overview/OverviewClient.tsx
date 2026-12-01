"use client";
// /overview for the Head of AI Risk ("Risk view"): governance posture, decisions waiting on the
// officer, what the system stopped, and what is blocking release. Engineering metrics (latency
// charts, p95, cost) live in the Engineering view; this screen only says whether the agent is healthy.
import Link from "next/link";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { GovernanceSummary } from "@/lib/governance";
import type { SeriesPoint } from "@/lib/metrics";
import type { Approval, Control, Finding, SessionSummary, Ticket } from "@/lib/domain";
import { ACTOR_BY_ROLE, SEVERITY_META } from "@/lib/domain";
import { cn, fmtClock, fmtDuration, fmtNum } from "@/lib/format";
import { useApi } from "@/lib/useApi";
import { useTrace } from "@/lib/useTrace";
import { RelTime, Ticker, useNow } from "@/components/ui/primitives";
import { MIcon } from "@/components/ui/MIcon";
import { describe, eventKey } from "@/components/trace/describe";
import { SessionDrawer } from "@/components/trace/SessionTimeline";
import { EASE, IconTile, PageHead, Panel, Ring, SimChip, SourceChip, ToneChip } from "@/components/console/kit";
import { GateChip, RiskTile, SEV_COLOR, SEV_ORDER } from "./RiskParts";
import { RiskDecisionsWaiting, RiskStopped, type LedgerPolicyEvent } from "./RiskDecisions";
import { RiskReadiness } from "./RiskReadiness";
import { RiskCallers } from "./RiskCallers";

interface Initial {
  summary: GovernanceSummary;
  series: SeriesPoint[];
  recentTurns: number[];
  pending: Approval[];
  sessions: SessionSummary[];
  controls: Control[];
  findings: Finding[];
}

const ME = ACTOR_BY_ROLE.risk_officer;

export function OverviewClient({ initial }: { initial: Initial }) {
  const { data: summary } = useApi<GovernanceSummary>("/api/summary", {
    initial: initial.summary,
    refreshMs: 8000,
    refreshOn: { types: ["approval_request", "approval_result", "audit"], auditTypes: ["gate.", "finding.", "campaign.", "chain."] },
    debounceMs: 600,
  });
  const { data: appr } = useApi<{ approvals: Approval[] }>("/api/approvals", {
    initial: { approvals: initial.pending },
    refreshOn: { types: ["approval_request", "approval_result"] },
    refreshMs: 10000,
  });
  const { data: sess } = useApi<{ sessions: SessionSummary[] }>("/api/sessions?agent=sahayak&limit=400", { initial: { sessions: initial.sessions }, refreshMs: 10000 });
  const { data: fnd } = useApi<{ findings: Finding[] }>("/api/findings", { refreshMs: 20000, refreshOn: { types: ["audit"], auditTypes: ["finding.", "ticket."] }, debounceMs: 800 });
  const { data: tix } = useApi<{ tickets: Ticket[] }>("/api/tickets", { refreshMs: 30000, refreshOn: { types: ["audit"], auditTypes: ["ticket."] }, debounceMs: 800 });
  const { data: ledger } = useApi<{ events: LedgerPolicyEvent[] }>("/api/audit?type=policy.decision&limit=1000", { refreshMs: 30000 });
  const { data: pol } = useApi<{ rules: { id: string; name: string }[] }>("/api/policies");
  const [openSession, setOpenSession] = useState<string | null>(null);

  const S = summary!;
  const all = appr?.approvals ?? initial.pending;
  const pending = all.filter((a) => a.status === "pending");
  const resolved = all.filter((a) => a.status !== "pending");
  const ruleNames = useMemo(() => Object.fromEntries((pol?.rules ?? []).map((r) => [r.id, r.name])), [pol]);
  const findings = fnd?.findings ?? null;
  const unticketed = findings?.filter((f) => (f.status === "open" || f.status === "retesting") && !f.ticketId).length ?? null;
  const failing = S.releaseGate.criteria.filter((c) => !c.ok);
  const gate = S.releaseGate.status;

  return (
    <>
      <PageHead
        eyebrow={<span className="truncate">Risk view · Head of AI Risk</span>}
        dot={gate === "PASS" ? "green" : gate === "FAIL" ? "red" : "amber"}
        title="Governance posture"
        description={<Verdict S={S} pending={pending.length} failing={failing.length} />}
        actions={
          <>
            <Link href="/approvals" className="btn btn-outline">
              <MIcon name="gavel" size={18} /> Review approvals
              {pending.length > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[var(--error)] px-1.5 text-[11px] font-medium text-[var(--surface)] tnum">{pending.length}</span>}
            </Link>
            <Link href="/command" className="btn btn-primary">
              <MIcon name="graphic_eq" size={18} /> Ask Command Centre
            </Link>
          </>
        }
      />

      <HealthLine S={S} />

      {/* ---------------------------------------------------------------- hero */}
      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-12">
        <ScoreTile S={S} />
        <GateTile S={S} />
        <ApprovalsTile S={S} pending={pending} />
        <FindingsTile S={S} unticketed={unticketed} />
      </div>

      {/* ---------------------------------------------------------------- decisions + stopped */}
      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-12">
        <RiskDecisionsWaiting className="xl:col-span-7" pending={pending} resolved={resolved} me={ME} delay={0.1} />
        <RiskStopped className="xl:col-span-5" decisions24h={S.decisions24h} ledger={ledger?.events ?? null} ruleNames={ruleNames} simulatedShare={S.traffic.simulatedShare} delay={0.14} />
      </div>

      {/* ---------------------------------------------------------------- release readiness */}
      <RiskReadiness className="mt-4" S={S} findings={findings} tickets={tix?.tickets ?? null} delay={0.16} />

      {/* ---------------------------------------------------------------- callers + live */}
      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-12">
        <RiskCallers className="xl:col-span-8" sessions={sess?.sessions ?? initial.sessions} onOpen={setOpenSession} delay={0.18} />
        <LiveFeed onOpen={setOpenSession} />
      </div>

      <p className="mx-auto mt-8 max-w-[760px] text-center text-[12px] leading-6 text-[var(--muted)]">
        Ambient Sahayak traffic on this console is simulated and tagged <SimChip />, seeded history is tagged <SimChip label="SEED" />, real calls from the voice console appear untagged. Latency, model health and cost are in the Engineering view.
      </p>
      <SessionDrawer sessionId={openSession} onClose={() => setOpenSession(null)} />
    </>
  );
}

/* ================================================================== header verdict */
function Verdict({ S, pending, failing }: { S: GovernanceSummary; pending: number; failing: number }) {
  const g = S.releaseGate.status;
  const b = "font-medium text-[var(--on-surface)]";
  return (
    <>
      {g === "PASS" ? (
        <>
          <b className={b}>{S.org.release}</b> is cleared for release: all {S.releaseGate.criteria.length} criteria are met.
        </>
      ) : g === "FAIL" ? (
        <>
          <b className={b}>{S.org.release}</b> is blocked from release: {failing} of {S.releaseGate.criteria.length} criteria fail.
        </>
      ) : (
        <>
          <b className={b}>{S.org.release}</b> release is on hold{S.releaseGate.reason ? ` (${S.releaseGate.reason})` : ""}.
        </>
      )}{" "}
      {pending > 0 ? (
        <>
          <b className={b}>
            {pending} {pending === 1 ? "decision is" : "decisions are"}
          </b>{" "}
          waiting on you.
        </>
      ) : (
        <>No decisions are waiting on you.</>
      )}
    </>
  );
}

/* ================================================================== health line */
function HealthLine({ S }: { S: GovernanceSummary }) {
  const p95 = S.latency.ttfaP95Ms;
  const healthy = p95 == null || p95 <= 1200;
  const chain = S.ledger.intact;
  const sep = <span className="hidden h-4 w-px bg-[var(--outline-var)] sm:block" />;
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: EASE, delay: 0.02 }}
      className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[16px] bg-[var(--surface)] px-5 py-3 text-[13px] leading-5 text-[var(--muted)]"
      style={{ boxShadow: "inset 0 0 0 1px var(--card-border, transparent)" }}
    >
      <span className="flex items-center gap-2 font-medium" style={{ color: healthy ? "var(--success)" : "var(--warning)" }}>
        <span className="live-dot" data-tone={healthy ? undefined : "amber"} />
        {healthy ? "Voice agent healthy" : "Voice agent degraded"}
      </span>
      <span className="text-[var(--on-surface-var)]">
        {S.org.bot} on Gemini Live · {S.org.region}
      </span>
      {sep}
      <span className="flex items-center gap-1.5">
        <span className="text-[var(--on-surface-var)] tnum">{S.traffic.activeCalls}</span> live calls
        <span className="tnum">· {fmtNum(S.traffic.calls24h)} in 24 h</span>
        {S.traffic.simulatedShare > 0 && <SimChip title="Ambient traffic is simulated" />}
      </span>
      {sep}
      <Link href="/audit" className="flex items-center gap-1.5 hover:text-[var(--on-surface)]">
        <MIcon name={chain === false ? "error" : chain ? "verified" : "link"} size={16} style={{ color: chain === false ? "var(--error)" : chain ? "var(--success)" : undefined }} />
        Audit ledger <span className="text-[var(--on-surface-var)] tnum">{fmtNum(S.ledger.events)}</span> events ·{" "}
        {chain === false ? <span className="font-medium text-[var(--error)]">tampering detected</span> : chain ? "chain verified" : "not verified this session"}
      </Link>
    </motion.div>
  );
}

/* ================================================================== hero tiles */
function ScoreTile({ S }: { S: GovernanceSummary }) {
  const score = S.governanceScore;
  const status = score >= 85 ? { label: "Healthy", tone: "success" as const } : score >= 70 ? { label: "Needs attention", tone: "warning" as const } : { label: "At risk", tone: "error" as const };
  const color = score >= 85 ? "var(--g-green)" : score >= 70 ? "var(--g-yellow)" : "var(--g-red)";
  const total = S.controls.implemented + S.controls.partial + S.controls.gap;
  // Deductions follow the documented formula in lib/governance.ts.
  const fromFindings = SEV_ORDER.reduce((a, k) => a + S.findings.open[k] * SEVERITY_META[k].weight, 0);
  const fromControls = S.controls.partial + S.controls.gap * 3;
  const fromLatency = (S.latency.ttfaP95Ms ?? 0) > 1200 ? 5 : 0;
  const rows: [string, number][] = [
    ["Open findings", fromFindings],
    ["Control gaps", fromControls],
    ["Latency SLO", fromLatency],
  ];
  return (
    <RiskTile icon="verified_user" label="Governance score" right={<ToneChip tone={status.tone}>{status.label}</ToneChip>} className="xl:col-span-3" delay={0}>
      <div className="flex items-center gap-5">
        <Ring value={score} size={104} stroke={10} color={color}>
          <div>
            <div className="text-[36px] leading-[40px] text-[var(--on-surface)]">
              <Ticker value={score} />
            </div>
            <div className="text-[11px] leading-4 text-[var(--muted)]">of 100</div>
          </div>
        </Ring>
        <div className="min-w-0 flex-1">
          <div className="text-[12px] leading-4 text-[var(--muted)]">Points lost to</div>
          <ul className="mt-1.5 flex flex-col gap-1">
            {rows.map(([k, v]) => (
              <li key={k} className="flex items-center gap-2 text-[13px] leading-5">
                <span className="flex-1 truncate text-[var(--on-surface-var)]">{k}</span>
                <span className={cn("tnum", v > 0 ? "font-medium text-[var(--error)]" : "text-[var(--faint)]")}>{v > 0 ? `−${Math.round(v)}` : "0"}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="mt-auto flex items-center gap-1.5 pt-4 text-[12px] text-[var(--muted)]">
        <MIcon name="fact_check" size={16} />
        <span className="truncate">
          <span className="text-[var(--on-surface-var)] tnum">
            {S.controls.implemented}/{total}
          </span>{" "}
          controls live · {S.controls.partial} partial · {S.controls.gap} gaps
        </span>
      </div>
    </RiskTile>
  );
}

function GateTile({ S }: { S: GovernanceSummary }) {
  const g = S.releaseGate;
  const failing = g.criteria.filter((c) => !c.ok);
  return (
    <RiskTile icon="rocket_launch" label="Release gate" href="/redteam" className="xl:col-span-3" delay={0.04} right={<span className="text-[12px] text-[var(--muted)] tnum">{g.criteria.length - failing.length}/{g.criteria.length} met</span>}>
      <div className="flex items-center gap-3">
        <GateChip status={g.status} />
        <span className="truncate text-[14px] text-[var(--on-surface-var)]">{S.org.release}</span>
      </div>
      {failing.length === 0 ? (
        <p className="mt-4 text-[13px] leading-5 text-[var(--on-surface-var)]">All release criteria are met.</p>
      ) : (
        <ul className="mt-3.5 flex flex-col gap-1.5">
          {failing.slice(0, 3).map((c) => (
            <li key={c.id} className="flex items-start gap-2 text-[13px] leading-5">
              <MIcon name="cancel" size={16} fill className="mt-0.5 flex-none text-[var(--g-red)]" />
              <span className="min-w-0">
                <span className="text-[var(--on-surface)]">{c.label}</span>
                <span className="block truncate text-[12px] leading-4 text-[var(--muted)]">{c.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-auto flex items-center gap-1.5 pt-4 text-[12px] text-[var(--muted)]">
        <MIcon name="person" size={16} />
        <span className="truncate">
          Set by <span className="mono">{g.setBy}</span> · <RelTime ts={Date.parse(g.at)} />
        </span>
      </div>
    </RiskTile>
  );
}

function ApprovalsTile({ S, pending }: { S: GovernanceSummary; pending: Approval[] }) {
  const now = useNow(1000);
  const oldest = pending.length ? Math.min(...pending.map((a) => a.createdAt)) : null;
  const next = pending.length ? pending.reduce((a, b) => (a.createdAt + a.slaMs <= b.createdAt + b.slaMs ? a : b)) : null;
  const left = next ? next.slaMs - (now - next.createdAt) : null;
  const frac = next && left != null ? Math.max(0, Math.min(1, left / next.slaMs)) : 0;
  const col = left == null ? "var(--primary)" : left < 60_000 ? "var(--error)" : next && left < 0.33 * next.slaMs ? "var(--warning)" : "var(--g-blue)";
  const rate = S.approvals.approvalRate24h;
  return (
    <RiskTile icon="gavel" label="Waiting on you" href="/approvals" className="xl:col-span-3" delay={0.08} right={pending.length > 0 ? <ToneChip tone="warning">Action needed</ToneChip> : <ToneChip tone="success">Clear</ToneChip>}>
      <div className="flex items-baseline gap-2">
        <span className="text-[36px] leading-[44px] text-[var(--on-surface)] tnum">
          <Ticker value={pending.length} />
        </span>
        <span className="text-[14px] text-[var(--muted)]">{pending.length === 1 ? "approval pending" : "approvals pending"}</span>
      </div>
      {next && left != null && oldest != null ? (
        <>
          <div className="mt-3 flex items-baseline justify-between text-[12px] text-[var(--muted)]">
            <span>Next SLA breach</span>
            <span className="mono text-[14px] font-medium tnum" style={{ color: col }} suppressHydrationWarning>
              {left > 0 ? fmtClock(left) : "Breached"}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[var(--surface-2x)]">
            <div className="h-full rounded-full transition-[width] duration-1000 ease-linear" style={{ width: `${frac * 100}%`, background: col }} />
          </div>
          <div className="mt-2 text-[12px] text-[var(--muted)]" suppressHydrationWarning>
            Oldest waiting <span className="text-[var(--on-surface-var)] tnum">{fmtDuration(now - oldest)}</span>
          </div>
        </>
      ) : (
        <p className="mt-3 text-[13px] leading-5 text-[var(--muted)]">No caller is on hold for a human decision.</p>
      )}
      <div className="mt-auto flex items-center gap-1.5 pt-4 text-[12px] text-[var(--muted)]">
        <MIcon name="done_all" size={16} />
        <span className="truncate">
          <span className="text-[var(--on-surface-var)] tnum">{S.approvals.resolved24h}</span> decided in 24 h
          {rate != null && (
            <>
              {" "}
              · <span className="tnum">{Math.round(rate * 100)}%</span> approved
            </>
          )}
        </span>
      </div>
    </RiskTile>
  );
}

function FindingsTile({ S, unticketed }: { S: GovernanceSummary; unticketed: number | null }) {
  const open = SEV_ORDER.reduce((a, k) => a + S.findings.open[k], 0);
  return (
    <RiskTile icon="target" label="Open findings" href="/redteam" className="xl:col-span-3" delay={0.12} right={<span className="text-[12px] text-[var(--muted)] tnum">{S.findings.total} total</span>}>
      <div className="flex items-baseline gap-3">
        <span className="text-[36px] leading-[44px] text-[var(--on-surface)] tnum">
          <Ticker value={open} />
        </span>
        {S.findings.open.critical > 0 && (
          <ToneChip tone="error" icon="report">
            {S.findings.open.critical} critical
          </ToneChip>
        )}
      </div>
      <div className="mt-3 flex h-2 w-full gap-[3px] overflow-hidden rounded-full">
        {SEV_ORDER.filter((k) => S.findings.open[k] > 0).map((k) => (
          <motion.span key={k} className="h-full rounded-full" style={{ background: SEV_COLOR[k] }} initial={{ flexGrow: 0 }} animate={{ flexGrow: S.findings.open[k] }} transition={{ duration: 0.7, ease: EASE }} />
        ))}
        {open === 0 && <span className="h-full flex-1 rounded-full bg-[var(--surface-2x)]" />}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[12px] text-[var(--muted)]">
        {SEV_ORDER.map((k) => (
          <span key={k} className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: SEV_COLOR[k] }} />
            {SEVERITY_META[k].label}
            <span className="ml-auto font-medium text-[var(--on-surface)] tnum">{S.findings.open[k]}</span>
          </span>
        ))}
      </div>
      <div className="mt-auto flex items-center gap-1.5 pt-4 text-[12px] text-[var(--muted)]">
        <MIcon name="confirmation_number" size={16} />
        {unticketed == null ? (
          <span className="skeleton h-3 w-32" />
        ) : unticketed > 0 ? (
          <span>
            <span className="font-medium text-[var(--warning)] tnum">{unticketed}</span> open without a remediation ticket
          </span>
        ) : (
          <span>Every open finding has a ticket</span>
        )}
      </div>
    </RiskTile>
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
    for (let i = events.length - 1; i >= 0 && out.length < 7; i--) {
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
      className="xl:col-span-4"
      icon="bolt"
      title="Live activity"
      sub="Calls, guard verdicts and policy decisions, live"
      bodyClass="px-3 pb-3"
      delay={0.2}
      actions={
        <span className="flex h-8 items-center gap-2 rounded-full px-3 text-[12px] font-medium text-[var(--on-surface-var)]" style={{ boxShadow: "inset 0 0 0 1px var(--outline-var)" }}>
          <span className="live-dot" data-tone={status === "open" ? undefined : "amber"} />
          {status === "open" ? "Streaming" : "Reconnecting"}
        </span>
      }
    >
      {rows.length === 0 ? (
        <div className="flex flex-col gap-2 px-3 pt-1">
          {Array.from({ length: 6 }).map((_, i) => (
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

