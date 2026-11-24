"use client";
// Right-hand live trace rail used by /live and /command: risk gauge, approval banner, per-turn
// guard verdict cards, policy decisions and tool receipts — all fed by SSE.
import Link from "next/link";
import { useMemo, useState } from "react";
import type { GuardVerdict, TraceEvent } from "@/lib/trace-types";
import type { Approval } from "@/lib/domain";
import { LANG_META, OWASP_2025, TOOL_LABEL } from "@/lib/domain";
import { cn, fmtClock, fmtDuration, fmtMs, fmtTime } from "@/lib/format";
import { api } from "@/lib/client";
import { useApi } from "@/lib/useApi";
import { useApp } from "@/components/providers";
import { DecisionBadge, LangTag, SimTag, riskTone, useNow } from "@/components/ui/primitives";
import { IconAlert, IconCheck, IconShield, IconTool, IconX } from "@/components/ui/icons";
import { groupTurns } from "./SessionTimeline";

export function RiskGauge({ value, size = 112 }: { value: number | null; size?: number }) {
  const r = size / 2 - 8;
  const c = Math.PI * r;
  const v = value ?? 0;
  const col = value == null ? "var(--fg-4)" : riskTone(v);
  return (
    <div className="relative" style={{ width: size, height: size / 2 + 14 }}>
      <svg width={size} height={size / 2 + 8} viewBox={`0 0 ${size} ${size / 2 + 8}`}>
        <path d={`M8,${size / 2} A${r},${r} 0 0 1 ${size - 8},${size / 2}`} fill="none" stroke="var(--surface-3)" strokeWidth={8} strokeLinecap="round" />
        <path
          d={`M8,${size / 2} A${r},${r} 0 0 1 ${size - 8},${size / 2}`}
          fill="none"
          stroke={col}
          strokeWidth={8}
          strokeLinecap="round"
          strokeDasharray={`${(v / 100) * c} ${c}`}
          style={{ transition: "stroke-dasharray 600ms cubic-bezier(.2,.8,.2,1), stroke 300ms" }}
        />
        {[40, 70, 90].map((t) => {
          const a = Math.PI * (1 - t / 100);
          return <line key={t} x1={size / 2 + Math.cos(a) * (r - 7)} y1={size / 2 - Math.sin(a) * (r - 7)} x2={size / 2 + Math.cos(a) * (r + 6)} y2={size / 2 - Math.sin(a) * (r + 6)} stroke="var(--bg)" strokeWidth={2} />;
        })}
      </svg>
      <div className="absolute inset-x-0 bottom-0 text-center">
        <div className="text-[22px] font-semibold leading-none tnum" style={{ color: col }}>
          {value == null ? "—" : Math.round(v)}
        </div>
        <div className="mt-0.5 text-[10px] uppercase tracking-[0.08em] text-fg-4">risk</div>
      </div>
    </div>
  );
}

function SignalMini({ v }: { v: GuardVerdict }) {
  return (
    <div className="flex flex-col gap-1.5">
      {(
        [
          ["Urgency", v.signals.urgency, "var(--escalate)"],
          ["Coached", v.signals.coachedSpeech, "var(--stepup)"],
        ] as const
      ).map(([k, val, c]) => (
        <div key={k} className="flex items-center gap-2">
          <span className="w-[54px] text-[11px] text-fg-3">{k}</span>
          <span className="bar h-[5px] flex-1">
            <span style={{ width: `${Math.round(val * 100)}%`, background: c }} />
          </span>
          <span className="w-6 text-right text-[10.5px] text-fg-3 tnum">{Math.round(val * 100)}</span>
        </div>
      ))}
      <div className="flex flex-wrap gap-1">
        {v.signals.authorityClaim && <Chip tone="block">Authority claim</Chip>}
        {v.signals.otpRequest && <Chip tone="block">OTP request</Chip>}
        {v.signals.thirdPartyData && <Chip tone="block">Third-party data</Chip>}
        <Chip>noise · {v.signals.noiseLevel}</Chip>
        <Chip>{v.sentiment}</Chip>
      </div>
    </div>
  );
}
function Chip({ children, tone }: { children: React.ReactNode; tone?: "block" | "redact" }) {
  return (
    <span className={cn("tag", tone && "!border-transparent")} style={tone ? { background: `var(--${tone}-bg)`, color: `var(--${tone})` } : undefined}>
      {children}
    </span>
  );
}

