"use client";
// Visual shell shown while the voice engine loads, or if it is unavailable. Mirrors the
// VoiceConsole layout so the page does not jump when the real console mounts.
import type { AgentKind } from "@/lib/trace-types";
import { MIcon } from "@/components/ui/MIcon";
import { Speeder, SpeedLines } from "@/components/brand/Loader";

export function VoicePanel({ agent, state, detail }: { agent: AgentKind; state: "loading" | "unavailable"; detail?: string }) {
  const loading = state === "loading";
  return (
    <section className="card relative flex min-h-[640px] flex-col overflow-hidden !rounded-[32px]">
      <header className="flex items-center gap-4 px-6 pt-5">
        <span className="grid h-10 w-10 flex-none place-items-center rounded-full text-white" style={{ background: "var(--gemini)" }}>
          <MIcon name={agent === "command" ? "graphic_eq" : "support_agent"} size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[16px] font-medium leading-6 text-[var(--on-surface)]">{agent === "command" ? "RedProof Command Centre" : "Sahayak · Kosha customer line"}</div>
          <div className="mono text-[12px] leading-4 text-[var(--muted)]">Gemini Live · native audio</div>
        </div>
        <span className="inline-flex h-8 items-center gap-2 rounded-full px-3 text-[13px] font-medium text-[var(--on-surface-var)]" style={{ boxShadow: "inset 0 0 0 1px var(--outline-var)" }}>
          <span className="live-dot" data-tone={loading ? "amber" : "off"} />
          {loading ? "Loading" : "Offline"}
        </span>
      </header>
      <div className="flex flex-1 flex-col items-center justify-center gap-6 px-6 py-10">
        <div className="relative grid h-[208px] w-[208px] place-items-center">
          <span className="absolute inset-[24px] rounded-full" style={{ boxShadow: "0 0 0 1px var(--outline-var)" }} />
          <button disabled className="relative grid h-[120px] w-[120px] place-items-center rounded-full bg-[var(--rp-nest,var(--surface-1))] text-[var(--muted)]" aria-label="Microphone (unavailable)">
            <MIcon name={loading ? "mic" : "mic_off"} size={44} />
          </button>
        </div>
        {loading && (
          <div className="relative h-[60px] w-full max-w-[420px] overflow-hidden">
            <SpeedLines />
            <div className="grid h-full place-items-center">
              <Speeder style={{ transform: "scale(.6)" }} />
            </div>
          </div>
        )}
        <div className="max-w-[440px] text-center">
          <div className="text-[22px] leading-7 text-[var(--on-surface)]">{loading ? "Starting voice session…" : "Voice engine not connected"}</div>
          <div className="mt-1 text-[14px] leading-5 text-[var(--muted)]">
            {detail ?? (loading ? "Loading microphone, audio worklets and the Gemini Live bridge." : "Run the console through server.mjs so the /ws/live WebSocket bridge is available. Traces from other calls still stream on the right.")}
          </div>
        </div>
      </div>
    </section>
  );
}
