// GET /api/stream — Server-Sent Events of every TraceEvent on the bus.
// Replays the ring buffer (last ≤500 events, or those after ?since= / Last-Event-ID) so late
// subscribers see recent context, then streams live. Each frame carries `id: <busSeq>`.
import { currentSeq, recent, subscribe } from "@/lib/bus";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  getStore(); // make sure the store + ambient simulator are running
  const url = new URL(req.url);
  const since = Number(url.searchParams.get("since") ?? req.headers.get("last-event-id") ?? 0) || 0;
  const enc = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const write = (s: string) => {
        if (closed) return;
        try {
          controller.enqueue(enc.encode(s));
        } catch {
          cleanup();
        }
      };
      write(`retry: 2000\n: redproof stream\n\n`);
      for (const env of recent(since)) write(`id: ${env.seq}\ndata: ${JSON.stringify(env.e)}\n\n`);
      write(`event: ready\ndata: {"seq":${currentSeq()}}\n\n`);
      const unsub = subscribe((e, seq) => write(`id: ${seq}\ndata: ${JSON.stringify(e)}\n\n`));
      const hb = setInterval(() => write(`: hb ${Date.now()}\n\n`), 15_000);
      cleanup = () => {
        if (closed) return;
        closed = true;
        unsub();
        clearInterval(hb);
        try {
          controller.close();
        } catch {}
      };
      req.signal.addEventListener("abort", cleanup);
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
