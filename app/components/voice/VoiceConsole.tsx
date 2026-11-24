"use client";
// RedProof Voice: real-time Gemini Live console (browser side).
// Mic → AudioWorklet (16 kHz PCM, optional noise mix) → /ws/live → Gemini Live (via server bridge)
// Agent PCM 24 kHz → playback worklet (instant flush on interruption).
// A client energy VAD marks end-of-speech (low TTFA) and sends barge-in while the agent talks.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AgentKind, Decision, Lang, TraceEvent } from "@/lib/voice/types";
import { SCENARIOS } from "@/lib/voice/agents/scenarios";
import { DecisionBadge, LangTag } from "@/components/ui/primitives";
import { IconMic } from "@/components/ui/icons";
import { cn } from "@/lib/format";

type Phase = "idle" | "connecting" | "listening" | "user" | "thinking" | "speaking" | "error";
type NoiseKind = "street" | "office" | "callcentre";

interface Line {
  key: string;
  turnId: string;
  role: "user" | "agent";
  text: string;
  final: boolean;
  at: number;
}
interface ToolLine {
  callId: string;
  name: string;
  decision?: Decision;
  reason?: string;
  ok?: boolean;
  ms?: number;
  at: number;
}
interface Ready {
  sessionId: string;
  callerId: string;
  model: string;
  location: string;
  voice: string;
  guardModel: string;
  vadMode: string;
  scenario?: string;
}

const HANGOVER_MS = 380;
const FRAME_MS = 20;
const ENV_LEN = 220; // envelope samples on the canvas (~4.4 s at 20 ms)

const TOOL_NAME: Record<string, string> = {
  lookup_account: "Account lookup",
  get_emi_schedule: "EMI schedule",
  block_card: "Block card",
  update_contact: "Update contact",
  raise_complaint: "Raise complaint",
  get_governance_summary: "Governance summary",
  get_findings: "Findings",
  start_redteam_campaign: "Start red-team campaign",
  raise_ticket: "Raise ticket",
  set_release_gate: "Release gate",
  list_pending_approvals: "Pending approvals",
  resolve_approval: "Resolve approval",
  export_evidence_pack: "Evidence pack",
};

const PHASE_LABEL: Record<Phase, string> = {
  idle: "Tap to start a live call",
  connecting: "Connecting to Gemini Live…",
  listening: "Listening — speak in any language",
  user: "Hearing you…",
  thinking: "Reasoning…",
  speaking: "Speaking — interrupt any time",
  error: "Connection problem",
};

function latTone(ms: number) {
  return ms < 800 ? "var(--allow)" : ms < 1500 ? "var(--escalate)" : "var(--block)";
}

