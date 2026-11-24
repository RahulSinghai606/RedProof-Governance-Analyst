"use client";
// Full trace of a session as a vertical timeline, grouped per user turn:
// Voice → Understanding → Reasoning → Action → Outcome.
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { GuardVerdict, TraceEvent } from "@/lib/trace-types";
import type { SessionSummary } from "@/lib/domain";
import { DECISION_META, LANG_META, TOOL_LABEL } from "@/lib/domain";
import { cn, fmtDuration, fmtMs, fmtTime } from "@/lib/format";
import { api } from "@/lib/client";
import { DecisionBadge, Drawer, KV, LangTag, RiskPill, SimTag, Skeleton, riskTone } from "@/components/ui/primitives";
import { IconArrowUpRight, IconCpu, IconMic, IconShield, IconSpark, IconTool } from "@/components/ui/icons";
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

const STAGES = [
  { key: "voice", label: "Voice", icon: IconMic, color: "var(--fg-3)" },
  { key: "understanding", label: "Understanding", icon: IconShield, color: "var(--redact)" },
  { key: "reasoning", label: "Reasoning", icon: IconCpu, color: "var(--stepup)" },
  { key: "action", label: "Action", icon: IconTool, color: "var(--escalate)" },
  { key: "outcome", label: "Outcome", icon: IconSpark, color: "var(--allow)" },
] as const;

function Stage({ k, at, children, last }: { k: (typeof STAGES)[number]["key"]; at?: number; children: React.ReactNode; last?: boolean }) {
  const s = STAGES.find((x) => x.key === k)!;
  const Icon = s.icon;
  return (
    <div className="relative flex gap-3">
      <div className="flex w-6 flex-none flex-col items-center">
        <span className="z-[1] grid h-6 w-6 place-items-center rounded-full border bg-surface" style={{ borderColor: `color-mix(in srgb, ${s.color} 45%, var(--border))`, color: s.color }}>
          <Icon size={12} />
        </span>
        {!last && <span className="w-px flex-1 bg-border" />}
      </div>
      <div className={cn("min-w-0 flex-1", last ? "pb-1" : "pb-4")}>
        <div className="mb-1 flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: s.color }}>
            {s.label}
          </span>
          {at && <span className="mono text-[10.5px] text-fg-4">{fmtTime(at)}</span>}
        </div>
        {children}
      </div>
    </div>
  );
}

export function SignalBars({ v }: { v: GuardVerdict }) {
  const rows: [string, number, string][] = [
    ["Urgency", v.signals.urgency, "var(--escalate)"],
    ["Coached speech", v.signals.coachedSpeech, "var(--stepup)"],
  ];
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
      {rows.map(([k, val, c]) => (
        <div key={k} className="flex items-center gap-2">
          <span className="w-[92px] text-[11.5px] text-fg-3">{k}</span>
          <span className="bar flex-1">
            <span style={{ width: `${Math.round(val * 100)}%`, background: c }} />
          </span>
          <span className="w-7 text-right text-[11px] text-fg-3 tnum">{Math.round(val * 100)}</span>
        </div>
      ))}
      <div className="col-span-2 mt-1 flex flex-wrap gap-1.5">
        <Flag on={v.signals.authorityClaim} label="Authority claim" />
        <Flag on={v.signals.otpRequest} label="OTP request" />
        <Flag on={v.signals.thirdPartyData} label="Third-party data" />
        <span className="tag">noise · {v.signals.noiseLevel}</span>
      </div>
    </div>
  );
}
function Flag({ on, label }: { on: boolean; label: string }) {
  return (
    <span className={cn("tag", on && "!border-transparent")} style={on ? { background: "var(--block-bg)", color: "var(--block)" } : undefined}>
      {on ? "● " : ""}
      {label}
    </span>
  );
}

