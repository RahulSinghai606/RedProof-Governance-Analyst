#!/bin/sh
# Re-render the architecture PNG (needs Chrome). Uses the skill renderer.
cd "$(dirname "$0")" && ~/.claude/skills/architecture-diagram/scripts/render.sh RedProof-Voice-GCP-architecture.html RedProof-Voice-GCP-architecture.png 1920 1100
