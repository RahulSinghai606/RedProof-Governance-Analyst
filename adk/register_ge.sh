#!/usr/bin/env bash
# Register the Agent Engine-hosted ADK agent in the Gemini Enterprise app.
# Usage: ./register_ge.sh projects/<num>/locations/<loc>/reasoningEngines/<id>
set -euo pipefail
RE="$1"
PROJECT=ai-proposal-464206
ENGINE=redproof-voice_1795456189665
TOKEN=$(gcloud auth print-access-token)
curl -sS -X POST \
  "https://discoveryengine.googleapis.com/v1alpha/projects/${PROJECT}/locations/global/collections/default_collection/engines/${ENGINE}/assistants/default_assistant/agents" \
  -H "Authorization: Bearer ${TOKEN}" -H "Content-Type: application/json" -H "X-Goog-User-Project: ${PROJECT}" \
  -d @- <<JSON
{
  "displayName": "RedProof Governance Analyst",
  "description": "Ask about and act on the governance posture of Kosha Finance's voice AI: risk, findings, audit ledger, approvals, release gate.",
  "icon": {"uri": "https://fonts.gstatic.com/s/i/short-term/release/googlesymbols/shield/default/24px.svg"},
  "adk_agent_definition": {
    "tool_settings": {"tool_description": "Governance analyst for the Sahayak voice AI: posture summary, findings, hash-chained audit ledger, approvals, tickets, release gate."},
    "provisioned_reasoning_engine": {"reasoning_engine": "${RE}"}
  }
}
JSON
