import type { FunctionDeclaration } from "@google/genai";
import type { AgentKind } from "../types";
import { commandAgent } from "./command";
import { sahayakAgent } from "./sahayak";

export interface AgentSessionInfo {
  sessionId: string;
  callerId: string;
  scenario?: string;
  boundAccountId: string | null;
  boundMobileLast4: string | null;
  holder: string | null;
}

export interface AgentDef {
  kind: AgentKind;
  voice: string;                        // Gemini prebuilt voice
  actor: string;                        // audit actor
  systemInstruction(s: AgentSessionInfo): string;
  tools: FunctionDeclaration[];
  /** Text nudge sent once the session is up so the agent speaks first. */
  kickoff(s: AgentSessionInfo): string | null;
  /** Bind the caller line to an account for a scenario. */
  bind(scenario: string | undefined): Pick<AgentSessionInfo, "boundAccountId" | "boundMobileLast4" | "holder">;
  /** Raw tool implementation (PDP calls this only after a positive decision). */
  execute(name: string, args: Record<string, unknown>, s: AgentSessionInfo): Promise<unknown>;
}

export function getAgent(kind: AgentKind): AgentDef {
  return kind === "command" ? commandAgent : sahayakAgent;
}

export { SCENARIOS } from "./scenarios";
