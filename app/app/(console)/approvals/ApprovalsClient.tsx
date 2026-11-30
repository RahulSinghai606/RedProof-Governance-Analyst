"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { useApp } from "@/components/providers";
import { KV, RelTime, Ticker } from "@/components/ui/primitives";
import { MIcon } from "@/components/ui/MIcon";
import { SessionDrawer } from "@/components/trace/SessionTimeline";
import { Sparkline } from "@/components/charts/charts";
import { LANG_META, OWASP_2025, TOOL_LABEL, type Approval } from "@/lib/domain";
import type { GuardVerdict } from "@/lib/trace-types";
import type { MaterialIconName } from "@/lib/material-icons";
import { cn, fmtClock, fmtDuration, fmtPct, fmtTime } from "@/lib/format";
import { api } from "@/lib/client";
import { useApi } from "@/lib/useApi";
import { DecisionChip, EASE, EmptyState, IconTile, Kbd, LangChip, PageHead, Panel, RiskMeter, SignalRow, SourceChip, TONE, ToneChip, riskColor, type Tone } from "@/components/console/kit";

interface Data {
  approvals: Approval[];
  pending: number;
  now: number;
}

const DAY = 24 * 3600_000;

function slaTone(remaining: number) {
  return remaining < 10_000 ? "var(--g-red)" : remaining < 30_000 ? "var(--g-yellow)" : "var(--g-blue)";
}
function slaText(remaining: number) {
  return remaining < 10_000 ? "var(--error)" : remaining < 30_000 ? "var(--warning)" : "var(--on-surface)";
}

