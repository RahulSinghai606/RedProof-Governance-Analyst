// In-process event bus shared by the custom server (WebSocket bridge) and the Next.js API
// routes. The singleton lives on globalThis so it survives Next dev HMR and is shared even
// when the module is loaded twice (once by tsx in server.mjs, once by the Next bundle).
import { EventEmitter } from "node:events";
import type { TraceEvent } from "./trace-types";

export interface BusEnvelope {
  seq: number; // monotonic per process; used as SSE `id:` for dedupe on reconnect
  e: TraceEvent;
}

interface BusState {
  emitter: EventEmitter;
  ring: BusEnvelope[];
  seq: number;
}

const RING_SIZE = 500;
const KEY = Symbol.for("redproof.voice.bus");

function state(): BusState {
  const g = globalThis as unknown as Record<symbol, BusState | undefined>;
  let s = g[KEY];
  if (!s) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(0);
    s = { emitter, ring: [], seq: 0 };
    g[KEY] = s;
  }
  return s;
}

/** Publish a TraceEvent to every subscriber (SSE clients, store aggregators, WS bridge). */
export function publish(e: TraceEvent): BusEnvelope {
  const s = state();
  const env: BusEnvelope = { seq: ++s.seq, e };
  s.ring.push(env);
  if (s.ring.length > RING_SIZE) s.ring.splice(0, s.ring.length - RING_SIZE);
  s.emitter.emit("event", env);
  return env;
}

/** Subscribe to every event. Returns an unsubscribe function. */
export function subscribe(fn: (e: TraceEvent, seq: number) => void): () => void {
  const s = state();
  const h = (env: BusEnvelope) => {
    try {
      fn(env.e, env.seq);
    } catch (err) {
      console.error("[bus] subscriber error", err);
    }
  };
  s.emitter.on("event", h);
  return () => s.emitter.off("event", h);
}

/** Last ≤500 events (optionally only those after `sinceSeq`) for late subscribers. */
export function recent(sinceSeq = 0): BusEnvelope[] {
  const s = state();
  return sinceSeq > 0 ? s.ring.filter((x) => x.seq > sinceSeq) : s.ring.slice();
}

export function currentSeq(): number {
  return state().seq;
}
