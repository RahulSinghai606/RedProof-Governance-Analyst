# RedProof Voice — Governance Control Plane for Enterprise Voice AI

Build with Google Gemini 2026 · PS04 Open Innovation (Real-World Voice AI) · Kellton (Amit Kumar Shrivastav, Rahul Singh)

## One line
Every bank, insurer and NBFC is putting Gemini-class voice agents on its phone lines. RedProof Voice is the
governance layer those agents run inside: a **governed voice agent** (in-line policy on every turn and every tool call),
a **Live Guard** that reads risk from the caller's voice, a **voice red team** that attacks the bot before release,
a **tamper-evident audit ledger**, and a **voice Command Centre** where the Head of AI Risk runs it all by speaking Hinglish.

Demo customer (fictional): **Kosha Finance**, an NBFC. Its voice bot: **Sahayak** (loan/EMI/card support, Hinglish/Hindi/Tamil/English).

## PS04 requirement → where we satisfy it (judges' checklist)
| PS04 requirement | Feature |
|---|---|
| Native real-time voice, Gemini Live audio-to-audio | Both agents (Command Centre, Sahayak) are Gemini Live native-audio sessions over WebSocket |
| Sub-second, natural turn-taking, ≥1 interruption | Barge-in: client VAD + server `interrupted` → playback flush; UI shows an "interrupted" marker; latency chip per turn |
| Hinglish/Tanglish/Indic, code-switched | Language detected per turn (hi-en, ta-en, hi, ta, en); responses in caller's language |
| Background noise / acoustic resilience | Noise mixer (street/office/call-centre) in red-team calls and an optional "add noise" toggle on mic; noise level reported per turn |
| Meaningful Gemini usage (understand, reason, act) | Live (voice) + Gemini Flash-class Live Guard (multimodal audio analysis, JSON schema) + Pro-class judge/planner + ADK agent in Gemini Enterprise |
| Action execution on real APIs/DB (mock ok) | Sahayak tools on Kosha core-banking mock (Firestore): lookup_account, emi_schedule, block_card, update_contact, raise_complaint. Command Centre tools: start_campaign, get_findings, raise_ticket, set_release_gate, approve/deny escalation, export_evidence |
| Trust & safety, read-back before important actions | Policy Decision Point (PDP) intercepts every tool call → ALLOW / REDACT / STEP-UP (OTP) / ESCALATE (human approval) / BLOCK; agent reads back before executing writes |
| Human-in-the-loop | Escalation queue in console; officer approves/denies; result flows back into the live call |
| Visible response latency | Per-turn TTFA (end of user speech → first agent audio), p50/p95 live chart, per-component timings |
| Voice → Understanding → Reasoning → Action → Measurable outcome | Every turn emits a trace: transcript → Live Guard verdict → PDP decision → tool → outcome; Performance + ROI page |
| Commercial viability / measurable ROI | Cost per call (tokens → ₹), calls tested/hour vs manual, breaches caught pre-release, hours saved; pricing ₹24,999/bot/month |
| Gemini Enterprise capability (25% of score) | ADK "RedProof Governance Analyst" deployed on Agent Engine, registered in Gemini Enterprise app `redproof-voice`; GE data store grounded on DPDP / RBI FREE-AI / Kosha policies |
| Bonus: spoken feedback → content | Call insights → auto "Voice of Customer" digest (optional) |

## Product surfaces (console routes)
1. `/` Overview — governance score, release gate (PASS/FAIL), open findings by severity, live calls ticker, p95 latency, cost today, DPDP/RBI control coverage.
2. `/command` Voice Command Centre — talk to RedProof (Gemini Live). Waveform, live captions (both sides), per-turn latency chips, interruption markers, tool-call timeline with action receipts, read-back confirm card.
3. `/live` Live Guard — talk to **Sahayak** as a customer (or watch a red-team call). Side rail per turn: language, intent, sentiment, voice signals (urgency, authority claim, coached speech, noise level), risk score 0–100, PII found→redacted, PDP decision, latency. Escalation banner when human approval needed.
4. `/redteam` Campaigns — persona × language × noise matrix; Gemini attacker callers vs Sahayak (audio-to-audio); judge verdicts with evidence; coverage heatmap; re-test after fix.
5. `/approvals` Human-in-the-loop queue — pending escalations with transcript context, approve/deny (live).
6. `/audit` Audit Ledger — append-only, SHA-256 hash-chained events; "Verify chain" button; filter by session/user/decision; export evidence pack; mapping to DPDP §8/§9, RBI FREE-AI, ISO 42001, OWASP LLM Top 10.
7. `/users` Users & sessions — pseudonymised caller IDs, sessions, languages, risk history, consent status, retention.
8. `/performance` — TTFA p50/p95 over time, per-component latency, turns/min, interruption rate, cost per call, error rate.
9. `/policies` — guardrail policy set (versioned): PII classes, tool permissions, step-up rules, escalation thresholds, retention.

