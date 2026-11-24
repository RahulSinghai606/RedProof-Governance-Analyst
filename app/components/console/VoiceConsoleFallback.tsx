"use client";
// Build-time stand-in for `@/components/voice/VoiceConsole`. next.config.ts
// aliases to this file ONLY when components/voice/VoiceConsole.tsx does not exist.
import type { AgentKind } from "@/lib/trace-types";
import { VoicePanel } from "./VoicePanel";

export function VoiceConsole({ agent }: { agent: AgentKind }) {
  return <VoicePanel agent={agent} state="unavailable" detail="The voice component (components/voice/VoiceConsole.tsx) is not in this build. Traces from other calls still stream on the right." />;
}
export default VoiceConsole;
