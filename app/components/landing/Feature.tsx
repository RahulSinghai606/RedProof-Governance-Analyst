"use client";
import Link from "next/link";
import { motion, useInView, useReducedMotion, useScroll, useTransform } from "framer-motion";
import { useRef } from "react";
import { MIcon } from "@/components/ui/MIcon";
import { Arrow, CountUp, EASE, Reveal } from "./motion";

const SPECS: [string, string][] = [
  ["End of speech → first audio", "521–605 ms"],
  ["Tamil / Tanglish turn", "912 ms"],
  ["Turns with 1–2 tool calls", "1.05–1.48 s"],
  ["Barge-in → playback flushed", "36–40 ms"],
  ["Gemini Live session setup", "~0.3 s"],
];

// deterministic waveform heights (no Math.random, so SSR and client agree)
const wave = (n: number, seed: number, env: (t: number) => number) =>
  Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1);
    const v = 0.5 + 0.5 * Math.sin(i * 1.7 + seed) * Math.cos(i * 0.63 + seed * 2.1);
    return Math.max(0.08, Math.min(1, (0.25 + 0.75 * v) * env(t)));
  });

// x axis: 0..1 of the lane width. End of speech sits at 38%; one second spans 50%.
const X0 = 0.38;
const SEC = 0.5;
const x = (s: number) => X0 + s * SEC;

const CALLER = wave(34, 1.3, (t) => Math.sin(Math.PI * Math.min(1, t * 1.05)) ** 0.6);
const AGENT = wave(24, 4.2, (t) => (t < 0.15 ? t / 0.15 : 1) * (1 - t * 0.35));

function TurnVisual() {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.4 });
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] });
  const py = useTransform(scrollYProgress, [0, 1], reduce ? [0, 0] : [20, -20]);
  const on = reduce || inView;

  return (
    <div ref={ref} className="lp-block lp-visual" role="img" aria-label="Anatomy of one measured turn: the caller stops speaking, Sahayak's first audio arrives 521 milliseconds later, and Live Guard's verdict runs alongside without blocking the voice loop.">
      <div className="lp-visual-grid" aria-hidden />
      <motion.div className="lp-visual-inner" style={{ y: py }} aria-hidden>
        <div className="lp-visual-head">
          <span>Anatomy of one measured turn</span>
          <span className="lp-mono">asia-south1</span>
        </div>

        <div className="lp-lanes">
          {/* caller */}
          <div className="lp-lane" style={{ top: "14%" }}>
            <span className="lp-lane-name">Caller · Hinglish</span>
            <div className="lp-bars" style={{ right: `${(1 - X0) * 100}%` }}>
              {CALLER.map((h, i) => (
                <motion.i
                  key={i}
                  style={{ height: `${h * 100}%`, background: "rgba(168,199,250,.75)" }}
                  initial={reduce ? false : { scaleY: 0.1, opacity: 0.4 }}
                  animate={on ? { scaleY: 1, opacity: 1 } : undefined}
                  transition={{ duration: 0.5, ease: EASE, delay: i * 0.018 }}
                />
              ))}
            </div>
          </div>

          {/* agent */}
          <div className="lp-lane" style={{ top: "40%" }}>
            <span className="lp-lane-name">Sahayak · Gemini Live</span>
            <div className="lp-bars" style={{ left: `${x(0.521) * 100}%`, right: 0 }}>
              {AGENT.map((h, i) => (
                <motion.i
                  key={i}
                  style={{ height: `${h * 100}%`, background: "#F8FAFD" }}
                  initial={reduce ? false : { scaleY: 0, opacity: 0 }}
                  animate={on ? { scaleY: 1, opacity: 1 } : undefined}
                  transition={{ duration: 0.45, ease: EASE, delay: 1.0 + i * 0.03 }}
                />
              ))}
            </div>
          </div>

          {/* live guard, async */}
          <div className="lp-lane" style={{ top: "64%" }}>
            <span className="lp-lane-name">Live Guard · Gemini 3.5 Flash</span>
            <motion.div
              className="lp-guard-bar"
              style={{ left: `${x(0) * 100}%`, right: "-8%", transformOrigin: "left center" }}
              initial={reduce ? false : { scaleX: 0, opacity: 0 }}
              animate={on ? { scaleX: 1, opacity: 1 } : undefined}
              transition={{ duration: 1.6, ease: EASE, delay: 0.7 }}
            >
              verdict in 3–5 s, in parallel
            </motion.div>
          </div>

          {/* markers */}
          <div className="lp-marker" style={{ left: `${x(0) * 100}%` }}>
            <span>end of speech</span>
          </div>
          <div className="lp-marker" style={{ left: `${x(0.521) * 100}%`, background: "rgba(248,250,253,.5)" }}>
            <span style={{ color: "var(--on-ink)" }}>first audio</span>
          </div>
          <motion.div
            className="lp-bracket lp-mono"
            style={{ left: `${x(0) * 100}%`, width: `${0.521 * SEC * 100}%`, top: "27%" }}
            initial={reduce ? false : { opacity: 0 }}
            animate={on ? { opacity: 1 } : undefined}
            transition={{ duration: 0.6, ease: EASE, delay: 0.9 }}
          >
            521 ms
          </motion.div>
        </div>

        <div className="lp-visual-foot">
          <div>
            <div className="k">Policy-checked</div>
            <div className="v">100%</div>
          </div>
          <div>
            <div className="k">Barge-in</div>
            <div className="v">36–40 ms</div>
          </div>
          <div>
            <div className="k">Via Cloud Run</div>
            <div className="v">~900 ms</div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

export function Feature() {
  return (
    <section className="lp-sec lp-dark lp-feature" aria-labelledby="feature-title">
      <div className="lp-wrap">
        <div className="lp-head">
          <Reveal>
            <span className="lp-eyebrow">Performance</span>
            <h2 id="feature-title" className="lp-h2">
              Fast enough to talk. Strict enough to audit.
            </h2>
          </Reveal>
          <Reveal delay={0.1}>
            <p className="lp-lede">
              Governance sits beside the voice loop, not in front of it. Callers hear an answer in about half a second; the risk verdict and the ledger catch up in parallel.
            </p>
          </Reveal>
        </div>

        <div className="lp-two">
          <Reveal className="lp-block lp-spec-card">
            <span className="lp-spec-label">End of speech to first agent audio</span>
            <div className="lp-giant">
              <CountUp to={0.52} decimals={2} />
              <small>s</small>
            </div>
            <p className="lp-spec-body">
              Measured against Vertex AI with synthesized Hinglish, Hindi and Tamil speech: 521–605 ms locally, about 900 ms through the deployed Cloud Run service over wss.
            </p>
            <div className="lp-specs">
              {SPECS.map(([k, v]) => (
                <div key={k} className="lp-spec-row">
                  <span>{k}</span>
                  <span>{v}</span>
                </div>
              ))}
            </div>
            <div className="lp-spec-foot">
              <Link href="/performance" className="lp-btn lp-btn-quiet">
                See performance <Arrow />
              </Link>
              <p>
                <MIcon name="info" size={14} style={{ verticalAlign: "-2px", marginRight: 4 }} />
                Reproduce with <span className="lp-mono">lib/voice/selftest.ts</span>
              </p>
            </div>
          </Reveal>
          <Reveal delay={0.1} className="min-w-0">
            <TurnVisual />
          </Reveal>
        </div>
      </div>
    </section>
  );
}
