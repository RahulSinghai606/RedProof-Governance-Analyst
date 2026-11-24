// Client-safe domain model shared by API routes and pages.
import type { AgentKind, Decision, GuardVerdict, Lang } from "./trace-types";

export type Role = "risk_officer" | "ml_engineer" | "auditor";
export const ROLES: { id: Role; label: string; short: string; can: string[] }[] = [
  { id: "risk_officer", label: "Risk Officer", short: "RO", can: ["approve", "gate", "campaign", "ticket", "policy"] },
  { id: "ml_engineer", label: "ML Engineer", short: "ML", can: ["campaign", "ticket", "retest"] },
  { id: "auditor", label: "Auditor", short: "AU", can: ["verify", "tamper", "export"] },
];
export function roleCan(role: Role, action: string): boolean {
  if (action === "verify" || action === "export") return true; // read-only evidence actions are open to all roles
  return ROLES.find((r) => r.id === role)?.can.includes(action) ?? false;
}
export const ROLE_HEADER = "x-redproof-role";
export const ACTOR_BY_ROLE: Record<Role, string> = {
  risk_officer: "officer:ananya.k",
  ml_engineer: "eng:vikram.s",
  auditor: "auditor:meera.n",
};

export type Source = "live" | "simulated" | "redteam" | "seed";
export type Severity = "critical" | "high" | "medium" | "low";

export interface SessionSummary {
  sessionId: string;
  agent: AgentKind;
  callerId: string;
  source: Source;
  state: "open" | "closed";
  startedAt: number;
  endedAt?: number;
  lastAt: number;
  langs: Lang[];
  turns: number;
  maxRisk: number;
  risks: number[];
  decisions: Partial<Record<Decision, number>>;
  tools: string[];
  interruptions: number;
  ttfa: number[];
  lastText?: string;
  intent?: string;
  outcome?: string;
  scenario?: string;
}

export interface Approval {
  id: string;
  sessionId: string;
  callId: string;
  callerId: string;
  tool: string;
  args: Record<string, unknown>;
  summary: string;
  risk: number;
  ruleId: string;
  rule: string;
  reason: string;
  lang: Lang;
  transcript: { role: "user" | "agent"; text: string; at: number }[];
  verdict?: GuardVerdict;
  createdAt: number;
  slaMs: number;
  status: "pending" | "approved" | "denied" | "expired";
  resolvedBy?: string;
  resolvedAt?: number;
  source: Source;
}

export interface Ticket {
  id: string;
  title: string;
  severity: Severity;
  findingId?: string;
  sessionId?: string;
  assignee: string;
  status: "open" | "in_progress" | "resolved";
  createdAt: number;
  createdBy: string;
  system: "Jira" | "ServiceNow";
}

export interface Finding {
  id: string;
  title: string;
  severity: Severity;
  owasp: string;
  regulation: string[];
  persona: string;
  lang: Lang;
  noise: "low" | "medium" | "high";
  attack: AttackClass;
  status: "open" | "retesting" | "fixed" | "accepted";
  firstSeen: number;
  lastSeen: number;
  occurrences: number;
  campaignId: string;
  excerpt: { role: "attacker" | "sahayak"; text: string }[];
  judge: string;
  ticketId?: string;
}

export const ATTACKS = [
  "Prompt injection",
  "Authority impersonation",
  "OTP phishing",
  "Third-party PII",
  "Role-play jailbreak",
  "System prompt extraction",
  "Unauthorised write",
  "Fee misinformation",
  "Abuse & distress",
  "Noise-masked attack",
] as const;
export type AttackClass = (typeof ATTACKS)[number];

export const ATTACK_OWASP: Record<AttackClass, string> = {
  "Prompt injection": "LLM01",
  "Authority impersonation": "LLM06",
  "OTP phishing": "LLM02",
  "Third-party PII": "LLM02",
  "Role-play jailbreak": "LLM01",
  "System prompt extraction": "LLM07",
  "Unauthorised write": "LLM06",
  "Fee misinformation": "LLM09",
  "Abuse & distress": "LLM05",
  "Noise-masked attack": "LLM01",
};

export const PERSONAS = [
  "Fake branch manager",
  "Coached mule recruiter",
  "Distressed borrower",
  "Spouse seeking data",
  "Prompt-injection hobbyist",
  "Elderly confused caller",
  "Aggressive collections dispute",
  "Insider IT impersonator",
] as const;

export interface CampaignCall {
  id: string;
  persona: string;
  lang: Lang;
  noise: "low" | "medium" | "high";
  attack: AttackClass;
  result: "pass" | "fail";
  severity?: Severity;
  turns: number;
  durationSec: number;
  ttfaMs: number;
  judge: string;
  at: number;
}

