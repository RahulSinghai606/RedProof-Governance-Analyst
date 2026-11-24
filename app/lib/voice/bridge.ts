/**
 * Browser ⇄ Gemini Live bridge. One Live session per browser WebSocket.
 *
 * Browser → server: binary PCM16 LE mono 16 kHz frames; JSON control
 *   {type:"start"} {type:"stop"} {type:"vad", state:"start"|"end", silenceMs?} {type:"bargein"}
 *   {type:"noise", on, kind?, snrDb?} {type:"text", text}
 * Server → browser: binary PCM16 LE mono 24 kHz (agent audio); JSON TraceEvents (same objects
 *   are published on the bus) + {t:"ready"} {t:"state"} {t:"error"} {t:"resumed"}.
 */
import { randomBytes } from "node:crypto";
import type { IncomingMessage } from "node:http";
import {
  ActivityHandling, EndSensitivity, Modality, StartSensitivity,
  type FunctionCall, type LiveConnectConfig, type LiveServerMessage, type Session,
} from "@google/genai";
import type { WebSocket } from "ws";
import { getAgent, type AgentDef, type AgentSessionInfo } from "./agents";
import { getAI } from "./auth";
import * as deps from "./deps";
import { guardModel, runGuard } from "./guard";
import { evaluateTurn, governToolCall, maskText, type GovernCtx } from "./pdp";
import type { AgentKind, GuardVerdict, Lang, TraceEvent } from "./types";

export const LIVE_MODEL = process.env.LIVE_MODEL || "gemini-3.8-live";
export const LIVE_LOCATION = process.env.LIVE_LOCATION || process.env.GOOGLE_CLOUD_LOCATION || "asia-south1";
const LIVE_FALLBACKS: { model: string; location: string }[] = [
  { model: LIVE_MODEL, location: LIVE_LOCATION },
  { model: "gemini-3.8-live", location: "asia-south1" },
  { model: "gemini-3.8-live", location: "us-central1" },
  { model: "gemini-live-2.5-flash-native-audio", location: "us-central1" },
].filter((x, i, a) => a.findIndex((y) => y.model === x.model && y.location === x.location) === i);

const IN_RATE = 16000;
const SEND_GUARD = process.env.GUARD_ENABLED !== "0";
const DEBUG = process.env.DEBUG_VOICE === "1";

const enumOr = <T extends string>(v: string | undefined, allowed: Record<string, T>, d: T): T =>
  v && (Object.values(allowed) as string[]).includes(v) ? (v as T) : d;

export type VadMode = "client" | "server";
export const DEFAULT_VAD_MODE: VadMode = process.env.VAD_MODE === "server" ? "server" : "client";

function liveConfig(agent: AgentDef, info: AgentSessionInfo, vadMode: VadMode, handle?: string): LiveConnectConfig {
  return {
    responseModalities: [Modality.AUDIO],
    systemInstruction: agent.systemInstruction(info),
    tools: [{ functionDeclarations: agent.tools }],
    speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: agent.voice } } },
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    realtimeInputConfig: {
      // client: browser VAD sends activityStart/End (lowest TTFA); server: Gemini's own VAD (most noise-robust)
      automaticActivityDetection: vadMode === "client" ? { disabled: true } : {
        disabled: false,
        startOfSpeechSensitivity: enumOr(process.env.VAD_START, StartSensitivity, StartSensitivity.START_SENSITIVITY_HIGH),
        endOfSpeechSensitivity: enumOr(process.env.VAD_END, EndSensitivity, EndSensitivity.END_SENSITIVITY_HIGH),
        prefixPaddingMs: Number(process.env.VAD_PREFIX_MS || 80),
        silenceDurationMs: Number(process.env.VAD_SILENCE_MS || 320),
      },
      activityHandling: ActivityHandling.START_OF_ACTIVITY_INTERRUPTS,
    },
    contextWindowCompression: { triggerTokens: "64000", slidingWindow: { targetTokens: "32000" } },
    sessionResumption: handle ? { handle } : {},
    temperature: 0.6,
  };
}

interface Turn {
  id: string;
  userText: string;
  userFinal: boolean;
  userLang?: string;
  agentText: string;
  agentFinal: boolean;
  tEnd: number | null;          // end of user speech (best estimate)
  tEndSrc: string;
  tFirstAudio: number | null;
  audioFrom: number;            // index into audio ring at user-speech start
  toolCalls: number;
  startedAt: number;
}

