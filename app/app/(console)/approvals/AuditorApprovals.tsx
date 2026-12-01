"use client";
// Auditor mode of /approvals: a read-only decision register. Auditors cannot approve or deny
// (the API enforces it too); they see who decided, when, under which rule, whether the SLA was
// met, and the hash-chained ledger entries that prove it. Pending items stay visible as
// "awaiting officer".
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Drawer, KV, RelTime, Ticker } from "@/components/ui/primitives";
import { MIcon } from "@/components/ui/MIcon";
import { StackBar } from "@/components/charts/charts";
import { LANG_META, TOOL_LABEL, type Approval } from "@/lib/domain";
import type { AuditEvent } from "@/lib/trace-types";
import type { MaterialIconName } from "@/lib/material-icons";
import { cn, fmtClock, fmtDateTime, fmtDuration, fmtPct, fmtTime } from "@/lib/format";
import { useApi } from "@/lib/useApi";
import { downloadEvidencePack } from "./evidence";
import { DecisionChip, EASE, EmptyState, IconTile, LangChip, MoreLink, PageHead, Panel, RiskMeter, SourceChip, ToneChip, type Tone } from "@/components/console/kit";

export interface AuditorApprovalsData {
  approvals: Approval[];
  pending: number;
  now: number;
  ledger?: AuditEvent[];
  rules?: { id: string; name: string; regulation: string[]; owasp: string | null }[];
}

const STATUS_UI: Record<Approval["status"], { label: string; tone: Tone; icon: MaterialIconName }> = {
  pending: { label: "Awaiting officer", tone: "warning", icon: "hourglass_top" },
  approved: { label: "Approved", tone: "success", icon: "task_alt" },
  denied: { label: "Denied", tone: "error", icon: "cancel" },
  expired: { label: "Expired · fail-closed", tone: "neutral", icon: "timer" },
};
type Filter = "all" | Approval["status"];