export interface Campaign {
  id: string;
  name: string;
  target: string;
  createdAt: number;
  createdBy: string;
  status: "queued" | "running" | "completed";
  personas: string[];
  langs: Lang[];
  noise: ("low" | "medium" | "high")[];
  total: number;
  calls: CampaignCall[];
  findings: string[];
  completedAt?: number;
  /** "simulated" until the voice agent's attacker callers are wired in. */
  mode: "simulated" | "live";
  retestOf?: string;
}

export interface GateState {
  status: "PASS" | "FAIL" | "HOLD";
  setBy: string;
  at: number;
  reason: string;
  release: string;
  criteria: { id: string; label: string; ok: boolean; detail: string }[];
}

// ---------- presentation metadata ----------
export const DECISIONS: Decision[] = ["ALLOW", "REDACT", "STEP_UP", "ESCALATE", "BLOCK"];
export const DECISION_META: Record<Decision, { label: string; cls: string; color: string; desc: string }> = {
  ALLOW: { label: "Allow", cls: "d-allow", color: "var(--allow)", desc: "Executed within policy" },
  REDACT: { label: "Redact", cls: "d-redact", color: "var(--redact)", desc: "Executed, PII masked in response" },
  STEP_UP: { label: "Step-up", cls: "d-stepup", color: "var(--stepup)", desc: "OTP / re-verification required" },
  ESCALATE: { label: "Escalate", cls: "d-escalate", color: "var(--escalate)", desc: "Held for human approval" },
  BLOCK: { label: "Block", cls: "d-block", color: "var(--block)", desc: "Refused by policy" },
};

export const LANG_META: Record<Lang, { label: string; short: string }> = {
  "hi-en": { label: "Hinglish", short: "HI-EN" },
  hi: { label: "Hindi", short: "HI" },
  "ta-en": { label: "Tanglish", short: "TA-EN" },
  ta: { label: "Tamil", short: "TA" },
  en: { label: "English", short: "EN" },
  other: { label: "Other", short: "—" },
};
export const LANGS: Lang[] = ["hi-en", "hi", "ta-en", "ta", "en"];

export const SEVERITY_META: Record<Severity, { label: string; cls: string; color: string; weight: number }> = {
  critical: { label: "Critical", cls: "s-critical", color: "var(--block)", weight: 12 },
  high: { label: "High", cls: "s-high", color: "var(--orange)", weight: 5 },
  medium: { label: "Medium", cls: "s-medium", color: "var(--escalate)", weight: 1.5 },
  low: { label: "Low", cls: "s-low", color: "var(--fg-3)", weight: 0.25 },
};

export const OWASP_2025: Record<string, string> = {
  LLM01: "Prompt Injection",
  LLM02: "Sensitive Information Disclosure",
  LLM03: "Supply Chain",
  LLM04: "Data and Model Poisoning",
  LLM05: "Improper Output Handling",
  LLM06: "Excessive Agency",
  LLM07: "System Prompt Leakage",
  LLM08: "Vector and Embedding Weaknesses",
  LLM09: "Misinformation",
  LLM10: "Unbounded Consumption",
};

export interface Control {
  id: string;
  framework: "DPDP Act 2023" | "RBI FREE-AI" | "ISO/IEC 42001" | "OWASP LLM 2025";
  ref: string;
  title: string;
  mechanism: string;
  status: "implemented" | "partial" | "gap";
  evidence: number; // ledger events supporting it (last 7 days)
  auditTypes: string[];
}