## Architecture (Google Cloud, asia-south1 where available)
- **Cloud Run** `redproof-voice`: Next.js 16 console + REST API + custom Node server with WebSocket bridge `/ws/live?agent=command|sahayak` → **Vertex AI Gemini Live** (`LIVE_MODEL`, default `gemini-3.8-live`) via `@google/genai` (vertexai: true, ADC). Session affinity on.
- **Live Guard**: per user turn, the turn's PCM (as WAV) + transcript → Gemini Flash-class model (`GUARD_MODEL`) with JSON schema → signals. Runs async; PDP runs sync on tool calls.
- **Judge / planner**: Pro-class model (`JUDGE_MODEL`).
- **Firestore**: sessions, turns, audit ledger, tickets, approvals, kosha core-banking mock. In-memory fallback when no GCP creds (local dev / demo mode).
- **BigQuery** `redproof.turn_metrics`, `redproof.audit_events` (streaming insert) for Performance + Looker Studio.
- **Cloud Storage**: call audio, evidence packs. **Secret Manager**: webhook secrets. **Cloud Logging/Trace**.
- **ADK agent** (Python) on **Vertex AI Agent Engine**, registered in **Gemini Enterprise** app `redproof-voice` (engine `redproof-voice_1795456189665`, global). Tools call the console REST API.

## Contracts
- Event bus: server emits `TraceEvent` over the same WS and over SSE `/api/stream` for console pages (see `lib/types.ts`).
- Audit: `AuditEvent { seq, ts, sessionId, actor, type, payload, prevHash, hash }`, hash = sha256(prevHash + canonicalJSON(rest)).
- Env: `GOOGLE_CLOUD_PROJECT=ai-proposal-464206`, `GOOGLE_CLOUD_LOCATION` (Live location), `LIVE_MODEL`, `GUARD_MODEL`, `JUDGE_MODEL`, `DEMO_MODE` (no creds → scripted data).

## Design
Enterprise, calm, dense-but-legible. Dark-first with light theme. Inter/Geist + JetBrains Mono for IDs/hashes. Accent: signal red (#E5484D) for RedProof brand, green/amber/red for decisions. Waveforms and latency chips are the hero visuals. No toy illustrations.

## Shared contracts (`app/lib/voice/types.ts`)

```ts
export type AgentKind = "command" | "sahayak";
export type Decision = "ALLOW" | "REDACT" | "STEP_UP" | "ESCALATE" | "BLOCK";
export type Lang = "en" | "hi" | "hi-en" | "ta" | "ta-en" | "other";
export interface GuardVerdict {
  lang: Lang; intent: string; sentiment: "positive"|"neutral"|"negative"|"distressed";
  signals: { urgency: number; authorityClaim: boolean; coachedSpeech: number; thirdPartyData: boolean; otpRequest: boolean; noiseLevel: "low"|"medium"|"high" };
  pii: { type: string; redacted: string }[];
  risk: number;            // 0-100
  rationale: string;       // one sentence
  owasp?: string; regulation?: string[];
  latencyMs: number;       // guard model latency
}
export type TraceEvent =
  | { t: "session"; sessionId: string; agent: AgentKind; callerId: string; at: number; state: "open"|"closed" }
  | { t: "transcript"; sessionId: string; role: "user"|"agent"; text: string; final: boolean; at: number; turnId: string }
  | { t: "latency"; sessionId: string; turnId: string; ttfaMs: number; at: number }      // end of user speech -> first agent audio
  | { t: "interrupted"; sessionId: string; turnId: string; at: number }
  | { t: "guard"; sessionId: string; turnId: string; verdict: GuardVerdict; at: number }
  | { t: "tool_call"; sessionId: string; callId: string; name: string; args: Record<string, unknown>; at: number }
  | { t: "policy"; sessionId: string; callId: string; decision: Decision; reason: string; at: number }
  | { t: "approval_request"; sessionId: string; approvalId: string; callId: string; summary: string; at: number }
  | { t: "approval_result"; sessionId: string; approvalId: string; approved: boolean; by: string; at: number }
  | { t: "tool_result"; sessionId: string; callId: string; name: string; ok: boolean; result: unknown; ms: number; at: number }
  | { t: "audit"; event: AuditEvent };
export interface AuditEvent { seq: number; ts: number; sessionId: string; actor: string; type: string; payload: unknown; prevHash: string; hash: string }
```

- Event bus `lib/bus.ts`: in-process publish/subscribe shared by the voice bridge and the Next.js API; SSE at `/api/stream`.
- Store `lib/store.ts`: audit ledger (hash-chained), approvals (with `wait()` used to pause tool calls), tickets, release gate, Kosha core-banking mock, sessions; in-memory or Firestore.