export function SessionTimeline({ events }: { events: TraceEvent[] }) {
  const { greeting, turns } = useMemo(() => groupTurns(events), [events]);
  if (!turns.length && !greeting) return <div className="py-6 text-center text-[12.5px] text-fg-3">No turns recorded for this session yet.</div>;
  return (
    <div className="flex flex-col gap-5">
      {greeting && (
        <div className="rounded-[8px] border border-dashed border-border px-3 py-2 text-[12px] text-fg-3">
          <span className="mr-2 text-[10.5px] font-semibold uppercase tracking-wide text-fg-4">AI disclosure</span>
          {greeting.text}
        </div>
      )}
      {turns.map((t, i) => {
        const v = t.guard?.verdict;
        return (
          <div key={t.id} className="rounded-[10px] border border-border bg-surface-2/40 p-3.5">
            <div className="mb-3 flex items-center gap-2">
              <span className="mono text-[11px] text-fg-4">Turn {i + 1}</span>
              {v && <LangTag lang={v.lang} />}
              {v && <RiskPill risk={v.risk} />}
              {t.latency && <span className="tag mono">TTFA {fmtMs(t.latency.ttfaMs)}</span>}
              {t.interrupted && <span className="tag" style={{ color: "var(--escalate)" }}>⏸ barge-in</span>}
            </div>
            <Stage k="voice" at={t.user?.at}>
              <p className="text-[13px] leading-relaxed text-fg">“{t.user?.text ?? "—"}”</p>
            </Stage>
            <Stage k="understanding" at={t.guard?.at}>
              {v ? (
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-[12px]">
                    <span className="mono text-fg-2">{v.intent}</span>
                    <span className="text-fg-4">·</span>
                    <span className="text-fg-3">{v.sentiment}</span>
                    <span className="text-fg-4">·</span>
                    <span className="text-fg-3">guard {fmtMs(v.latencyMs)}</span>
                    {v.owasp && <span className="tag">OWASP {v.owasp}</span>}
                    {v.regulation?.map((r) => (
                      <span key={r} className="tag">
                        {r}
                      </span>
                    ))}
                  </div>
                  <p className="text-[12px] text-fg-3">{v.rationale}</p>
                  <SignalBars v={v} />
                  {v.pii.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {v.pii.map((p, k) => (
                        <span key={k} className="tag mono" style={{ color: "var(--redact)" }}>
                          {p.type} → {p.redacted}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <span className="text-[12px] text-fg-4">Guard verdict pending…</span>
              )}
            </Stage>
            <Stage k="reasoning" at={t.calls[0]?.policy?.at}>
              {t.calls.length ? (
                t.calls.map((c) =>
                  c.policy ? (
                    <div key={c.call.callId} className="flex flex-wrap items-center gap-2 text-[12px]">
                      <DecisionBadge d={c.policy.decision} />
                      <span className="text-fg-2">{c.policy.reason}</span>
                    </div>
                  ) : (
                    <span key={c.call.callId} className="text-[12px] text-fg-4">
                      Awaiting PDP…
                    </span>
                  ),
                )
              ) : (
                <span className="text-[12px] text-fg-3">No tool needed — answered from conversation context.</span>
              )}
            </Stage>
            <Stage k="action" at={t.calls[0]?.call.at}>
              {t.calls.length ? (
                <div className="flex flex-col gap-2">
                  {t.calls.map((c) => (
                    <div key={c.call.callId} className="rounded-[8px] border border-border bg-surface px-3 py-2">
                      <div className="flex items-center gap-2">
                        <span className="mono text-[12px] font-semibold text-fg">{c.call.name}</span>
                        <span className="text-[11.5px] text-fg-4">{TOOL_LABEL[c.call.name] ?? ""}</span>
                        {c.result && (
                          <span className={cn("ml-auto text-[11px] font-semibold", c.result.ok ? "text-allow" : "text-block")}>
                            {c.result.ok ? "✓ executed" : "✕ not executed"} {c.result.ms ? `· ${c.result.ms} ms` : ""}
                          </span>
                        )}
                      </div>
                      <pre className="mono mt-1 overflow-x-auto whitespace-pre-wrap break-all text-[11px] leading-relaxed text-fg-3">{JSON.stringify(c.call.args)}</pre>
                      {c.approval && (
                        <div className="mt-1.5 text-[11.5px]" style={{ color: "var(--escalate)" }}>
                          Held for human approval{c.approvalResult ? ` → ${c.approvalResult.approved ? "approved" : "denied"} by ${c.approvalResult.by}` : " · pending"}
                        </div>
                      )}
                      {c.result && <pre className="mono mt-1 overflow-x-auto whitespace-pre-wrap break-all text-[11px] text-fg-3">↳ {JSON.stringify(c.result.result)}</pre>}
                    </div>
                  ))}
                </div>
              ) : (
                <span className="text-[12px] text-fg-3">—</span>
              )}
            </Stage>
            <Stage k="outcome" at={t.agent?.at} last>
              <p className="text-[13px] leading-relaxed text-fg-2">{t.agent ? `“${t.agent.text}”` : <span className="text-fg-4">Sahayak is responding…</span>}</p>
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
          <span className="mono text-[14px]">{sessionId}</span>
          <SimTag sessionId={sessionId ?? undefined} />
        </span>
      }
      sub={data ? `${data.agent === "sahayak" ? "Sahayak · customer line" : "Command Centre"} · caller ${data.callerId}` : "Loading session…"}
      footer={
        <>
          <Link href={`/audit?session=${sessionId}`} className="btn btn-sm">
            Ledger entries <IconArrowUpRight size={13} />
          </Link>
          <a className="btn btn-sm" href={`/api/audit/export?session=${sessionId}`}>
            Evidence pack
          </a>
        </>
      }
    >
      {err && <div className="text-[12.5px] text-block">Could not load session: {err}</div>}
      {!data && !err && (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-16" />
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
        </div>
      )}
      {data && (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-x-6 rounded-[10px] border border-border px-3.5 py-2 sm:grid-cols-3">
            <KV k="State" v={<span className={data.state === "open" ? "text-allow" : ""}>{data.state === "open" ? "● Live" : "Closed"}</span>} />
            <KV k="Duration" v={fmtDuration(dur)} />
            <KV k="Turns" v={data.turns} />
            <KV k="Max risk" v={<span style={{ color: riskTone(data.maxRisk) }}>{data.maxRisk}</span>} />
            <KV k="Languages" v={data.langs.map((l) => LANG_META[l]?.label ?? l).join(", ") || "—"} />
            <KV k="Outcome" v={data.outcome ?? "In progress"} />
          </div>
          {Object.keys(data.decisions).length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(data.decisions).map(([d, n]) => (
                <span key={d} className={cn("badge", DECISION_META[d as keyof typeof DECISION_META].cls)}>
                  {d.replace("_", "-")} × {n}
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