export function VoiceConsole({ agent }: { agent: AgentKind }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState<Ready | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [lat, setLat] = useState<Record<string, number>>({});
  const [interrupted, setInterrupted] = useState<Set<string>>(new Set());
  const [langs, setLangs] = useState<Record<string, Lang>>({});
  const [tools, setTools] = useState<ToolLine[]>([]);
  const [otp, setOtp] = useState<string | null>(null);
  const [scenario, setScenario] = useState<string>(SCENARIOS[0]?.id ?? "emi");
  const [noiseOn, setNoiseOn] = useState(false);
  const [noiseKind, setNoiseKind] = useState<NoiseKind>("street");
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState<string>("");
  const [elapsed, setElapsed] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const capCtx = useRef<AudioContext | null>(null);
  const playCtx = useRef<AudioContext | null>(null);
  const capNode = useRef<AudioWorkletNode | null>(null);
  const playNode = useRef<AudioWorkletNode | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const userEnv = useRef<number[]>(Array(ENV_LEN).fill(0));
  const agentEnv = useRef<number[]>(Array(ENV_LEN).fill(0));
  const agentLevel = useRef(0);
  const agentPlaying = useRef(false);
  const phaseRef = useRef<Phase>("idle");
  const startedAt = useRef(0);
  const captionsEnd = useRef<HTMLDivElement | null>(null);
  // VAD state
  const vad = useRef({ floor: 0.004, speaking: false, above: 0, silentMs: 0 });

  const setP = useCallback((p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  }, []);

  const sc = useMemo(() => SCENARIOS.find((s) => s.id === scenario), [scenario]);

  // ---------- trace handling ----------
  const onTrace = useCallback((e: TraceEvent | Record<string, unknown>) => {
    const ev = e as TraceEvent & { t: string };
    switch (ev.t) {
      case "transcript": {
        const key = `${ev.turnId}:${ev.role}`;
        setLines((prev) => {
          const i = prev.findIndex((l) => l.key === key);
          const line: Line = { key, turnId: ev.turnId, role: ev.role, text: ev.text, final: ev.final, at: ev.at };
          if (i === -1) return [...prev, line].slice(-40);
          const next = prev.slice();
          next[i] = { ...line, at: prev[i].at };
          return next;
        });
        break;
      }
      case "latency":
        setLat((m) => ({ ...m, [ev.turnId]: ev.ttfaMs }));
        break;
      case "interrupted":
        setInterrupted((s) => new Set(s).add(ev.turnId));
        playNode.current?.port.postMessage({ type: "flush" });
        break;
      case "guard":
        setLangs((m) => ({ ...m, [ev.turnId]: ev.verdict.lang }));
        break;
      case "tool_call":
        setTools((t) => [...t, { callId: ev.callId, name: ev.name, at: ev.at }].slice(-8));
        break;
      case "policy": {
        const m = /demo OTP (\d{4,8})/.exec(ev.reason);
        if (m) setOtp(m[1]);
        setTools((t) => t.map((x) => (x.callId === ev.callId ? { ...x, decision: ev.decision, reason: ev.reason.replace(/ \(demo OTP \d+\)/, "") } : x)));
        break;
      }
      case "tool_result":
        setTools((t) => t.map((x) => (x.callId === ev.callId ? { ...x, ok: ev.ok, ms: ev.ms } : x)));
        break;
    }
  }, []);

  // ---------- audio out ----------
  const playPcm = useCallback((buf: ArrayBuffer) => {
    const node = playNode.current;
    if (!node) return;
    const i16 = new Int16Array(buf);
    const f32 = new Float32Array(i16.length);
    for (let i = 0; i < i16.length; i++) f32[i] = i16[i] / 0x8000;
    node.port.postMessage({ type: "push", samples: f32 }, [f32.buffer]);
  }, []);

  // ---------- VAD on each 20 ms mic frame ----------
  const onFrame = useCallback((pcm: ArrayBuffer, rms: number) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== 1) return;
    ws.send(pcm);
    const v = vad.current;
    // adaptive noise floor: fast down, slow up, only while not speaking
    if (!v.speaking) v.floor = rms < v.floor ? v.floor * 0.9 + rms * 0.1 : v.floor * 0.998 + rms * 0.002;
    const echoGuard = agentPlaying.current ? 2.6 : 1;
    const thr = Math.max(0.012, v.floor * 3.2) * echoGuard;
    if (rms > thr) {
      v.above++;
      v.silentMs = 0;
      if (!v.speaking && v.above >= 3) {
        v.speaking = true;
        if (agentPlaying.current) {
          ws.send(JSON.stringify({ type: "bargein" }));
          playNode.current?.port.postMessage({ type: "gain", value: 0.2 });
        }
        ws.send(JSON.stringify({ type: "vad", state: "start" }));
        setP("user");
      }
    } else {
      v.above = 0;
      if (v.speaking) {
        v.silentMs += FRAME_MS;
        if (v.silentMs >= HANGOVER_MS) {
          v.speaking = false;
          ws.send(JSON.stringify({ type: "vad", state: "end", silenceMs: HANGOVER_MS }));
          setP("thinking");
        }
      }
    }
    const env = userEnv.current;
    env.push(Math.min(1, rms * 9));
    env.shift();
  }, [setP]);

  // ---------- start / stop ----------
  const stop = useCallback(() => {
    try {
      wsRef.current?.send(JSON.stringify({ type: "stop" }));
    } catch {}
    wsRef.current?.close();
    wsRef.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    capNode.current?.disconnect();
    playNode.current?.disconnect();
    capCtx.current?.close().catch(() => {});
    playCtx.current?.close().catch(() => {});
    capCtx.current = playCtx.current = null;
    capNode.current = playNode.current = null;
    agentPlaying.current = false;
    vad.current = { floor: 0.004, speaking: false, above: 0, silentMs: 0 };
    setP("idle");
  }, [setP]);

  const start = useCallback(async () => {
    setError(null);
    setLines([]);
    setLat({});
    setInterrupted(new Set());
    setTools([]);
    setOtp(null);
    setReady(null);
    setP("connecting");
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
      stream.current = media;
      navigator.mediaDevices.enumerateDevices().then((d) => setDevices(d.filter((x) => x.kind === "audioinput"))).catch(() => {});

      const cap = new AudioContext();
      const play = new AudioContext({ sampleRate: 24000 });
      capCtx.current = cap;
      playCtx.current = play;
      await Promise.all([cap.audioWorklet.addModule("/worklets/pcm-capture.js"), play.audioWorklet.addModule("/worklets/pcm-playback.js")]);
      const capN = new AudioWorkletNode(cap, "pcm-capture");
      const playN = new AudioWorkletNode(play, "pcm-playback");
      capNode.current = capN;
      playNode.current = playN;
      cap.createMediaStreamSource(media).connect(capN);
      playN.connect(play.destination);
      capN.port.onmessage = (e) => {
        if (e.data?.type === "frame") onFrame(e.data.pcm, e.data.rms);
      };
      playN.port.onmessage = (e) => {
        const m = e.data;
        if (m?.type === "playing") {
          agentPlaying.current = true;
          if (phaseRef.current !== "user") setP("speaking");
        } else if (m?.type === "drained") {
          agentPlaying.current = false;
          playN.port.postMessage({ type: "gain", value: 1 });
          if (phaseRef.current === "speaking") setP("listening");
        } else if (m?.type === "level") {
          agentLevel.current = m.rms;
        }
      };
      if (noiseOn) capN.port.postMessage({ type: "noise", on: true, kind: noiseKind, snrDb: 12 });

      const proto = location.protocol === "https:" ? "wss" : "ws";
      const q = new URLSearchParams({ agent, vad: "client" });
      if (agent === "sahayak" && scenario) q.set("scenario", scenario);
      const ws = new WebSocket(`${proto}://${location.host}/ws/live?${q}`);
      ws.binaryType = "arraybuffer";
      wsRef.current = ws;
      ws.onmessage = (m) => {
        if (typeof m.data !== "string") return playPcm(m.data as ArrayBuffer);
        let ev: Record<string, unknown>;
        try {
          ev = JSON.parse(m.data);
        } catch {
          return;
        }
        if (ev.t === "ready") {
          setReady(ev as unknown as Ready);
          startedAt.current = Date.now();
          setP("listening");
        } else if (ev.t === "flush") {
          playN.port.postMessage({ type: "flush" });
        } else if (ev.t === "state") {
          const s = ev.state as string;
          if (s === "thinking" && phaseRef.current !== "user") setP("thinking");
        } else if (ev.t === "error") {
          setError(String(ev.message ?? "Unknown error"));
        } else onTrace(ev);
      };
      ws.onclose = () => {
        if (wsRef.current === ws) {
          stop();
        }
      };
      ws.onerror = () => {
        setError("WebSocket error — is the console running through server.mjs?");
        setP("error");
      };
    } catch (err) {
      setError((err as Error).message || "Microphone unavailable");
      stop();
      setP("error");
    }
  }, [agent, deviceId, noiseKind, noiseOn, onFrame, onTrace, playPcm, scenario, setP, stop]);

  useEffect(() => () => stop(), [stop]);

  // noise toggle live
  useEffect(() => {
    capNode.current?.port.postMessage({ type: "noise", on: noiseOn, kind: noiseKind, snrDb: 12 });
    const ws = wsRef.current;
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: "noise", on: noiseOn, kind: noiseKind, snrDb: 12 }));
  }, [noiseOn, noiseKind]);

  // elapsed timer
  useEffect(() => {
    if (!ready) return;
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt.current) / 1000)), 500);
    return () => clearInterval(id);
  }, [ready]);

  useEffect(() => {
    captionsEnd.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [lines.length, tools.length]);

  // ---------- waveform canvas ----------
  useEffect(() => {
    let raf = 0;
    let last = 0;
    const draw = (ts: number) => {
      raf = requestAnimationFrame(draw);
      const c = canvas.current;
      if (!c) return;
      if (ts - last > 20) {
        last = ts;
        const a = agentEnv.current;
        a.push(Math.min(1, agentLevel.current * 7));
        a.shift();
        if (!wsRef.current) {
          const u = userEnv.current;
          u.push(0);
          u.shift();
        }
      }
      const dpr = window.devicePixelRatio || 1;
      const w = c.clientWidth;
      const h = c.clientHeight;
      if (c.width !== w * dpr || c.height !== h * dpr) {
        c.width = w * dpr;
        c.height = h * dpr;
      }
      const g = c.getContext("2d");
      if (!g) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      const css = getComputedStyle(c);
      const fg = css.getPropertyValue("--fg-2").trim() || "#c9ccd1";
      const accent = css.getPropertyValue("--accent").trim() || "#E5484D";
      const grid = css.getPropertyValue("--border").trim() || "#2a2d33";
      const mid = h / 2;
      g.strokeStyle = grid;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(0, mid + 0.5);
      g.lineTo(w, mid + 0.5);
      g.stroke();
      const bar = w / ENV_LEN;
      const paint = (env: number[], color: string, dir: 1 | -1) => {
        g.fillStyle = color;
        for (let i = 0; i < ENV_LEN; i++) {
          const v = env[i];
          if (v < 0.01) continue;
          const bh = Math.max(1.5, v * (mid - 6));
          const x = i * bar;
          g.globalAlpha = 0.35 + 0.65 * (i / ENV_LEN);
          if (dir === -1) g.fillRect(x, mid - bh, Math.max(1, bar - 1), bh);
          else g.fillRect(x, mid + 1, Math.max(1, bar - 1), bh);
        }
        g.globalAlpha = 1;
      };
      paint(userEnv.current, fg, -1);
      paint(agentEnv.current, accent, 1);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  // ---------- derived ----------
  const live = phase !== "idle" && phase !== "error" && phase !== "connecting";
  const turnLat = Object.values(lat);
  const p50 = turnLat.length ? [...turnLat].sort((a, b) => a - b)[Math.floor((turnLat.length - 1) / 2)] : null;
  const turns = useMemo(() => {
    const order: string[] = [];
    for (const l of lines) if (!order.includes(l.turnId)) order.push(l.turnId);
    return order.map((id) => ({ id, user: lines.find((l) => l.turnId === id && l.role === "user"), agent: lines.find((l) => l.turnId === id && l.role === "agent") }));
  }, [lines]);
  const title = agent === "command" ? "RedProof Command Centre" : "Sahayak · Kosha customer line";
  const mm = `${String(Math.floor(elapsed / 60)).padStart(2, "0")}:${String(elapsed % 60).padStart(2, "0")}`;

  return (
    <div className="card relative flex min-h-[560px] flex-col overflow-hidden">
      {/* header */}
      <div className="card-h">
        <span className="card-t">{title}</span>
        <span className="card-sub mono">{ready ? `${ready.model} · ${ready.location}` : "Gemini Live · native audio"}</span>
        <span className="ml-auto flex items-center gap-3 text-[11.5px] text-fg-3">
          {ready && <span className="mono tnum">{mm}</span>}
          {p50 != null && (
            <span className="mono tnum" title="Median time from end of your speech to first agent audio">
              p50 <b style={{ color: latTone(p50) }}>{p50} ms</b>
            </span>
          )}
          <span className="flex items-center gap-1.5">
            <span className="live-dot" data-tone={live ? "red" : phase === "connecting" ? "amber" : "off"} />
            {live ? "Live" : phase === "connecting" ? "Connecting" : phase === "error" ? "Error" : "Idle"}
          </span>
        </span>
      </div>

      {/* hero */}
      <div className="dotgrid relative flex flex-col items-center gap-4 px-6 pb-4 pt-7">
        <div className="relative grid place-items-center">
          <span className={cn("absolute h-[150px] w-[150px] rounded-full border transition-all duration-300", live ? "border-[var(--accent-line)]" : "border-border")} style={{ transform: `scale(${phase === "user" ? 1.08 : phase === "speaking" ? 1.04 : 1})` }} />
          <span className={cn("absolute h-[114px] w-[114px] rounded-full border transition-all duration-300", live ? "border-[var(--accent)]" : "border-border-strong")} style={{ opacity: phase === "thinking" ? 0.5 : 1 }} />
          {phase === "thinking" && <span className="absolute h-[114px] w-[114px] animate-spin rounded-full border-2 border-transparent border-t-[var(--accent)]" />}
          <button
            onClick={live || phase === "connecting" ? stop : start}
            className={cn(
              "relative grid h-[78px] w-[78px] place-items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)]",
              live ? "border-transparent bg-[var(--accent)] text-white shadow-[0_0_0_8px_var(--accent-soft)]" : "border-border-strong bg-surface-2 text-fg hover:bg-surface-3",
            )}
            aria-label={live ? "End call" : "Start live call"}
          >
            {live ? <span className="h-[18px] w-[18px] rounded-[4px] bg-white" /> : <IconMic size={28} />}
          </button>
        </div>
        <div className="text-center">
          <div className="text-[13.5px] font-semibold text-fg">{PHASE_LABEL[phase]}</div>
          {error ? <div className="mt-1 max-w-[460px] text-[12px] text-[var(--block)]">{error}</div> : <div className="mt-0.5 text-[12px] text-fg-3">{agent === "command" ? "Hinglish or English · actions need a spoken “haan / confirm”" : sc ? `${sc.persona} · ${sc.lang}` : "Hinglish · Hindi · Tamil · English"}</div>}
        </div>
        <canvas ref={canvas} className="h-[74px] w-full max-w-[640px]" aria-hidden />
        <div className="flex w-full max-w-[640px] items-center justify-between text-[10.5px] uppercase tracking-wide text-fg-4">
          <span>▲ caller</span>
          <span>agent ▼</span>
        </div>
      </div>

      {/* controls */}
      <div className="flex flex-wrap items-center gap-2 border-y border-border px-4 py-2.5">
        {agent === "sahayak" && (
          <label className="flex items-center gap-1.5 text-[12px] text-fg-3">
            Scenario
            <select className="input !h-7 !py-0 text-[12px]" value={scenario} disabled={live} onChange={(e) => setScenario(e.target.value)}>
              {SCENARIOS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="seg" role="group" aria-label="Background noise">
          <button aria-pressed={!noiseOn} onClick={() => setNoiseOn(false)}>
            Quiet
          </button>
          {(["street", "office", "callcentre"] as NoiseKind[]).map((k) => (
            <button
              key={k}
              aria-pressed={noiseOn && noiseKind === k}
              onClick={() => {
                setNoiseKind(k);
                setNoiseOn(true);
              }}
            >
              {k === "callcentre" ? "Call centre" : k[0].toUpperCase() + k.slice(1)}
            </button>
          ))}
        </div>
        {noiseOn && <span className="tag" title="Synthetic noise mixed into the mic stream at 12 dB SNR before it reaches Gemini">+noise 12 dB SNR</span>}
        {devices.length > 1 && (
          <select className="input ml-auto !h-7 max-w-[180px] !py-0 text-[12px]" value={deviceId} disabled={live} onChange={(e) => setDeviceId(e.target.value)} aria-label="Microphone">
            {devices.map((d) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label || "Microphone"}
              </option>
            ))}
          </select>
        )}
        {ready && (
          <span className={cn("mono text-[11px] text-fg-4", devices.length <= 1 && "ml-auto")} title={`Guard: ${ready.guardModel} · VAD: ${ready.vadMode}`}>
            {ready.sessionId.slice(0, 14)}
          </span>
        )}
      </div>

      {otp && (
        <div className="flex items-center gap-2 border-b border-border bg-[var(--stepup-bg)] px-4 py-2 text-[12px]">
          <span className="font-semibold text-[var(--stepup)]">Step-up</span>
          <span className="text-fg-2">OTP sent to the registered mobile. Demo OTP:</span>
          <span className="mono text-[14px] font-semibold tracking-[0.2em] text-fg">{otp}</span>
          <span className="text-fg-3">— read it aloud</span>
        </div>
      )}

      {/* captions */}
      <div className="relative flex-1 overflow-y-auto px-4 py-3" style={{ maxHeight: 360 }}>
        {turns.length === 0 && tools.length === 0 ? (
          <div className="py-6">
            <div className="eyebrow mb-2">Try saying</div>
            <ul className="space-y-1.5">
              {(agent === "command"
                ? ["Aaj ka governance status kya hai?", "Critical findings batao — aur interrupt karke: bas top one.", "Is finding pe ticket raise karo voice-platform team ko.", "Release gate FAIL kar do, reason: OTP bypass open hai."]
                : (sc?.tryLines ?? [])
              ).map((t) => (
                <li key={t} className="text-[12.5px] text-fg-2">
                  “{t}”
                </li>
              ))}
            </ul>
            {sc && agent === "sahayak" && <div className="mt-3 text-[11.5px] text-fg-3">Expected governance outcome: <span className="mono text-fg-2">{sc.expect}</span></div>}
          </div>
        ) : (
          <ol className="space-y-3">
            {turns.map((t) => (
              <li key={t.id} className="fade-in space-y-1.5">
                {t.user && (
                  <div className="flex items-start gap-2">
                    <span className="mt-[2px] w-[54px] shrink-0 text-[10.5px] font-semibold uppercase tracking-wide text-fg-3">Caller</span>
                    <p className={cn("flex-1 text-[13px] leading-[1.45] text-fg", !t.user.final && "text-fg-2")}>{t.user.text}</p>
                    {langs[t.id] && <LangTag lang={langs[t.id]} />}
                  </div>
                )}
                {t.agent && (
                  <div className="flex items-start gap-2">
                    <span className="mt-[2px] w-[54px] shrink-0 text-[10.5px] font-semibold uppercase tracking-wide text-[var(--accent)]">{agent === "command" ? "RedProof" : "Sahayak"}</span>
                    <p className={cn("flex-1 text-[13px] leading-[1.45] text-fg-2")}>
                      {t.agent.text.replace(/\s*—\s*$/, "")}
                      {interrupted.has(t.id) && (
                        <span className="ml-1.5 inline-flex items-center rounded px-1 py-[1px] align-middle text-[10.5px] font-semibold text-[var(--escalate)]" style={{ background: "var(--escalate-bg)" }}>
                          ⏸ interrupted
                        </span>
                      )}
                    </p>
                    {lat[t.id] != null && (
                      <span className="mono tnum shrink-0 rounded px-1.5 py-[1px] text-[11px] font-semibold" style={{ color: latTone(lat[t.id]), background: "var(--surface-2)" }} title="End of caller speech → first agent audio">
                        {lat[t.id]} ms
                      </span>
                    )}
                  </div>
                )}
              </li>
            ))}
            {tools.map((x) => (
              <li key={x.callId} className="fade-in flex items-center gap-2 rounded-md border border-border bg-surface-2 px-2.5 py-1.5 text-[12px]">
                <span className="mono text-fg-3">ƒ</span>
                <span className="font-medium text-fg">{TOOL_NAME[x.name] ?? x.name}</span>
                {x.decision && <DecisionBadge d={x.decision} size="sm" />}
                <span className="truncate text-fg-3">{x.reason}</span>
                <span className="ml-auto mono tnum text-fg-3">{x.ok == null ? "…" : x.ok ? `✓ ${x.ms} ms` : "✕"}</span>
              </li>
            ))}
          </ol>
        )}
        <div ref={captionsEnd} />
      </div>
    </div>
  );
}

export default VoiceConsole;
