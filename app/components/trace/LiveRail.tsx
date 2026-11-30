"use client";
// Right-hand live trace rail used by /live and /command: risk gauge, approval banner, per-turn
// guard verdict cards, policy decisions and tool receipts — all fed by SSE.
import Link from "next/link";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { GuardVerdict, TraceEvent } from "@/lib/trace-types";
import type { Approval } from "@/lib/domain";
import { LANG_META, OWASP_2025, TOOL_LABEL } from "@/lib/domain";
import { fmtClock, fmtDuration, fmtMs, fmtTime } from "@/lib/format";
import { api } from "@/lib/client";
import { useApi } from "@/lib/useApi";
import { useApp } from "@/components/providers";
import { useNow } from "@/components/ui/primitives";
import { MIcon } from "@/components/ui/MIcon";
import { DecisionChip, EASE, EmptyState, LangChip, SignalRow, SourceChip, ToneChip, riskColor, riskFill } from "@/components/console/kit";
import { groupTurns } from "./SessionTimeline";

/** Semicircle risk gauge with Google-palette bands. */
export function RiskGauge({ value, size = 152 }: { value: number | null; size?: number }) {
  const stroke = 12;
  const r = size / 2 - stroke / 2 - 2;
  const c = Math.PI * r;
  const v = value ?? 0;
  const col = value == null ? "var(--outline)" : riskFill(v);
  const cx = size / 2;
  const cy = size / 2;
  const arc = `M${cx - r},${cy} A${r},${r} 0 0 1 ${cx + r},${cy}`;
  return (
    <div className="relative flex-none" style={{ width: size, height: size / 2 + 22 }}>
      <svg width={size} height={size / 2 + stroke} viewBox={`0 0 ${size} ${size / 2 + stroke}`}>
        <path d={arc} fill="none" stroke="var(--surface-2x)" strokeWidth={stroke} strokeLinecap="round" />
        <motion.path d={arc} fill="none" stroke={col} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} initial={false} animate={{ strokeDashoffset: c * (1 - v / 100) }} transition={{ duration: 0.7, ease: EASE }} />
      </svg>
      <div className="absolute inset-x-0 bottom-0 text-center">
        <div className="text-[36px] leading-[40px] tnum" style={{ color: value == null ? "var(--muted)" : "var(--on-surface)" }}>
          {value == null ? "—" : Math.round(v)}
        </div>
        <div className="text-[12px] leading-4 text-[var(--muted)]">risk now</div>
      </div>
    </div>
  );
}