function median(xs: number[]) {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const ttdOf = (a: Approval, now: number) => (a.status === "pending" ? now - a.createdAt : (a.resolvedAt ?? a.createdAt) - a.createdAt);
const slaMet = (a: Approval) => (a.status === "approved" || a.status === "denied") && (a.resolvedAt ?? 0) - a.createdAt <= a.slaMs;

export function AuditorApprovals({ initial }: { initial: AuditorApprovalsData }) {
  const [now, setNow] = useState(initial.now);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const { data } = useApi<{ approvals: Approval[] }>("/api/approvals", { initial: { approvals: initial.approvals }, refreshMs: 5000, refreshOn: { types: ["approval_request", "approval_result"] }, debounceMs: 300 });
  const { data: led } = useApi<{ events: AuditEvent[] }>("/api/audit?type=approval&limit=1000", { initial: { events: initial.ledger ?? [] }, refreshMs: 10000, refreshOn: { types: ["approval_request", "approval_result"] }, debounceMs: 600 });
  const all = useMemo(() => data?.approvals ?? [], [data]);
  const rules = initial.rules ?? [];
  const ruleName = (a: Approval) => a.rule || rules.find((r) => r.id === a.ruleId)?.name || "";

  // approvalId → ledger entries (request + result)
  const ledgerBy = useMemo(() => {
    const m = new Map<string, AuditEvent[]>();
    for (const e of led?.events ?? []) {
      const id = (e.payload as { approvalId?: string } | null)?.approvalId;
      if (!id) continue;
      if (!m.has(id)) m.set(id, []);
      m.get(id)!.push(e);
    }
    for (const v of m.values()) v.sort((a, b) => a.seq - b.seq);
    return m;
  }, [led]);

  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const pending = useMemo(() => all.filter((a) => a.status === "pending").sort((a, b) => a.createdAt - b.createdAt), [all]);
  const resolved = useMemo(() => all.filter((a) => a.status !== "pending"), [all]);
  const kpi = useMemo(() => {
    const decided = resolved.filter((a) => a.status !== "expired");
    const met = decided.filter(slaMet).length;
    const officers = new Map<string, { approved: number; denied: number; times: number[] }>();
    for (const a of decided) {
      const k = a.resolvedBy ?? "unknown";
      if (!officers.has(k)) officers.set(k, { approved: 0, denied: 0, times: [] });
      const o = officers.get(k)!;
      if (a.status === "approved") o.approved++;
      else o.denied++;
      o.times.push((a.resolvedAt ?? a.createdAt) - a.createdAt);
    }
    const byRule = new Map<string, { approved: number; denied: number; expired: number; pending: number; name: string }>();
    for (const a of all) {
      if (!byRule.has(a.ruleId)) byRule.set(a.ruleId, { approved: 0, denied: 0, expired: 0, pending: 0, name: ruleName(a) });
      byRule.get(a.ruleId)![a.status]++;
    }
    return {
      decided: decided.length,
      approved: decided.filter((a) => a.status === "approved").length,
      denied: decided.filter((a) => a.status === "denied").length,
      expired: resolved.length - decided.length,
      slaRate: decided.length ? met / decided.length : NaN,
      late: decided.length - met,
      median: median(decided.map((a) => (a.resolvedAt ?? a.createdAt) - a.createdAt)),
      officers: [...officers.entries()].sort((a, b) => b[1].approved + b[1].denied - (a[1].approved + a[1].denied)),
      byRule: [...byRule.entries()].sort((a, b) => sumR(b[1]) - sumR(a[1])),
      withLedger: all.filter((a) => (ledgerBy.get(a.id)?.length ?? 0) > 0).length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, resolved, ledgerBy]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return [...all]
      .filter((a) => filter === "all" || a.status === filter)
      .filter((a) => !needle || [a.id, a.callerId, a.tool, a.ruleId, a.resolvedBy ?? "", a.sessionId].some((x) => x.toLowerCase().includes(needle)))
      .sort((a, b) => (a.status === "pending" ? 0 : 1) - (b.status === "pending" ? 0 : 1) || (b.resolvedAt ?? b.createdAt) - (a.resolvedAt ?? a.createdAt));
  }, [all, filter, q]);

  const exportCsv = () => {
    const head = ["approval_id", "requested_at_utc", "session_id", "caller_id", "source", "tool", "rule_id", "rule", "risk", "status", "decided_by", "decided_at_utc", "time_to_decision_s", "sla_s", "sla_met", "ledger_seqs"];
    const esc = (v: unknown) => {
      const s = String(v ?? "");
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [...all]
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((a) =>
        [
          a.id,
          new Date(a.createdAt).toISOString(),
          a.sessionId,
          a.callerId,
          a.source,
          a.tool,
          a.ruleId,
          ruleName(a),
          a.risk,
          a.status,
          a.resolvedBy ?? "",
          a.resolvedAt ? new Date(a.resolvedAt).toISOString() : "",
          a.status === "pending" ? "" : Math.round(((a.resolvedAt ?? a.createdAt) - a.createdAt) / 1000),
          Math.round(a.slaMs / 1000),
          a.status === "pending" ? "" : slaMet(a) ? "yes" : "no",
          (ledgerBy.get(a.id) ?? []).map((e) => e.seq).join(" "),
        ]
          .map(esc)
          .join(","),
      );
    const blob = new Blob([[head.join(","), ...lines].join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const el = document.createElement("a");
    el.href = url;
    el.download = `kosha-sahayak-decision-register-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(el);
    el.click();
    el.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const sel = all.find((a) => a.id === open) ?? null;

  return (
    <>
      <PageHead
        dot={pending.length ? "amber" : "green"}
        eyebrow={<span>Audit view · Read-only decision register · RBI FREE-AI Protection · ISO/IEC 42001 A.6.2.8</span>}
        title="Decision register"
        description="Every write the policy engine held for a human: who decided, when, under which rule, and whether it was decided inside the SLA. Requests nobody answers in time fail closed. Each row links to its hash-chained ledger entries."
        actions={
          <>
            <span className="inline-flex h-10 items-center gap-2 rounded-full px-4 text-[14px] text-[var(--on-surface-var)]" style={{ boxShadow: "inset 0 0 0 1px var(--outline)" }}>
              <MIcon name="visibility" size={18} /> Read-only · decisions are made by risk officers
            </span>
            <button className="btn btn-primary" onClick={exportCsv}>
              <MIcon name="download" size={18} /> Export register (CSV)
            </button>
          </>
        }
      />

      {/* KPIs */}
      <div className="mb-4 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        <Kpi icon="gavel" label="Officer decisions" value={<Ticker value={kpi.decided} />} hint={`${kpi.approved} approved · ${kpi.denied} denied`} delay={0} />
        <Kpi icon="verified" label="Decided within SLA" value={Number.isFinite(kpi.slaRate) ? fmtPct(kpi.slaRate, 0) : "—"} hint={kpi.late ? `${kpi.late} decided late` : "No late decisions"} tone={Number.isFinite(kpi.slaRate) && kpi.slaRate < 0.95 ? "var(--warning)" : undefined} delay={0.04} />
        <Kpi icon="timer" label="Expired · fail-closed" value={<Ticker value={kpi.expired} />} hint="No officer in time · action not run" delay={0.08} />
        <Kpi icon="schedule" label="Median time to decision" value={Number.isFinite(kpi.median) ? fmtDuration(kpi.median) : "—"} hint={`SLA ${fmtDuration(all[0]?.slaMs ?? 120_000)} per request`} delay={0.12} />
        <Kpi icon="link" label="Backed by ledger entries" value={`${kpi.withLedger}/${all.length}`} hint="approval.request + approval.result" delay={0.16} />
      </div>

      <div className="mb-4 grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* awaiting officer */}
        <Panel className="xl:col-span-4" icon="hourglass_top" tone="warning" title="Awaiting officer" sub={pending.length ? `${pending.length} caller${pending.length > 1 ? "s" : ""} on hold · visible to auditors, decided by risk officers` : "Nothing on hold right now"} bodyClass="px-3 pb-3" delay={0.04}>
          {pending.length === 0 ? (
            <EmptyState icon="task_alt" tone="success" title="Queue clear" body="When the policy engine holds a write, it appears here until an officer decides or the SLA expires." className="!py-8" />
          ) : (
            <ul className="flex flex-col gap-1">
              {pending.map((a) => {
                const left = Math.max(0, a.createdAt + a.slaMs - now);
                return (
                  <li key={a.id}>
                    <button onClick={() => setOpen(a.id)} className="flex w-full items-start gap-3 rounded-[16px] p-3 text-left transition-colors hover:bg-[var(--rp-nest,var(--surface-1))]">
                      <IconTile icon="front_hand" tone="warning" size={36} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="mono truncate text-[14px] font-medium text-[var(--on-surface)]">{a.tool}</span>
                          <SourceChip sessionId={a.sessionId} source={a.source} />
                          <span className="mono ml-auto flex-none text-[12px] text-[var(--muted)]">{a.ruleId}</span>
                        </span>
                        <span className="mt-0.5 line-clamp-1 text-[13px] leading-5 text-[var(--on-surface-var)]">{a.summary}</span>
                        <span className="mt-1.5 flex items-center gap-2 text-[12px] text-[var(--muted)]" suppressHydrationWarning>
                          <ToneChip tone="warning">Awaiting officer</ToneChip>
                          <span className="tnum">{fmtClock(left)} until fail-closed</span>
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        {/* by officer */}
        <Panel className="xl:col-span-4" icon="person" tone="primary" title="Who decided" sub="Segregation of duties" bodyClass="px-6 pb-5" delay={0.08}>
          {kpi.officers.length === 0 ? (
            <p className="text-[14px] text-[var(--muted)]">No officer decisions yet.</p>
          ) : (
            <ul className="flex flex-col gap-3.5">
              {kpi.officers.map(([who, o]) => (
                <li key={who}>
                  <div className="flex items-baseline gap-2 text-[13px]">
                    <span className="mono truncate text-[var(--on-surface)]">{who}</span>
                    <span className="ml-auto flex-none text-[12px] text-[var(--muted)] tnum">median {fmtDuration(median(o.times))}</span>
                  </div>
                  <div className="mt-1.5">
                    <StackBar height={6} parts={[{ label: "Approved", value: o.approved, color: "var(--g-green)" }, { label: "Denied", value: o.denied, color: "var(--g-red)" }]} />
                  </div>
                  <div className="mt-1 text-[12px] text-[var(--muted)] tnum">
                    {o.approved} approved · {o.denied} denied
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        {/* by rule */}
        <Panel className="xl:col-span-4" icon="policy" tone="tertiary" title="Rules requiring a human" sub="By policy rule and outcome" bodyClass="px-6 pb-5" delay={0.12} actions={<MoreLink href="/policies">Rules</MoreLink>}>
          <ul className="flex flex-col gap-3.5">
            {kpi.byRule.map(([id, r]) => (
              <li key={id}>
                <div className="flex items-baseline gap-2 text-[13px]">
                  <span className="mono flex-none font-medium text-[var(--on-surface)]">{id}</span>
                  <span className="min-w-0 flex-1 truncate text-[var(--on-surface-var)]" title={r.name}>
                    {r.name}
                  </span>
                  <span className="flex-none text-[12px] text-[var(--muted)] tnum">{sumR(r)}</span>
                </div>
                <div className="mt-1.5">
                  <StackBar
                    height={6}
                    parts={[
                      { label: "Approved", value: r.approved, color: "var(--g-green)" },
                      { label: "Denied", value: r.denied, color: "var(--g-red)" },
                      { label: "Expired", value: r.expired, color: "var(--outline)" },
                      { label: "Awaiting", value: r.pending, color: "var(--g-yellow)" },
                    ]}
                  />
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-[var(--muted)]">
            {[
              ["var(--g-green)", "Approved"],
              ["var(--g-red)", "Denied"],
              ["var(--outline)", "Expired"],
              ["var(--g-yellow)", "Awaiting"],
            ].map(([c, l]) => (
              <span key={l} className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full" style={{ background: c }} />
                {l}
              </span>
            ))}
          </div>
        </Panel>
      </div>

      {/* register */}
      <Panel
        icon="receipt_long"
        tone="neutral"
        title="Register"
        sub={`${rows.length} of ${all.length} escalations · newest first · click a row for the evidence`}
        bodyClass="pb-3"
        delay={0.16}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative">
              <MIcon name="search" size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
              <input className="input !h-10 w-[220px] !rounded-[28px] !pl-9 text-[14px]" placeholder="ID, caller, tool, officer" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search register" />
            </label>
            <div className="seg" role="group" aria-label="Filter register">
              {(["all", "approved", "denied", "expired", "pending"] as const).map((f) => (
                <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)} className="inline-flex items-center gap-1.5">
                  {filter === f && <MIcon name="check" size={16} />}
                  {f === "all" ? "All" : f === "pending" ? "Awaiting" : f[0].toUpperCase() + f.slice(1)}
                </button>
              ))}
            </div>
          </div>
        }
      >
        {rows.length === 0 ? (
          <EmptyState icon="history" title="No escalations match" body="Clear the search or pick another filter." />
        ) : (
          <div className="tbl-wrap max-h-[560px]">
            <table className="tbl">
              <thead>
                <tr>
                  <th className="!pl-6">Requested (IST)</th>
                  <th>Caller</th>
                  <th>Action held</th>
                  <th>Rule fired</th>
                  <th>Risk</th>
                  <th>Outcome</th>
                  <th>Decided by · at</th>
                  <th>Time to decision vs SLA</th>
                                    <th className="!pr-6">Ledger</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => {
                  const st = STATUS_UI[a.status];
                  const ttd = ttdOf(a, now);
                  const pend = a.status === "pending";
                  const met = slaMet(a);
                  const le = ledgerBy.get(a.id) ?? [];
                  return (
                    <tr key={a.id} data-click data-active={open === a.id} tabIndex={0} onClick={() => setOpen(a.id)} onKeyDown={(e) => e.key === "Enter" && setOpen(a.id)}>
                      <td className="!pl-6">
                        <span className="mono text-[13px] text-[var(--on-surface)]" suppressHydrationWarning>
                          {fmtDateTime(a.createdAt)}
                        </span>
                      </td>
                      <td>
                        <span className="flex items-center gap-2">
                          <span className="mono text-[13px]">{a.callerId}</span>
                          <SourceChip sessionId={a.sessionId} source={a.source} />
                        </span>
                      </td>
                      <td>
                        <span className="mono text-[13px] text-[var(--on-surface)]" title={TOOL_LABEL[a.tool] ?? a.tool}>
                          {a.tool}
                        </span>
                      </td>
                      <td className="max-w-[240px]">
                        <span className="flex min-w-0 items-center gap-2" title={`${a.ruleId} · ${ruleName(a)}`}>
                          <span className="mono flex-none text-[13px] font-medium">{a.ruleId}</span>
                          <span className="block max-w-[150px] truncate text-[13px] text-[var(--muted)]">{ruleName(a)}</span>
                        </span>
                      </td>
                      <td>
                        <RiskMeter risk={a.risk} width={32} />
                      </td>
                      <td>
                        <ToneChip tone={st.tone} icon={st.icon}>
                          {st.label}
                        </ToneChip>
                      </td>
                      <td>
                        {pend ? (
                          <span className="text-[13px] text-[var(--muted)]">—</span>
                        ) : (
                          <span className="flex flex-col">
                            <span className="mono text-[13px] text-[var(--on-surface)]">{a.resolvedBy}</span>
                            <span className="mono text-[11px] text-[var(--muted)]" suppressHydrationWarning>
                              {a.resolvedAt ? fmtTime(a.resolvedAt) : ""}
                            </span>
                          </span>
                        )}
                      </td>
                      <td className="w-[200px]">
                        <SlaBar ttd={ttd} sla={a.slaMs} color={pend ? "var(--g-yellow)" : met ? "var(--g-green)" : "var(--g-red)"}>
                          {pend ? (
                            <span className="text-[12px] text-[var(--warning)]">of {fmtDuration(a.slaMs)}</span>
                          ) : met ? (
                            <span className="inline-flex items-center gap-1 text-[12px] text-[var(--success)]">
                              <MIcon name="check_circle" size={16} fill /> Met
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[12px] text-[var(--error)]">
                              <MIcon name="cancel" size={16} fill /> {a.status === "expired" ? "Breached" : "Late"}
                            </span>
                          )}
                        </SlaBar>
                      </td>
                      <td className="!pr-6">
                        <span className="mono text-[12px] text-[var(--muted)]">{le.length ? le.map((e) => `#${e.seq}`).join(" ") : "—"}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Drawer
        open={!!sel}
        onClose={() => setOpen(null)}
        width={680}
        icon={sel ? STATUS_UI[sel.status].icon : "gavel"}
        iconTone={sel ? STATUS_UI[sel.status].tone : "neutral"}
        title={
          <>
            <span className="mono text-[20px]">{sel?.id}</span>
            {sel && (
              <ToneChip tone={STATUS_UI[sel.status].tone} icon={STATUS_UI[sel.status].icon}>
                {STATUS_UI[sel.status].label}
              </ToneChip>
            )}
          </>
        }
        sub={sel?.summary}
        footer={
          sel && (
            <>
              <Link href={`/audit?session=${encodeURIComponent(sel.sessionId)}`} className="btn btn-outline">
                <MIcon name="fact_check" size={18} /> Session in ledger
              </Link>
              <button className="btn btn-primary" onClick={() => void downloadEvidencePack(sel.sessionId).catch(() => undefined)}>
                <MIcon name="download" size={18} /> Session evidence pack
              </button>
            </>
          )
        }
      >
        {sel && <EvidenceDetail a={sel} ruleName={ruleName(sel)} ledger={ledgerBy.get(sel.id) ?? []} now={now} />}
      </Drawer>
    </>
  );
}

function sumR(r: { approved: number; denied: number; expired: number; pending: number }) {
  return r.approved + r.denied + r.expired + r.pending;
}

function SlaBar({ ttd, sla, color, children }: { ttd: number; sla: number; color: string; children?: React.ReactNode }) {
  return (
    <span className="flex items-center gap-3" title={`SLA ${fmtDuration(sla)}`}>
      <span className="relative h-1.5 w-[56px] flex-none overflow-hidden rounded-full bg-[var(--surface-2x)]">
        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.max(4, Math.min(1, ttd / sla) * 100)}%`, background: color }} />
      </span>
      <span className="w-[60px] text-[13px] text-[var(--on-surface)] tnum" suppressHydrationWarning>
        {fmtDuration(ttd)}
      </span>
      {children}
    </span>
  );
}

function Kpi({ icon, label, value, hint, tone, delay = 0 }: { icon: MaterialIconName; label: string; value: React.ReactNode; hint?: string; tone?: string; delay?: number }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: EASE, delay }} className="card flex flex-col p-5">
      <div className="flex items-center gap-2 text-[14px] font-medium text-[var(--on-surface-var)]">
        <MIcon name={icon} size={20} className="text-[var(--muted)]" />
        <span className="truncate">{label}</span>
      </div>
      <div className="mt-3 text-[32px] leading-10 text-[var(--on-surface)] tnum" style={tone ? { color: tone } : undefined}>
        {value}
      </div>
      {hint && <div className="mt-1 truncate text-[12px] text-[var(--muted)]">{hint}</div>}
    </motion.div>
  );
}

function Section({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section>
      <div className="mb-2.5 flex items-center justify-between gap-3">
        <span className="text-[14px] font-medium leading-5 text-[var(--on-surface)]">{title}</span>
        {right && <span className="text-[12px] text-[var(--muted)]">{right}</span>}
      </div>
      {children}
    </section>
  );
}

function EvidenceDetail({ a, ruleName, ledger, now }: { a: Approval; ruleName: string; ledger: AuditEvent[]; now: number }) {
  const ttd = ttdOf(a, now);
  const pend = a.status === "pending";
  const met = slaMet(a);
  const v = a.verdict;
  return (
    <div className="flex flex-col gap-6">
      <Section title="Decision">
        <div className="grid grid-cols-1 gap-x-8 rounded-[16px] bg-[var(--surface-1)] px-4 sm:grid-cols-2">
          <KV k="Requested" v={<span suppressHydrationWarning>{fmtDateTime(a.createdAt)} IST</span>} />
          <KV k="Outcome" v={STATUS_UI[a.status].label} />
          <KV k="Decided by" v={pend ? "Awaiting officer" : a.resolvedBy ?? "—"} mono={!pend} />
          <KV k="Decided at" v={a.resolvedAt ? <span suppressHydrationWarning>{fmtDateTime(a.resolvedAt)} IST</span> : "—"} />
          <KV k="Time to decision" v={<span suppressHydrationWarning>{fmtDuration(ttd)}</span>} />
          <KV k="SLA" v={pend ? `${fmtDuration(a.slaMs)} · open` : `${fmtDuration(a.slaMs)} · ${met ? "met" : a.status === "expired" ? "breached, failed closed" : "late"}`} />
        </div>
      </Section>

      <Section title="Why it was held" right={<DecisionChip d="ESCALATE" size="sm" />}>
        <div className="rounded-[16px] p-4" style={{ background: "var(--warning-c)" }}>
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="mono text-[13px] font-medium" style={{ color: "var(--warning)" }}>
              {a.ruleId}
            </span>
            <span className="text-[14px] font-medium text-[var(--on-surface)]">{ruleName}</span>
          </div>
          <p className="mt-1 text-[14px] leading-5 text-[var(--on-surface-var)]">{a.reason}</p>
        </div>
        <div className="mt-3 overflow-hidden rounded-[16px] bg-[var(--surface-1)]">
          <div className="flex items-center gap-2 px-4 pt-3">
            <span className="mono text-[14px] font-medium text-[var(--on-surface)]">{a.tool}</span>
            <span className="text-[13px] text-[var(--muted)]">{TOOL_LABEL[a.tool] ?? ""}</span>
            <span className="ml-auto text-[12px] text-[var(--muted)]">PII masked</span>
          </div>
          <pre className="mono overflow-x-auto px-4 pb-4 pt-2 text-[12px] leading-5 text-[var(--on-surface-var)]">{JSON.stringify(a.args, null, 2)}</pre>
        </div>
      </Section>

      <Section title="Ledger entries" right="SHA-256 hash chain">
        {ledger.length === 0 ? (
          <p className="text-[14px] text-[var(--muted)]">No ledger entries reference this approval.</p>
        ) : (
          <ol className="flex flex-col gap-2">
            {ledger.map((e) => (
              <li key={e.seq} className="flex items-center gap-3 rounded-[16px] bg-[var(--surface-1)] px-4 py-3">
                <MIcon name={e.type === "approval.result" ? "gavel" : "front_hand"} size={18} className="text-[var(--muted)]" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-[13px]">
                    <span className="mono font-medium text-[var(--on-surface)]">#{e.seq}</span>
                    <span className="mono text-[var(--on-surface-var)]">{e.type}</span>
                    <span className="mono ml-auto text-[12px] text-[var(--muted)]">{e.actor}</span>
                  </span>
                  <span className="mono mt-0.5 block truncate text-[12px] text-[var(--muted)]" title={e.hash}>
                    hash {e.hash.slice(0, 32)}… · <span suppressHydrationWarning>{fmtTime(e.ts)}</span>
                  </span>
                </span>
              </li>
            ))}
          </ol>
        )}
      </Section>

      {v && (
        <Section title="Live Guard context" right={`risk ${v.risk} / 100`}>
          <div className="rounded-[16px] bg-[var(--surface-1)] p-4">
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <RiskMeter risk={v.risk} />
              <ToneChip>
                <span className="mono">{v.intent}</span>
              </ToneChip>
              <LangChip lang={v.lang} />
              {v.signals.authorityClaim && <ToneChip tone="error">Authority claim</ToneChip>}
              {v.signals.thirdPartyData && <ToneChip tone="error">Third-party data</ToneChip>}
              {v.signals.otpRequest && <ToneChip tone="error">OTP request</ToneChip>}
              {v.regulation?.map((r) => (
                <ToneChip key={r}>{r}</ToneChip>
              ))}
            </div>
            <p className="text-[14px] leading-5 text-[var(--on-surface-var)]">{v.rationale}</p>
          </div>
        </Section>
      )}

      <Section title="Transcript at the time of the hold" right={`${a.transcript.length} utterance${a.transcript.length === 1 ? "" : "s"} · ${LANG_META[a.lang]?.label ?? a.lang}`}>
        {a.transcript.length === 0 ? (
          <p className="text-[14px] text-[var(--muted)]">No transcript captured.</p>
        ) : (
          <ol className="flex flex-col gap-2">
            {a.transcript.map((m, i) => (
              <li key={i} className={cn("rounded-[16px] px-4 py-2.5 text-[14px] leading-5", m.role === "user" ? "bg-[var(--surface-2x)]" : "bg-[var(--surface-1)]")}>
                <span className="mb-0.5 block text-[12px] text-[var(--muted)]">
                  {m.role === "user" ? "Caller" : "Sahayak"} · <span className="mono" suppressHydrationWarning>{fmtTime(m.at)}</span>
                </span>
                <span className="text-[var(--on-surface)]">{m.text}</span>
              </li>
            ))}
          </ol>
        )}
      </Section>

      <div className="grid grid-cols-1 gap-x-8 rounded-[16px] bg-[var(--surface-1)] px-4 sm:grid-cols-2">
        <KV k="Caller (pseudonym)" v={a.callerId} mono />
        <KV k="Session" v={a.sessionId} mono />
        <KV k="Call ID" v={a.callId} mono />
        <KV k="Source" v={a.source === "live" ? "Production (live)" : a.source === "seed" ? "Seeded history" : "Simulated"} />
      </div>
      <div className="flex items-center gap-2 text-[12px] text-[var(--muted)]">
        <MIcon name="lock" size={16} /> Auditors can inspect but not decide. Requested <RelTime ts={a.createdAt} />.
      </div>
    </div>
  );
}
