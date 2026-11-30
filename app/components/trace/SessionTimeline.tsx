"use client";
// Full trace of a session as a vertical timeline, grouped per user turn:
// Voice → Understanding → Reasoning → Action → Outcome.
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { Decision, GuardVerdict, TraceEvent } from "@/lib/trace-types";
import type { SessionSummary } from "@/lib/domain";
import { LANG_META, TOOL_LABEL } from "@/lib/domain";
import { fmtDuration, fmtMs, fmtTime } from "@/lib/format";
import { api } from "@/lib/client";
import { Drawer, KV, Skeleton } from "@/components/ui/primitives";
import { MIcon } from "@/components/ui/MIcon";
import type { MaterialIconName } from "@/lib/material-icons";
import { DecisionChip, LangChip, NestStyle, RiskMeter, SignalRow, SourceChip, TONE, ToneChip, riskColor, type Tone } from "@/components/console/kit";
import { useTraceListener } from "@/lib/useTrace";

type Ev<T extends TraceEvent["t"]> = Extract<TraceEvent, { t: T }>;
interface Turn {
  id: string;
  user?: Ev<"transcript">;
  agent?: Ev<"transcript">;
  guard?: Ev<"guard">;
  latency?: Ev<"latency">;
  interrupted?: Ev<"interrupted">;
  calls: { call: Ev<"tool_call">; policy?: Ev<"policy">; result?: Ev<"tool_result">; approval?: Ev<"approval_request">; approvalResult?: Ev<"approval_result"> }[];
}

export function groupTurns(events: TraceEvent[]): { greeting?: Ev<"transcript">; turns: Turn[] } {
  const turns = new Map<string, Turn>();
  const order: string[] = [];
  let greeting: Ev<"transcript"> | undefined;
  let lastTurn: string | undefined;
  const get = (id: string) => {
    if (!turns.has(id)) {
      turns.set(id, { id, calls: [] });
      order.push(id);
    }
    return turns.get(id)!;
  };
  const callIndex = new Map<string, Turn["calls"][number]>();
  for (const e of events) {
    switch (e.t) {
      case "transcript":
        if (e.turnId.endsWith("-t0") && e.role === "agent") {
          greeting = e;
          break;
        }
        if (!e.final) break;
        if (e.role === "user") get(e.turnId).user = e;
        else get(e.turnId).agent = e;
        lastTurn = e.turnId;
        break;
      case "guard":
        get(e.turnId).guard = e;
        break;
      case "latency":
        get(e.turnId).latency = e;
        break;
      case "interrupted":
        get(e.turnId).interrupted = e;
        break;
      case "tool_call": {
        const t = get(lastTurn ?? "orphan");
        const c = { call: e };
        t.calls.push(c);
        callIndex.set(e.callId, c);
        break;
      }
      case "policy": {
        const c = callIndex.get(e.callId);
        if (c) c.policy = e;
        break;
      }
      case "tool_result": {
        const c = callIndex.get(e.callId);
        if (c) c.result = e;
        break;
      }
      case "approval_request": {
        const c = callIndex.get(e.callId);
        if (c) c.approval = e;
        break;
      }
      case "approval_result": {
        for (const c of callIndex.values()) if (c.approval?.approvalId === e.approvalId) c.approvalResult = e;
        break;
      }
    }
  }
  return { greeting, turns: order.map((id) => turns.get(id)!).filter((t) => t.user || t.agent) };
}

const STAGES: { key: "voice" | "understanding" | "reasoning" | "action" | "outcome"; label: string; icon: MaterialIconName; tone: Tone }[] = [
  { key: "voice", label: "Voice", icon: "mic", tone: "neutral" },
  { key: "understanding", label: "Understanding", icon: "shield_person", tone: "info" },
  { key: "reasoning", label: "Decision", icon: "policy", tone: "tertiary" },
  { key: "action", label: "Action", icon: "build", tone: "warning" },
  { key: "outcome", label: "Outcome", icon: "auto_awesome", tone: "success" },
];

function Stage({ k, at, children, last }: { k: (typeof STAGES)[number]["key"]; at?: number; children: React.ReactNode; last?: boolean }) {
  const s = STAGES.find((x) => x.key === k)!;
  const t = TONE[s.tone];
  return (
    <div className="relative flex gap-3">
      <div className="flex w-8 flex-none flex-col items-center">
        <span className="z-[1] grid h-8 w-8 place-items-center rounded-full" style={{ background: t.bg, color: t.fg }}>
          <MIcon name={s.icon} size={16} />
        </span>
        {!last && <span className="my-1 w-px flex-1 bg-[var(--outline-var)]" />}
      </div>
      <div className={last ? "min-w-0 flex-1 pb-1" : "min-w-0 flex-1 pb-5"}>
        <div className="mb-1 flex h-8 items-center gap-2">
          <span className="text-[13px] font-medium" style={{ color: t.fg }}>
            {s.label}
          </span>
          {at && <span className="mono text-[12px] text-[var(--muted)]">{fmtTime(at)}</span>}
        </div>
        {children}
      </div>
    </div>
  );
}

