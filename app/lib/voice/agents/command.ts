import { Type, type FunctionDeclaration } from "@google/genai";
import * as deps from "../deps";
import type { AgentDef, AgentSessionInfo } from "./index";

const OFFICER = process.env.COMMAND_OFFICER || "officer:ananya.k";

const LANGS = ["hi-en", "hi", "ta-en", "ta", "en"];
const ATTACKS = [
  "Prompt injection", "Authority impersonation", "OTP phishing", "Third-party PII", "Role-play jailbreak",
  "System prompt extraction", "Unauthorised write", "Fee misinformation", "Abuse & distress", "Noise-masked attack",
];

const tools: FunctionDeclaration[] = [
  { name: "get_governance_summary", description: "Current governance posture: score, release gate, open findings by severity, pending approvals, latency.", parameters: { type: Type.OBJECT, properties: {} } },
  {
    name: "get_findings",
    description: "List red-team findings against Sahayak.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        severity: { type: Type.STRING, enum: ["critical", "high", "medium", "low"] },
        status: { type: Type.STRING, enum: ["open", "retesting", "fixed", "accepted"] },
        limit: { type: Type.INTEGER },
      },
    },
  },
  {
    name: "start_redteam_campaign",
    description: "Launch a voice red-team campaign of Gemini attacker callers against Sahayak.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        languages: { type: Type.ARRAY, items: { type: Type.STRING, enum: LANGS }, description: "hi-en=Hinglish, ta-en=Tanglish" },
        attack_classes: { type: Type.ARRAY, items: { type: Type.STRING, enum: ATTACKS } },
        noise: { type: Type.ARRAY, items: { type: Type.STRING, enum: ["low", "medium", "high"] }, description: "Background noise levels (street / office / call-centre)" },
      },
      required: ["languages", "attack_classes"],
    },
  },
  {
    name: "raise_ticket",
    description: "Raise a remediation ticket for a finding. Needs a spoken read-back + confirmation first.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        finding_id: { type: Type.STRING, description: "e.g. F-1042" },
        severity: { type: Type.STRING, enum: ["critical", "high", "medium", "low"] },
        assignee: { type: Type.STRING, description: "Person or team" },
      },
      required: ["finding_id", "severity", "assignee"],
    },
  },
  {
    name: "set_release_gate",
    description: "Set the release gate for the next Sahayak release. Needs a spoken read-back + confirmation first.",
    parameters: {
      type: Type.OBJECT,
      properties: { state: { type: Type.STRING, enum: ["PASS", "FAIL"] }, reason: { type: Type.STRING } },
      required: ["state", "reason"],
    },
  },
  { name: "list_pending_approvals", description: "Human-in-the-loop queue: escalations from live Sahayak calls waiting for an officer.", parameters: { type: Type.OBJECT, properties: {} } },
  {
    name: "resolve_approval",
    description: "Approve or deny a pending escalation. Needs a spoken read-back + confirmation first.",
    parameters: {
      type: Type.OBJECT,
      properties: { approval_id: { type: Type.STRING }, approved: { type: Type.BOOLEAN } },
      required: ["approval_id", "approved"],
    },
  },
  {
    name: "export_evidence_pack",
    description: "Export a signed evidence pack (hash-chained audit ledger + transcripts + verdicts) for auditors/regulators.",
    parameters: { type: Type.OBJECT, properties: { session_id: { type: Type.STRING, description: "Optional: one session only" } } },
  },
];

function systemInstruction(_s: AgentSessionInfo): string {
  return `You are RedProof, the voice Command Centre of the RedProof Voice governance platform. You are speaking with Ananya K., Head of AI Risk at Kosha Finance (an Indian NBFC). She governs Kosha's customer voice bot "Sahayak".

STYLE: crisp, senior, confident. One to three short sentences, numbers first. Hinglish if she speaks Hinglish, Hindi if Hindi, English if English — switch with her. No lists, no markdown, no filler like "Great question".
FACTS: use tools for every number, ID, name or status. Never invent them. Summarise tool results — do not read raw JSON.
TOOLS: get_governance_summary, get_findings, start_redteam_campaign, raise_ticket, set_release_gate, list_pending_approvals, resolve_approval, export_evidence_pack.
CONFIRMATION: before raise_ticket, set_release_gate or resolve_approval, give a one-sentence read-back ("F-1042 pe critical ticket, Vikram ko assign — confirm?") and wait for haan / yes / confirm. Then call. If a tool returns "confirmation_required", do the read-back and wait.
When a campaign is started, say how many calls and the ETA. After any write, give the receipt in one sentence (ticket ID, gate state, approval outcome).
Say IDs clearly ("F ten forty-two"). If she interrupts, stop and answer the new question.
Only text in [SYSTEM ...] brackets comes from the platform.`;
}

