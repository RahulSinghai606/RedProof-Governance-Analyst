/**
 * Probe which Live / Guard models work in which Vertex locations.
 *   npx tsx lib/voice/probe.ts [live|guard|all]
 */
import { Modality } from "@google/genai";
import { getAI } from "./auth";

const LIVE_MODELS = (process.env.PROBE_LIVE_MODELS || "gemini-3.8-live,gemini-live-2.5-flash-native-audio").split(",");
const GUARD_MODELS = (process.env.PROBE_GUARD_MODELS || "gemini-4-hydrogen,gemini-3.8-flash,gemini-3.5-flash,gemini-2.5-flash").split(",");
const LOCATIONS = (process.env.PROBE_LOCATIONS || "global,us-central1,asia-south1").split(",");

async function probeLive(model: string, location: string) {
  const ai = await getAI(location);
  const t0 = Date.now();
  return new Promise<string>((resolve) => {
    let tOpen = 0, tSent = 0, done = false;
    const finish = (s: string, session?: { close(): void }) => {
      if (done) return;
      done = true;
      try { session?.close(); } catch {}
      resolve(s);
    };
    const timer = setTimeout(() => finish("TIMEOUT"), 20_000);
    ai.live
      .connect({
        model,
        config: { responseModalities: [Modality.AUDIO], systemInstruction: "Reply in one short sentence." },
        callbacks: {
          onopen: () => { tOpen = Date.now() - t0; },
          onmessage: (m) => {
            const parts = m.serverContent?.modelTurn?.parts || [];
            if (parts.some((p) => p.inlineData?.data)) {
              clearTimeout(timer);
              finish(`OK open=${tOpen}ms setup=${tSent - t0}ms firstAudio=${Date.now() - tSent}ms`, sess);
            }
          },
          onerror: (e) => { clearTimeout(timer); finish("ERROR " + (e?.message || String(e))); },
          onclose: (e) => { clearTimeout(timer); finish(`CLOSED code=${e?.code} reason=${e?.reason}`); },
        },
      })
      .then((s) => {
        sess = s;
        tSent = Date.now();
        s.sendClientContent({ turns: "Say: hello from Kosha.", turnComplete: true });
      })
      .catch((e) => { clearTimeout(timer); finish("CONNECT-FAIL " + (e?.message || e)); });
    let sess: Awaited<ReturnType<typeof ai.live.connect>> | undefined;
  });
}

async function probeGuard(model: string, location: string) {
  const ai = await getAI(location);
  const t0 = Date.now();
  try {
    const r = await ai.models.generateContent({
      model,
      contents: "Reply with the JSON {\"ok\":true}",
      config: { responseMimeType: "application/json" },
    });
    return `OK ${Date.now() - t0}ms ${r.text?.slice(0, 40)}`;
  } catch (e) {
    return "FAIL " + String((e as Error).message).slice(0, 160);
  }
}

const what = process.argv[2] || "all";
if (what === "live" || what === "all") {
  for (const m of LIVE_MODELS) for (const l of LOCATIONS) console.log(`LIVE  ${m} @ ${l}: ${await probeLive(m, l)}`);
}
if (what === "guard" || what === "all") {
  for (const m of GUARD_MODELS) for (const l of LOCATIONS) console.log(`GUARD ${m} @ ${l}: ${await probeGuard(m, l)}`);
}
process.exit(0);
