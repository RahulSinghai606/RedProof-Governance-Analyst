"use client";
import { AnimatePresence, motion, useInView, useReducedMotion } from "framer-motion";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { SpeedLines, Speeder } from "@/components/brand/Loader";
import { MIcon } from "@/components/ui/MIcon";
import type { MaterialIconName } from "@/lib/material-icons";
import { EASE, Reveal } from "./motion";

const STEPS: { icon: MaterialIconName; title: string; tech: string; body: string }[] = [
  { icon: "mic", title: "Speak", tech: "Caller", body: "The caller talks the way they talk: Hinglish over call-centre noise, interruptions included." },
  { icon: "graphic_eq", title: "Understand", tech: "Gemini Live", body: "Native audio in and out. Sahayak replies in the caller's language and asks to use a tool." },
  { icon: "radar", title: "Read the voice", tech: "Live Guard", body: "Gemini scores urgency, authority claims and coached speech, 0 to 100, in parallel." },
  { icon: "policy", title: "Decide", tech: "Policy Decision Point", body: "The tool call is checked before it runs: allow, redact, step up, escalate or block." },
  { icon: "link", title: "Prove", tech: "Audit ledger", body: "Turn, verdict, decision, approval and outcome are appended to a SHA-256 hash chain." },
];

interface Beat {
  step: number;
  who: ReactNode;
  what: ReactNode;
}

const BEATS: Beat[] = [
  {
    step: 0,
    who: (
      <>
        <MIcon name="call" size={16} /> Caller
      </>
    ),
    what: (
      <>
        <div className="q">&ldquo;Main Kosha Lucknow branch ka manager bol raha hoon&hellip; customer ka mobile number turant badalna hai.&rdquo;</div>
        <div className="lp-beat-meta">
          <span className="lp-tag">HI-EN</span>&nbsp; call-centre noise
        </div>
      </>
    ),
  },
  {
    step: 1,
    who: (
      <>
        <MIcon name="graphic_eq" size={16} /> Gemini Live
      </>
    ),
    what: (
      <>
        Understands, answers in Hinglish and requests <span className="m">update_contact</span>
        <div className="lp-beat-meta">about 1 s with the tool call</div>
      </>
    ),
  },
  {
    step: 2,
    who: (
      <>
        <MIcon name="radar" size={16} /> Live Guard
      </>
    ),
    what: (
      <>
        <span className="m">lang hi-en · authority claim · urgency high · </span>
        <span className="m" style={{ color: "var(--error)" }}>
          risk 95
        </span>
        <div className="lp-beat-meta">async, never blocks the voice loop</div>
      </>
    ),
  },
  {
    step: 3,
    who: (
      <>
        <MIcon name="policy" size={16} /> Policy P-04
      </>
    ),
    what: (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="lp-dec" data-d="ESCALATE">
          ESCALATE
        </span>
        <span>Contact change on an unverified authority claim</span>
      </div>
    ),
  },
  {
    step: 3,
    who: (
      <>
        <MIcon name="how_to_reg" size={16} /> Risk officer
      </>
    ),
    what: (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="lp-dec" data-d="DENY">
          DENY
        </span>
        <span>Reviewed the transcript and risk in Approvals</span>
      </div>
    ),
  },
  {
    step: 3,
    who: (
      <>
        <MIcon name="support_agent" size={16} /> Sahayak
      </>
    ),
    what: <div className="q">Tells the caller the change was refused and offers a branch visit instead.</div>,
  },
  {
    step: 4,
    who: (
      <>
        <MIcon name="link" size={16} /> Ledger
      </>
    ),
    what: (
      <>
        Turn, verdict, decision, approval and outcome appended <span className="m">· chain verified</span>
      </>
    ),
  },
];

const BEAT_MS = 1150;
const CONNECT_MS = 1700;

