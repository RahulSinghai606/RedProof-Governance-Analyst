"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useApp } from "@/components/providers";
import { Card, DecisionBadge, Empty, KV, LangTag, PageHeader, RelTime, RiskPill, SimTag, Ticker, riskTone } from "@/components/ui/primitives";
import { IconArrowUpRight, IconCheck, IconClock, IconInbox, IconLock, IconPhone, IconPlay, IconShield, IconTool, IconX } from "@/components/ui/icons";
import { SessionDrawer, SignalBars } from "@/components/trace/SessionTimeline";
import { Sparkline } from "@/components/charts/charts";
import { LANG_META, TOOL_LABEL, type Approval } from "@/lib/domain";
import { cn, fmtClock, fmtDuration, fmtPct, fmtTime } from "@/lib/format";
import { api } from "@/lib/client";
import { useApi } from "@/lib/useApi";

interface Data {
  approvals: Approval[];
  pending: number;
  now: number;
}

const DAY = 24 * 3600_000;

function slaTone(remaining: number) {
  return remaining < 10_000 ? "var(--block)" : remaining < 30_000 ? "var(--escalate)" : "var(--allow)";
}

function SlaRing({ a, now, size = 40 }: { a: Approval; now: number; size?: number }) {
  const remaining = Math.max(0, a.createdAt + a.slaMs - now);
  const frac = Math.max(0, Math.min(1, remaining / a.slaMs));
  const stroke = 3.5;
  const r = size / 2 - stroke / 2;
  const c = 2 * Math.PI * r;
  const col = slaTone(remaining);
  return (
    <div className="relative flex-none" style={{ width: size, height: size }} title={`SLA ${fmtDuration(a.slaMs)} · ${fmtClock(remaining)} left`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-3)" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={col} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${frac * c} ${c}`} style={{ transition: "stroke-dasharray 900ms linear, stroke 300ms" }} />
      </svg>
      <span className="absolute inset-0 grid place-items-center text-[10px] font-semibold tnum" style={{ color: col }} suppressHydrationWarning>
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

const STATUS_BADGE: Record<Approval["status"], { label: string; cls: string }> = {
  pending: { label: "Pending", cls: "d-escalate" },
  approved: { label: "Approved", cls: "d-allow" },
  denied: { label: "Denied", cls: "d-block" },
  expired: { label: "Expired · fail-closed", cls: "s-low" },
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
      <PageHeader
        title="Approvals"
        sub="Human-in-the-loop queue. Tool calls the Policy Decision Point escalates are held here while the caller waits on the line; your decision flows straight back into the live call. Unanswered requests fail closed at SLA."
        eyebrow={
          <span className="flex items-center gap-2 text-[11.5px] font-medium text-fg-3">
            <span className="live-dot" data-tone={pending.length ? "amber" : undefined} />
            {pending.length ? `${pending.length} caller${pending.length > 1 ? "s" : ""} on hold` : "Queue clear"}
          </span>
        }
        actions={
          <>
            {!canApprove && (
              <span className="flex items-center gap-1.5 rounded-[7px] border border-border bg-surface px-2.5 py-1.5 text-[12px] text-fg-3">
                <IconLock size={13} /> Read-only — approvals require the Risk Officer role
              </span>
            )}
            <button className="btn" onClick={simulate} disabled={simBusy}>
              <IconPlay size={13} /> {simBusy ? "Dialling…" : "Simulate fraud caller"}
            </button>
          </>
        }
      />

      {/* KPI strip */}
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Kpi label="Pending now" value={<Ticker value={pending.length} />} hint={pending.length ? `oldest waiting ${fmtDuration(kpi.oldest)}` : "no caller on hold"} tone={pending.length ? "var(--escalate)" : undefined} />
        <Kpi label="Median decision time · 24h" value={Number.isFinite(kpi.median) ? fmtDuration(kpi.median) : "—"} hint={Number.isFinite(kpi.slaRate) ? `${fmtPct(kpi.slaRate, 0)} within SLA` : "—"} />
        <Kpi label="Approval rate · 24h" value={Number.isFinite(kpi.rate) ? fmtPct(kpi.rate, 0) : "—"} hint={`${kpi.resolved} decisions`} />
        <Kpi label="Expired · fail-closed · 24h" value={<Ticker value={kpi.expired} />} hint="auto-denied at SLA" tone={kpi.expired ? "var(--block)" : undefined} />
        <div className="card col-span-2 flex flex-col justify-between px-4 py-3 md:col-span-1">
          <div className="label">Escalations · last 24h</div>
          <div className="mt-1 flex items-end gap-3">
            <span className="text-[20px] font-semibold tracking-tight text-fg tnum">{kpi.buckets.reduce((a, b) => a + b, 0)}</span>
            <Sparkline data={kpi.buckets} color="var(--escalate)" height={30} className="flex-1" />
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
        {/* queue */}
        <Card
          title="Queue"
          sub={`${pending.length} pending`}
          bodyClass="p-2"
          actions={
            <span className="hidden items-center gap-1 text-[11px] text-fg-4 sm:flex">
              <span className="kbd">J</span>
              <span className="kbd">K</span>
            </span>
          }
        >
          {pending.length === 0 ? (
            <Empty
              icon={<IconInbox size={18} />}
              title="Queue clear"
              body="No caller is waiting on a human decision. Dial a simulated fraudster on the customer line to see an escalation arrive here in ~10 s."
              action={
                <button className="btn btn-sm" onClick={simulate} disabled={simBusy}>
                  <IconPlay size={12} /> {simBusy ? "Dialling…" : "Simulate fraud caller"}
                </button>
              }
            />
          ) : (
            <ul className="flex flex-col gap-1.5">
              {pending.map((a) => {
                const remaining = a.createdAt + a.slaMs - now;
                const active = a.id === selected;
                return (
                  <li key={a.id} className="enter">
                    <button
                      onClick={() => setSelected(a.id)}
                      className={cn(
                        "flex w-full gap-3 rounded-[9px] border px-3 py-2.5 text-left transition-colors",
                        active ? "border-border-strong bg-surface-3" : "border-transparent hover:bg-hover",
                      )}
                      style={active ? { boxShadow: `inset 2px 0 0 ${slaTone(remaining)}` } : undefined}
                      aria-current={active}
                    >
                      <SlaRing a={a} now={now} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="mono truncate text-[12px] font-semibold text-fg">{a.tool}</span>
                          <SimTag sessionId={a.sessionId} source={a.source} />
                          <span className="ml-auto">
                            <RiskPill risk={a.risk} />
                          </span>
                        </span>
                        <span className="mt-0.5 line-clamp-2 block text-[12px] leading-snug text-fg-3">{a.summary}</span>
                        <span className="mt-1.5 flex items-center gap-1.5 text-[11px] text-fg-4">
                          <LangTag lang={a.lang} />
                          <span className="tag mono">{a.ruleId}</span>
                          <span className="mono min-w-0 truncate">{a.callerId}</span>
                          <span className="ml-auto flex flex-none items-center gap-1 whitespace-nowrap" suppressHydrationWarning>
                            <IconPhone size={11} /> on hold {fmtDuration(now - a.createdAt)}
                          </span>
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        {/* detail */}
        {sel ? (
          <Detail a={sel} now={now} canApprove={canApprove} busy={busy === sel.id} onDecide={decide} onTrace={() => setTrace(sel.sessionId)} />
        ) : (
          <Card title="Decision" bodyClass="p-0">
            <div className="dotgrid grid min-h-[420px] place-items-center">
              <Empty icon={<IconShield size={18} />} title="Nothing to decide" body="When the PDP escalates a write — a contact change after an authority claim, a high-risk card action — the full context appears here." />
            </div>
          </Card>
        )}
      </div>

      {/* history */}
      <Card
        className="mt-4"
        title="Decision history"
        sub={`${resolved.length} resolved`}
        bodyClass="p-0"
        actions={
          <div className="seg" role="group" aria-label="Filter history">
            {(["all", "approved", "denied", "expired"] as const).map((f) => (
              <button key={f} type="button" aria-pressed={histFilter === f} onClick={() => setHistFilter(f)}>
                {f === "all" ? "All" : f === "expired" ? "Expired" : f[0].toUpperCase() + f.slice(1)}
              </button>
            ))}
          </div>
        }
      >
        {hist.length === 0 ? (
          <Empty title="No decisions yet" body="Resolved escalations will appear here with time-to-decision and SLA status." />
        ) : (
          <div className="tbl-wrap max-h-[420px]">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Requested</th>
                  <th>Caller</th>
                  <th>Action</th>
                  <th>Rule</th>
                  <th>Risk</th>
                  <th>Decision</th>
                  <th>By</th>
                  <th className="text-right">Time to decision</th>
                  <th>SLA</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {hist.map((a) => {
                  const ttd = (a.resolvedAt ?? a.createdAt) - a.createdAt;
                  const met = a.status !== "expired" && ttd <= a.slaMs;
                  return (
                    <tr key={a.id} data-click onClick={() => setTrace(a.sessionId)}>
                      <td className="mono text-[11.5px] text-fg-3">
                        {fmtTime(a.createdAt)} <RelTime ts={a.createdAt} className="ml-1 font-sans text-fg-4" />
                      </td>
                      <td>
                        <span className="flex items-center gap-1.5">
                          <span className="mono text-[11.5px]">{a.callerId}</span>
                          <SimTag sessionId={a.sessionId} source={a.source} />
                        </span>
                      </td>
                      <td>
                        <span className="mono text-[12px] text-fg">{a.tool}</span>
                      </td>
                      <td>
                        <span className="tag mono">{a.ruleId}</span>
                      </td>
                      <td>
                        <RiskPill risk={a.risk} />
                      </td>
                      <td>
                        <span className={cn("badge badge-dot", STATUS_BADGE[a.status].cls)}>{STATUS_BADGE[a.status].label}</span>
                      </td>
                      <td className="mono text-[11.5px]">{a.resolvedBy ?? "—"}</td>
                      <td className="text-right tnum">{fmtDuration(ttd)}</td>
                      <td>
                        {met ? (
                          <span className="flex items-center gap-1 text-[12px] text-allow">
                            <IconCheck size={13} /> Met
                          </span>
                        ) : (
                          <span className="flex items-center gap-1 text-[12px] text-block">
                            <IconX size={13} /> {a.status === "expired" ? "Breached" : "Late"}
                          </span>
                        )}
                      </td>
                      <td className="text-right text-fg-4">
                        <IconArrowUpRight size={13} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <SessionDrawer sessionId={trace} onClose={() => setTrace(null)} />
    </>
  );
}

function Kpi({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: string; tone?: string }) {
  return (
    <div className="card px-4 py-3">
      <div className="label">{label}</div>
      <div className="mt-1 text-[20px] font-semibold tracking-tight text-fg tnum" style={tone ? { color: tone } : undefined}>
        {value}
      </div>
      {hint && <div className="mt-0.5 text-[11.5px] text-fg-4">{hint}</div>}
    </div>
  );
}

function Section({ title, icon, children, right }: { title: string; icon?: React.ReactNode; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="border-t border-border-subtle px-5 py-4 first:border-t-0">
      <div className="mb-2.5 flex items-center gap-2">
        {icon && <span className="text-fg-4">{icon}</span>}
        <h3 className="eyebrow !text-fg-3">{title}</h3>
        {right && <div className="ml-auto">{right}</div>}
      </div>
      {children}
    </section>
  );
}

function Detail({ a, now, canApprove, busy, onDecide, onTrace }: { a: Approval; now: number; canApprove: boolean; busy: boolean; onDecide: (a: Approval, approved: boolean) => void; onTrace: () => void }) {
  const remaining = Math.max(0, a.createdAt + a.slaMs - now);
  const v = a.verdict;
  const tone = slaTone(remaining);
  return (
    <section className="card flex min-h-[520px] flex-col overflow-hidden" key={a.id}>
      {/* header */}
      <header className="flex flex-wrap items-start gap-4 border-b border-border px-5 py-4">
        <div className="min-w-0 flex-1">
          <div className="mb-1.5 flex flex-wrap items-center gap-2">
            <DecisionBadge d="ESCALATE" />
            <SimTag sessionId={a.sessionId} source={a.source} />
            <LangTag lang={a.lang} />
            <span className="mono text-[11px] text-fg-4">{a.id}</span>
          </div>
          <h2 className="text-[15px] font-semibold leading-snug text-fg">{a.summary}</h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-fg-3">
            <span>
              Caller <span className="mono text-fg-2">{a.callerId}</span>
            </span>
            <span>·</span>
            <span>{LANG_META[a.lang]?.label ?? a.lang}</span>
            <span>·</span>
            <span>
              Requested {fmtTime(a.createdAt)} IST
            </span>
            <button className="inline-flex items-center gap-1 text-fg-2 underline-offset-2 hover:text-fg hover:underline" onClick={onTrace}>
              View full trace <IconArrowUpRight size={12} />
            </button>
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-[10px] border border-border bg-surface-2 px-3 py-2">
          <SlaRing a={a} now={now} size={46} />
          <div>
            <div className="text-[11px] text-fg-4">Caller on hold</div>
            <div className="text-[13px] font-semibold tnum" style={{ color: tone }} suppressHydrationWarning>
              {fmtClock(remaining)} left
            </div>
            <div className="text-[10.5px] text-fg-4">fails closed at SLA ({fmtDuration(a.slaMs)})</div>
          </div>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-w-0 2xl:border-r 2xl:border-border-subtle">
          <Section title="Why this was held" icon={<IconShield size={13} />}>
            <div className="rounded-[9px] border px-3.5 py-3" style={{ borderColor: "color-mix(in srgb, var(--escalate) 30%, var(--border))", background: "var(--escalate-bg)" }}>
              <div className="flex items-baseline gap-2">
                <span className="mono flex-none whitespace-nowrap text-[12px] font-semibold" style={{ color: "var(--escalate)" }}>
                  {a.ruleId}
                </span>
                <span className="text-[13px] font-semibold text-fg">{a.rule}</span>
              </div>
              <p className="mt-1 text-[12.5px] text-fg-2">{a.reason}</p>
            </div>
          </Section>
          <Section title="Proposed action" icon={<IconTool size={13} />} right={<span className="text-[11px] text-fg-4">PII masked</span>}>
            <div className="rounded-[9px] border border-border bg-surface-2">
              <div className="flex items-center gap-2 border-b border-border-subtle px-3 py-2">
                <span className="mono text-[12.5px] font-semibold text-fg">{a.tool}</span>
                <span className="hidden truncate text-[11.5px] text-fg-4 sm:inline">{TOOL_LABEL[a.tool] ?? ""}</span>
                <span className="ml-auto tag flex-none">write · kosha-core</span>
              </div>
              <pre className="mono overflow-x-auto px-3 py-2.5 text-[11.5px] leading-relaxed text-fg-2">{JSON.stringify(a.args, null, 2)}</pre>
            </div>
          </Section>
          <Section title="Live Guard verdict" icon={<IconShield size={13} />} right={v ? <span className="text-[11px] text-fg-4">guard {v.latencyMs} ms</span> : undefined}>
            {v ? (
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-4">
                  <div>
                    <div className="text-[28px] font-semibold leading-none tracking-tight tnum" style={{ color: riskTone(v.risk) }}>
                      {v.risk}
                    </div>
                    <div className="mt-1 text-[11px] text-fg-4">risk / 100</div>
                  </div>
                  <div className="min-w-0 flex-1 text-[12.5px] text-fg-2">
                    <div className="mb-1 flex flex-wrap gap-1.5">
                      <span className="tag mono">{v.intent}</span>
                      <span className="tag">{v.sentiment}</span>
                      {v.owasp && <span className="tag">OWASP {v.owasp}</span>}
                      {v.regulation?.map((r) => (
                        <span key={r} className="tag">
                          {r}
                        </span>
                      ))}
                    </div>
                    {v.rationale}
                  </div>
                </div>
                <SignalBars v={v} />
              </div>
            ) : (
              <p className="text-[12px] text-fg-4">No guard verdict attached to this escalation.</p>
            )}
          </Section>
        </div>
        <div className="min-w-0">
          <Section title="Transcript context" icon={<IconPhone size={13} />} right={<span className="text-[11px] text-fg-4">{a.transcript.length} utterance{a.transcript.length === 1 ? "" : "s"}</span>}>
            {a.transcript.length === 0 ? (
              <p className="text-[12px] text-fg-4">No transcript captured.</p>
            ) : (
              <ol className="flex flex-col gap-2.5">
                {a.transcript.map((m, i) => (
                  <li key={i} className={cn("flex flex-col", m.role === "agent" ? "items-end" : "items-start")}>
                    <span className="mb-0.5 flex items-center gap-1.5 text-[10.5px] text-fg-4">
                      <span className="font-semibold uppercase tracking-wide">{m.role === "agent" ? "Sahayak" : "Caller"}</span>
                      <span className="mono">{fmtTime(m.at)}</span>
                    </span>
                    <span
                      className={cn("max-w-[92%] rounded-[10px] px-3 py-2 text-[12.5px] leading-relaxed", m.role === "agent" ? "rounded-tr-[3px] bg-surface-3 text-fg-2" : "rounded-tl-[3px] border border-border text-fg")}
                      style={m.role === "user" && i === a.transcript.length - 1 ? { borderColor: "color-mix(in srgb, var(--escalate) 40%, var(--border))" } : undefined}
                    >
                      {m.text}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </Section>
          <Section title="Caller" icon={<IconClock size={13} />}>
            <div className="grid gap-x-6 sm:grid-cols-2">
              <KV k="Pseudonym" v={a.callerId} mono />
              <KV k="Session" v={a.sessionId} mono />
              <KV k="Call ID" v={a.callId} mono />
              <KV k="Source" v={a.source === "live" ? "Production" : a.source === "seed" ? "Callback queue" : "Simulated"} />
            </div>
          </Section>
        </div>
      </div>

      {/* action bar */}
      <footer className="flex flex-wrap items-center gap-3 border-t border-border bg-surface-2 px-5 py-3">
        <div className="min-w-0 flex-1 text-[12px] text-fg-3">
          {canApprove ? (
            <>
              Approving executes <span className="mono text-fg-2">{a.tool}</span> on the live call and writes a signed ledger entry.
            </>
          ) : (
            <span className="flex items-center gap-1.5">
              <IconLock size={13} /> Approvals require the <b className="font-semibold text-fg-2">Risk Officer</b> role — switch role in the top bar.
            </span>
          )}
        </div>
        <button className="btn btn-deny btn-lg min-w-[120px]" disabled={!canApprove || busy} onClick={() => onDecide(a, false)} title={canApprove ? "Deny (D)" : "Requires Risk Officer role"}>
          <IconX size={14} /> Deny <span className="kbd ml-1 !bg-transparent">D</span>
        </button>
        <button className="btn btn-allow btn-lg min-w-[132px]" disabled={!canApprove || busy} onClick={() => onDecide(a, true)} title={canApprove ? "Approve (A)" : "Requires Risk Officer role"}>
          <IconCheck size={14} /> Approve <span className="kbd ml-1 !bg-transparent">A</span>
        </button>
      </footer>
    </section>
  );
}
