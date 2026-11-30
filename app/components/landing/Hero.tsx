"use client";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { useCallback, useEffect, useRef, useState } from "react";
import { Arrow, EASE, MaskedWords } from "./motion";

const TUBES_URL = "https://cdn.jsdelivr.net/npm/threejs-components@0.0.19/build/cursors/tubes1.min.js";

/** Curated Google-palette light sets. Clicking the hero cycles through them in order. */
const PALETTES: { name: string; tubes: string[]; lights: string[] }[] = [
  { name: "Google", tubes: ["#4285F4", "#EA4335", "#FBBC04"], lights: ["#34A853", "#4285F4", "#EA4335", "#FBBC04"] },
  { name: "Gemini", tubes: ["#4285F4", "#9B72CB", "#D96570"], lights: ["#4285F4", "#9B72CB", "#D96570", "#A8C7FA"] },
  { name: "Cloud", tubes: ["#34A853", "#4285F4", "#A8C7FA"], lights: ["#34A853", "#4285F4", "#6DD58C", "#A8C7FA"] },
  { name: "Signal", tubes: ["#FBBC04", "#EA4335", "#F28B82"], lights: ["#FBBC04", "#EA4335", "#FDD663", "#4285F4"] },
];

interface TubesApp {
  tubes: { setColors: (c: string[]) => void; setLightsColors: (c: string[]) => void };
  dispose?: () => void;
}

// Keeps the CDN module out of Turbopack/webpack: the specifier is only known at runtime.
const importUrl = new Function("u", "return import(u)") as (u: string) => Promise<{ default: (el: HTMLCanvasElement, o: unknown) => TubesApp }>;

function useTubes(canvas: React.RefObject<HTMLCanvasElement | null>) {
  const app = useRef<TubesApp | null>(null);
  const [loaded, setState] = useState<"idle" | "ready" | "static">("idle");
  const reduce = useReducedMotion();
  const state = reduce ? "static" : loaded;

  useEffect(() => {
    if (reduce) return;
    let cancelled = false;
    let idle = 0;
    const boot = async () => {
      try {
        const mod = await importUrl(TUBES_URL);
        if (cancelled || !canvas.current) return;
        const p = PALETTES[0];
        app.current = mod.default(canvas.current, { tubes: { colors: p.tubes, lights: { intensity: 200, colors: p.lights } } });
        // two frames so the first render lands before the fade-in
        requestAnimationFrame(() => requestAnimationFrame(() => !cancelled && setState("ready")));
      } catch {
        if (!cancelled) setState("static");
      }
    };
    // lazy: after first paint and when the main thread is idle
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (w.requestIdleCallback) idle = w.requestIdleCallback(() => void boot(), { timeout: 1200 });
    else idle = window.setTimeout(() => void boot(), 300);
    return () => {
      cancelled = true;
      if (w.cancelIdleCallback) w.cancelIdleCallback(idle);
      else clearTimeout(idle);
      try {
        app.current?.dispose?.();
      } catch {
        /* the module may already have torn down its renderer */
      }
      app.current = null;
    };
  }, [canvas, reduce]);

  return { app, state };
}

export function Hero() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { app, state } = useTubes(canvas);
  const [pi, setPi] = useState(0);
  const reduce = useReducedMotion();

  const cycle = useCallback(() => {
    setPi((i) => {
      const n = (i + 1) % PALETTES.length;
      const p = PALETTES[n];
      app.current?.tubes.setColors(p.tubes);
      app.current?.tubes.setLightsColors(p.lights);
      return n;
    });
  }, [app]);

  const onHeroClick = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest("a,button")) return;
    cycle();
  };

  const rise = (d: number) =>
    reduce ? {} : { initial: { opacity: 0, y: 16 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.8, ease: EASE, delay: d } };

  const pal = PALETTES[pi];

  return (
    <section className="lp-hero" onClick={onHeroClick} aria-labelledby="hero-title">
      <div className="lp-hero-canvas" data-state={state} aria-hidden>
        {state !== "static" && <canvas ref={canvas} />}
      </div>
      <div className="lp-hero-glow" aria-hidden />
      <div className="lp-hero-scrim" aria-hidden />

      <div className="lp-wrap lp-hero-content" id="main">
        <motion.span className="lp-hero-chip" {...rise(0)}>
          <i aria-hidden>
            <b style={{ background: "#4285F4" }} />
            <b style={{ background: "#EA4335" }} />
            <b style={{ background: "#FBBC04" }} />
            <b style={{ background: "#34A853" }} />
          </i>
          Build with Google Gemini 2026 · PS04
        </motion.span>
        <h1 id="hero-title" className="lp-display lp-hero-title">
          <MaskedWords text="Every word. Every action. Governed." delay={0.12} />
        </h1>
        <motion.p className="lp-lede lp-hero-lede" {...rise(0.5)}>
          Gemini Live voice agents that speak Hinglish, Tamil and English, with a policy check on every action, risk read from the caller&rsquo;s voice, human approvals and a
          tamper-evident audit trail.
        </motion.p>
        <motion.div className="lp-hero-ctas" {...rise(0.62)}>
          <Link href="/overview" prefetch={false} className="lp-btn lp-btn-fill lp-btn-cta">
            Open the console <Arrow />
          </Link>
          <a href="#how" className="lp-btn lp-btn-ghost">
            Watch a governed call
          </a>
        </motion.div>
      </div>

      <motion.div className="lp-wrap lp-hero-foot" {...rise(0.8)}>
        <div className="lp-trust">
          <b className="lp-trust-label">Runs on</b>
          <span>Gemini Live</span>
          <span>Vertex AI</span>
          <span>Agent Engine</span>
          <span>Gemini Enterprise</span>
          <span>Cloud Run (asia-south1)</span>
        </div>
        {state === "ready" && (
          <button type="button" className="lp-swatch-btn" onClick={cycle} aria-label={`Change the light. Current palette: ${pal.name}`}>
            <i aria-hidden>
              {pal.tubes.map((c, i) => (
                <b key={i} style={{ background: c }} />
              ))}
            </i>
            Click anywhere to change the light
          </button>
        )}
      </motion.div>
    </section>
  );
}
