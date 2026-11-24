"use client";
// Visual shell shown while the voice engine loads, or if it is unavailable.
import { IconMic } from "@/components/ui/icons";
import type { AgentKind } from "@/lib/trace-types";

export function VoicePanel({ agent, state, detail }: { agent: AgentKind; state: "loading" | "unavailable"; detail?: string }) {
  const bars = Array.from({ length: 48 });
  return (
    <div className="card relative flex min-h-[440px] flex-col overflow-hidden">
      <div className="card-h">
        <span className="card-t">{agent === "command" ? "RedProof Command Centre" : "Sahayak · Kosha customer line"}</span>
        <span className="card-sub">Gemini Live · native audio</span>
        <span className="ml-auto flex items-center gap-1.5 text-[11.5px] text-fg-3">
          <span className="live-dot" data-tone={state === "loading" ? "amber" : "off"} />
          {state === "loading" ? "Connecting" : "Offline"}
        </span>
      </div>
      <div className="dotgrid flex flex-1 flex-col items-center justify-center gap-6 px-6 py-10">
        <div className="relative grid place-items-center">
          <span className="absolute h-[148px] w-[148px] rounded-full border border-border" />
          <span className="absolute h-[112px] w-[112px] rounded-full border border-border-strong" />
          <button disabled className="relative grid h-[76px] w-[76px] place-items-center rounded-full border border-border-strong bg-surface-2 text-fg-3" aria-label="Microphone (unavailable)">
            <IconMic size={28} />
          </button>
        </div>
        <div className="flex h-10 items-center gap-[3px]" aria-hidden>
          {bars.map((_, i) => (
            <span key={i} className="w-[3px] rounded-full bg-[var(--border-strong)]" style={{ height: `${6 + Math.abs(Math.sin(i * 0.55)) * 18}px`, opacity: state === "loading" ? 0.9 : 0.5 }} />
          ))}
        </div>
        <div className="max-w-[420px] text-center">
          <div className="text-[13px] font-semibold text-fg-2">{state === "loading" ? "Starting voice session…" : "Voice engine not connected"}</div>
          <div className="mt-1 text-[12px] text-fg-3">
            {detail ?? (state === "loading" ? "Loading microphone, audio worklets and the Gemini Live bridge." : "Run the console through server.mjs so the /ws/live WebSocket bridge is available. Traces from other calls still stream on the right.")}
          </div>
        </div>
      </div>
    </div>
  );
}