function Signals({ v }: { v: GuardVerdict }) {
  return (
    <div className="flex flex-col gap-2.5">
      <SignalRow label="Urgency" value={v.signals.urgency} color="var(--g-yellow)" />
      <SignalRow label="Coached speech" value={v.signals.coachedSpeech} color="#A142F4" />
      <div className="flex flex-wrap gap-1.5 pt-0.5">
        {v.signals.authorityClaim && (
          <ToneChip tone="error" icon="warning">
            Authority claim
          </ToneChip>
        )}
        {v.signals.otpRequest && (
          <ToneChip tone="error" icon="sms">
            OTP request
          </ToneChip>
        )}
        {v.signals.thirdPartyData && (
          <ToneChip tone="error" icon="group">
            Third-party data
          </ToneChip>
        )}
        <ToneChip icon="noise_aware">Noise {v.signals.noiseLevel}</ToneChip>
        <ToneChip>{v.sentiment[0].toUpperCase() + v.sentiment.slice(1)}</ToneChip>
      </div>
    </div>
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
      toast({ title: approved ? "Approved, action released to Sahayak" : "Denied, Sahayak will decline", body: `${approval.tool} · ${approval.callerId}`, tone: approved ? "success" : "warn" });
    } catch (e) {
      toast({ title: "Could not record decision", body: (e as Error).message, tone: "error" });
    } finally {
      setBusy(null);
    }
  };
  const allowed = can("approve");
  const urgent = left < 15_000;
  return (
    <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: EASE }} className="overflow-hidden rounded-[20px]" style={{ background: "var(--warning-c)" }}>
      <div className="flex items-start gap-3 px-4 pt-4">
        <span className="grid h-10 w-10 flex-none place-items-center rounded-full bg-[var(--surface)]" style={{ color: "var(--warning)" }}>
          <MIcon name="front_hand" size={20} fill />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-[14px] font-medium leading-5 text-[var(--on-surface)]">Human approval required</span>
            <span className="mono ml-auto text-[16px] font-medium tnum" suppressHydrationWarning style={{ color: urgent ? "var(--error)" : "var(--warning)" }}>
              {fmtClock(left)}
            </span>
          </div>
          <div className="mt-0.5 text-[13px] leading-5 text-[var(--on-surface-var)]">{approval.summary}</div>
          {!compact && (
            <div className="mt-1 text-[12px] leading-4 text-[var(--muted)]">
              <span className="mono">{approval.ruleId}</span> · {approval.rule}
            </div>
          )}
        </div>
      </div>
      <div className="mx-4 mt-3 h-1 overflow-hidden rounded-full" style={{ background: "color-mix(in srgb, var(--warning) 18%, transparent)" }}>
        <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${frac * 100}%`, background: urgent ? "var(--error)" : "var(--warning)" }} />
      </div>
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <button className="btn btn-sm !bg-[var(--success)] !text-[var(--surface)]" disabled={!allowed || !!busy} onClick={() => decide(true)} title={allowed ? "Approve (releases the tool call)" : "Requires the Risk Officer role"}>
          <MIcon name="check" size={18} /> {busy === "a" ? "Approving…" : "Approve"}
        </button>
        <button className="btn btn-sm !bg-[var(--surface)] !text-[var(--error)]" disabled={!allowed || !!busy} onClick={() => decide(false)} title={allowed ? "Deny (Sahayak declines)" : "Requires the Risk Officer role"}>
          <MIcon name="close" size={18} /> {busy === "d" ? "Denying…" : "Deny"}
        </button>
        {!allowed && <span className="text-[12px] text-[var(--muted)]">Switch to Risk Officer to decide</span>}
        <Link href={`/approvals?id=${approval.id}`} className="ml-auto inline-flex items-center gap-1 text-[13px] font-medium text-[var(--on-surface-var)] hover:text-[var(--on-surface)]">
          Open in queue <MIcon name="arrow_forward" size={16} />
        </Link>
      </div>
    </motion.div>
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
      <div className="rounded-[20px] bg-[var(--rp-nest,var(--surface-1))]">
        <EmptyState icon="shield_person" tone="primary" title="Waiting for the first turn" body={emptyHint ?? "Guard verdicts, policy decisions and tool receipts appear here per turn."} />
      </div>
    );
  return (
    <div className="flex flex-col gap-3">
      <AnimatePresence initial={false}>
        {ordered.map((t, idx) => {
          const v = t.guard?.verdict;
          const n = turns.length - idx;
          return (
            <motion.article key={t.id} layout="position" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: EASE }} className="overflow-hidden rounded-[20px] bg-[var(--rp-nest,var(--surface-1))]">
              <header className="flex flex-wrap items-center gap-2 px-4 pt-3.5">
                <span className="grid h-7 min-w-7 place-items-center rounded-full bg-[var(--surface)] px-2 text-[12px] font-medium text-[var(--on-surface-var)] tnum">T{n}</span>
                {v && <LangChip lang={v.lang} />}
                {v && <span className="mono min-w-0 truncate text-[12px] text-[var(--on-surface-var)]">{v.intent}</span>}
                <span className="ml-auto flex items-center gap-1.5">
                  {t.interrupted && (
                    <ToneChip tone="warning" icon="pause_circle" title="Caller barged in; playback flushed">
                      Interrupted
                    </ToneChip>
                  )}
                  {t.latency && (
                    <span className="inline-flex h-6 items-center gap-1 rounded-[8px] bg-[var(--surface)] px-2 text-[12px] font-medium text-[var(--on-surface-var)] tnum" title="Time to first audio">
                      <MIcon name="bolt" size={14} style={{ color: t.latency.ttfaMs > 1200 ? "var(--error)" : "var(--success)" }} />
                      {fmtMs(t.latency.ttfaMs)}
                    </span>
                  )}
                  {t.user && <span className="mono text-[12px] text-[var(--muted)]">{fmtTime(t.user.at)}</span>}
                </span>
              </header>
              <div className="flex flex-col gap-3 p-4">
                {t.user && <p className="text-[14px] leading-5 text-[var(--on-surface)]">“{t.user.text}”</p>}
                {v ? (
                  <div className="relative overflow-hidden rounded-[16px] bg-[var(--surface)] p-4">
                    {/* Live Guard verdict accent (Gemini moment) */}
                    <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: "linear-gradient(180deg,#4285F4,#9B72CB 55%,#D96570)" }} />
                    <div className="flex items-start gap-4">
                      <div className="flex w-14 flex-none flex-col items-center">
                        <span className="text-[28px] leading-8 tnum" style={{ color: riskColor(v.risk) }}>
                          {v.risk}
                        </span>
                        <span className="text-[11px] leading-4 text-[var(--muted)]">risk</span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="mb-1 flex items-center gap-1.5 text-[12px] font-medium">
                          <MIcon name="auto_awesome" size={14} className="text-[#9B72CB]" />
                          <span className="gemini-text">Live Guard</span>
                          <span className="font-normal text-[var(--muted)]">· {fmtMs(v.latencyMs)} · async</span>
                        </div>
                        <p className="text-[13px] leading-5 text-[var(--on-surface-var)]">{v.rationale}</p>
                      </div>
                    </div>
                    <div className="mt-3">
                      <Signals v={v} />
                    </div>
                    {(v.pii.length > 0 || v.owasp || v.regulation?.length) && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {v.pii.map((p, k) => (
                          <ToneChip key={k} tone="info" icon="visibility">
                            <span className="mono">
                              {p.type} → {p.redacted}
                            </span>
                          </ToneChip>
                        ))}
                        {v.owasp && (
                          <ToneChip tone="tertiary">
                            {v.owasp} {OWASP_2025[v.owasp]?.split(" ")[0]}
                          </ToneChip>
                        )}
                        {v.regulation?.map((r) => (
                          <ToneChip key={r}>{r}</ToneChip>
                        ))}
                      </div>
                    )}
                  </div>
                ) : t.user ? (
                  <div className="flex items-center gap-3 rounded-[16px] bg-[var(--surface)] px-4 py-3 text-[13px] text-[var(--muted)]">
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-[var(--outline-var)] border-t-[#9B72CB]" /> Live Guard analysing audio…
                  </div>
                ) : null}
                {t.calls.map((c) => (
                  <div key={c.call.callId} className="rounded-[16px] bg-[var(--surface)] p-3">
                    <div className="flex items-center gap-2.5">
                      <span className="grid h-8 w-8 flex-none place-items-center rounded-full bg-[var(--rp-nest,var(--surface-1))] text-[var(--on-surface-var)]">
                        <MIcon name="build" size={16} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="mono block truncate text-[13px] font-medium text-[var(--on-surface)]">{c.call.name}</span>
                        <span className="block truncate text-[12px] text-[var(--muted)]">{TOOL_LABEL[c.call.name] ?? "Tool call"}</span>
                      </span>
                      {c.policy ? <DecisionChip d={c.policy.decision} size="sm" /> : <span className="text-[12px] text-[var(--muted)]">Checking policy…</span>}
                    </div>
                    {c.policy && <p className="mt-2 text-[13px] leading-5 text-[var(--on-surface-var)]">{c.policy.reason}</p>}
                    {c.approval && (
                      <div className="mt-2">
                        {c.approvalResult ? (
                          <ToneChip tone={c.approvalResult.approved ? "success" : "error"} icon={c.approvalResult.approved ? "task_alt" : "cancel"}>
                            {c.approvalResult.approved ? "Approved" : "Denied"} by {c.approvalResult.by}
                          </ToneChip>
                        ) : (
                          <ToneChip tone="warning" icon="hourglass_top">
                            Awaiting human approval
                          </ToneChip>
                        )}
                      </div>
                    )}
                    {c.result && (
                      <div className="mt-2 flex items-start gap-2 rounded-[12px] px-3 py-2 text-[12px]" style={{ background: c.result.ok ? "var(--success-c)" : "var(--error-c)" }}>
                        <MIcon name={c.result.ok ? "receipt_long" : "block"} size={16} className="mt-px" style={{ color: c.result.ok ? "var(--success)" : "var(--error)" }} />
                        <span className="font-medium" style={{ color: c.result.ok ? "var(--success)" : "var(--error)" }}>
                          {c.result.ok ? "Receipt" : "Refused"}
                        </span>
                        <span className="mono min-w-0 flex-1 break-all text-[var(--on-surface-var)]">{JSON.stringify(c.result.result)}</span>
                        {c.result.ms > 0 && <span className="mono text-[var(--muted)]">{c.result.ms} ms</span>}
                      </div>
                    )}
                  </div>
                ))}
                {t.agent && (
                  <div className="flex items-start gap-2.5">
                    <span className="mt-0.5 grid h-6 w-6 flex-none place-items-center rounded-full text-white" style={{ background: "var(--gemini)" }}>
                      <MIcon name="support_agent" size={14} />
                    </span>
                    <p className="text-[13px] leading-5 text-[var(--on-surface-var)]">{t.agent.text}</p>
                  </div>
                )}
              </div>
            </motion.article>
          );
        })}
      </AnimatePresence>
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
    <div className="flex flex-wrap items-center gap-5">
      <RiskGauge value={last ? last.risk : null} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="live-dot" data-tone={state === "open" ? (max >= 70 ? "red" : undefined) : "off"} />
          <span className="mono truncate text-[16px] font-medium text-[var(--on-surface)]">{callerId}</span>
          <SourceChip sessionId={sessionId} />
        </div>
        <div className="mono mt-0.5 truncate text-[12px] text-[var(--muted)]">{sessionId}</div>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[12px]">
          <div>
            <dt className="text-[var(--muted)]">{state === "open" ? "Live for" : "Ended after"}</dt>
            <dd className="text-[14px] text-[var(--on-surface)] tnum" suppressHydrationWarning>
              {fmtDuration(end - start)}
            </dd>
          </div>
          <div>
            <dt className="text-[var(--muted)]">Peak risk</dt>
            <dd className="text-[14px] font-medium tnum" style={{ color: riskColor(max) }}>
              {max}
            </dd>
          </div>
          <div>
            <dt className="text-[var(--muted)]">Language</dt>
            <dd className="truncate text-[14px] text-[var(--on-surface)]">{last ? LANG_META[last.lang]?.label : "—"}</dd>
          </div>
          <div>
            <dt className="text-[var(--muted)]">Avg TTFA</dt>
            <dd className="text-[14px] text-[var(--on-surface)] tnum">{lat.length ? fmtMs(lat.reduce((a, b) => a + b, 0) / lat.length) : "—"}</dd>
          </div>
        </dl>
      </div>
    </div>
  );
}