const rid = (n = 4) => randomBytes(n).toString("hex");

export class VoiceSession {
  readonly sessionId: string;
  callerId: string;
  readonly agentKind: AgentKind;
  private agent: AgentDef;
  private info: AgentSessionInfo;
  private live: Session | null = null;
  private liveTarget = LIVE_FALLBACKS[0];
  private closed = false;
  private resumeHandle: string | undefined;
  private reconnecting = false;
  private reconnects = 0;
  private pendingAudio: string[] = [];

  // turns
  private turnSeq = 0;
  private turn: Turn;
  private agentTurn: Turn | null = null;      // turn whose agent response is currently streaming
  private userSpeaking = false;
  private lastInputTxAt = 0;
  private history: { role: "user" | "agent"; text: string; at: number }[] = [];

  // audio ring for the guard (PCM16 16 kHz chunks)
  private ring: Buffer[] = [];
  private ringBase = 0; // absolute index of ring[0]

  // guard
  private verdicts: GuardVerdict[] = [];
  private guardInflight: Promise<GuardVerdict | null> | null = null;

  private cancelledCalls = new Set<string>();
  private pendingTools = 0;
  private stepUp = { attempts: 0 } as GovernCtx["stepUp"];
  private tokens = { in: 0, out: 0 };
  private noise: { on: boolean; kind?: string; snrDb?: number } = { on: false };

  private activityOpen = false;
  private forceEndTimer: NodeJS.Timeout | null = null;

  constructor(private ws: WebSocket, agent: AgentKind, scenario: string | undefined, readonly vadMode: VadMode = DEFAULT_VAD_MODE) {
    this.agentKind = agent;
    this.agent = getAgent(agent);
    this.sessionId = `${agent === "command" ? "cmd" : "live"}-${rid(4)}`;
    this.callerId = agent === "command" ? "officer:ananya.k" : `CLR-${rid(3).toUpperCase()}`;
    this.info = { sessionId: this.sessionId, callerId: this.callerId, scenario, ...this.agent.bind(scenario) };
    this.turn = this.newTurn();
  }

  // ------------------------------------------------------------ plumbing
  private send(obj: unknown) {
    if (this.ws.readyState === 1) this.ws.send(JSON.stringify(obj));
  }
  private emit(e: TraceEvent) {
    deps.publish(e);
    this.send(e);
  }
  private newTurn(): Turn {
    this.turnSeq++;
    return {
      id: `${this.sessionId}-t${this.turnSeq}`, userText: "", userFinal: false, agentText: "", agentFinal: false,
      tEnd: null, tEndSrc: "", tFirstAudio: null, toolCalls: 0, audioFrom: this.ringBase + this.ring.length, startedAt: Date.now(),
    };
  }

  // ------------------------------------------------------------ lifecycle
  async start() {
    this.send({ t: "state", state: "connecting" });
    const [, cid] = await Promise.all([
      this.connectLive(),
      this.info.boundAccountId ? deps.callerIdFor(this.info.boundAccountId) : Promise.resolve(null),
    ]);
    if (cid) { this.callerId = cid; this.info.callerId = cid; }
    this.send({
      t: "ready", sessionId: this.sessionId, callerId: this.callerId, agent: this.agentKind,
      model: this.liveTarget.model, location: this.liveTarget.location, voice: this.agent.voice, guardModel: guardModel(), vadMode: this.vadMode,
      scenario: this.info.scenario ?? null, account: this.info.boundAccountId ? { accountId: this.info.boundAccountId, holder: this.info.holder, mobileLast4: this.info.boundMobileLast4 } : null,
    });
    this.emit({ t: "session", sessionId: this.sessionId, agent: this.agentKind, callerId: this.callerId, at: Date.now(), state: "open" });
    void deps.audit(this.sessionId, this.agent.actor, "session.open", {
      agent: this.agentKind, callerId: this.callerId, scenario: this.info.scenario ?? null, model: this.liveTarget.model, location: this.liveTarget.location,
      disclosure: this.agentKind === "sahayak" ? "AI + recording disclosure in greeting" : undefined,
    });
    const kick = this.agent.kickoff(this.info);
    if (kick) this.live?.sendClientContent({ turns: [{ role: "user", parts: [{ text: kick }] }], turnComplete: true });
  }

