"use client";
// Risk view: release readiness — gate criteria checklist + open findings with ticket and owner.
import Link from "next/link";
import type { GovernanceSummary } from "@/lib/governance";
import type { Finding, Ticket } from "@/lib/domain";
import { OWASP_2025 } from "@/lib/domain";
import { MIcon } from "@/components/ui/MIcon";
import { RelTime } from "@/components/ui/primitives";
import { EmptyState, MoreLink, Panel, ToneChip } from "@/components/console/kit";
import { Avatar, GateChip, SevChip, actorName } from "./RiskParts";

const SEV_RANK = { critical: 0, high: 1, medium: 2, low: 3 } as const;

export function RiskReadiness({ S, findings, tickets, className, delay = 0 }: { S: GovernanceSummary; findings: Finding[] | null; tickets: Ticket[] | null; className?: string; delay?: number }) {
  const g = S.releaseGate;
  const met = g.criteria.filter((c) => c.ok).length;
  const byId = new Map((tickets ?? []).map((t) => [t.id, t]));
  // Prefer the full findings list; fall back to the summary's top five while it loads.
  const open: { id: string; title: string; severity: Finding["severity"]; owasp: string; status: string; ticketId: string | null; occurrences?: number; regulation?: string[] }[] = findings
    ? findings
        .filter((f) => f.status === "open" || f.status === "retesting")
        .sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity] || b.lastSeen - a.lastSeen)
        .map((f) => ({ id: f.id, title: f.title, severity: f.severity, owasp: f.owasp, status: f.status, ticketId: f.ticketId ?? null, occurrences: f.occurrences, regulation: f.regulation }))
    : S.findings.top;
  const shown = open.slice(0, 6);
  return (
    <Panel
      className={className}
      icon="rocket_launch"
      tone={g.status === "PASS" ? "success" : "error"}
      delay={delay}
      title={`Release readiness · ${S.org.release}`}
      sub="What has to be true before the voice agent ships, and the red-team findings standing in the way"
      bodyClass="px-6 pb-6 pt-2"
      actions={<MoreLink href="/redteam">Red Team</MoreLink>}
    >
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* criteria */}
        <div className="min-w-0 rounded-[20px] bg-[var(--rp-nest,var(--surface-1))] p-5 xl:col-span-5">
          <div className="flex items-center gap-3">
            <GateChip status={g.status} size="sm" />
            <span className="text-[14px] text-[var(--on-surface-var)]">
              <b className="font-medium text-[var(--on-surface)] tnum">
                {met} of {g.criteria.length}
              </b>{" "}
              criteria met
            </span>
          </div>
          {g.reason && <p className="mt-3 text-[13px] leading-5 text-[var(--on-surface-var)]">“{g.reason}”</p>}
          <div className="mt-2 flex items-center gap-1.5 text-[12px] text-[var(--muted)]">
            <Avatar name={g.setBy} size={20} />
            <span className="truncate">
              Set by <span className="mono">{g.setBy}</span> · <RelTime ts={Date.parse(g.at)} />
            </span>
          </div>
          <ul className="mt-4 divide-y divide-[var(--outline-var)] border-t border-[var(--outline-var)]">
            {g.criteria.map((c) => (
              <li key={c.id} className="flex min-h-[44px] items-center gap-3 py-2">
                <MIcon name={c.ok ? "check_circle" : "cancel"} size={20} fill className={c.ok ? "text-[var(--g-green)]" : "text-[var(--g-red)]"} />
                <span className={`min-w-0 flex-1 text-[14px] leading-5 ${c.ok ? "text-[var(--on-surface-var)]" : "font-medium text-[var(--on-surface)]"}`}>{c.label}</span>
                <span className={`max-w-[42%] truncate text-right text-[12px] ${c.ok ? "text-[var(--muted)]" : "font-medium text-[var(--error)]"}`} title={c.detail}>
                  {c.detail}
                </span>
              </li>
            ))}
          </ul>
        </div>

        {/* findings */}
        <div className="min-w-0 xl:col-span-7">
          <div className="flex items-baseline justify-between px-1 pb-2">
            <span className="text-[12px] font-medium leading-4 tracking-[0.5px] text-[var(--muted)]">OPEN FINDINGS</span>
            <span className="text-[12px] text-[var(--muted)] tnum">
              {open.length} open or re-testing · {S.findings.total} total
            </span>
          </div>
          {open.length === 0 ? (
            <EmptyState icon="task_alt" tone="success" title="No open findings" body="Every red-team finding is fixed or accepted." className="!py-8" />
          ) : (
            <div className="tbl-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th className="!pl-1">Severity</th>
                    <th>Finding</th>
                    <th>Ticket</th>
                    <th className="!pr-1">Owner</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((f) => {
                    const t = f.ticketId ? byId.get(f.ticketId) : undefined;
                    return (
                      <tr key={f.id}>
                        <td className="!pl-1 align-middle">
                          <SevChip s={f.severity} />
                        </td>
                        <td className="max-w-0 w-full">
                          <Link href={`/redteam?finding=${f.id}`} className="block min-w-0 hover:underline">
                            <span className="block truncate text-[14px] leading-5 text-[var(--on-surface)]" title={f.title}>
                              {f.title}
                            </span>
                          </Link>
                          <span className="mt-0.5 flex items-center gap-1.5 overflow-hidden whitespace-nowrap text-[12px] leading-4 text-[var(--muted)]">
                            <span className="mono">{f.id}</span>
                            <span>·</span>
                            <span className="truncate" title={OWASP_2025[f.owasp]}>
                              {f.owasp} {OWASP_2025[f.owasp]}
                            </span>
                            {f.status === "retesting" && <span className="flex-none text-[var(--tertiary)]">· re-testing</span>}
                          </span>
                        </td>
                        <td className="whitespace-nowrap">
                          {f.ticketId ? (
                            <span className="flex flex-col">
                              <span className="mono text-[13px] text-[var(--on-surface)]">{f.ticketId}</span>
                              <span className="text-[12px] leading-4 text-[var(--muted)]">{t ? (t.status === "in_progress" ? "In progress" : t.status === "resolved" ? "Resolved" : "Open") : "—"}</span>
                            </span>
                          ) : (
                            <ToneChip tone="warning" icon="warning">
                              No ticket
                            </ToneChip>
                          )}
                        </td>
                        <td className="!pr-1 whitespace-nowrap">
                          {t ? (
                            <span className="flex items-center gap-2">
                              <Avatar name={t.assignee} size={24} />
                              <span className="text-[13px] text-[var(--on-surface-var)]">{actorName(t.assignee)}</span>
                            </span>
                          ) : (
                            <span className="text-[13px] text-[var(--muted)]">Unassigned</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {open.length > shown.length && (
            <div className="px-1 pt-3 text-[13px] text-[var(--muted)]">
              +{open.length - shown.length} more on the{" "}
              <Link href="/redteam" className="font-medium text-[var(--primary)] hover:underline">
                Red Team page
              </Link>
            </div>
          )}
        </div>
      </div>
    </Panel>
  );
}