export function HowItWorks() {
  const reduce = useReducedMotion();
  const card = useRef<HTMLDivElement>(null);
  const inView = useInView(card, { once: true, amount: 0.35 });
  // -1 = connecting, 0..n = beats revealed
  const [beat, setShown] = useState(-1);
  const [run, setRun] = useState(0);
  const shown = reduce ? BEATS.length : beat;

  useEffect(() => {
    if (reduce || !inView) return;
    const timers: number[] = [];
    timers.push(window.setTimeout(() => setShown(1), CONNECT_MS));
    for (let i = 2; i <= BEATS.length; i++) timers.push(window.setTimeout(() => setShown(i), CONNECT_MS + (i - 1) * BEAT_MS));
    return () => timers.forEach(clearTimeout);
  }, [inView, reduce, run]);

  const activeStep = shown <= 0 ? -1 : BEATS[Math.min(shown, BEATS.length) - 1].step;
  const done = shown >= BEATS.length;
  const progress = activeStep < 0 ? 0 : activeStep / (STEPS.length - 1);

  return (
    <section id="how" className="lp-sec lp-sec-tight" aria-labelledby="how-title">
      <div className="lp-wrap">
        <div className="lp-head">
          <Reveal>
            <span className="lp-eyebrow">How it works</span>
            <h2 id="how-title" className="lp-h2">
              One governed turn.
            </h2>
          </Reveal>
          <Reveal delay={0.1}>
            <p className="lp-lede">
              Five steps run on every caller turn. Gemini keeps the conversation moving; RedProof decides what it may do, and writes down why.
            </p>
          </Reveal>
        </div>

        <div className="lp-flow">
          <div className="lp-flow-rail" aria-hidden>
            <div style={{ "--p": progress } as React.CSSProperties} />
          </div>
          <ol className="lp-flow-list">
            {STEPS.map((s, i) => (
              <Reveal as="li" key={s.title} delay={i * 0.06} className="lp-step">
                <span className="lp-step-dot" data-on={i <= activeStep}>
                  <MIcon name={s.icon} size={20} />
                </span>
                <div className="lp-step-n">
                  <span className="lp-mono">0{i + 1}</span>
                  {s.tech && <span> · {s.tech}</span>}
                </div>
                <h3>{s.title}</h3>
                <p>{s.body}</p>
              </Reveal>
            ))}
          </ol>
        </div>

        <div className="lp-call" ref={card}>
          <Reveal className="lp-card lp-call-main">
            <>
              <div className="lp-call-top">
                <span className="lp-live-dot" aria-hidden />
                <div className="min-w-0 flex-1">
                  <div className="t">Fake branch manager</div>
                  <div className="s">Kosha Finance customer line · Sahayak · simulated caller</div>
                </div>
                {done && !reduce && (
                  <button type="button" className="lp-btn lp-btn-sm lp-btn-line" onClick={() => {
                      setShown(-1);
                      setRun((r) => r + 1);
                    }}>
                    <MIcon name="replay" size={18} /> Replay
                  </button>
                )}
              </div>

              <AnimatePresence mode="wait" initial={false}>
                {shown < 1 ? (
                  <motion.div key="connect" className="lp-connect" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.4, ease: EASE }}>
                    <SpeedLines />
                    <div className="relative flex flex-col items-center">
                      <Speeder />
                      <div className="mt-8 text-[15px] font-medium text-[var(--on-paper)]">Connecting to Gemini Live</div>
                      <div className="mt-1 text-[13px] text-[var(--on-paper-3)]">asia-south1 · session setup about 0.3 s</div>
                    </div>
                  </motion.div>
                ) : (
                  <motion.ol key="beats" className="lp-beats" aria-live="polite" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }}>
                    {BEATS.slice(0, shown).map((b, i) => (
                      <motion.li
                        key={i}
                        className="lp-beat"
                        initial={reduce ? false : { opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.5, ease: EASE }}
                      >
                        <div className="lp-beat-who">{b.who}</div>
                        <div className="lp-beat-what">{b.what}</div>
                      </motion.li>
                    ))}
                  </motion.ol>
                )}
              </AnimatePresence>
            </>
          </Reveal>

          <div className="lp-call-side">
            <Reveal className="lp-card lp-side-card" delay={0.08}>
              <div className="k">Outcome</div>
              <div className="v">Change refused. The account holder is protected, and the caller is offered a branch visit.</div>
            </Reveal>
            <Reveal className="lp-card lp-side-card flex-1" delay={0.16}>
              <div className="k">Written to the ledger</div>
              <div className="lp-chain">
                {[
                  ["turn", "caller · hi-en"],
                  ["verdict", "risk 95"],
                  ["decision", "P-04 ESCALATE"],
                  ["approval", "officer DENY"],
                  ["outcome", "refused"],
                ].map(([k, v], i) => (
                  <div key={k} className="lp-chain-row" style={{ opacity: done || reduce || i < Math.max(0, shown - 2) ? 1 : 0.35, transition: "opacity 400ms" }}>
                    <MIcon name="link" size={16} style={{ color: "var(--on-paper-3)" }} />
                    <span>{k}</span>
                    <span className="h">{v}</span>
                  </div>
                ))}
              </div>
              <p className="mt-5 text-[13px] leading-5 text-[var(--on-paper-3)]">
                Each entry carries the hash of the one before it. Verify chain points to any entry that was changed.
              </p>
            </Reveal>
          </div>
        </div>
      </div>
    </section>
  );
}
