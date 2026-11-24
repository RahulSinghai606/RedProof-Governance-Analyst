"""Deploy the RedProof Governance Analyst to Vertex AI Agent Engine.

Usage: .venv/bin/python deploy.py <console_url> <api_key> [location]
Prints the reasoning engine resource name (needed by register_ge.sh).
"""
import sys

import vertexai
from vertexai.agent_engines import AdkApp

PROJECT = "ai-proposal-464206"
console_url, api_key = sys.argv[1], sys.argv[2]
location = sys.argv[3] if len(sys.argv) > 3 else "asia-south1"

import os
os.environ["REDPROOF_CONSOLE_URL"] = console_url
from redproof_analyst.agent import root_agent  # noqa: E402

client = vertexai.Client(project=PROJECT, location=location)
remote = client.agent_engines.create(
    agent=AdkApp(agent=root_agent),
    config={
        "display_name": "RedProof Governance Analyst",
        "description": "Governance analyst for Kosha Finance's voice AI, grounded in RedProof Voice's audit ledger.",
        "requirements": ["google-adk", "google-cloud-aiplatform[agent_engines,adk]", "requests"],
        "extra_packages": ["redproof_analyst"],
        "staging_bucket": f"gs://{PROJECT}-redproof-voice",
        "env_vars": {
            "REDPROOF_CONSOLE_URL": console_url,
            "REDPROOF_API_KEY": api_key,
            "ANALYST_MODEL": os.environ.get("ANALYST_MODEL", "gemini-3.8-flash"),
            "GOOGLE_CLOUD_LOCATION": "global",
            "GOOGLE_GENAI_USE_VERTEXAI": "true",
        },
    },
)
print(remote.api_resource.name)
