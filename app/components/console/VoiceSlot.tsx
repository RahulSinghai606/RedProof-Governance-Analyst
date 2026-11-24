"use client";
// Hosts <VoiceConsole agent=… /> from the voice agent: client-only (mic/AudioWorklet), with a
// loading shell and an error boundary so a voice failure never takes the console down.
import dynamic from "next/dynamic";
import { Component, type ReactNode } from "react";
import type { AgentKind } from "@/lib/trace-types";
import { VoicePanel } from "./VoicePanel";

const LoadingCommand = () => <VoicePanel agent="command" state="loading" />;
const LoadingSahayak = () => <VoicePanel agent="sahayak" state="loading" />;

const CommandConsole = dynamic(() => import("@/components/voice/VoiceConsole").then((m) => (props: { agent: AgentKind }) => <m.VoiceConsole agent={props.agent} />), { ssr: false, loading: LoadingCommand });
const SahayakConsole = dynamic(() => import("@/components/voice/VoiceConsole").then((m) => (props: { agent: AgentKind }) => <m.VoiceConsole agent={props.agent} />), { ssr: false, loading: LoadingSahayak });

class Boundary extends Component<{ agent: AgentKind; children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(e: Error) {
    return { error: e.message };
  }
  render() {
    if (this.state.error) return <VoicePanel agent={this.props.agent} state="unavailable" detail={`Voice console failed to load: ${this.state.error}`} />;
    return this.props.children;
  }
}

export function VoiceSlot({ agent }: { agent: AgentKind }) {
  return <Boundary agent={agent}>{agent === "command" ? <CommandConsole agent="command" /> : <SahayakConsole agent="sahayak" />}</Boundary>;
}