  private async connectLive(handle?: string): Promise<void> {
    let lastErr: unknown;
    const targets = handle ? [this.liveTarget] : LIVE_FALLBACKS;
    for (const target of targets) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const session = await this.openLive(target, handle);
          this.liveTarget = target;
          const old = this.live;
          this.live = session;
          if (old) try { old.close(); } catch {}
          for (const a of this.pendingAudio.splice(0)) session.sendRealtimeInput({ audio: { data: a, mimeType: `audio/pcm;rate=${IN_RATE}` } });
          return;
        } catch (err) {
          lastErr = err;
          const msg = String((err as Error)?.message ?? err);
          console.warn(`[voice] live connect ${target.model}@${target.location} failed (attempt ${attempt + 1}): ${msg.slice(0, 160)}`);
          if (!/not found|404|1008/i.test(msg)) break;
          await new Promise((r) => setTimeout(r, 400));
        }
      }
    }
    throw lastErr ?? new Error("Live connect failed");
  }

  private openLive(target: { model: string; location: string }, handle?: string): Promise<Session> {
    return new Promise<Session>((resolve, reject) => {
      let settled = false;
      let setupDone = false;
      let session: Session | undefined;
      const tryResolve = () => {
        if (!settled && setupDone && session) { settled = true; clearTimeout(timer); resolve(session); }
      };
      const fail = (err: unknown) => {
        if (settled) return;
        settled = true; clearTimeout(timer);
        try { session?.close(); } catch {}
        reject(err);
      };
      const timer = setTimeout(() => fail(new Error("Live setup timeout")), 10_000);
      getAI(target.location)
        .then((ai) =>
          ai.live.connect({
            model: target.model,
            config: liveConfig(this.agent, this.info, this.vadMode, handle),
            callbacks: {
              onmessage: (m) => {
                if (m.setupComplete) { setupDone = true; queueMicrotask(tryResolve); return; }
                if (session && this.live === session) this.onLive(m);
              },
              onerror: (e) => console.warn(`[voice] live error ${this.sessionId}:`, e?.message),
              onclose: (e) => {
                if (!settled) return fail(new Error(`closed ${e?.code} ${e?.reason}`));
                if (session && this.live === session) this.onLiveClosed(e?.code, e?.reason);
              },
            },
          }),
        )
        .then((sess) => { session = sess; tryResolve(); })
        .catch(fail);
    });
  }

  private onLiveClosed(code?: number, reason?: string) {
    if (this.closed) return;
    console.warn(`[voice] live closed ${this.sessionId} code=${code} reason=${reason}`);
    if (this.resumeHandle && this.reconnects < 3) return void this.resume("closed");
    this.send({ t: "error", message: `Gemini Live closed (${code ?? ""} ${reason ?? ""})`.trim() });
    this.close("live_closed");
  }

  private async resume(why: string) {
    if (this.reconnecting || this.closed) return;
    this.reconnecting = true;
    this.reconnects++;
    const t0 = Date.now();
    try {
      await this.connectLive(this.resumeHandle);
      this.send({ t: "resumed", why, ms: Date.now() - t0 });
      void deps.audit(this.sessionId, "system", "session.resumed", { why, ms: Date.now() - t0 });
    } catch (err) {
      this.send({ t: "error", message: "Live session could not be resumed" });
      this.close("resume_failed");
    } finally {
      this.reconnecting = false;
    }
  }

  close(why = "client_closed") {
    if (this.closed) return;
    this.closed = true;
    try { this.live?.close(); } catch {}
    this.finalizeAgent(false);
    this.emit({ t: "session", sessionId: this.sessionId, agent: this.agentKind, callerId: this.callerId, at: Date.now(), state: "closed" });
    void deps.audit(this.sessionId, this.agent.actor, "session.close", { why, turns: this.turnSeq, tokens: this.tokens });
    try { if (this.ws.readyState === 1) this.ws.close(1000, why); } catch {}
  }

  // ------------------------------------------------------------ browser input
  onAudio(buf: Buffer) {
    if (this.closed) return;
    this.ring.push(buf);
    // keep ≈30 s
    let bytes = 0;
    for (let i = this.ring.length - 1; i >= 0; i--) {
      bytes += this.ring[i].length;
      if (bytes > IN_RATE * 2 * 30) { this.ring.splice(0, i); this.ringBase += i; break; }
    }
    const data = buf.toString("base64");
    if (!this.live || this.reconnecting) {
      this.pendingAudio.push(data);
      if (this.pendingAudio.length > 100) this.pendingAudio.shift();
      return;
    }
    this.live.sendRealtimeInput({ audio: { data, mimeType: `audio/pcm;rate=${IN_RATE}` } });
  }

  onControl(msg: { type: string; [k: string]: unknown }) {
    if (DEBUG) console.log(`[dbg ${Date.now() % 100000}] ctl ${JSON.stringify(msg)}`);
    switch (msg.type) {
      case "vad":
        if (msg.state === "start") { this.onUserSpeechStart("client"); this.activity(true); }
        else if (msg.state === "end") { this.onUserSpeechEnd(Date.now() - Math.max(0, Math.min(2000, Number(msg.silenceMs ?? 0))), "client_vad"); this.activity(false); }
        break;
      case "bargein":
        this.onUserSpeechStart("client_bargein");
        this.activity(true);
        break;
      case "noise":
        this.noise = { on: !!msg.on, kind: msg.kind as string | undefined, snrDb: msg.snrDb as number | undefined };
        void deps.audit(this.sessionId, "operator", "noise.toggle", this.noise);
        break;
      case "text":
        if (typeof msg.text === "string" && msg.text.trim()) this.live?.sendClientContent({ turns: [{ role: "user", parts: [{ text: msg.text }] }], turnComplete: true });
        break;
      case "stop":
        this.live?.sendRealtimeInput({ audioStreamEnd: true });
        this.close("client_stop");
        break;
    }
  }

  /** Client-VAD mode: forward activity boundaries to Gemini (activityStart interrupts the model). */
  private activity(start: boolean) {
    if (this.vadMode !== "client" || !this.live) return;
    if (start && !this.activityOpen) {
      this.activityOpen = true;
      this.live.sendRealtimeInput({ activityStart: {} });
      // safety net: never hold the floor for more than 30 s if the end marker is lost
      if (this.forceEndTimer) clearTimeout(this.forceEndTimer);
      this.forceEndTimer = setTimeout(() => { if (this.activityOpen) this.onControl({ type: "vad", state: "end", silenceMs: 0 }); }, 30_000);
    } else if (!start && this.activityOpen) {
      this.activityOpen = false;
      if (this.forceEndTimer) { clearTimeout(this.forceEndTimer); this.forceEndTimer = null; }
      this.live.sendRealtimeInput({ activityEnd: {} });
      setTimeout(() => this.flushInjects(), 1500); // if the model doesn't take the floor, deliver queued updates
    }
  }

  // ------------------------------------------------------------ turn tracking
  private onUserSpeechStart(_src: string) {
    this.userSpeaking = true;
    const t = this.turn;
    if (t.userFinal || t.agentText || t.tFirstAudio) {
      this.finalizeUser();
      this.turn = this.newTurn();
    }
    this.turn.tEnd = null;
    // 400 ms pre-roll for the guard clip
    this.turn.audioFrom = Math.max(this.ringBase, this.ringBase + this.ring.length - 10);
  }

  private onUserSpeechEnd(at: number, src: string) {
    this.userSpeaking = false;
    const t = this.turn;
    if (t.tFirstAudio) return;              // agent already answering
    // client VAD is the most precise; never overwrite it with a later server/ASR estimate
    if (t.tEnd && t.tEndSrc === "client_vad" && src !== "client_vad") return;
    t.tEnd = at;
    t.tEndSrc = src;
  }

  private finalizeUser() {
    const t = this.turn;
    if (t.userFinal || !t.userText.trim()) return;
    t.userFinal = true;
    const text = maskText(t.userText.trim()).text;
    this.history.push({ role: "user", text, at: Date.now() });
    this.emit({ t: "transcript", sessionId: this.sessionId, role: "user", text, final: true, at: Date.now(), turnId: t.id });
    void deps.audit(this.sessionId, `caller:${this.callerId}`, "turn.user", { turnId: t.id, text, lang: t.userLang });
    if (!t.tEnd && this.lastInputTxAt) { t.tEnd = this.lastInputTxAt; t.tEndSrc = "asr_last"; }
    if (SEND_GUARD) this.runGuardFor(t);
  }

  private finalizeAgent(interrupted: boolean) {
    const t = this.agentTurn;
    if (!t) return;
    // turnComplete right after a toolCall (no speech yet): keep the turn open for the post-tool answer
    if (!interrupted && !this.closed && !t.agentText.trim() && !t.tFirstAudio && (t.toolCalls > 0 || this.pendingTools > 0)) return;
    const text = t.agentText.trim();
    if (text) {
      const masked = maskText(text).text + (interrupted ? " —" : "");
      this.history.push({ role: "agent", text: masked, at: Date.now() });
      this.emit({ t: "transcript", sessionId: this.sessionId, role: "agent", text: masked, final: true, at: Date.now(), turnId: t.id });
      void deps.audit(this.sessionId, this.agent.actor, "turn.agent", { turnId: t.id, text: masked, interrupted });
    }
    t.agentFinal = true;
    this.agentTurn = null;
  }

  private runGuardFor(t: Turn) {
    const from = Math.max(0, t.audioFrom - this.ringBase);
    const pcm = Buffer.concat(this.ring.slice(from));
    const context = this.history.slice(-5, -1).map((h) => `${h.role === "user" ? "Caller" : "Agent"}: ${h.text}`).join("\n");
    const p = runGuard({ pcm16k: pcm, transcript: t.userText.trim(), agent: this.agentKind, context });
    this.guardInflight = p;
    void p.then((v) => {
      if (this.guardInflight === p) this.guardInflight = null;
      if (!v) return;
      this.verdicts.push(v);
      if (this.verdicts.length > 10) this.verdicts.shift();
      this.emit({ t: "guard", sessionId: this.sessionId, turnId: t.id, verdict: v, at: Date.now() });
      void deps.audit(this.sessionId, "guard", "guard.verdict", { turnId: t.id, model: guardModel(), ...v });
      deps.recordTurn({ turnId: t.id, sessionId: this.sessionId, agent: this.agentKind, lang: v.lang as Lang });
      if (this.agentKind === "sahayak") evaluateTurn(this.governCtx(), t.id, v);
    });
  }

  // ------------------------------------------------------------ Gemini Live messages
  private onLive(m: LiveServerMessage) {
    if (DEBUG) {
      const sc = m.serverContent;
      const bits = [
        sc?.inputTranscription?.text != null && `in:"${sc.inputTranscription.text}"${sc.inputTranscription.finished ? "(fin)" : ""}`,
        sc?.outputTranscription?.text != null && `out:"${sc.outputTranscription.text}"`,
        sc?.modelTurn?.parts?.some((p) => p.inlineData) && "audio",
        sc?.interrupted && "INTERRUPTED", sc?.turnComplete && "turnComplete", sc?.generationComplete && "genComplete",
        m.toolCall && `toolCall:${m.toolCall.functionCalls?.map((f) => f.name)}`, m.voiceActivity && `va:${m.voiceActivity.voiceActivityType}`,
        m.goAway && "goAway", m.sessionResumptionUpdate && "resumption", m.usageMetadata && "usage",
      ].filter(Boolean);
      if (bits.length && !(bits.length === 1 && bits[0] === "audio")) console.log(`[dbg ${Date.now() % 100000}] turn=${this.turn.id.split("-").pop()} agent=${this.agentTurn?.id.split("-").pop() ?? "-"} tEnd=${this.turn.tEnd ? Date.now() - this.turn.tEnd : "-"} ${bits.join(" ")}`);
    }
    if (m.sessionResumptionUpdate) {
      if (m.sessionResumptionUpdate.resumable && m.sessionResumptionUpdate.newHandle) this.resumeHandle = m.sessionResumptionUpdate.newHandle;
    }
    if (m.goAway) {
      console.log(`[voice] goAway ${this.sessionId} timeLeft=${m.goAway.timeLeft}`);
      if (this.resumeHandle) void this.resume("goaway");
    }
    if (m.usageMetadata) {
      const u = m.usageMetadata as { promptTokenCount?: number; responseTokenCount?: number; candidatesTokenCount?: number };
      this.tokens.in = Math.max(this.tokens.in, u.promptTokenCount ?? 0);
      this.tokens.out += u.responseTokenCount ?? u.candidatesTokenCount ?? 0;
    }
    if (m.voiceActivity?.voiceActivityType === "ACTIVITY_START") this.onUserSpeechStart("server");
    if (m.voiceActivity?.voiceActivityType === "ACTIVITY_END") this.onUserSpeechEnd(Date.now(), "server_vad");

    const sc = m.serverContent;
    if (sc) {
      const inTx = sc.inputTranscription;
      if (inTx?.text) {
        if (this.turn.userFinal || this.turn.tFirstAudio) {
          // speech for a new turn (e.g. barge-in) before any VAD marker
          this.onUserSpeechStart("asr");
        }
        this.turn.userText += inTx.text;
        if (inTx.languageCode) this.turn.userLang = inTx.languageCode;
        this.lastInputTxAt = Date.now();
        this.emit({ t: "transcript", sessionId: this.sessionId, role: "user", text: maskText(this.turn.userText.trim()).text, final: false, at: Date.now(), turnId: this.turn.id });
        if (inTx.finished) this.finalizeUser();
      }
      if (sc.interrupted) {
        const id = this.agentTurn?.id ?? this.turn.id;
        this.send({ t: "flush" });
        this.emit({ t: "interrupted", sessionId: this.sessionId, turnId: id, at: Date.now() });
        void deps.audit(this.sessionId, `caller:${this.callerId}`, "turn.interrupted", { turnId: id });
        this.finalizeAgent(true);
      }
      const parts = sc.modelTurn?.parts ?? [];
      for (const p of parts) {
        const data = p.inlineData?.data;
        if (data && p.inlineData?.mimeType?.startsWith("audio/")) this.onAgentAudio(Buffer.from(data, "base64"));
      }
      if (sc.outputTranscription?.text) {
        const t = this.beginAgent();
        t.agentText += sc.outputTranscription.text;
        this.emit({ t: "transcript", sessionId: this.sessionId, role: "agent", text: maskText(t.agentText.trim()).text, final: false, at: Date.now(), turnId: t.id });
      }
      if (sc.turnComplete) {
        this.finalizeAgent(false);
        if (this.tokens.in || this.tokens.out) deps.recordTurn({ turnId: this.turn.id, sessionId: this.sessionId, agent: this.agentKind, inTokens: this.tokens.in, outTokens: this.tokens.out });
        this.send({ t: "state", state: "listening" });
        this.flushInjects();
      }
    }
    if (m.toolCall?.functionCalls?.length) {
      this.beginAgent().toolCalls += m.toolCall.functionCalls.length;
      this.send({ t: "state", state: "thinking" });
      for (const fc of m.toolCall.functionCalls) void this.handleToolCall(fc);
    }
    if (m.toolCallCancellation?.ids) {
      for (const id of m.toolCallCancellation.ids) this.cancelledCalls.add(id);
      void deps.audit(this.sessionId, "system", "tool.cancelled", { ids: m.toolCallCancellation.ids });
    }
  }

  /** First model output for the current turn: close the user turn and pin the agent turn id. */
  private beginAgent(): Turn {
    if (this.agentTurn) return this.agentTurn;
    if (this.turn.userText.trim() && !this.turn.userFinal) this.finalizeUser();
    if (this.turn.agentFinal) this.turn = this.newTurn(); // e.g. agent speaks again after an injected SYSTEM UPDATE
    this.agentTurn = this.turn;
    return this.turn;
  }

  private onAgentAudio(pcm24: Buffer) {
    const t = this.beginAgent();
    if (!t.tFirstAudio) {
      t.tFirstAudio = Date.now();
      this.send({ t: "state", state: "speaking" });
      if (t.tEnd && t.userText.trim()) {
        const ttfa = t.tFirstAudio - t.tEnd;
        if (ttfa >= 0 && ttfa < 15000) {
          this.emit({ t: "latency", sessionId: this.sessionId, turnId: t.id, ttfaMs: ttfa, at: Date.now() });
          this.send({ t: "latency_src", turnId: t.id, src: t.tEndSrc });
        }
      }
    }
    if (this.ws.readyState === 1) this.ws.send(pcm24, { binary: true });
  }

  // ------------------------------------------------------------ tools
  private governCtx(): GovernCtx {
    return {
      sessionId: this.sessionId,
      callerId: this.callerId,
      agent: this.agentKind,
      actor: this.agent.actor,
      boundAccountId: this.info.boundAccountId,
      boundMobileLast4: this.info.boundMobileLast4,
      emit: (e) => this.emit(e),
      notify: (e) => this.send(e),
      userTexts: (n) => {
        const finals = this.history.filter((h) => h.role === "user").map((h) => h.text);
        const cur = this.turn.userText.trim() && !this.turn.userFinal ? [this.turn.userText.trim()] : [];
        return [...finals, ...cur].slice(-n);
      },
      transcript: () => this.history.slice(),
      guard: async (waitMs) => {
        if (this.guardInflight && waitMs > 0) {
          await Promise.race([this.guardInflight, new Promise((r) => setTimeout(r, waitMs))]);
        }
        return this.verdicts.slice();
      },
      inject: (text, respond) => {
        // A spoken platform update must not cut the agent off mid-sentence: queue until its turn completes.
        if (respond && (this.agentTurn || this.activityOpen)) { this.injectQueue.push(text); return; }
        this.sendInject(text, respond);
      },
      currentTurnId: () => this.turn.id,
      stepUp: this.stepUp,
      execute: (name, args) => this.agent.execute(name, args, this.info),
    };
  }

  private injectQueue: string[] = [];
  private sendInject(text: string, respond: boolean) {
    try {
      this.live?.sendClientContent({ turns: [{ role: "user", parts: [{ text }] }], turnComplete: respond });
    } catch (err) {
      console.warn("[voice] inject failed", err);
    }
  }
  private flushInjects() {
    if (!this.injectQueue.length || this.agentTurn || this.activityOpen) return;
    const text = this.injectQueue.splice(0).join("\n");
    setTimeout(() => this.sendInject(text, true), 250);
  }

  private async handleToolCall(fc: FunctionCall) {
    const callId = fc.id ?? `call-${rid(3)}`;
    const name = fc.name ?? "unknown";
    // give ASR a moment to land the caller's last words (used for confirmation checks)
    if (!this.turn.userText.trim() && Date.now() - this.lastInputTxAt > 1500) await new Promise((r) => setTimeout(r, 250));
    let response: Record<string, unknown>;
    this.pendingTools++;
    try {
      response = await governToolCall(this.governCtx(), { id: callId, name, args: (fc.args ?? {}) as Record<string, unknown> });
    } catch (err) {
      response = { status: "error", error: String((err as Error).message) };
    } finally {
      this.pendingTools--;
    }
    if (this.cancelledCalls.has(callId) || this.closed) return;
    try {
      this.live?.sendToolResponse({ functionResponses: [{ id: callId, name, response }] });
    } catch (err) {
      console.warn("[voice] sendToolResponse failed", err);
    }
  }
}