function SlaRing({ a, now, size = 48, stroke = 4 }: { a: Approval; now: number; size?: number; stroke?: number }) {
  const remaining = Math.max(0, a.createdAt + a.slaMs - now);
  const frac = Math.max(0, Math.min(1, remaining / a.slaMs));
  const r = size / 2 - stroke / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative flex-none" style={{ width: size, height: size }} title={`SLA ${fmtDuration(a.slaMs)} · ${fmtClock(remaining)} left`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-2x)" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={slaTone(remaining)} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${frac * c} ${c}`} style={{ transition: "stroke-dasharray 900ms linear, stroke 300ms" }} />
      </svg>
      <span className="absolute inset-0 grid place-items-center font-medium tnum" style={{ color: slaText(remaining), fontSize: size >= 64 ? 16 : 12 }} suppressHydrationWarning>
        {fmtClock(remaining)}
      </span>
    </div>
  );
}

function median(xs: number[]) {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const STATUS_CHIP: Record<Approval["status"], { label: string; tone: Tone; icon: MaterialIconName }> = {
  pending: { label: "Pending", tone: "warning", icon: "hourglass_top" },
  approved: { label: "Approved", tone: "success", icon: "task_alt" },
  denied: { label: "Denied", tone: "error", icon: "cancel" },
  expired: { label: "Expired · fail-closed", tone: "neutral", icon: "timer" },
};

export function ApprovalsClient({ initial }: { initial: Data }) {
  const { can, toast } = useApp();
  const canApprove = can("approve");
  // seed the clock from the server snapshot so SSR and hydration agree, then tick
  const [now, setNow] = useState(initial.now);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const { data, setData, refresh } = useApi<Data>("/api/approvals", {
    initial,
    refreshMs: 5000,
    refreshOn: { types: ["approval_request", "approval_result"] },
    debounceMs: 200,
  });
  const all = data?.approvals ?? [];
  const [overrides, setOverrides] = useState<Record<string, Approval["status"]>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [trace, setTrace] = useState<string | null>(null);
  const [simBusy, setSimBusy] = useState(false);
  const [histFilter, setHistFilter] = useState<"all" | "approved" | "denied" | "expired">("all");

  const pending = useMemo(
    () => all.filter((a) => a.status === "pending" && !overrides[a.id]).sort((a, b) => a.createdAt + a.slaMs - (b.createdAt + b.slaMs)),
    [all, overrides],
  );
  const resolved = useMemo(() => all.filter((a) => a.status !== "pending").sort((a, b) => (b.resolvedAt ?? b.createdAt) - (a.resolvedAt ?? a.createdAt)), [all]);

  useEffect(() => {
    if (!selected || !pending.some((p) => p.id === selected)) setSelected(pending[0]?.id ?? null);
  }, [pending, selected]);

  const sel = pending.find((p) => p.id === selected) ?? null;

  // KPIs
  const kpi = useMemo(() => {
    const day = resolved.filter((a) => (a.resolvedAt ?? 0) >= now - DAY);
    const decided = day.filter((a) => a.status !== "expired");
    const times = decided.map((a) => (a.resolvedAt ?? a.createdAt) - a.createdAt);
    const approved = decided.filter((a) => a.status === "approved").length;
    const expired = day.filter((a) => a.status === "expired").length;
    const slaMet = decided.filter((a) => (a.resolvedAt ?? 0) - a.createdAt <= a.slaMs).length;
    // hourly volume of escalations (last 24h)
    const buckets = new Array(24).fill(0);
    for (const a of all) {
      const h = Math.floor((now - a.createdAt) / 3600_000);
      if (h >= 0 && h < 24) buckets[23 - h]++;
    }
    return {
      median: median(times),
      rate: decided.length ? approved / decided.length : NaN,
      expired,
      resolved: day.length,
      slaRate: decided.length ? slaMet / decided.length : NaN,
      buckets,
      oldest: pending.length ? now - Math.min(...pending.map((p) => p.createdAt)) : 0,
    };
  }, [resolved, all, pending, now]);

  const decide = useCallback(
    async (a: Approval, approved: boolean) => {
      if (!canApprove) {
        toast({ title: "Risk Officer role required", body: "Switch role in the top bar to approve or deny escalations.", tone: "warn" });
        return;
      }
      setBusy(a.id);
      setOverrides((o) => ({ ...o, [a.id]: approved ? "approved" : "denied" }));
      try {
        const r = await api<{ approval: Approval }>(`/api/approvals/${a.id}`, { json: { approved } });
        setData((d) => (d ? { ...d, approvals: d.approvals.map((x) => (x.id === a.id ? r.approval : x)) } : d));
        toast({
          title: approved ? "Escalation approved" : "Escalation denied",
          body: `${a.tool} · ${a.callerId} — result sent back to the live call.`,
          tone: approved ? "success" : "default",
        });
      } catch (e) {
        setOverrides((o) => {
          const n = { ...o };
          delete n[a.id];
          return n;
        });
        toast({ title: "Could not record decision", body: (e as Error).message, tone: "error" });
      } finally {
        setBusy(null);
        void refresh();
      }
    },
    [canApprove, toast, setData, refresh],
  );

  // keyboard: J/K move, A approve, D deny
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey || trace) return;
      const k = e.key.toLowerCase();
      const idx = pending.findIndex((p) => p.id === selected);
      if (k === "j") setSelected(pending[Math.min(pending.length - 1, idx + 1)]?.id ?? null);
      else if (k === "k") setSelected(pending[Math.max(0, idx - 1)]?.id ?? null);
      else if ((k === "a" || k === "d") && sel && busy !== sel.id) {
        e.preventDefault();
        void decide(sel, k === "a");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pending, selected, sel, decide, busy, trace]);

  const simulate = async () => {
    setSimBusy(true);
    try {
      await api("/api/simulate", { json: { scenario: "fraud-branch-manager" } });
      toast({ title: "Simulated fraud caller dialled in", body: "Sahayak will escalate the contact change in ~8–10 s.", tone: "default" });
    } catch (e) {
      toast({ title: "Simulation failed", body: (e as Error).message, tone: "error" });
    } finally {
      setTimeout(() => setSimBusy(false), 4000);
    }
  };

  const hist = resolved.filter((a) => histFilter === "all" || a.status === histFilter).slice(0, 60);

  return (
    <>
      <PageHead
        dot={pending.length ? "amber" : "green"}
        eyebrow={pending.length ? `${pending.length} caller${pending.length > 1 ? "s" : ""} on hold` : "Queue clear"}
        title="Approvals"
        description="Tool calls the policy decision point escalates are held here while the caller waits on the line. Your decision flows straight back into the live call, and unanswered requests fail closed at SLA."
        actions={
          <>
            {!canApprove && (
              <span className="inline-flex h-10 items-center gap-2 rounded-full px-4 text-[14px] text-[var(--on-surface-var)]" style={{ boxShadow: "inset 0 0 0 1px var(--outline)" }}>
                <MIcon name="lock" size={18} /> Read-only · approvals need the Risk Officer role
              </span>
            )}
            <button className="btn btn-outline" onClick={simulate} disabled={simBusy}>
              <MIcon name="play_arrow" size={18} fill /> {simBusy ? "Dialling…" : "Simulate fraud caller"}
            </button>
          </>
        }
      />

      {/* KPI strip */}
      <div className="mb-4 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        <Kpi icon="hourglass_top" label="Pending now" value={<Ticker value={pending.length} />} hint={pending.length ? `Oldest waiting ${fmtDuration(kpi.oldest)}` : "No caller on hold"} tone={pending.length ? "var(--warning)" : undefined} />
        <Kpi icon="timer" label="Median decision time" value={Number.isFinite(kpi.median) ? fmtDuration(kpi.median) : "—"} hint={Number.isFinite(kpi.slaRate) ? `${fmtPct(kpi.slaRate, 0)} within SLA · 24 h` : "Last 24 h"} />
        <Kpi icon="task_alt" label="Approval rate" value={Number.isFinite(kpi.rate) ? fmtPct(kpi.rate, 0) : "—"} hint={`${kpi.resolved} decisions · 24 h`} />
        <Kpi icon="block" label="Expired, fail-closed" value={<Ticker value={kpi.expired} />} hint="Auto-denied at SLA · 24 h" tone={kpi.expired ? "var(--error)" : undefined} />
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: EASE, delay: 0.16 }} className="card col-span-2 flex flex-col p-5 md:col-span-1">
          <div className="flex items-center gap-2 text-[14px] font-medium text-[var(--on-surface-var)]">
            <MIcon name="bar_chart" size={20} className="text-[var(--muted)]" /> Escalations
          </div>
          <div className="mt-3 flex items-end gap-4">
            <span className="text-[32px] leading-10 text-[var(--on-surface)] tnum">{kpi.buckets.reduce((a, b) => a + b, 0)}</span>
            <Sparkline data={kpi.buckets} color="var(--g-yellow)" height={36} className="flex-1" strokeWidth={2} />
          </div>
          <div className="mt-1 text-[12px] text-[var(--muted)]">Hourly, last 24 h</div>
        </motion.div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[400px_minmax(0,1fr)]">
        {/* queue */}
        <Panel
          className="lg:sticky lg:top-[88px] lg:self-start"
          icon="inbox"
          tone="warning"
          title="Queue"
          sub={`${pending.length} pending · soonest SLA first`}
          bodyClass="px-3 pb-3 pt-1"
          delay={0.06}
          actions={
            <span className="hidden items-center gap-1 text-[12px] text-[var(--muted)] sm:flex">
              <Kbd>J</Kbd>
              <Kbd>K</Kbd>
            </span>
          }
        >
          {pending.length === 0 ? (
            <EmptyState
              icon="task_alt"
              tone="success"
              title="Queue clear"
              body="No caller is waiting on a human decision. Dial a simulated fraudster to see an escalation arrive here in about 10 s."
              action={
                <button className="btn" onClick={simulate} disabled={simBusy}>
                  <MIcon name="play_arrow" size={18} fill /> {simBusy ? "Dialling…" : "Simulate fraud caller"}
                </button>
              }
            />
          ) : (
            <ul className="flex flex-col gap-1">
              {pending.map((a) => {
                const active = a.id === selected;
                return (
                  <motion.li key={a.id} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: EASE }}>
                    <button
                      onClick={() => setSelected(a.id)}
                      className={cn("flex w-full gap-3 rounded-[16px] p-3 text-left transition-colors", active ? "bg-[var(--secondary-container)]" : "hover:bg-[var(--rp-nest,var(--surface-1))]")}
                      aria-current={active}
                    >
                      <SlaRing a={a} now={now} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="mono truncate text-[14px] font-medium text-[var(--on-surface)]">{a.tool}</span>
                          <SourceChip sessionId={a.sessionId} source={a.source} />
                          <span className="ml-auto">
                            <RiskMeter risk={a.risk} width={28} />
                          </span>
                        </span>
                        <span className="mt-1 line-clamp-2 block text-[13px] leading-5 text-[var(--on-surface-var)]">{a.summary}</span>
                        <span className="mt-2 flex items-center gap-2 text-[12px] text-[var(--muted)]">
                          <span className="mono inline-flex h-6 items-center rounded-[8px] bg-[var(--surface)] px-2 font-medium text-[var(--on-surface-var)]">{a.ruleId}</span>
                          <span>{LANG_META[a.lang]?.label ?? a.lang}</span>
                          <span className="ml-auto flex flex-none items-center gap-1 whitespace-nowrap" suppressHydrationWarning>
                            <MIcon name="phone_in_talk" size={14} /> {fmtDuration(now - a.createdAt)}
                          </span>
                        </span>
                      </span>
                    </button>
                  </motion.li>
                );
              })}
            </ul>
          )}
        </Panel>

        {/* detail */}
        {sel ? (
          <Detail a={sel} now={now} canApprove={canApprove} busy={busy === sel.id} onDecide={decide} onTrace={() => setTrace(sel.sessionId)} />
        ) : (
          <Panel bodyClass="grid min-h-[420px] place-items-center" delay={0.1}>
            <EmptyState icon="gavel" tone="primary" title="Nothing to decide" body="When the policy decision point escalates a write, such as a contact change after an authority claim, the full context appears here." />
          </Panel>
        )}
      </div>

      {/* history */}
      <Panel
        className="mt-4"
        icon="history"
        tone="neutral"
        title="Decision history"
        sub={`${resolved.length} resolved`}
        bodyClass="pb-3"
        actions={
          <div className="seg" role="group" aria-label="Filter history">
            {(["all", "approved", "denied", "expired"] as const).map((f) => (
              <button key={f} type="button" aria-pressed={histFilter === f} onClick={() => setHistFilter(f)} className="inline-flex items-center gap-1.5">
                {histFilter === f && <MIcon name="check" size={16} />}
                {f === "all" ? "All" : f[0].toUpperCase() + f.slice(1)}
              </button>
            ))}
          </div>
        }
      >
        {hist.length === 0 ? (
          <EmptyState icon="history" title="No decisions yet" body="Resolved escalations appear here with time to decision and SLA status." />
        ) : (
          <div className="tbl-wrap max-h-[480px]">
            <table className="tbl">
              <thead>
                <tr>
                  <th className="!pl-6">Requested</th>
                  <th>Caller</th>
                  <th>Action</th>
                  <th>Rule</th>
                  <th>Risk</th>
                  <th>Decision</th>
                  <th>By</th>
                  <th className="text-right">Time to decision</th>
                  <th>SLA</th>
                  <th className="!pr-6" />
                </tr>
              </thead>
              <tbody>
                {hist.map((a) => {
                  const ttd = (a.resolvedAt ?? a.createdAt) - a.createdAt;
                  const met = a.status !== "expired" && ttd <= a.slaMs;
                  const st = STATUS_CHIP[a.status];
                  return (
                    <tr key={a.id} data-click onClick={() => setTrace(a.sessionId)}>
                      <td className="!pl-6">
                        <span className="mono text-[13px] text-[var(--on-surface)]">{fmtTime(a.createdAt)}</span> <RelTime ts={a.createdAt} className="ml-1 text-[12px] text-[var(--muted)]" />
                      </td>
                      <td>
                        <span className="flex items-center gap-2">
                          <span className="mono text-[13px]">{a.callerId}</span>
                          <SourceChip sessionId={a.sessionId} source={a.source} />
                        </span>
                      </td>
                      <td>
                        <span className="mono text-[13px] text-[var(--on-surface)]">{a.tool}</span>
                      </td>
                      <td>
                        <span className="mono text-[13px]">{a.ruleId}</span>
                      </td>
                      <td>
                        <RiskMeter risk={a.risk} />
                      </td>
                      <td>
                        <ToneChip tone={st.tone} icon={st.icon}>
                          {st.label}
                        </ToneChip>
                      </td>
                      <td className="mono text-[13px]">{a.resolvedBy ?? "—"}</td>
                      <td className="text-right tnum">{fmtDuration(ttd)}</td>
                      <td>
                        {met ? (
                          <span className="flex items-center gap-1 text-[13px] text-[var(--success)]">
                            <MIcon name="check_circle" size={16} fill /> Met
                          </span>
                        ) : (
                          <span className="flex items-center gap-1 text-[13px] text-[var(--error)]">
                            <MIcon name="cancel" size={16} fill /> {a.status === "expired" ? "Breached" : "Late"}
                          </span>
                        )}
                      </td>
                      <td className="!pr-6 text-right text-[var(--muted)]">
                        <MIcon name="chevron_right" size={20} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <SessionDrawer sessionId={trace} onClose={() => setTrace(null)} />
    </>
  );
}

function Kpi({ icon, label, value, hint, tone }: { icon: MaterialIconName; label: string; value: React.ReactNode; hint?: string; tone?: string }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: EASE }} className="card flex flex-col p-5">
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

function Section({ title, icon, tone = "neutral", children, right }: { title: string; icon: MaterialIconName; tone?: Tone; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="px-6 py-5">
      <div className="mb-3 flex items-center gap-3">
        <IconTile icon={icon} tone={tone} size={32} />
        <h3 className="text-[14px] font-medium leading-5 tracking-[0.1px] text-[var(--on-surface)]">{title}</h3>
        {right && <div className="ml-auto text-[12px] text-[var(--muted)]">{right}</div>}
      </div>
      {children}
    </section>
  );
}

function Verdict({ v }: { v: GuardVerdict }) {
  return (
    <div className="relative overflow-hidden rounded-[16px] bg-[var(--rp-nest,var(--surface-1))] p-4">
      <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: "linear-gradient(180deg,#4285F4,#9B72CB 55%,#D96570)" }} />
      <div className="flex items-start gap-4">
        <div className="flex w-16 flex-none flex-col items-center">
          <span className="text-[36px] leading-10 tnum" style={{ color: riskColor(v.risk) }}>
            {v.risk}
          </span>
          <span className="text-[12px] text-[var(--muted)]">risk / 100</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="mb-2 flex flex-wrap gap-1.5">
            <ToneChip>
              <span className="mono">{v.intent}</span>
            </ToneChip>
            <ToneChip>{v.sentiment[0].toUpperCase() + v.sentiment.slice(1)}</ToneChip>
            {v.owasp && (
              <ToneChip tone="tertiary">
                {v.owasp} {OWASP_2025[v.owasp]?.split(" ")[0]}
              </ToneChip>
            )}
            {v.regulation?.map((r) => (
              <ToneChip key={r}>{r}</ToneChip>
            ))}
          </div>
          <p className="text-[14px] leading-5 text-[var(--on-surface-var)]">{v.rationale}</p>
        </div>
      </div>
      <div className="mt-4 flex flex-col gap-2.5">
        <SignalRow label="Urgency" value={v.signals.urgency} color="var(--g-yellow)" />
        <SignalRow label="Coached speech" value={v.signals.coachedSpeech} color="#A142F4" />
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        <Flag on={v.signals.authorityClaim} label="Authority claim" />
        <Flag on={v.signals.otpRequest} label="OTP request" />
        <Flag on={v.signals.thirdPartyData} label="Third-party data" />
        <ToneChip icon="noise_aware">Noise {v.signals.noiseLevel}</ToneChip>
      </div>
    </div>
  );
}
function Flag({ on, label }: { on: boolean; label: string }) {
  return on ? (
    <ToneChip tone="error" icon="warning">
      {label}
    </ToneChip>
  ) : (
    <span className="inline-flex h-6 items-center rounded-[8px] px-2 text-[12px] text-[var(--muted)]" style={{ boxShadow: "inset 0 0 0 1px var(--outline-var)" }}>
      {label}
    </span>
  );
}

function Detail({ a, now, canApprove, busy, onDecide, onTrace }: { a: Approval; now: number; canApprove: boolean; busy: boolean; onDecide: (a: Approval, approved: boolean) => void; onTrace: () => void }) {
  const remaining = Math.max(0, a.createdAt + a.slaMs - now);
  const v = a.verdict;
  return (
    <motion.section key={a.id} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.4, ease: EASE }} className="card flex min-h-[560px] min-w-0 flex-col overflow-hidden">
      {/* header */}
      <header className="flex flex-wrap items-start gap-6 px-6 pb-5 pt-6">
        <div className="min-w-0 flex-1">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <DecisionChip d="ESCALATE" />
            <LangChip lang={a.lang} />
            <SourceChip sessionId={a.sessionId} source={a.source} />
            <span className="mono text-[12px] text-[var(--muted)]">{a.id}</span>
          </div>
          <h2 className="text-[22px] font-normal leading-7 text-[var(--on-surface)]">{a.summary}</h2>
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-[var(--muted)]">
            <span>
              Caller <span className="mono text-[var(--on-surface-var)]">{a.callerId}</span>
            </span>
            <span>·</span>
            <span>Requested {fmtTime(a.createdAt)} IST</span>
            <span>·</span>
            <button className="inline-flex items-center gap-1 font-medium text-[var(--primary)] hover:underline" onClick={onTrace}>
              View full trace <MIcon name="open_in_new" size={16} />
            </button>
          </div>
        </div>
        <div className="flex items-center gap-4 rounded-[20px] bg-[var(--rp-nest,var(--surface-1))] py-3 pl-3 pr-5">
          <SlaRing a={a} now={now} size={64} stroke={5} />
          <div>
            <div className="text-[12px] text-[var(--muted)]">Caller on hold</div>
            <div className="text-[16px] font-medium tnum" style={{ color: slaText(remaining) }} suppressHydrationWarning>
              {fmtClock(remaining)} left
            </div>
            <div className="text-[12px] text-[var(--muted)]">Fails closed at {fmtDuration(a.slaMs)}</div>
          </div>
        </div>
      </header>

      {/* decision bar: first thing after the summary */}
      <div className="mx-6 mb-5 flex flex-wrap items-center gap-3 rounded-[20px] bg-[var(--rp-nest,var(--surface-1))] py-3 pl-5 pr-3">
        <div className="min-w-0 flex-1 text-[14px] leading-5 text-[var(--muted)]">
          {canApprove ? (
            <>
              Approving runs <span className="mono text-[var(--on-surface-var)]">{a.tool}</span> on the live call and writes a signed ledger entry.
            </>
          ) : (
            <span className="flex items-center gap-1.5">
              <MIcon name="lock" size={18} /> Approvals need the <b className="font-medium text-[var(--on-surface-var)]">Risk Officer</b> role. Switch role from the account menu.
            </span>
          )}
        </div>
        <button className="btn btn-lg min-w-[148px]" style={{ background: TONE.error.bg, color: TONE.error.fg }} disabled={!canApprove || busy} onClick={() => onDecide(a, false)} title={canApprove ? "Deny (D)" : "Requires Risk Officer role"}>
          <MIcon name="close" size={20} /> Deny <Kbd>D</Kbd>
        </button>
        <button className="btn btn-lg min-w-[160px]" style={{ background: "var(--success)", color: "var(--surface)" }} disabled={!canApprove || busy} onClick={() => onDecide(a, true)} title={canApprove ? "Approve (A)" : "Requires Risk Officer role"}>
          <MIcon name="check" size={20} /> Approve <span className="kbd !h-6 !min-w-6 !rounded-[6px] !bg-transparent !text-[12px] !text-inherit !shadow-[inset_0_0_0_1px_currentColor]">A</span>
        </button>
      </div>
      <div className="grid min-h-0 flex-1 border-t border-[var(--outline-var)] 2xl:grid-cols-2">
        <div className="min-w-0 2xl:border-r 2xl:border-[var(--outline-var)]">
          <Section title="Why this was held" icon="policy" tone="warning">
            <div className="rounded-[16px] p-4" style={{ background: "var(--warning-c)" }}>
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="mono text-[13px] font-medium" style={{ color: "var(--warning)" }}>
                  {a.ruleId}
                </span>
                <span className="text-[14px] font-medium text-[var(--on-surface)]">{a.rule}</span>
              </div>
              <p className="mt-1 text-[14px] leading-5 text-[var(--on-surface-var)]">{a.reason}</p>
            </div>
          </Section>
          <Section title="Proposed action" icon="build" right="PII masked">
            <div className="overflow-hidden rounded-[16px] bg-[var(--rp-nest,var(--surface-1))]">
              <div className="flex items-center gap-2 px-4 pt-3">
                <span className="mono text-[14px] font-medium text-[var(--on-surface)]">{a.tool}</span>
                <span className="hidden truncate text-[13px] text-[var(--muted)] sm:inline">{TOOL_LABEL[a.tool] ?? ""}</span>
                <span className="ml-auto">
                  <ToneChip tone="warning" icon="front_hand">
                    Write · kosha-core
                  </ToneChip>
                </span>
              </div>
              <pre className="mono overflow-x-auto px-4 pb-4 pt-2 text-[12px] leading-5 text-[var(--on-surface-var)]">{JSON.stringify(a.args, null, 2)}</pre>
            </div>
          </Section>
          <Section title="Live Guard verdict" icon="shield_person" tone="primary" right={v ? `Guard ${v.latencyMs} ms` : undefined}>
            {v ? <Verdict v={v} /> : <p className="text-[14px] text-[var(--muted)]">No guard verdict attached to this escalation.</p>}
          </Section>
        </div>
        <div className="min-w-0">
          <Section title="Transcript" icon="forum" right={`${a.transcript.length} utterance${a.transcript.length === 1 ? "" : "s"}`}>
            {a.transcript.length === 0 ? (
              <p className="text-[14px] text-[var(--muted)]">No transcript captured.</p>
            ) : (
              <ol className="flex flex-col gap-3">
                {a.transcript.map((m, i) => {
                  const lastUser = m.role === "user" && i === a.transcript.length - 1;
                  return m.role === "agent" ? (
                    <li key={i} className="flex items-start gap-2.5">
                      <span className="mt-0.5 grid h-7 w-7 flex-none place-items-center rounded-full text-white" style={{ background: "var(--gemini)" }}>
                        <MIcon name="support_agent" size={16} />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[14px] leading-5 text-[var(--on-surface)]">{m.text}</p>
                        <span className="text-[12px] text-[var(--muted)]">
                          Sahayak · <span className="mono">{fmtTime(m.at)}</span>
                        </span>
                      </div>
                    </li>
                  ) : (
                    <li key={i} className="flex flex-col items-end gap-1">
                      <p className="max-w-[88%] rounded-[20px] rounded-tr-[6px] px-4 py-2.5 text-[14px] leading-5 text-[var(--on-surface)]" style={{ background: lastUser ? "var(--warning-c)" : "var(--surface-2x)" }}>
                        {m.text}
                      </p>
                      <span className="px-1 text-[12px] text-[var(--muted)]">
                        Caller · <span className="mono">{fmtTime(m.at)}</span>
                        {lastUser && <span style={{ color: "var(--warning)" }}> · triggered the hold</span>}
                      </span>
                    </li>
                  );
                })}
              </ol>
            )}
          </Section>
          <Section title="Caller" icon="person">
            <div className="grid gap-x-6 sm:grid-cols-2">
              <KV k="Pseudonym" v={a.callerId} mono />
              <KV k="Session" v={a.sessionId} mono />
              <KV k="Call ID" v={a.callId} mono />
              <KV k="Source" v={a.source === "live" ? "Production" : a.source === "seed" ? "Callback queue" : "Simulated"} />
            </div>
          </Section>
        </div>
      </div>

    </motion.section>
  );
}
