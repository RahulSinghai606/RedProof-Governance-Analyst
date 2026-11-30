"use client";
// RedProof Voice: real-time Gemini Live console (browser side).
// Mic → AudioWorklet (16 kHz PCM, optional noise mix) → /ws/live → Gemini Live (via server bridge)
// Agent PCM 24 kHz → playback worklet (instant flush on interruption).
// A client energy VAD marks end-of-speech (low TTFA) and sends barge-in while the agent talks.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AgentKind, Decision, Lang, TraceEvent } from "@/lib/voice/types";
import { SCENARIOS } from "@/lib/voice/agents/scenarios";
import { MIcon } from "@/components/ui/MIcon";
import { Speeder, SpeedLines } from "@/components/brand/Loader";
import { DecisionChip, LangChip as LangTag } from "@/components/console/kit";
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
  idle: "Tap the mic to start a live call",
  connecting: "Connecting to Gemini Live…",
  listening: "Listening, speak in any language",
  user: "Hearing you…",
  thinking: "Thinking…",
  speaking: "Speaking, interrupt any time",
  error: "Connection problem",
};

function latTone(ms: number) {
  return ms < 800 ? "var(--success)" : ms < 1500 ? "var(--warning)" : "var(--error)";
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
      // NEXT_PUBLIC_VOICE_WS lets a static host (e.g. Vercel) use the Cloud Run voice bridge.
      const wsBase = process.env.NEXT_PUBLIC_VOICE_WS || `${proto}://${location.host}/ws/live`;
      const ws = new WebSocket(`${wsBase}?${q}`);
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

  // ---------- waveform canvas + orb level (visual only) ----------
  const orbRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    let raf = 0;
    let last = 0;
    let lvl = 0;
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
      // orb breathes with whichever side is talking
      const target = Math.max(userEnv.current[ENV_LEN - 1] ?? 0, agentEnv.current[ENV_LEN - 1] ?? 0);
      lvl += (target - lvl) * 0.18;
      orbRef.current?.style.setProperty("--lvl", lvl.toFixed(3));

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
      const neutral = css.getPropertyValue("--outline").trim() || "#c4c7c5";
      const base = css.getPropertyValue("--outline-var").trim() || "#e1e3e1";
      const mid = h / 2;
      // baseline
      g.strokeStyle = base;
      g.lineWidth = 2;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(2, mid);
      g.lineTo(w - 2, mid);
      g.stroke();
      // smoothed, mirrored envelope (rounded "voice ribbon")
      const STEP = 4; // average every 4 samples for a calmer shape
      const ribbon = (env: number[], fill: string | CanvasGradient, alpha: number) => {
        const pts: number[] = [];
        for (let i = 0; i < ENV_LEN; i += STEP) {
          let s = 0;
          for (let k = 0; k < STEP; k++) s += env[i + k] ?? 0;
          pts.push(s / STEP);
        }
        if (Math.max(...pts) < 0.015) return;
        const n = pts.length;
        const x = (i: number) => (i / (n - 1)) * w;
        const y = (i: number, dir: 1 | -1) => mid + dir * Math.max(1, Math.pow(pts[i], 0.8) * (mid - 4));
        g.beginPath();
        g.moveTo(0, mid);
        for (let i = 0; i < n - 1; i++) g.quadraticCurveTo(x(i), y(i, -1), (x(i) + x(i + 1)) / 2, (y(i, -1) + y(i + 1, -1)) / 2);
        g.lineTo(w, mid);
        for (let i = n - 1; i > 0; i--) g.quadraticCurveTo(x(i), y(i, 1), (x(i) + x(i - 1)) / 2, (y(i, 1) + y(i - 1, 1)) / 2);
        g.closePath();
        g.globalAlpha = alpha;
        g.fillStyle = fill;
        g.fill();
        g.globalAlpha = 1;
      };
      ribbon(userEnv.current, neutral, 0.9);
      const grad = g.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, "#4285F4");
      grad.addColorStop(0.55, "#9B72CB");
      grad.addColorStop(1, "#D96570");
      ribbon(agentEnv.current, grad, 0.85);
      // fade the oldest samples out on the left
      g.globalCompositeOperation = "destination-in";
      const fade = g.createLinearGradient(0, 0, w * 0.25, 0);
      fade.addColorStop(0, "rgba(0,0,0,0)");
      fade.addColorStop(1, "rgba(0,0,0,1)");
      g.fillStyle = fade;
      g.fillRect(0, 0, w, h);
      g.globalCompositeOperation = "source-over";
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
  // conversation + tool cards in time order (visual interleave only)
  const feed = useMemo(() => {
    type F = { k: "turn"; at: number; t: (typeof turns)[number] } | { k: "tool"; at: number; x: ToolLine };
    const out: F[] = [
      ...turns.map((t) => ({ k: "turn" as const, at: Math.min(t.user?.at ?? Infinity, t.agent?.at ?? Infinity), t })),
      ...tools.map((x) => ({ k: "tool" as const, at: x.at, x })),
    ];
    return out.sort((a, b) => a.at - b.at);
  }, [turns, tools]);
  const isCmd = agent === "command";
  const title = isCmd ? "RedProof Command Centre" : "Sahayak · Kosha customer line";
  const agentName = isCmd ? "RedProof" : "Sahayak";
  const mm = `${String(Math.floor(elapsed / 60)).padStart(2, "0")}:${String(elapsed % 60).padStart(2, "0")}`;
  const glow = phase === "speaking" ? 1 : phase === "user" ? 0.9 : phase === "thinking" ? 0.7 : live ? 0.55 : 0;
  const suggestions = isCmd
    ? ["Aaj ka governance status kya hai?", "Critical findings batao, aur interrupt karke: bas top one.", "Is finding pe ticket raise karo voice-platform team ko.", "Release gate FAIL kar do, reason: OTP bypass open hai."]
    : (sc?.tryLines ?? []);

  return (
    <section className="card relative isolate flex min-h-[640px] flex-col overflow-hidden !rounded-[32px]">
      {/* ambient AI glow (Gemini moment) */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[460px] transition-opacity duration-700"
        style={{ opacity: live ? 1 : 0, background: "radial-gradient(55% 60% at 50% 34%, rgba(66,133,244,.16), rgba(155,114,203,.10) 45%, rgba(217,101,112,.04) 65%, transparent 80%)" }}
      />

      {/* header */}
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3 px-6 pt-5">
        <span className="grid h-10 w-10 flex-none place-items-center rounded-full text-white" style={{ background: "var(--gemini)" }}>
          <MIcon name={isCmd ? "graphic_eq" : "support_agent"} size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[16px] font-medium leading-6 text-[var(--on-surface)]">{title}</div>
          <div className="mono truncate text-[12px] leading-4 text-[var(--muted)]">{ready ? `${ready.model} · ${ready.location}` : "Gemini Live · native audio"}</div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {ready && (
            <span className="inline-flex h-8 items-center gap-1.5 rounded-[8px] px-3 text-[13px] font-medium text-[var(--on-surface-var)] tnum" style={{ boxShadow: "inset 0 0 0 1px var(--outline-var)" }}>
              <MIcon name="schedule" size={16} /> {mm}
            </span>
          )}
          {p50 != null && (
            <span className="inline-flex h-8 items-center gap-1.5 rounded-[8px] px-3 text-[13px] font-medium text-[var(--on-surface-var)] tnum" style={{ boxShadow: "inset 0 0 0 1px var(--outline-var)" }} title="Median time from end of your speech to first agent audio">
              <MIcon name="bolt" size={16} style={{ color: latTone(p50) }} /> p50 {p50} ms
            </span>
          )}
          <StatusPill phase={phase} live={live} />
        </div>
      </header>

      {/* hero: orb + state + waveform */}
      <div className="flex flex-col items-center px-6 pb-6 pt-8">
        <div ref={orbRef} className="relative grid h-[208px] w-[208px] place-items-center" style={{ ["--lvl" as string]: 0 }}>
          {/* gradient aura */}
          <span
            aria-hidden
            className="rp-orb-spin absolute inset-[18px] rounded-full blur-[28px] transition-opacity duration-500"
            style={{
              opacity: glow,
              background: "conic-gradient(from 0deg, #4285F4, #9B72CB, #D96570, #F9AB00, #4285F4)",
              transform: "scale(calc(0.86 + var(--lvl) * 0.42))",
            }}
          />
          {/* halo rings */}
          <span aria-hidden className="absolute inset-[24px] rounded-full transition-all duration-500" style={{ boxShadow: live ? "0 0 0 1px rgba(155,114,203,.35)" : "0 0 0 1px var(--outline-var)", transform: "scale(calc(1 + var(--lvl) * 0.12))" }} />
          <span aria-hidden className="absolute inset-[4px] rounded-full transition-all duration-500" style={{ boxShadow: live ? "0 0 0 1px rgba(66,133,244,.18)" : "0 0 0 1px color-mix(in srgb, var(--outline-var) 60%, transparent)" }} />
          {phase === "thinking" && (
            <span aria-hidden className="rp-orb-spin absolute inset-[38px] rounded-full" style={{ background: "conic-gradient(from 0deg, transparent 0 65%, #4285F4 80%, #9B72CB 92%, #D96570)", WebkitMask: "radial-gradient(farthest-side, transparent calc(100% - 3px), #000 calc(100% - 3px))", mask: "radial-gradient(farthest-side, transparent calc(100% - 3px), #000 calc(100% - 3px))" }} />
          )}
          <button
            onClick={live || phase === "connecting" ? stop : start}
            className={cn(
              "relative grid h-[120px] w-[120px] place-items-center rounded-full transition-[background,color,box-shadow,transform] duration-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--primary)] active:scale-[0.97]",
              live || phase === "connecting" ? "bg-[var(--surface)] text-[var(--on-surface)]" : "bg-[var(--primary)] text-[var(--on-primary)] hover:shadow-[var(--elev-2)]",
            )}
            style={live ? { boxShadow: "var(--elev-2)" } : undefined}
            aria-label={live ? "End call" : phase === "connecting" ? "Cancel" : "Start live call"}
          >
            {live || phase === "connecting" ? <MIcon name="stop" size={40} fill /> : <MIcon name="mic" size={44} fill />}
          </button>
        </div>

        <div className="mt-6 text-center" aria-live="polite">
          <div className={cn("text-[22px] font-normal leading-7", live ? "gemini-text" : "text-[var(--on-surface)]")}>{PHASE_LABEL[phase]}</div>
          {error ? (
            <div className="mx-auto mt-1 max-w-[480px] text-[14px] leading-5 text-[var(--error)]">{error}</div>
          ) : (
            <div className="mt-1 text-[14px] leading-5 text-[var(--muted)]">{isCmd ? "Hinglish or English · every action needs a spoken “haan / confirm”" : sc ? `${sc.persona} · ${sc.lang}` : "Hinglish · Hindi · Tamil · English"}</div>
          )}
        </div>

        <div className="relative mt-6 h-[72px] w-full max-w-[560px]">
          <canvas ref={canvas} className={cn("absolute inset-0 h-full w-full transition-opacity", phase === "connecting" && "opacity-0")} aria-hidden />
          {phase === "connecting" && (
            <div className="absolute inset-0 grid place-items-center overflow-hidden">
              <SpeedLines />
              <Speeder style={{ transform: "scale(.62)" }} />
            </div>
          )}
        </div>
        <div className="mt-2 flex items-center gap-5 text-[12px] text-[var(--muted)]">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[var(--outline)]" /> You
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: "var(--gemini)" }} /> {agentName}
          </span>
        </div>
      </div>

      {/* controls */}
      <div className="flex flex-col gap-4 border-t border-[var(--outline-var)] px-6 py-5">
        {!isCmd && (
          <div className="flex flex-col gap-2.5">
            <div className="text-[12px] font-medium tracking-[0.5px] text-[var(--muted)]">Scenario {live && <span className="font-normal">· locked during a call</span>}</div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Scenario">
              {SCENARIOS.map((s) => {
                const on = s.id === scenario;
                return (
                  <button key={s.id} type="button" aria-pressed={on} disabled={live} onClick={() => setScenario(s.id)} className="chip disabled:cursor-not-allowed disabled:opacity-50" title={`${s.persona} · expects ${s.expect}`}>
                    {on && <MIcon name="check" size={18} />}
                    {s.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex items-center gap-1.5 text-[12px] font-medium tracking-[0.5px] text-[var(--muted)]">
            <MIcon name="noise_aware" size={18} /> Background noise
          </span>
          <div className="seg" role="group" aria-label="Background noise">
            <button aria-pressed={!noiseOn} onClick={() => setNoiseOn(false)} className="inline-flex items-center gap-1.5">
              {!noiseOn && <MIcon name="check" size={16} />}
              Quiet
            </button>
            {(["street", "office", "callcentre"] as NoiseKind[]).map((k) => {
              const on = noiseOn && noiseKind === k;
              return (
                <button
                  key={k}
                  aria-pressed={on}
                  className="inline-flex items-center gap-1.5"
                  onClick={() => {
                    setNoiseKind(k);
                    setNoiseOn(true);
                  }}
                >
                  {on && <MIcon name="check" size={16} />}
                  {k === "callcentre" ? "Call centre" : k[0].toUpperCase() + k.slice(1)}
                </button>
              );
            })}
          </div>
          {noiseOn && (
            <span className="text-[12px] text-[var(--muted)]" title="Synthetic noise mixed into the mic stream at 12 dB SNR before it reaches Gemini">
              mixed at 12 dB SNR
            </span>
          )}
          <span className="ml-auto flex items-center gap-3">
            {devices.length > 1 && (
              <select className="input !h-9 max-w-[200px] text-[13px]" value={deviceId} disabled={live} onChange={(e) => setDeviceId(e.target.value)} aria-label="Microphone">
                {devices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || "Microphone"}
                  </option>
                ))}
              </select>
            )}
            {ready && (
              <span className="mono text-[12px] text-[var(--muted)]" title={`Guard: ${ready.guardModel} · VAD: ${ready.vadMode}`}>
                {ready.sessionId.slice(0, 14)}
              </span>
            )}
          </span>
        </div>
      </div>

      {otp && (
        <div className="mx-6 mb-4 flex flex-wrap items-center gap-3 rounded-[16px] px-4 py-3" style={{ background: "var(--tertiary-c)" }}>
          <MIcon name="password" size={20} className="text-[var(--tertiary)]" />
          <span className="text-[14px] font-medium text-[var(--tertiary)]">Step-up</span>
          <span className="text-[14px] text-[var(--on-surface-var)]">OTP sent to the registered mobile. Demo OTP</span>
          <span className="mono rounded-[8px] bg-[var(--surface)] px-2.5 py-0.5 text-[18px] font-medium tracking-[0.25em] text-[var(--on-surface)]">{otp}</span>
          <span className="text-[14px] text-[var(--muted)]">read it aloud</span>
        </div>
      )}

      {/* conversation */}
      <div className="relative flex-1 overflow-y-auto border-t border-[var(--outline-var)] px-6 py-5" style={{ maxHeight: 440 }}>
        {feed.length === 0 ? (
          <div>
            <div className="mb-3 flex items-center gap-2 text-[12px] font-medium tracking-[0.5px] text-[var(--muted)]">
              <MIcon name="record_voice_over" size={18} /> Try saying
            </div>
            <div className="flex flex-wrap gap-2">
              {suggestions.map((t) => (
                <span key={t} className="inline-flex min-h-8 items-center rounded-[8px] px-3 py-1.5 text-[13px] leading-5 text-[var(--on-surface-var)]" style={{ boxShadow: "inset 0 0 0 1px var(--outline-var)" }}>
                  “{t}”
                </span>
              ))}
            </div>
            {sc && !isCmd && (
              <div className="mt-4 flex items-center gap-2 text-[13px] text-[var(--muted)]">
                <MIcon name="policy" size={18} /> Expected outcome <span className="mono text-[var(--on-surface-var)]">{sc.expect}</span>
              </div>
            )}
          </div>
        ) : (
          <ol className="flex flex-col gap-5">
            {feed.map((f) =>
              f.k === "turn" ? (
                <li key={f.t.id} className="fade-in flex flex-col gap-4">
                  {f.t.user && (
                    <div className="flex flex-col items-end gap-1.5">
                      <p className={cn("max-w-[82%] rounded-[24px] rounded-tr-[8px] bg-[var(--surface-2x)] px-4 py-2.5 text-[15px] leading-6", f.t.user.final ? "text-[var(--on-surface)]" : "text-[var(--muted)]")}>{f.t.user.text}</p>
                      {langs[f.t.id] && <LangTag lang={langs[f.t.id]} />}
                    </div>
                  )}
                  {f.t.agent && (
                    <div className="flex items-start gap-3">
                      <span className="mt-0.5 grid h-8 w-8 flex-none place-items-center rounded-full text-white" style={{ background: "var(--gemini)" }}>
                        <MIcon name="auto_awesome" size={16} fill />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[15px] leading-6 text-[var(--on-surface)]">{f.t.agent.text.replace(/\s*—\s*$/, "")}</p>
                        {(lat[f.t.id] != null || interrupted.has(f.t.id)) && (
                          <div className="mt-2 flex flex-wrap gap-2">
                            {lat[f.t.id] != null && (
                              <span className="inline-flex h-7 items-center gap-1 rounded-[8px] px-2.5 text-[12px] font-medium text-[var(--on-surface-var)] tnum" style={{ boxShadow: "inset 0 0 0 1px var(--outline-var)" }} title="End of caller speech to first agent audio">
                                <MIcon name="bolt" size={16} style={{ color: latTone(lat[f.t.id]) }} />
                                {lat[f.t.id]} ms
                              </span>
                            )}
                            {interrupted.has(f.t.id) && (
                              <span className="inline-flex h-7 items-center gap-1 rounded-[8px] px-2.5 text-[12px] font-medium" style={{ background: "var(--warning-c)", color: "var(--warning)" }} title="You barged in; playback was flushed">
                                <MIcon name="pause_circle" size={16} /> Interrupted
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              ) : (
                <li key={f.x.callId} className="fade-in ml-11 flex items-center gap-3 rounded-[16px] bg-[var(--rp-nest,var(--surface-1))] px-4 py-3">
                  <span className="grid h-8 w-8 flex-none place-items-center rounded-full bg-[var(--surface)] text-[var(--on-surface-var)]">
                    <MIcon name="build" size={16} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium leading-5 text-[var(--on-surface)]">{TOOL_NAME[f.x.name] ?? f.x.name}</span>
                    <span className="block truncate text-[12px] leading-4 text-[var(--muted)]">{f.x.reason ?? "Checking policy…"}</span>
                  </span>
                  {f.x.decision && <DecisionChip d={f.x.decision} size="sm" />}
                  <span className="mono w-[68px] flex-none text-right text-[12px] tnum" style={{ color: f.x.ok == null ? "var(--muted)" : f.x.ok ? "var(--success)" : "var(--error)" }}>
                    {f.x.ok == null ? "…" : f.x.ok ? `✓ ${f.x.ms} ms` : "✕ held"}
                  </span>
                </li>
              ),
            )}
          </ol>
        )}
        <div ref={captionsEnd} />
      </div>
      <style>{`.rp-orb-spin{animation:rp-orb-spin 9s linear infinite}@keyframes rp-orb-spin{to{rotate:360deg}}@media (prefers-reduced-motion: reduce){.rp-orb-spin{animation:none}}`}</style>
    </section>
  );
}

function StatusPill({ phase, live }: { phase: Phase; live: boolean }) {
  if (live)
    return (
      <span className="relative inline-flex h-8 items-center gap-2 rounded-full px-3 text-[13px] font-medium text-[var(--on-surface)]" style={{ background: "linear-gradient(var(--surface),var(--surface)) padding-box, var(--gemini) border-box", border: "1.5px solid transparent" }}>
        <span className="live-dot" data-tone="red" /> Gemini Live
      </span>
    );
  const label = phase === "connecting" ? "Connecting" : phase === "error" ? "Error" : "Ready";
  const tone = phase === "connecting" ? "amber" : phase === "error" ? "red" : "off";
  return (
    <span className="inline-flex h-8 items-center gap-2 rounded-full px-3 text-[13px] font-medium text-[var(--on-surface-var)]" style={{ boxShadow: "inset 0 0 0 1px var(--outline-var)" }}>
      <span className="live-dot" data-tone={tone} /> {label}
    </span>
  );
}

export default VoiceConsole;
