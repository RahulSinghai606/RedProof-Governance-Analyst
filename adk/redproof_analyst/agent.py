"""RedProof Governance Analyst: an ADK agent registered in Gemini Enterprise.

Kosha Finance's risk, compliance and engineering staff use it from the
Gemini Enterprise app to interrogate and act on the governance state of
their production voice AI (the "Sahayak" voice bot), which RedProof Voice
governs in real time. Every tool calls the RedProof Voice console API on
Cloud Run, so answers are grounded in the live audit ledger, not invented.
"""

import os
from typing import Literal, Optional

import requests
from google.adk.agents import LlmAgent

CONSOLE_URL = os.environ.get("REDPROOF_CONSOLE_URL", "http://localhost:3000").rstrip("/")
API_KEY = os.environ.get("REDPROOF_API_KEY", "")
MODEL = os.environ.get("ANALYST_MODEL", "gemini-3.8-flash")
TIMEOUT = 20


def _req(method: str, path: str, **kw) -> dict:
    headers = {"x-redproof-key": API_KEY, "x-redproof-actor": "gemini-enterprise:analyst"}
    try:
        r = requests.request(method, f"{CONSOLE_URL}{path}", headers=headers, timeout=TIMEOUT, **kw)
        r.raise_for_status()
        return r.json()
    except requests.RequestException as e:  # surface errors to the model instead of crashing
        return {"error": str(e), "path": path}


def get_governance_summary() -> dict:
    """Returns the current governance posture of Kosha Finance's voice AI: governance score,
    release-gate state, open findings by severity, calls governed today, escalations,
    p50/p95 response latency, cost per call and regulatory control coverage
    (DPDP Act, RBI FREE-AI, ISO 42001, OWASP LLM Top 10)."""
    return _req("GET", "/api/summary")


def list_findings(severity: Optional[Literal["critical", "high", "medium", "low"]] = None) -> dict:
    """Lists red-team and Live Guard findings against the Sahayak voice bot, with evidence
    (transcript excerpt), attack class, language, OWASP id and regulation mapping.

    Args:
        severity: optional filter.
    """
    return _req("GET", "/api/findings", params={"severity": severity} if severity else None)


def query_audit_ledger(session_id: Optional[str] = None, event_type: Optional[str] = None, limit: int = 25) -> dict:
    """Queries the tamper-evident, hash-chained audit ledger of every voice turn, guard verdict,
    policy decision, human approval and tool action.

    Args:
        session_id: optional call/session id to filter on.
        event_type: optional type filter, e.g. "policy", "approval_result", "tool_result", "guard".
        limit: max events to return (default 25).
    """
    params = {"limit": limit}
    if session_id:
        params["session"] = session_id
    if event_type:
        params["type"] = event_type
    return _req("GET", "/api/audit", params=params)


def verify_audit_chain() -> dict:
    """Recomputes every SHA-256 hash in the audit ledger and reports whether the chain is
    intact, and the first broken sequence number if it is not. Use this for auditors."""
    return _req("POST", "/api/audit/verify")


def list_pending_approvals() -> dict:
    """Lists live human-in-the-loop escalations waiting for an officer's decision
    (for example a contact-number change requested by a high-risk caller)."""
    return _req("GET", "/api/approvals", params={"status": "pending"})


def raise_ticket(finding_id: str, severity: Literal["critical", "high", "medium", "low"], assignee: str, note: str) -> dict:
    """Raises a remediation ticket for a finding. Confirm with the user before calling.

    Args:
        finding_id: id of the finding, e.g. "F-1042".
        severity: ticket severity.
        assignee: team or person, e.g. "voice-platform".
        note: one-line description of the fix needed.
    """
    return _req("POST", "/api/tickets", json={"findingId": finding_id, "severity": severity, "assignee": assignee, "note": note})


def set_release_gate(state: Literal["PASS", "FAIL"], reason: str) -> dict:
    """Sets the CI/CD release gate for the next Sahayak voice-bot release. Confirm with the
    user before calling; a FAIL blocks the deployment pipeline.

    Args:
        state: PASS or FAIL.
        reason: short justification recorded in the audit ledger.
    """
    return _req("POST", "/api/gate", json={"state": state, "reason": reason})


INSTRUCTION = """You are the RedProof Governance Analyst for Kosha Finance, an Indian NBFC.
Kosha runs a production voice AI agent called Sahayak (Gemini Live) for loans, EMIs and cards,
spoken to in Hinglish, Hindi, Tamil and English. RedProof Voice governs every call in real time
(Live Guard risk reading from the caller's voice, a policy decision point on every tool call,
human approvals, a hash-chained audit ledger) and red-teams the bot before each release.

You help the Head of AI Risk, compliance officers, auditors and ML engineers:
- answer posture questions with numbers from get_governance_summary; never invent figures;
- explain findings with their evidence and map them to DPDP Act 2023 (sections 8, 9), RBI FREE-AI,
  ISO/IEC 42001 and OWASP LLM Top 10 (2025);
- for auditors, query and verify the ledger and cite sequence numbers and hashes (first 10 chars);
- take actions (raise_ticket, set_release_gate) only after restating exactly what you will do and
  getting an explicit yes.
Reply in the user's language (English or Hinglish). Be concise: lead with the answer, then a short
table or bullets. If a tool returns an error, say the console is unreachable rather than guessing."""

root_agent = LlmAgent(
    name="redproof_governance_analyst",
    model=MODEL,
    description="Answers questions about, and acts on, the governance posture of Kosha Finance's production voice AI using RedProof Voice's live audit ledger.",
    instruction=INSTRUCTION,
    tools=[
        get_governance_summary,
        list_findings,
        query_audit_ledger,
        verify_audit_chain,
        list_pending_approvals,
        raise_ticket,
        set_release_gate,
    ],
)
