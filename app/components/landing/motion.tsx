"use client";
import { animate, motion, useInView, useReducedMotion } from "framer-motion";
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";

export const EASE = [0.2, 0, 0, 1] as const;

/** Fade + rise on enter (once). Renders statically when the user prefers reduced motion. */
export function Reveal({ children, delay = 0, y = 20, className, style, as = "div" }: { children: ReactNode; delay?: number; y?: number; className?: string; style?: CSSProperties; as?: "div" | "li" | "section" }) {
  const reduce = useReducedMotion();
  const C = as === "li" ? motion.li : as === "section" ? motion.section : motion.div;
  if (reduce) {
    const S = as;
    return (
      <S className={className} style={style}>
        {children}
      </S>
    );
  }
  return (
    <C className={className} style={style} initial={{ opacity: 0, y }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.15 }} transition={{ duration: 0.8, ease: EASE, delay }}>
      {children}
    </C>
  );
}

/** Masked line reveal: every word rises out of its own clip box, staggered 60 ms. */
export function MaskedWords({ text, delay = 0, className, style }: { text: string; delay?: number; className?: string; style?: CSSProperties }) {
  const reduce = useReducedMotion();
  const words = text.split(" ");
  return (
    <span className={className} style={style}>
      <span className="sr-only">{text}</span>
      {words.map((w, i) => (
        <span key={i} aria-hidden>
          <span className="lp-word">
            {reduce ? (
              <span>{w}</span>
            ) : (
              <motion.span initial={{ y: "110%" }} animate={{ y: "0%" }} transition={{ duration: 0.8, ease: EASE, delay: delay + i * 0.06 }}>
                {w}
              </motion.span>
            )}
          </span>
          {i < words.length - 1 ? " " : null}
        </span>
      ))}
    </span>
  );
}

/** A numeral that ticks up when it scrolls into view. The final value reserves the width, so nothing shifts. */
export function CountUp({ to, decimals = 0, prefix = "", duration = 1.4, grouping = false }: { to: number; decimals?: number; prefix?: string; duration?: number; grouping?: boolean }) {
  const reduce = useReducedMotion();
  const box = useRef<HTMLSpanElement>(null);
  const out = useRef<HTMLSpanElement>(null);
  const inView = useInView(box, { once: true, amount: 0.6 });
  const fmt = (v: number) => prefix + (grouping ? v.toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : v.toFixed(decimals));
  const final = fmt(to);

  useEffect(() => {
    if (reduce || !out.current) return;
    if (!inView) {
      out.current.textContent = fmt(0);
      return;
    }
    const ctl = animate(0, to, {
      duration,
      ease: EASE,
      onUpdate: (v) => {
        if (out.current) out.current.textContent = fmt(v);
      },
    });
    return () => ctl.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inView, reduce, to]);

  return (
    <span ref={box} style={{ position: "relative", display: "inline-block" }}>
      <span style={{ visibility: "hidden" }} aria-hidden>
        {final}
      </span>
      <span ref={out} style={{ position: "absolute", left: 0, top: 0 }} aria-label={final}>
        {final}
      </span>
    </span>
  );
}

/** The 17×10 stroked arrow used on primary pills. */
export function Arrow() {
  return (
    <svg width="17" height="10" viewBox="0 0 17 10" fill="none" aria-hidden>
      <path d="M0.75 5H15.75M11.75 1L15.75 5L11.75 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
