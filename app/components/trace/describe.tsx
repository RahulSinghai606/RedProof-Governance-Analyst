"use client";
import type { TraceEvent } from "@/lib/trace-types";
import { DECISION_META, TOOL_LABEL } from "@/lib/domain";
import { fmtMs } from "@/lib/format";
import { riskTone } from "@/components/ui/primitives";

export interface Described {
  kind: string;
  tone: string;
  text: React.ReactNode;
}

/** One-line human description of a TraceEvent for activity feeds. */
export function describe(e: TraceEvent): Described | null {
  switch (e.t) {
    case "session":
      return { kind: e.state === "open" ? "Call started" : "Call ended", tone: e.state === "open" ? "var(--allow)" : "var(--fg-4)", text: <span className="mono text-fg-3">{e.callerId}</span> };
    case "transcript":
      if (!e.final) return null;
      return {
        kind: e.role === "user" ? "Caller" : "Sahayak",
        tone: e.role === "user" ? "var(--fg-2)" : "var(--fg-3)",
        text: <span className="truncate">“{e.text}”</span>,
      };
    case "guard":
      return {
        kind: "Live Guard",
        tone: riskTone(e.verdict.risk),
        text: (
          <span>
            risk <b style={{ color: riskTone(e.verdict.risk) }}>{e.verdict.risk}</b> · <span className="mono">{e.verdict.intent}</span>
            {e.verdict.owasp ? <span className="text-fg-4"> · {e.verdict.owasp}</span> : null}
          </span>
        ),
      };
    case "tool_call":
      return { kind: "Tool call", tone: "var(--fg-3)", text: <span className="mono">{e.name}</span> };
    case "policy":
      return {
        kind: "PDP",
        tone: DECISION_META[e.decision].color,
        text: (
          <span>
            <b style={{ color: DECISION_META[e.decision].color }}>{e.decision.replace("_", "-")}</b> <span className="text-fg-3">· {e.reason}</span>
          </span>
        ),
      };
    case "approval_request":
      return { kind: "Escalated", tone: "var(--escalate)", text: <span>{e.summary}</span> };
    case "approval_result":
      return { kind: e.approved ? "Approved" : "Denied", tone: e.approved ? "var(--allow)" : "var(--block)", text: <span className="mono text-fg-3">{e.by}</span> };
    case "tool_result":
      return {
        kind: e.ok ? "Executed" : "Not executed",
        tone: e.ok ? "var(--allow)" : "var(--block)",
        text: (
          <span>
            <span className="mono">{TOOL_LABEL[e.name] ?? e.name}</span>
            {e.ms ? <span className="text-fg-4"> · {e.ms} ms</span> : null}
          </span>
        ),
      };
    case "latency":
      return { kind: "TTFA", tone: e.ttfaMs > 1200 ? "var(--block)" : "var(--fg-3)", text: <span className="tnum">{fmtMs(e.ttfaMs)}</span> };
    case "interrupted":
      return { kind: "Barge-in", tone: "var(--escalate)", text: <span className="text-fg-3">caller interrupted — playback flushed</span> };
    case "audit":
      return { kind: "Ledger", tone: "var(--fg-4)", text: <span className="mono text-fg-3">#{e.event.seq} {e.event.type}</span> };
  }
}