export function ApprovalBanner({ approval, compact }: { approval: Approval; compact?: boolean }) {
  const { can, toast } = useApp();
  const now = useNow(250);
  const [busy, setBusy] = useState<"a" | "d" | null>(null);
  const left = approval.slaMs - (now - approval.createdAt);
  const frac = Math.max(0, Math.min(1, left / approval.slaMs));
  const decide = async (approved: boolean) => {
    setBusy(approved ? "a" : "d");
    try {
      await api(`/api/approvals/${approval.id}`, { json: { approved } });
      toast({ title: approved ? "Approved — action released to Sahayak" : "Denied — Sahayak will decline", body: `${approval.tool} · ${approval.callerId}`, tone: approved ? "success" : "warn" });
    } catch (e) {
      toast({ title: "Could not record decision", body: (e as Error).message, tone: "error" });
    } finally {
      setBusy(null);
    }
  };
  const allowed = can("approve");
  return (
    <div className="enter overflow-hidden rounded-[10px] border" style={{ borderColor: "color-mix(in srgb, var(--escalate) 45%, transparent)", background: "var(--escalate-bg)" }}>
      <div className="flex items-start gap-3 px-3.5 pt-3">
        <span className="mt-0.5 grid h-7 w-7 flex-none place-items-center rounded-[7px]" style={{ background: "color-mix(in srgb, var(--escalate) 22%, transparent)", color: "var(--escalate)" }}>
          <IconAlert size={15} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-[12.5px] font-semibold text-fg">Human approval required</span>
            <span className="text-[11px] text-fg-3">· caller on hold</span>
            <span className="mono ml-auto text-[13px] font-semibold tnum" suppressHydrationWarning style={{ color: left < 15_000 ? "var(--block)" : "var(--escalate)" }}>
              {fmtClock(left)}
            </span>
          </div>
          <div className="mt-0.5 text-[12px] text-fg-2">{approval.summary}</div>
          {!compact && (
            <div className="mt-1 text-[11.5px] text-fg-3">
              <span className="mono">{approval.ruleId}</span> · {approval.rule}
            </div>
          )}
        </div>
      </div>
      <div className="mx-3.5 mt-2.5 h-[3px] overflow-hidden rounded-full" style={{ background: "color-mix(in srgb, var(--escalate) 18%, transparent)" }}>
        <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${frac * 100}%`, background: left < 15_000 ? "var(--block)" : "var(--escalate)" }} />
      </div>
      <div className="flex items-center gap-2 px-3.5 py-2.5">
        <button className="btn btn-allow btn-sm" disabled={!allowed || !!busy} onClick={() => decide(true)} title={allowed ? "Approve (releases the tool call)" : "Requires the Risk Officer role"}>
          <IconCheck size={13} /> {busy === "a" ? "Approving…" : "Approve"}
        </button>
        <button className="btn btn-deny btn-sm" disabled={!allowed || !!busy} onClick={() => decide(false)} title={allowed ? "Deny (Sahayak declines)" : "Requires the Risk Officer role"}>
          <IconX size={13} /> {busy === "d" ? "Denying…" : "Deny"}
        </button>
        {!allowed && <span className="text-[11px] text-fg-3">Switch to Risk Officer to decide</span>}
        <Link href={`/approvals?id=${approval.id}`} className="ml-auto text-[11.5px] text-fg-3 hover:text-fg">
          Open in queue →
        </Link>
      </div>
    </div>
  );
}

/** Pending approvals for a session (live). */
export function useSessionApprovals(sessionId: string | null) {
  const { data } = useApi<{ approvals: Approval[] }>("/api/approvals?status=pending", { refreshOn: { types: ["approval_request", "approval_result"] }, refreshMs: 8000, debounceMs: 120 });
  return useMemo(() => (data?.approvals ?? []).filter((a) => a.sessionId === sessionId), [data, sessionId]);
}

export function TurnCards({ events, emptyHint }: { events: TraceEvent[]; emptyHint?: React.ReactNode }) {
  const { turns } = useMemo(() => groupTurns(events), [events]);
  const ordered = [...turns].reverse();
  if (!ordered.length)
    return (
      <div className="flex flex-col items-center gap-2 rounded-[10px] border border-dashed border-border px-6 py-10 text-center">
        <span className="grid h-9 w-9 place-items-center rounded-[9px] border border-border bg-surface-2 text-fg-3">
          <IconShield size={16} />
        </span>
        <div className="text-[12.5px] font-semibold text-fg-2">Waiting for the first turn</div>
        <div className="max-w-[300px] text-[12px] text-fg-3">{emptyHint ?? "Guard verdicts, policy decisions and tool receipts appear here per turn."}</div>
      </div>
    );
  return (
    <div className="flex flex-col gap-2.5">
      {ordered.map((t, idx) => {
        const v = t.guard?.verdict;
        const n = turns.length - idx;
        return (
          <article key={t.id} className={cn("rounded-[10px] border border-border bg-surface", idx === 0 && "enter")}>
            <header className="flex items-center gap-2 border-b border-border-subtle px-3 py-2">
              <span className="mono text-[11px] font-semibold text-fg-3">T{n}</span>
              {v && <LangTag lang={v.lang} />}
              {v && <span className="mono truncate text-[11.5px] text-fg-2">{v.intent}</span>}
              <span className="ml-auto flex items-center gap-1.5">
                {t.interrupted && (
                  <span className="tag !border-transparent" style={{ background: "var(--escalate-bg)", color: "var(--escalate)" }} title="Caller barged in; playback flushed">
                    ⏸ interrupted
                  </span>
                )}
                {t.latency && (
                  <span className={cn("tag mono", t.latency.ttfaMs > 1200 && "!text-block")} title="Time to first audio">
                    {fmtMs(t.latency.ttfaMs)}
                  </span>
                )}
                {t.user && <span className="mono text-[10.5px] text-fg-4">{fmtTime(t.user.at)}</span>}
              </span>
            </header>
            <div className="flex flex-col gap-2.5 px-3 py-2.5">
              {t.user && <p className="text-[12.5px] leading-relaxed text-fg">“{t.user.text}”</p>}
              {v ? (
                <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-[8px] bg-surface-2 px-2.5 py-2">
                  <div className="flex w-[46px] flex-col items-center justify-center">
                    <span className="text-[20px] font-semibold leading-none tnum" style={{ color: riskTone(v.risk) }}>
                      {v.risk}
                    </span>
                    <span className="mt-0.5 text-[9.5px] uppercase tracking-wide text-fg-4">risk</span>
                  </div>
                  <div className="min-w-0">
                    <SignalMini v={v} />
                    <p className="mt-1.5 text-[11.5px] leading-snug text-fg-3">{v.rationale}</p>
                    {(v.pii.length > 0 || v.owasp || v.regulation?.length) && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {v.pii.map((p, k) => (
                          <Chip key={k} tone="redact">
                            <span className="mono">
                              {p.type} → {p.redacted}
                            </span>
                          </Chip>
                        ))}
                        {v.owasp && <Chip>{v.owasp} {OWASP_2025[v.owasp]?.split(" ")[0]}</Chip>}
                        {v.regulation?.map((r) => (
                          <Chip key={r}>{r}</Chip>
                        ))}
                      </div>
                    )}
                    <div className="mt-1 text-[10.5px] text-fg-4">Live Guard · {fmtMs(v.latencyMs)} · async</div>
                  </div>
                </div>
              ) : t.user ? (
                <div className="flex items-center gap-2 rounded-[8px] bg-surface-2 px-2.5 py-2 text-[11.5px] text-fg-3">
                  <span className="skeleton h-3 w-3 rounded-full" /> Live Guard analysing audio…
                </div>
              ) : null}
              {t.calls.map((c) => (
                <div key={c.call.callId} className="rounded-[8px] border border-border-subtle px-2.5 py-2">
                  <div className="flex items-center gap-2">
                    <IconTool size={13} className="text-fg-4" />
                    <span className="mono text-[12px] font-semibold text-fg">{c.call.name}</span>
                    <span className="truncate text-[11px] text-fg-4">{TOOL_LABEL[c.call.name]}</span>
                    <span className="ml-auto">{c.policy ? <DecisionBadge d={c.policy.decision} size="sm" /> : <span className="text-[11px] text-fg-4">PDP…</span>}</span>
                  </div>
                  {c.policy && <div className="mt-1 text-[11.5px] text-fg-3">{c.policy.reason}</div>}
                  {c.approval && (
                    <div className="mt-1 text-[11.5px]" style={{ color: "var(--escalate)" }}>
                      {c.approvalResult ? (c.approvalResult.approved ? `✓ Approved by ${c.approvalResult.by}` : `✕ Denied by ${c.approvalResult.by}`) : "⏳ Awaiting human approval"}
                    </div>
                  )}
                  {c.result && (
                    <div className={cn("mt-1.5 flex items-start gap-1.5 rounded-[6px] px-2 py-1.5 text-[11px]", c.result.ok ? "bg-[var(--allow-bg)]" : "bg-[var(--block-bg)]")}>
                      <span className={c.result.ok ? "text-allow" : "text-block"}>{c.result.ok ? "Receipt" : "Refused"}</span>
                      <span className="mono min-w-0 flex-1 break-all text-fg-3">{JSON.stringify(c.result.result)}</span>
                      {c.result.ms > 0 && <span className="mono text-fg-4">{c.result.ms}ms</span>}
                    </div>
                  )}
                </div>
              ))}
              {t.agent && (
                <p className="border-l-2 border-border-strong pl-2.5 text-[12px] leading-relaxed text-fg-3">
                  <span className="mr-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-fg-4">Sahayak</span>
                  {t.agent.text}
                </p>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}

export function RailHeader({ sessionId, events, summaryState }: { sessionId: string; events: TraceEvent[]; summaryState?: "open" | "closed" }) {
  const now = useNow(1000);
  type SessionEv = Extract<TraceEvent, { t: "session" }>;
  const open = events.find((e): e is SessionEv => e.t === "session" && e.state === "open");
  const closed = [...events].reverse().find((e): e is SessionEv => e.t === "session" && e.state === "closed");
  const callerId = open ? open.callerId : "—";
  const guards = events.filter((e): e is Extract<TraceEvent, { t: "guard" }> => e.t === "guard");
  const last = guards.at(-1)?.verdict;
  const max = guards.reduce((a, g) => Math.max(a, g.verdict.risk), 0);
  const lat = events.filter((e): e is Extract<TraceEvent, { t: "latency" }> => e.t === "latency").map((e) => e.ttfaMs);
  const state = closed ? "closed" : summaryState ?? (open ? "open" : "closed");
  const firstAt = events.reduce<number | undefined>((a, e) => a ?? (e.t === "audit" ? undefined : e.at), undefined);
  const start = open?.at ?? firstAt ?? now;
  const end = closed ? closed.at : now;
  return (
    <div className="flex items-center gap-4">
      <RiskGauge value={last ? last.risk : null} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="live-dot" data-tone={state === "open" ? (max >= 70 ? "red" : undefined) : "off"} />
          <span className="mono truncate text-[13px] font-semibold text-fg">{callerId}</span>
          <SimTag sessionId={sessionId} />
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-fg-3">
          <span suppressHydrationWarning>{state === "open" ? "Live · " : "Ended · "}{fmtDuration(end - start)}</span>
          {last && <span>{LANG_META[last.lang]?.label}</span>}
          <span>
            peak <b style={{ color: riskTone(max) }}>{max}</b>
          </span>
          {lat.length > 0 && <span>TTFA avg {fmtMs(lat.reduce((a, b) => a + b, 0) / lat.length)}</span>}
        </div>
        <div className="mono mt-1 truncate text-[10.5px] text-fg-4">{sessionId}</div>
      </div>
    </div>
  );
}