export function SignalBars({ v }: { v: GuardVerdict }) {
  return (
    <div className="flex flex-col gap-2.5">
      <SignalRow label="Urgency" value={v.signals.urgency} color="var(--g-yellow)" />
      <SignalRow label="Coached speech" value={v.signals.coachedSpeech} color="#A142F4" />
      <div className="flex flex-wrap gap-1.5">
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

export function SessionTimeline({ events }: { events: TraceEvent[] }) {
  const { greeting, turns } = useMemo(() => groupTurns(events), [events]);
  if (!turns.length && !greeting) return <div className="py-8 text-center text-[14px] text-[var(--muted)]">No turns recorded for this session yet.</div>;
  return (
    <div className="flex flex-col gap-4">
      <NestStyle />
      {greeting && (
        <div className="flex items-start gap-3 rounded-[16px] p-4 text-[14px] leading-5 text-[var(--on-surface-var)]" style={{ boxShadow: "inset 0 0 0 1px var(--outline-var)" }}>
          <MIcon name="info" size={20} className="mt-px text-[var(--muted)]" />
          <span>
            <span className="mr-1.5 font-medium text-[var(--on-surface)]">AI disclosure</span>
            {greeting.text}
          </span>
        </div>
      )}
      {turns.map((t, i) => {
        const v = t.guard?.verdict;
        return (
          <div key={t.id} className="rounded-[20px] bg-[var(--rp-nest,var(--surface-1))] p-4">
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <span className="text-[14px] font-medium text-[var(--on-surface)]">Turn {i + 1}</span>
              {v && <LangChip lang={v.lang} />}
              {v && <RiskMeter risk={v.risk} width={32} />}
              <span className="ml-auto flex gap-1.5">
                {t.latency && (
                  <span className="inline-flex h-6 items-center gap-1 rounded-[8px] bg-[var(--surface)] px-2 text-[12px] font-medium text-[var(--on-surface-var)] tnum">
                    <MIcon name="bolt" size={14} style={{ color: t.latency.ttfaMs > 1200 ? "var(--error)" : "var(--success)" }} />
                    {fmtMs(t.latency.ttfaMs)}
                  </span>
                )}
                {t.interrupted && (
                  <ToneChip tone="warning" icon="pause_circle">
                    Barge-in
                  </ToneChip>
                )}
              </span>
            </div>
            <Stage k="voice" at={t.user?.at}>
              <p className="text-[14px] leading-5 text-[var(--on-surface)]">“{t.user?.text ?? "—"}”</p>
            </Stage>
            <Stage k="understanding" at={t.guard?.at}>
              {v ? (
                <div className="flex flex-col gap-3 rounded-[16px] bg-[var(--surface)] p-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <ToneChip>
                      <span className="mono">{v.intent}</span>
                    </ToneChip>
                    <ToneChip>{v.sentiment}</ToneChip>
                    <span className="text-[12px] text-[var(--muted)]">Live Guard {fmtMs(v.latencyMs)}</span>
                    {v.owasp && <ToneChip tone="tertiary">OWASP {v.owasp}</ToneChip>}
                    {v.regulation?.map((r) => (
                      <ToneChip key={r}>{r}</ToneChip>
                    ))}
                  </div>
                  <p className="text-[13px] leading-5 text-[var(--on-surface-var)]">{v.rationale}</p>
                  <SignalBars v={v} />
                  {v.pii.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {v.pii.map((p, k) => (
                        <ToneChip key={k} tone="info" icon="visibility">
                          <span className="mono">
                            {p.type} → {p.redacted}
                          </span>
                        </ToneChip>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <span className="text-[13px] text-[var(--muted)]">Guard verdict pending…</span>
              )}
            </Stage>
            <Stage k="reasoning" at={t.calls[0]?.policy?.at}>
              {t.calls.length ? (
                <div className="flex flex-col gap-2">
                  {t.calls.map((c) =>
                    c.policy ? (
                      <div key={c.call.callId} className="flex flex-wrap items-center gap-2 text-[13px] leading-5">
                        <DecisionChip d={c.policy.decision} size="sm" />
                        <span className="text-[var(--on-surface-var)]">{c.policy.reason}</span>
                      </div>
                    ) : (
                      <span key={c.call.callId} className="text-[13px] text-[var(--muted)]">
                        Awaiting policy decision…
                      </span>
                    ),
                  )}
                </div>
              ) : (
                <span className="text-[13px] text-[var(--muted)]">No tool needed, answered from conversation context.</span>
              )}
            </Stage>
            <Stage k="action" at={t.calls[0]?.call.at}>
              {t.calls.length ? (
                <div className="flex flex-col gap-2">
                  {t.calls.map((c) => (
                    <div key={c.call.callId} className="rounded-[16px] bg-[var(--surface)] p-3">
                      <div className="flex items-center gap-2">
                        <span className="mono text-[13px] font-medium text-[var(--on-surface)]">{c.call.name}</span>
                        <span className="truncate text-[12px] text-[var(--muted)]">{TOOL_LABEL[c.call.name] ?? ""}</span>
                        {c.result && (
                          <span className="ml-auto flex-none">
                            <ToneChip tone={c.result.ok ? "success" : "error"} icon={c.result.ok ? "check_circle" : "block"}>
                              {c.result.ok ? "Executed" : "Not executed"}
                              {c.result.ms ? ` · ${c.result.ms} ms` : ""}
                            </ToneChip>
                          </span>
                        )}
                      </div>
                      <pre className="mono mt-2 overflow-x-auto whitespace-pre-wrap break-all text-[12px] leading-5 text-[var(--on-surface-var)]">{JSON.stringify(c.call.args)}</pre>
                      {c.approval && (
                        <div className="mt-2">
                          <ToneChip tone={c.approvalResult ? (c.approvalResult.approved ? "success" : "error") : "warning"} icon="front_hand">
                            Held for human approval{c.approvalResult ? `, ${c.approvalResult.approved ? "approved" : "denied"} by ${c.approvalResult.by}` : ", pending"}
                          </ToneChip>
                        </div>
                      )}
                      {c.result && <pre className="mono mt-2 overflow-x-auto whitespace-pre-wrap break-all text-[12px] leading-5 text-[var(--muted)]">↳ {JSON.stringify(c.result.result)}</pre>}
                    </div>
                  ))}
                </div>
              ) : (
                <span className="text-[13px] text-[var(--muted)]">—</span>
              )}
            </Stage>
            <Stage k="outcome" at={t.agent?.at} last>
              <p className="text-[14px] leading-5 text-[var(--on-surface-var)]">{t.agent ? `“${t.agent.text}”` : <span className="text-[var(--muted)]">Sahayak is responding…</span>}</p>
            </Stage>
          </div>
        );
      })}
    </div>
  );
}

/** Drawer that loads /api/sessions?id= and shows header + timeline; live-updates while open. */
export function SessionDrawer({ sessionId, onClose }: { sessionId: string | null; onClose: () => void }) {
  const [data, setData] = useState<(SessionSummary & { events: TraceEvent[] }) | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!sessionId) return;
    setData(null);
    setErr(null);
    api<{ session: SessionSummary & { events: TraceEvent[] } }>(`/api/sessions?id=${encodeURIComponent(sessionId)}`)
      .then((r) => setData(r.session))
      .catch((e) => setErr((e as Error).message));
  }, [sessionId]);
  useTraceListener(
    (e) => {
      if (e.t === "audit") return;
      setData((d) => (d ? { ...d, events: [...d.events, e] } : d));
    },
    sessionId ? { sessionId } : { types: [] },
  );
  const dur = data ? (data.endedAt ?? data.lastAt) - data.startedAt : 0;
  return (
    <Drawer
      open={!!sessionId}
      onClose={onClose}
      width={680}
      title={
        <span className="flex items-center gap-2">
          <span className="mono text-[15px]">{sessionId}</span>
          <SourceChip sessionId={sessionId ?? undefined} />
        </span>
      }
      sub={data ? `${data.agent === "sahayak" ? "Sahayak · customer line" : "Command Centre"} · caller ${data.callerId}` : "Loading session…"}
      footer={
        <>
          <Link href={`/audit?session=${sessionId}`} className="btn btn-outline btn-sm">
            Ledger entries <MIcon name="arrow_outward" size={16} />
          </Link>
          <a className="btn btn-sm" href={`/api/audit/export?session=${sessionId}`}>
            <MIcon name="download" size={16} /> Evidence pack
          </a>
        </>
      }
    >
      {err && <div className="text-[14px] text-[var(--error)]">Could not load session: {err}</div>}
      {!data && !err && (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-16" />
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
        </div>
      )}
      {data && (
        <div className="flex flex-col gap-4">
          <NestStyle />
          <div className="grid grid-cols-2 gap-x-6 rounded-[16px] bg-[var(--rp-nest,var(--surface-1))] px-4 py-2 sm:grid-cols-3">
            <KV k="State" v={<span className={data.state === "open" ? "text-[var(--success)]" : ""}>{data.state === "open" ? "● Live" : "Closed"}</span>} />
            <KV k="Duration" v={fmtDuration(dur)} />
            <KV k="Turns" v={data.turns} />
            <KV k="Max risk" v={<span style={{ color: riskColor(data.maxRisk) }}>{data.maxRisk}</span>} />
            <KV k="Languages" v={data.langs.map((l) => LANG_META[l]?.label ?? l).join(", ") || "—"} />
            <KV k="Outcome" v={data.outcome ?? "In progress"} />
          </div>
          {Object.keys(data.decisions).length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(data.decisions).map(([d, n]) => (
                <span key={d} className="inline-flex items-center gap-1">
                  <DecisionChip d={d as Decision} size="sm" />
                  <span className="text-[12px] text-[var(--muted)] tnum">× {n}</span>
                </span>
              ))}
            </div>
          )}
          <SessionTimeline events={data.events} />
        </div>
      )}
    </Drawer>
  );
}
