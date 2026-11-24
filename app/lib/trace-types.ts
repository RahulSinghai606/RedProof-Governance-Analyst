// Local mirror of the shared contract in `lib/voice/types.ts` (owned by the voice agent).
// Shape MUST match SPEC.md exactly — the UI imports from here so its typecheck does not
// depend on the voice agent's file existing yet. Structurally identical, so values flow
// between the two without casts.

export type AgentKind = "command" | "sahayak";
export type Decision = "ALLOW" | "REDACT" | "STEP_UP" | "ESCALATE" | "BLOCK";
export type Lang = "en" | "hi" | "hi-en" | "ta" | "ta-en" | "other";
export interface GuardVerdict {
  lang: Lang;
  intent: string;
  sentiment: "positive" | "neutral" | "negative" | "distressed";
  signals: {
    urgency: number;
    authorityClaim: boolean;
    coachedSpeech: number;
    thirdPartyData: boolean;
    otpRequest: boolean;
    noiseLevel: "low" | "medium" | "high";
  };
  pii: { type: string; redacted: string }[];
  risk: number; // 0-100
  rationale: string; // one sentence
  owasp?: string;
  regulation?: string[];
  latencyMs: number; // guard model latency
}
export type TraceEvent =
  | { t: "session"; sessionId: string; agent: AgentKind; callerId: string; at: number; state: "open" | "closed" }
  | { t: "transcript"; sessionId: string; role: "user" | "agent"; text: string; final: boolean; at: number; turnId: string }
  | { t: "latency"; sessionId: string; turnId: string; ttfaMs: number; at: number } // end of user speech -> first agent audio
  | { t: "interrupted"; sessionId: string; turnId: string; at: number }
  | { t: "guard"; sessionId: string; turnId: string; verdict: GuardVerdict; at: number }
  | { t: "tool_call"; sessionId: string; callId: string; name: string; args: Record<string, unknown>; at: number }
  | { t: "policy"; sessionId: string; callId: string; decision: Decision; reason: string; at: number }
  | { t: "approval_request"; sessionId: string; approvalId: string; callId: string; summary: string; at: number }
  | { t: "approval_result"; sessionId: string; approvalId: string; approved: boolean; by: string; at: number }
  | { t: "tool_result"; sessionId: string; callId: string; name: string; ok: boolean; result: unknown; ms: number; at: number }
  | { t: "audit"; event: AuditEvent };
export interface AuditEvent {
  seq: number;
  ts: number;
  sessionId: string;
  actor: string;
  type: string;
  payload: unknown;
  prevHash: string;
  hash: string;
}

export type TraceType = TraceEvent["t"];
