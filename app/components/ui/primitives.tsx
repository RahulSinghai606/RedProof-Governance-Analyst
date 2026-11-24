"use client";
import { useEffect, useRef, useState } from "react";
import type { Decision, Lang } from "@/lib/trace-types";
import { DECISION_META, LANG_META, SEVERITY_META, type Severity } from "@/lib/domain";
import { cn, relTime } from "@/lib/format";
import { IconX } from "./icons";

/** Smooth number ticker (eases between values). */
export function Ticker({ value, format = (v) => Math.round(v).toLocaleString("en-IN"), duration = 650, className }: { value: number; format?: (v: number) => string; duration?: number; className?: string }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  const shownRef = useRef(value);
  useEffect(() => {
    if (!Number.isFinite(value)) {
      shownRef.current = value;
      setShown(value);
      return;
    }
    from.current = Number.isFinite(shownRef.current) ? shownRef.current : value;
    const start = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / duration);
      const e = 1 - Math.pow(1 - k, 3);
      const v = from.current + (value - from.current) * e;
      shownRef.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return <span className={cn("tnum", className)}>{Number.isFinite(shown) ? format(shown) : "—"}</span>;
}

/** Relative time that re-renders itself; safe across SSR (suppressHydrationWarning). */
export function RelTime({ ts, className }: { ts: number; className?: string }) {
  const [, force] = useState(0);
  useEffect(() => {
    const t = setInterval(() => force((x) => x + 1), 5000);
    return () => clearInterval(t);
  }, []);
  return (
    <span className={className} suppressHydrationWarning title={new Date(ts).toISOString()}>
      {relTime(ts)}
    </span>
  );
}

export function DecisionBadge({ d, size = "md" }: { d: Decision; size?: "sm" | "md" }) {
  const m = DECISION_META[d];
  return <span className={cn("badge badge-dot", m.cls, size === "sm" && "!h-[18px] !px-1.5 !text-[10.5px]")}>{d.replace("_", "-")}</span>;
}

export function SeverityBadge({ s }: { s: Severity }) {
  return <span className={cn("badge", SEVERITY_META[s].cls)}>{SEVERITY_META[s].label}</span>;
}

export function LangTag({ lang }: { lang: Lang }) {
  return (
    <span className="tag mono" title={LANG_META[lang]?.label}>
      {LANG_META[lang]?.short ?? lang}
    </span>
  );
}

export function SimTag({ sessionId, source }: { sessionId?: string; source?: string }) {
  const sim = source ? source !== "live" : sessionId ? !isLive(sessionId) : false;
  if (!sim) return null;
  const rt = sessionId?.startsWith("rt-") || source === "redteam";
  const seed = sessionId?.startsWith("hist-") || source === "seed";
  return (
    <span className="tag-sim" title={rt ? "Red-team campaign call (simulated)" : seed ? "Seeded historical data" : "Simulated caller — not production traffic"}>
      {rt ? "RT·SIM" : seed ? "SEED" : "SIM"}
    </span>
  );
}
export const isLive = (sessionId: string) => !sessionId.startsWith("sim-") && !sessionId.startsWith("rt-") && !sessionId.startsWith("hist-") && sessionId !== "gov";

export function riskTone(r: number) {
  return r >= 85 ? "var(--block)" : r >= 65 ? "var(--orange)" : r >= 40 ? "var(--escalate)" : "var(--allow)";
}
export function RiskPill({ risk, className }: { risk: number; className?: string }) {
  const c = riskTone(risk);
  return (
    <span className={cn("inline-flex items-center gap-1.5 tnum text-[12px] font-semibold", className)} style={{ color: c }}>
      <span className="relative inline-block h-[5px] w-[28px] overflow-hidden rounded-full" style={{ background: "var(--surface-3)" }}>
        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.max(4, risk)}%`, background: c }} />
      </span>
      {Math.round(risk)}
    </span>
  );
}

export function Hash({ h, n = 10, className }: { h: string; n?: number; className?: string }) {
  return (
    <span className={cn("mono text-[11.5px] text-fg-3", className)} title={h}>
      {h.slice(0, n)}
    </span>
  );
}

export function PageHeader({ title, sub, actions, eyebrow }: { title: string; sub?: React.ReactNode; actions?: React.ReactNode; eyebrow?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1.5 flex items-center gap-2">{eyebrow}</div>}
        <h1 className="text-[20px] font-semibold tracking-[-0.015em] text-fg">{title}</h1>
        {sub && <p className="mt-1 max-w-[760px] text-[13px] text-fg-3">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, sub, actions, children, className, bodyClass, id }: { title?: React.ReactNode; sub?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string; bodyClass?: string; id?: string }) {
  return (
    <section className={cn("card flex flex-col", className)} id={id}>
      {(title || actions) && (
        <header className="card-h">
          <div className="flex min-w-0 flex-1 items-baseline gap-2">
            {title && <h2 className="card-t truncate">{title}</h2>}
            {sub && <span className="card-sub truncate">{sub}</span>}
          </div>
          {actions && <div className="flex flex-none items-center gap-1.5">{actions}</div>}
        </header>
      )}
      <div className={cn("min-h-0 flex-1", bodyClass ?? "p-4")}>{children}</div>
    </section>
  );
}

export function Empty({ icon, title, body, action }: { icon?: React.ReactNode; title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-10 text-center">
      {icon && <div className="mb-1 grid h-10 w-10 place-items-center rounded-[10px] border border-border bg-surface-2 text-fg-3">{icon}</div>}
      <div className="text-[13px] font-semibold text-fg-2">{title}</div>
      {body && <div className="max-w-[320px] text-[12px] text-fg-3">{body}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton", className)} />;
}

export function Drawer({ open, onClose, title, sub, children, footer, width }: { open: boolean; onClose: () => void; title: React.ReactNode; sub?: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode; width?: number }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <>
      <div className="overlay" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true" style={width ? { width: `min(${width}px, 100vw)` } : undefined}>
        <header className="flex items-start gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-semibold text-fg">{title}</div>
            {sub && <div className="mt-1 text-[12px] text-fg-3">{sub}</div>}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close" autoFocus>
            <IconX />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <footer className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">{footer}</footer>}
      </aside>
    </>
  );
}

export function KV({ k, v, mono }: { k: string; v: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <span className="text-[12px] text-fg-3">{k}</span>
      <span className={cn("min-w-0 truncate text-right text-[12.5px] text-fg-2", mono && "mono text-[11.5px]")}>{v}</span>
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: React.ReactNode }[]; label?: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Meter({ value, color, className }: { value: number; color: string; className?: string }) {
  return (
    <div className={cn("bar", className)}>
      <span style={{ width: `${Math.max(0, Math.min(100, value * 100))}%`, background: color }} />
    </div>
  );
}

export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((es) => setW(Math.floor(es[0].contentRect.width)));
    ro.observe(el);
    setW(Math.floor(el.getBoundingClientRect().width));
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Ticks once a second (for SLA countdowns). */
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}