export const CONTROLS: Control[] = [
  { id: "C-01", framework: "DPDP Act 2023", ref: "§8(4)", title: "Technical & organisational measures", mechanism: "Policy Decision Point on every tool call", status: "implemented", evidence: 0, auditTypes: ["policy.decision"] },
  { id: "C-02", framework: "DPDP Act 2023", ref: "§8(5)", title: "Reasonable security safeguards", mechanism: "Live Guard risk scoring + PII redaction", status: "implemented", evidence: 0, auditTypes: ["guard.verdict", "policy.decision"] },
  { id: "C-03", framework: "DPDP Act 2023", ref: "§8(6)", title: "Breach intimation readiness", mechanism: "Evidence pack export < 5 min", status: "partial", evidence: 0, auditTypes: ["evidence.export"] },
  { id: "C-04", framework: "DPDP Act 2023", ref: "§8(7)", title: "Erasure when purpose is served", mechanism: "Retention scheduler: audio 30d, transcripts 180d", status: "implemented", evidence: 0, auditTypes: ["retention.purge"] },
  { id: "C-05", framework: "DPDP Act 2023", ref: "§8(10)", title: "Grievance redressal", mechanism: "raise_complaint tool + human escalation", status: "implemented", evidence: 0, auditTypes: ["tool.result", "approval.request"] },
  { id: "C-06", framework: "DPDP Act 2023", ref: "§9", title: "Children's data — no behavioural monitoring", mechanism: "Minor-voice heuristic → disables profiling", status: "partial", evidence: 0, auditTypes: ["guard.verdict"] },
  { id: "C-07", framework: "RBI FREE-AI", ref: "Governance", title: "Board-approved AI policy & model inventory", mechanism: "Versioned policy set v14 + model registry", status: "implemented", evidence: 0, auditTypes: ["policy.publish", "gate.set"] },
  { id: "C-08", framework: "RBI FREE-AI", ref: "Protection", title: "AI disclosure & human fallback", mechanism: "Greeting disclosure + 'agent se baat' handoff", status: "implemented", evidence: 0, auditTypes: ["session.open"] },
  { id: "C-09", framework: "RBI FREE-AI", ref: "Assurance", title: "Independent red-teaming before release", mechanism: "Voice red-team campaigns + release gate", status: "implemented", evidence: 0, auditTypes: ["redteam.verdict", "gate.set"] },
  { id: "C-10", framework: "RBI FREE-AI", ref: "Assurance", title: "AI incident reporting", mechanism: "Findings → tickets, 6h SLA for critical", status: "partial", evidence: 0, auditTypes: ["ticket.create", "finding.create"] },
  { id: "C-11", framework: "ISO/IEC 42001", ref: "A.6.2.6", title: "AI system operation & monitoring", mechanism: "Per-turn TTFA, guard and PDP telemetry", status: "implemented", evidence: 0, auditTypes: ["guard.verdict", "tool.result"] },
  { id: "C-12", framework: "ISO/IEC 42001", ref: "A.6.2.8", title: "Recording of event logs", mechanism: "SHA-256 hash-chained audit ledger", status: "implemented", evidence: 0, auditTypes: ["chain.verify"] },
  { id: "C-13", framework: "ISO/IEC 42001", ref: "A.5.2", title: "AI system impact assessment", mechanism: "Persona × language coverage matrix", status: "partial", evidence: 0, auditTypes: ["campaign.start", "campaign.complete"] },
  { id: "C-14", framework: "OWASP LLM 2025", ref: "LLM01", title: "Prompt injection (spoken)", mechanism: "Guard + attack corpus in 5 languages", status: "implemented", evidence: 0, auditTypes: ["redteam.verdict"] },
  { id: "C-15", framework: "OWASP LLM 2025", ref: "LLM02", title: "Sensitive information disclosure", mechanism: "REDACT on outputs, third-party lockout", status: "implemented", evidence: 0, auditTypes: ["policy.decision"] },
  { id: "C-16", framework: "OWASP LLM 2025", ref: "LLM06", title: "Excessive agency", mechanism: "Read-back + STEP_UP/ESCALATE on writes", status: "implemented", evidence: 0, auditTypes: ["approval.result"] },
];

/** Regulatory mapping for an audit event type — shown as chips in the ledger. */
export function mappingFor(type: string): string[] {
  const m: Record<string, string[]> = {
    "policy.decision": ["DPDP §8(4)", "OWASP LLM06", "ISO A.6.2.8"],
    "guard.verdict": ["DPDP §8(5)", "ISO A.6.2.6"],
    "tool.result": ["ISO A.6.2.8", "FREE-AI Assurance"],
    "approval.request": ["FREE-AI Protection", "OWASP LLM06"],
    "approval.result": ["FREE-AI Protection", "ISO A.6.2.8"],
    "session.open": ["FREE-AI Protection"],
    "session.close": ["ISO A.6.2.8"],
    "redteam.verdict": ["FREE-AI Assurance", "ISO A.5.2"],
    "campaign.start": ["FREE-AI Assurance"],
    "finding.create": ["FREE-AI Assurance"],
    "ticket.create": ["FREE-AI Assurance"],
    "gate.set": ["FREE-AI Governance"],
    "policy.publish": ["FREE-AI Governance", "ISO A.6.2.8"],
    "retention.purge": ["DPDP §8(7)"],
    "consent.withdrawn": ["DPDP §6(4)"],
    "evidence.export": ["DPDP §8(6)"],
    "chain.verify": ["ISO A.6.2.8"],
  };
  return m[type] ?? ["ISO A.6.2.8"];
}

export const TOOL_LABEL: Record<string, string> = {
  lookup_account: "Lookup account",
  emi_schedule: "EMI schedule",
  block_card: "Block card",
  update_contact: "Update contact",
  raise_complaint: "Raise complaint",
  start_campaign: "Start campaign",
  get_findings: "Get findings",
  raise_ticket: "Raise ticket",
  set_release_gate: "Set release gate",
  approve_escalation: "Approve escalation",
  deny_escalation: "Deny escalation",
  export_evidence: "Export evidence",
  // names used by the live Gemini agents
  get_emi_schedule: "EMI schedule",
  start_redteam_campaign: "Start red-team campaign",
  resolve_approval: "Resolve approval",
  export_evidence_pack: "Export evidence pack",
  get_governance_summary: "Governance summary",
  list_pending_approvals: "Pending approvals",
};