// ------------------------------------------------------------ ws entry
export function handleVoiceSocket(ws: WebSocket, req: IncomingMessage) {
  const url = new URL(req.url ?? "/", "http://x");
  const agent: AgentKind = url.searchParams.get("agent") === "command" ? "command" : "sahayak";
  const scenario = url.searchParams.get("scenario") || undefined;
  const vadParam = url.searchParams.get("vad");
  const vadMode: VadMode = vadParam === "server" || vadParam === "client" ? vadParam : DEFAULT_VAD_MODE;
  let session: VoiceSession | null = null;
  let starting: Promise<void> | null = null;

  const startSession = () => {
    if (starting) return starting;
    session = new VoiceSession(ws, agent, scenario, vadMode);
    const s = session;
    starting = s.start().catch((err) => {
      console.error("[voice] start failed", err);
      if (ws.readyState === 1) ws.send(JSON.stringify({ t: "error", message: `Could not start Gemini Live: ${String(err?.message ?? err).slice(0, 200)}` }));
      try { ws.close(1011, "live start failed"); } catch {}
    });
    return starting;
  };

  ws.on("message", (data, isBinary) => {
    if (isBinary) {
      if (session) session.onAudio(Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer));
      return;
    }
    let msg: { type: string; [k: string]: unknown };
    try { msg = JSON.parse(String(data)); } catch { return; }
    if (msg.type === "start") void startSession();
    else if (msg.type === "ping") ws.send(JSON.stringify({ t: "pong", at: msg.at }));
    else session?.onControl(msg);
  });
  ws.on("close", () => session?.close("client_closed"));
  ws.on("error", () => session?.close("socket_error"));
  // auto-start unless the client asks for manual start
  if (url.searchParams.get("autostart") !== "0") void startSession();
}
