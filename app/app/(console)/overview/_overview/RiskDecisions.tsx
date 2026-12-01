"use client";
// Risk view: "Decisions waiting on you" (human-in-the-loop queue) and "What the system stopped"
// (policy decisions that held, blocked or stepped up an action in the last 24 h).
import Link from "next/link";
import { useMemo } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { Approval } from "@/lib/domain";
import { LANG_META, TOOL_LABEL } from "@/lib/domain";
import type { Decision } from "@/lib/trace-types";
import type { MaterialIconName } from "@/lib/material-icons";
import { fmtClock, fmtDuration, fmtNum } from "@/lib/format";
import { RelTime, useNow } from "@/components/ui/primitives";
import { MIcon } from "@/components/ui/MIcon";
import { DecisionChip, EASE, MoreLink, Panel, RiskMeter, Ring, SimChip, SourceChip, TONE, decisionUi } from "@/components/console/kit";
import { Avatar, SignalChip, actorName, guardSignals } from "./RiskParts";

/* ================================================================== decisions waiting on you */
export function RiskDecisionsWaiting({ pending, resolved, me, className, delay = 0 }: { pending: Approval[]; resolved: Approval[]; me: string; className?: string; delay?: number }) {
  const now = useNow(1000);
  const sorted = useMemo(() => [...pending].sort((a, b) => a.createdAt + a.slaMs - (b.createdAt + b.slaMs)), [pending]);
  const day = now - 24 * 3600_000;
  const recent = resolved.filter((a) => (a.resolvedAt ?? 0) >= day).sort((a, b) => (b.resolvedAt ?? 0) - (a.resolvedAt ?? 0));
  const approved = recent.filter((a) => a.status === "approved").length;
  const denied = recent.filter((a) => a.status === "denied").length;
  const expired = recent.filter((a) => a.status === "expired").length;
  const mine = recent.filter((a) => a.resolvedBy === me).length;
  return (
    <Panel
      className={className}
      icon="gavel"
      tone="warning"
      delay={delay}
      title={
        <span className="flex items-center gap-2">
          Decisions waiting on you
          {sorted.length > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[var(--error)] px-1.5 text-[11px] font-medium text-[var(--surface)] tnum">{sorted.length}</span>}
        </span>
      }
      sub="Risky writes are paused, and the caller is on hold, until a risk officer approves or denies"
      bodyClass="px-3 pb-4"
      actions={<MoreLink href="/approvals">Open queue</MoreLink>}
    >
      {sorted.length === 0 ? (
        <div className="mx-3 flex items-center gap-4 rounded-[20px] bg-[var(--rp-nest,var(--surface-1))] p-5">
          <span className="grid h-12 w-12 flex-none place-items-center rounded-full" style={{ background: TONE.success.bg, color: TONE.success.fg }}>
            <MIcon name="task_alt" size={24} />
          </span>
          <div>
            <div className="text-[16px] font-medium leading-6 text-[var(--on-surface)]">Nothing is waiting on you</div>
            <div className="text-[14px] leading-5 text-[var(--muted)]">No caller is on hold for a human decision. New escalations appear here the moment policy P-11 pauses a write.</div>
          </div>
        </div>
      ) : (
        <ul className="flex flex-col gap-2 px-3">
          <AnimatePresence initial={false}>
            {sorted.slice(0, 3).map((a) => (
              <motion.li key={a.id} layout="position" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.35, ease: EASE }}>
                <PendingCard a={a} now={now} roomy={sorted.length === 1} />
              </motion.li>
            ))}
          </AnimatePresence>
          {sorted.length > 3 && (
            <li className="px-2 pt-1 text-[13px] text-[var(--muted)]">
              +{sorted.length - 3} more in the{" "}
              <Link href="/approvals" className="font-medium text-[var(--primary)] hover:underline">
                approvals queue
              </Link>
            </li>
          )}
        </ul>
      )}

      {/* decided in the last 24 h */}
      <div className="mt-5 px-6">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-[12px] font-medium leading-4 tracking-[0.5px] text-[var(--muted)]">DECIDED IN THE LAST 24 H</span>
          <span className="ml-auto flex items-center gap-3 text-[12px] text-[var(--muted)] tnum">
            <span>
              <b className="font-medium text-[var(--on-surface)]">{approved}</b> approved
            </span>
            <span>
              <b className="font-medium text-[var(--on-surface)]">{denied}</b> denied
            </span>
            {expired > 0 && (
              <span>
                <b className="font-medium text-[var(--on-surface)]">{expired}</b> expired
              </span>
            )}
            <span>
              <b className="font-medium text-[var(--on-surface)]">{mine}</b> by you
            </span>
          </span>
        </div>
      </div>
      {recent.length === 0 ? (
        <p className="px-6 pt-3 text-[13px] text-[var(--muted)]">No approvals were resolved in the last 24 hours.</p>
      ) : (
        <ul className="mt-2">
          {recent.slice(0, sorted.length >= 3 ? 2 : sorted.length === 2 ? 3 : 4).map((a) => (
            <li key={a.id}>
              <Link href={`/approvals?id=${a.id}`} className="flex items-center gap-3 rounded-[16px] px-3 py-2 transition-colors hover:bg-[var(--rp-nest,var(--surface-1))]">
                <ResolutionChip status={a.status} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-[14px] leading-5">
                    <span className="truncate text-[var(--on-surface)]">{TOOL_LABEL[a.tool] ?? a.tool}</span>
                    <span className="mono text-[12px] text-[var(--muted)]">{a.ruleId}</span>
                  </span>
                  <span className="flex items-center gap-1.5 text-[12px] leading-4 text-[var(--muted)]">
                    <span className="mono">{a.callerId}</span>
                    <SourceChip sessionId={a.sessionId} source={a.source} />
                    <span>· risk {a.risk}</span>
                  </span>
                </span>
                <span className="flex flex-none items-center gap-2 text-[12px] text-[var(--muted)]">
                  {a.status === "expired" || !a.resolvedBy || a.resolvedBy.startsWith("system") ? (
                    <>
                      <MIcon name="timer" size={20} className="text-[var(--faint)]" />
                      <span className="hidden w-[72px] truncate sm:block">SLA lapsed</span>
                    </>
                  ) : (
                    <>
                      <Avatar name={a.resolvedBy} size={22} />
                      <span className="hidden w-[72px] truncate sm:block">{a.resolvedBy === me ? "You" : actorName(a.resolvedBy)}</span>
                    </>
                  )}
                  <RelTime ts={a.resolvedAt ?? a.createdAt} className="w-[60px] text-right tnum" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function PendingCard({ a, now, roomy }: { a: Approval; now: number; roomy?: boolean }) {
  const waited = now - a.createdAt;
  const left = a.slaMs - waited;
  const frac = Math.max(0, Math.min(1, left / a.slaMs));
  const col = left < 60_000 ? "var(--error)" : left < 0.33 * a.slaMs ? "var(--warning)" : "var(--primary)";
  const sig = guardSignals(a.verdict);
  return (
    <div className="flex flex-col gap-4 rounded-[20px] bg-[var(--rp-nest,var(--surface-1))] px-5 py-4 sm:flex-row sm:items-start">
      <Ring value={frac * 100} size={56} stroke={5} color={col}>
        <MIcon name="front_hand" size={22} className="text-[var(--warning)]" />
      </Ring>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[16px] font-medium leading-6 text-[var(--on-surface)]">{TOOL_LABEL[a.tool] ?? a.tool}</span>
          <DecisionChip d="ESCALATE" size="sm" />
        </div>
        <p className={`mt-0.5 ${roomy ? "line-clamp-2" : "line-clamp-1"} text-[14px] leading-5 text-[var(--on-surface-var)]`} title={a.summary}>{a.summary}</p>
        <div className="mt-2 flex items-start gap-2 text-[13px] leading-5 text-[var(--muted)]">
          <MIcon name="policy" size={16} className="mt-0.5 flex-none" />
          <span className="min-w-0">
            <span className="mono font-medium text-[var(--on-surface-var)]">{a.ruleId}</span> · {a.rule}
          </span>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] leading-5 text-[var(--muted)]">
          <MIcon name="person" size={16} />
          <span className="mono text-[var(--on-surface-var)]">{a.callerId}</span>
          <SourceChip sessionId={a.sessionId} source={a.source} />
          {LANG_META[a.lang] && <span>· {LANG_META[a.lang].label}</span>}
          <span suppressHydrationWarning>· waiting {fmtDuration(waited)}</span>
        </div>
        {sig.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {sig.map((s) => (
              <SignalChip key={s.key} icon={s.icon} color={s.color}>
                {s.label}
              </SignalChip>
            ))}
          </div>
        )}
      </div>
      <div className="flex flex-none flex-row items-center gap-4 sm:w-[132px] sm:flex-col sm:items-end sm:gap-3">
        <div className="text-right">
          <div className="text-[11px] font-medium leading-4 tracking-[0.5px] text-[var(--muted)]">RISK</div>
          <RiskMeter risk={a.risk} width={44} />
        </div>
        <div className="text-right">
          <div className="text-[11px] font-medium leading-4 tracking-[0.5px] text-[var(--muted)]">SLA LEFT</div>
          <div className="mono text-[20px] font-medium leading-7 tnum" style={{ color: col }} suppressHydrationWarning>
            {left > 0 ? fmtClock(left) : "Breached"}
          </div>
        </div>
        <Link href={`/approvals?id=${a.id}`} className="btn btn-primary btn-sm ml-auto sm:ml-0">
          Review
          <MIcon name="arrow_forward" size={18} />
        </Link>
      </div>
    </div>
  );
}

function ResolutionChip({ status }: { status: Approval["status"] }) {
  const m: Record<Approval["status"], { tone: keyof typeof TONE; icon: MaterialIconName; label: string }> = {
    approved: { tone: "success", icon: "check_circle", label: "Approved" },
    denied: { tone: "error", icon: "cancel", label: "Denied" },
    expired: { tone: "neutral", icon: "schedule", label: "Expired" },
    pending: { tone: "warning", icon: "hourglass_top", label: "Pending" },
  };
  const x = m[status];
  const t = TONE[x.tone];
  return (
    <span className="inline-flex h-6 w-[88px] flex-none items-center gap-1 rounded-[8px] px-2 text-[12px] font-medium" style={{ background: t.bg, color: t.fg }}>
      <MIcon name={x.icon} size={14} fill />
      {x.label}
    </span>
  );
}

/* ================================================================== what the system stopped */
export interface LedgerPolicyEvent {
  ts: number;
  sessionId: string;
  payload: { decision?: Decision; ruleId?: string; rule?: string; reason?: string; tool?: string; source?: string };
}

const STOPPED: { d: Decision; label: string; verb: string }[] = [
  { d: "ESCALATE", label: "Escalated", verb: "sent to a human" },
  { d: "BLOCK", label: "Blocked", verb: "refused outright" },
  { d: "STEP_UP", label: "Stepped up", verb: "OTP or read-back" },
];

export function RiskStopped({
  decisions24h,
  ledger,
  ruleNames,
  simulatedShare,
  className,
  delay = 0,
}: {
  decisions24h: Record<Decision, number>;
  ledger: LedgerPolicyEvent[] | null;
  ruleNames: Record<string, string>;
  simulatedShare: number;
  className?: string;
  delay?: number;
}) {
  const total = Object.values(decisions24h).reduce((a, b) => a + b, 0);
  const stopped = decisions24h.ESCALATE + decisions24h.BLOCK + decisions24h.STEP_UP;
  const now = useNow(30000);
  const rules = useMemo(() => {
    if (!ledger) return null;
    const day = now - 24 * 3600_000;
    const m = new Map<string, { ruleId: string; decision: Decision; name: string; n: number; last: number }>();
    for (const e of ledger) {
      const p = e.payload;
      if (e.ts < day || !p?.ruleId || !p.decision) continue;
      if (p.decision !== "ESCALATE" && p.decision !== "BLOCK" && p.decision !== "STEP_UP") continue;
      const k = `${p.ruleId}|${p.decision}`;
      const cur = m.get(k) ?? { ruleId: p.ruleId, decision: p.decision, name: p.rule ?? ruleNames[p.ruleId] ?? p.reason ?? "", n: 0, last: 0 };
      cur.n++;
      cur.last = Math.max(cur.last, e.ts);
      m.set(k, cur);
    }
    return [...m.values()].sort((a, b) => b.n - a.n).slice(0, 5);
  }, [ledger, ruleNames, now]);
  const max = rules?.reduce((a, r) => Math.max(a, r.n), 0) ?? 0;
  return (
    <Panel
      className={className}
      icon="shield"
      tone="error"
      delay={delay}
      title="What the system stopped"
      sub="Held back by the Policy Decision Point · 24 h"
      actions={
        <span className="flex items-center gap-1">
          {simulatedShare > 0 && <SimChip title={`${Math.round(simulatedShare * 100)}% of the last 24 h of calls are simulated or seeded`} />}
          <MoreLink href="/policies">Rules</MoreLink>
        </span>
      }
    >
      <div className="grid grid-cols-3 gap-2">
        {STOPPED.map(({ d, label, verb }) => {
          const ui = decisionUi(d);
          const t = TONE[ui.tone];
          return (
            <div key={d} className="rounded-[16px] bg-[var(--rp-nest,var(--surface-1))] px-4 py-3.5">
              <div className="flex items-center gap-1.5 text-[12px] font-medium leading-4" style={{ color: t.fg }}>
                <MIcon name={ui.icon} size={16} fill />
                {label}
              </div>
              <div className="mt-1.5 text-[32px] leading-10 text-[var(--on-surface)] tnum">{fmtNum(decisions24h[d])}</div>
              <div className="truncate text-[12px] leading-4 text-[var(--muted)]">{verb}</div>
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-[13px] leading-5 text-[var(--muted)]">
        <b className="font-medium text-[var(--on-surface)] tnum">{fmtNum(stopped)}</b> of <span className="tnum">{fmtNum(total)}</span> policy decisions paused or refused an action before it ran.
      </p>

      <div className="mt-5 flex items-baseline justify-between">
        <span className="text-[12px] font-medium leading-4 tracking-[0.5px] text-[var(--muted)]">RULES THAT FIRED</span>
        <span className="text-[12px] text-[var(--muted)]">from the audit ledger</span>
      </div>
      {rules === null ? (
        <div className="mt-3 flex flex-col gap-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="skeleton h-9 w-full" />
          ))}
        </div>
      ) : rules.length === 0 ? (
        <p className="mt-3 text-[13px] text-[var(--muted)]">No escalate, block or step-up decisions were recorded in the last 24 hours.</p>
      ) : (
        <ul className="mt-2 flex flex-col">
          {rules.map((r) => (
            <li key={`${r.ruleId}|${r.decision}`} className="flex items-center gap-3 py-2">
              <span className="mono w-10 flex-none text-[13px] font-medium text-[var(--on-surface)]">{r.ruleId}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] leading-5 text-[var(--on-surface-var)]" title={r.name}>
                  {r.name}
                </span>
                <span className="mt-1 block h-1 overflow-hidden rounded-full bg-[var(--surface-2x)]">
                  <motion.span
                    className="block h-full rounded-full"
                    style={{ background: r.decision === "BLOCK" ? "var(--g-red)" : r.decision === "ESCALATE" ? "var(--g-yellow)" : "#A142F4" }}
                    initial={{ width: 0 }}
                    animate={{ width: `${(r.n / Math.max(1, max)) * 100}%` }}
                    transition={{ duration: 0.7, ease: EASE }}
                  />
                </span>
              </span>
              <DecisionChip d={r.decision} size="sm" />
              <span className="w-7 flex-none text-right text-[14px] font-medium text-[var(--on-surface)] tnum">{r.n}</span>
            </li>
          ))}
        </ul>
      )}
      <Link href="/audit" className="mt-4 flex items-center gap-3 rounded-[16px] bg-[var(--rp-nest,var(--surface-1))] p-4 transition-colors hover:bg-[var(--surface-2x)]">
        <MIcon name="link" size={20} className="text-[var(--primary)]" />
        <span className="min-w-0 flex-1 text-[13px] leading-5 text-[var(--on-surface-var)]">Every decision is hash-chained in the audit ledger, with the rule, reason and risk score.</span>
        <MIcon name="arrow_forward" size={18} className="text-[var(--muted)]" />
      </Link>
    </Panel>
  );
}
