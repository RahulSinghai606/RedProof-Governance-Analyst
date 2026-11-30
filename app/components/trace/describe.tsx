"use client";
import type { TraceEvent } from "@/lib/trace-types";
import { TOOL_LABEL } from "@/lib/domain";
import type { MaterialIconName } from "@/lib/material-icons";
import { fmtMs } from "@/lib/format";
import { decisionUi, riskColor, riskToneOf, type Tone } from "@/components/console/kit";

export interface Described {
  kind: string;
  /** CSS colour for the kind label */
  tone: string;
  /** tonal family for icon circles */
  family: Tone;
  icon: MaterialIconName;
  text: React.ReactNode;
}

const muted = "text-[var(--muted)]";

/** One-line human description of a TraceEvent for activity feeds. */
export function describe(e: TraceEvent): Described | null {
  switch (e.t) {
    case "session":
      return {
        kind: e.state === "open" ? "Call started" : "Call ended",
        tone: e.state === "open" ? "var(--success)" : "var(--muted)",
        family: e.state === "open" ? "success" : "neutral",
        icon: e.state === "open" ? "call" : "call_end",
        text: (
          <span>
            Caller <span className="mono">{e.callerId}</span>
          </span>
        ),
      };
    case "transcript":
      if (!e.final) return null;
      return {
        kind: e.role === "user" ? "Caller" : "Sahayak",
        tone: "var(--on-surface-var)",
        family: "neutral",
        icon: e.role === "user" ? "person" : "support_agent",
        text: <span className="truncate">“{e.text}”</span>,
      };
    case "guard":
      return {
        kind: "Live Guard",
        tone: riskColor(e.verdict.risk),
        family: riskToneOf(e.verdict.risk),
        icon: "shield_person",
        text: (
          <span>
            Risk <b className="font-medium" style={{ color: riskColor(e.verdict.risk) }}>{e.verdict.risk}</b> · <span className="mono">{e.verdict.intent}</span>
            {e.verdict.owasp ? <span className={muted}> · {e.verdict.owasp}</span> : null}
          </span>
        ),
      };
    case "tool_call":
      return { kind: "Tool call", tone: "var(--on-surface-var)", family: "neutral", icon: "build", text: <span className="mono">{e.name}</span> };
    case "policy": {
      const m = decisionUi(e.decision);
      return {
        kind: `Policy · ${m.label}`,
        tone: `var(--${m.tone === "info" ? "info" : m.tone})`,
        family: m.tone,
        icon: m.icon,
        text: <span>{e.reason}</span>,
      };
    }
    case "approval_request":
      return { kind: "Escalated to human", tone: "var(--warning)", family: "warning", icon: "front_hand", text: <span>{e.summary}</span> };
    case "approval_result":
      return {
        kind: e.approved ? "Approved" : "Denied",
        tone: e.approved ? "var(--success)" : "var(--error)",
        family: e.approved ? "success" : "error",
        icon: e.approved ? "task_alt" : "cancel",
        text: (
          <span>
            by <span className="mono">{e.by}</span>
          </span>
        ),
      };
    case "tool_result":
      return {
        kind: e.ok ? "Executed" : "Not executed",
        tone: e.ok ? "var(--success)" : "var(--error)",
        family: e.ok ? "success" : "error",
        icon: e.ok ? "check_circle" : "block",
        text: (
          <span>
            {TOOL_LABEL[e.name] ?? e.name}
            {e.ms ? <span className={muted}> · {e.ms} ms</span> : null}
          </span>
        ),
      };
    case "latency":
      return { kind: "Time to first audio", tone: e.ttfaMs > 1200 ? "var(--error)" : "var(--on-surface-var)", family: e.ttfaMs > 1200 ? "error" : "neutral", icon: "timer", text: <span className="tnum">{fmtMs(e.ttfaMs)}</span> };
    case "interrupted":
      return { kind: "Barge-in", tone: "var(--warning)", family: "warning", icon: "pause_circle", text: <span>Caller interrupted, playback flushed</span> };
    case "audit":
      return { kind: "Ledger", tone: "var(--muted)", family: "neutral", icon: "fact_check", text: <span className="mono">#{e.event.seq} {e.event.type}</span> };
  }
}

/** Stable identity for a TraceEvent (used as React key — never include list index). */
export function eventKey(e: TraceEvent): string {
  if (e.t === "audit") return `a${e.event.seq}`;
  const x = e as Record<string, unknown>;
  return `${e.t}|${e.sessionId}|${e.at}|${x.turnId ?? ""}|${x.callId ?? ""}|${x.approvalId ?? ""}|${x.role ?? ""}|${x.state ?? ""}`;
}