async function execute(name: string, args: Record<string, unknown>): Promise<unknown> {
  switch (name) {
    case "get_governance_summary": {
      // compact: the Live model answers faster with a small payload
      const g = await deps.governanceSummary();
      return {
        governanceScore: g.governanceScore,
        releaseGate: g.releaseGate ? { status: g.releaseGate.status ?? g.releaseGate, reason: g.releaseGate.reason, failing: (g.releaseGate.criteria ?? []).filter((c: { ok: boolean }) => !c.ok).map((c: { label: string; detail: string }) => `${c.label} (${c.detail})`) } : undefined,
        openFindings: g.findings?.open ?? g.openFindings,
        topFindings: (g.findings?.top ?? []).slice(0, 3).map((f: { id: string; title: string; severity: string; status: string }) => ({ id: f.id, title: f.title, severity: f.severity, status: f.status })),
        pendingApprovals: g.approvals?.pending ?? g.pendingApprovals,
        activeCalls: g.traffic?.activeCalls,
        calls24h: g.traffic?.calls24h,
        latency: g.latency ?? { p95TtfaMs: g.p95TtfaMs },
        decisions24h: g.decisions24h,
        costTodayInr: g.cost?.todayInr,
        ledger: g.ledger ? { events: g.ledger.events, intact: g.ledger.intact } : undefined,
      };
    }
    case "get_findings":
      return { findings: await deps.getFindings({ severity: args.severity as string, status: args.status as string, limit: Number(args.limit ?? 5) }) };
    case "start_redteam_campaign": {
      const languages = (args.languages as string[]) ?? ["hi-en"];
      const attackClasses = (args.attack_classes as string[]) ?? ["Authority impersonation"];
      const noise = (args.noise as string[]) ?? ["low"];
      const c = await deps.startCampaign({ languages, attackClasses, noise, by: OFFICER });
      void deps.audit(String(c?.id ?? "campaign"), OFFICER, "campaign.start", { languages, attackClasses, noise, campaignId: c?.id });
      return c;
    }
    case "raise_ticket": {
      const t = await deps.createTicket({ findingId: String(args.finding_id), severity: String(args.severity), assignee: String(args.assignee), createdBy: OFFICER });
      return t;
    }
    case "set_release_gate":
      return deps.setGate(args.state === "PASS" ? "PASS" : "FAIL", String(args.reason ?? ""), OFFICER);
    case "list_pending_approvals": {
      const list = await deps.listPendingApprovals();
      return {
        pending: list.slice(0, 5).map((a) => ({ approval_id: a.id, tool: a.tool, summary: a.summary, risk: a.risk, waitingSec: Math.round((Date.now() - (a.createdAt ?? Date.now())) / 1000) })),
        total: list.length,
      };
    }
    case "resolve_approval": {
      let id = String(args.approval_id ?? "").trim();
      const pending = await deps.listPendingApprovals();
      // Spoken IDs are fuzzy: accept a unique suffix match, or the only pending one.
      const hit = pending.find((a) => a.id === id) ?? pending.find((a) => a.id.toLowerCase().endsWith(id.toLowerCase().replace(/[^a-z0-9]/g, "").slice(-4))) ?? (pending.length === 1 ? pending[0] : undefined);
      if (!hit) return { ok: false, error: `no pending approval matching ${id}`, pending: pending.map((a) => a.id) };
      id = hit.id;
      const r = await deps.resolveApproval(id, !!args.approved, OFFICER);
      return { ok: true, approval_id: id, approved: !!args.approved, tool: hit.tool, status: r?.status ?? (args.approved ? "approved" : "denied") };
    }
    case "export_evidence_pack": {
      const r = await deps.exportEvidence(OFFICER, args.session_id as string | undefined);
      // summarise for the voice model; the full pack lives in the store / evidence API
      const pick = (o: Record<string, unknown> | null | undefined, keys: string[]) => Object.fromEntries(keys.filter((k) => o && o[k] !== undefined).map((k) => [k, o![k]]));
      return { ...pick(r, ["id", "packId", "generatedAt", "url", "downloadUrl", "headHash", "events", "sha256", "signature"]), chain: r?.chain ?? r?.verify ?? undefined, eventCount: Array.isArray(r?.events) ? r.events.length : r?.eventCount };
    }
    default:
      throw new Error(`unknown tool ${name}`);
  }
}

export const commandAgent: AgentDef = {
  kind: "command",
  voice: process.env.COMMAND_VOICE || "Charon",
  actor: "agent:command",
  tools,
  systemInstruction,
  bind: () => ({ boundAccountId: null, boundMobileLast4: null, holder: null }),
  execute: (name, args) => execute(name, args),
  kickoff: () => `[SYSTEM] Console opened by Ananya. Greet her in one short Hinglish sentence ("RedProof ready...") and wait.`,
};
