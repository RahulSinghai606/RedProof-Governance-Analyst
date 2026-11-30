"use client";
// Shared UI primitives — design system v2 (docs/DESIGN.md: Material 3 · Google Sans · Google palette).
// Every export keeps its v1 name and props (other pages depend on them); new props are optional.
import { useEffect, useRef, useState } from "react";
import type { Decision, Lang } from "@/lib/trace-types";
import { DECISION_META, LANG_META, SEVERITY_META, type Severity } from "@/lib/domain";
import { cn, relTime } from "@/lib/format";
import { MIcon } from "./MIcon";
import type { MaterialIconName } from "@/lib/material-icons";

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

// ------------------------------------------------------------------ tonal chips
export type Tone = "neutral" | "primary" | "success" | "warning" | "error" | "info" | "tertiary";
const TONE_VARS: Record<Tone, { bg: string; fg: string }> = {
  neutral: { bg: "var(--surface-2x)", fg: "var(--on-surface-var)" },
  primary: { bg: "var(--primary-container)", fg: "var(--on-primary-container)" },
  success: { bg: "var(--success-c)", fg: "var(--success)" },
  warning: { bg: "var(--warning-c)", fg: "var(--warning)" },
  error: { bg: "var(--error-c)", fg: "var(--error)" },
  info: { bg: "var(--info-c)", fg: "var(--info)" },
  tertiary: { bg: "var(--tertiary-c)", fg: "var(--tertiary)" },
};
export const toneVars = (t: Tone) => TONE_VARS[t];

/** M3 tonal status chip (24px, radius 8) with an optional leading icon or dot. */
export function StatusChip({ tone = "neutral", icon, dot, children, className, title, size = "md", pulse }: { tone?: Tone; icon?: MaterialIconName; dot?: boolean; children: React.ReactNode; className?: string; title?: string; size?: "sm" | "md"; pulse?: boolean }) {
  const t = TONE_VARS[tone];
  return (
    <span
      title={title}
      className={cn("inline-flex flex-none items-center whitespace-nowrap rounded-[8px] font-medium tnum", size === "sm" ? "h-5 gap-1 pl-1.5 pr-2 text-[12px] leading-4" : "h-6 gap-1.5 pl-2 pr-2.5 text-[12px] leading-4 tracking-[0.3px]", !icon && !dot && (size === "sm" ? "!px-2" : "!px-2.5"), className)}
      style={{ background: t.bg, color: t.fg }}
    >
      {icon && <MIcon name={icon} size={size === "sm" ? 14 : 16} fill />}
      {!icon && dot && <span className={cn("h-1.5 w-1.5 flex-none rounded-full", pulse && "animate-pulse")} style={{ background: "currentColor" }} />}
      {children}
    </span>
  );
}

const DECISION_TONE: Record<Decision, { tone: Tone; icon: MaterialIconName }> = {
  ALLOW: { tone: "success", icon: "check_circle" },
  REDACT: { tone: "info", icon: "visibility_off" },
  STEP_UP: { tone: "tertiary", icon: "lock" },
  ESCALATE: { tone: "warning", icon: "gavel" },
  BLOCK: { tone: "error", icon: "block" },
};

export function DecisionBadge({ d, size = "md" }: { d: Decision; size?: "sm" | "md" }) {
  const m = DECISION_META[d];
  const t = DECISION_TONE[d] ?? { tone: "neutral" as Tone, icon: "info" as MaterialIconName };
  return (
    <StatusChip tone={t.tone} icon={size === "md" ? t.icon : undefined} dot={size === "sm"} size={size} title={m?.desc}>
      {m?.label ?? d}
    </StatusChip>
  );
}

const SEV_TONE: Record<Severity, { bg: string; fg: string; icon?: MaterialIconName }> = {
  critical: { bg: "var(--error)", fg: "var(--surface)", icon: "error" },
  high: { bg: "var(--error-c)", fg: "var(--error)" },
  medium: { bg: "var(--warning-c)", fg: "var(--warning)" },
  low: { bg: "var(--surface-2x)", fg: "var(--on-surface-var)" },
};
export function SeverityBadge({ s, size = "md" }: { s: Severity; size?: "sm" | "md" }) {
  const t = SEV_TONE[s];
  return (
    <span
      className={cn("inline-flex flex-none items-center gap-1 whitespace-nowrap rounded-[8px] font-medium", size === "sm" ? "h-5 px-2 text-[12px]" : "h-6 px-2.5 text-[12px] tracking-[0.3px]", t.icon && (size === "sm" ? "pl-1" : "pl-1.5"))}
      style={{ background: t.bg, color: t.fg }}
    >
      {t.icon && <MIcon name={t.icon} size={size === "sm" ? 14 : 16} fill />}
      {SEVERITY_META[s].label}
    </span>
  );
}

export function LangTag({ lang }: { lang: Lang }) {
  return (
    <span
      className="inline-flex h-[22px] flex-none items-center whitespace-nowrap rounded-[6px] px-1.5 text-[12px] font-medium leading-4 tracking-[0.3px] text-[var(--on-surface-var)] shadow-[inset_0_0_0_1px_var(--outline)]"
      title={LANG_META[lang]?.label}
    >
      {LANG_META[lang]?.short ?? lang}
    </span>
  );
}

/** Small outline chip for honest provenance labels (SIM / SEED / RT·SIM). */
export function OutlineTag({ children, title, className }: { children: React.ReactNode; title?: string; className?: string }) {
  return (
    <span title={title} className={cn("inline-flex h-5 flex-none items-center whitespace-nowrap rounded-[6px] px-1.5 font-mono text-[11px] font-medium leading-4 tracking-[0.4px] text-[var(--muted)] shadow-[inset_0_0_0_1px_var(--outline-var)]", className)}>
      {children}
    </span>
  );
}

export function SimTag({ sessionId, source }: { sessionId?: string; source?: string }) {
  const sim = source ? source !== "live" : sessionId ? !isLive(sessionId) : false;
  if (!sim) return null;
  const rt = sessionId?.startsWith("rt-") || source === "redteam";
  const seed = sessionId?.startsWith("hist-") || source === "seed";
  return <OutlineTag title={rt ? "Red-team campaign call (simulated)" : seed ? "Seeded historical data" : "Simulated caller — not production traffic"}>{rt ? "RT·SIM" : seed ? "SEED" : "SIM"}</OutlineTag>;
}
export const isLive = (sessionId: string) => !sessionId.startsWith("sim-") && !sessionId.startsWith("rt-") && !sessionId.startsWith("hist-") && sessionId !== "gov";

export function riskTone(r: number) {
  return r >= 85 ? "var(--block)" : r >= 65 ? "var(--orange)" : r >= 40 ? "var(--escalate)" : "var(--allow)";
}
/** Slim risk meter + numeral. */
export function RiskPill({ risk, className }: { risk: number; className?: string }) {
  const c = riskTone(risk);
  return (
    <span className={cn("inline-flex items-center gap-2 text-[13px] font-medium tnum", className)} style={{ color: c }} title={`Risk ${Math.round(risk)} / 100`}>
      <span className="relative inline-block h-1 w-8 overflow-hidden rounded-full bg-[var(--surface-2x)]">
        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.max(6, Math.min(100, risk))}%`, background: c }} />
      </span>
      <span className="min-w-[20px] text-right">{Math.round(risk)}</span>
    </span>
  );
}

/** Copy-to-clipboard icon button with a check confirmation. */
export function CopyButton({ text, label = "Copy", size = 16, className }: { text: string; label?: string; size?: number; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      aria-label={label}
      title={done ? "Copied" : label}
      onClick={(e) => {
        e.stopPropagation();
        void navigator.clipboard?.writeText(text).then(
          () => {
            setDone(true);
            setTimeout(() => setDone(false), 1400);
          },
          () => {},
        );
      }}
      className={cn("inline-grid h-6 w-6 flex-none place-items-center rounded-full text-[var(--muted)] transition-colors hover:bg-[var(--state-hover)] hover:text-[var(--on-surface)]", done && "!text-[var(--success)]", className)}
    >
      <MIcon name={done ? "check" : "content_copy"} size={size} />
    </button>
  );
}

/** Mono hash. `chip` renders it as a tonal chip; `copy` adds a copy button. */
export function Hash({ h, n = 10, className, chip, copy }: { h: string; n?: number; className?: string; chip?: boolean; copy?: boolean }) {
  if (chip || copy)
    return (
      <span className={cn("inline-flex h-6 items-center gap-0.5 rounded-[6px] bg-[var(--surface-1)] pl-2 font-mono text-[12px] leading-4 text-[var(--on-surface-var)]", copy ? "pr-0.5" : "pr-2", className)} title={h}>
        {h.slice(0, n)}
        {copy && <CopyButton text={h} label="Copy hash" size={14} className="!h-5 !w-5" />}
      </span>
    );
  return (
    <span className={cn("font-mono text-[12px] text-[var(--muted)]", className)} title={h}>
      {h.slice(0, n)}
    </span>
  );
}

// ------------------------------------------------------------------ layout
export function PageHeader({ title, sub, actions, eyebrow }: { title: string; sub?: React.ReactNode; actions?: React.ReactNode; eyebrow?: React.ReactNode }) {
  return (
    <div className="enter mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4 pt-2">
      <div className="min-w-0 flex-1 basis-[420px]">
        {eyebrow && <div className="mb-2 flex flex-wrap items-center gap-2 text-[12px] font-medium leading-4 tracking-[0.5px] text-[var(--muted)]">{eyebrow}</div>}
        <h1 className="text-[28px] font-normal leading-9 tracking-[0] text-[var(--on-surface)] sm:text-[32px] sm:leading-10">{title}</h1>
        {sub && <p className="mt-2 max-w-[720px] text-[14px] leading-5 tracking-[0.25px] text-[var(--muted)]">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Material icon in a tonal 40px circle — section identity. */
export function IconCircle({ name, tone = "primary", size = 40, fill, className }: { name: MaterialIconName; tone?: Tone; size?: number; fill?: boolean; className?: string }) {
  const t = TONE_VARS[tone];
  return (
    <span className={cn("grid flex-none place-items-center rounded-full", className)} style={{ width: size, height: size, background: t.bg, color: tone === "primary" ? "var(--primary)" : t.fg }}>
      <MIcon name={name} size={Math.round(size * 0.5)} fill={fill} />
    </span>
  );
}

export function Card({
  title,
  sub,
  actions,
  children,
  className,
  bodyClass,
  id,
  icon,
  iconTone,
}: {
  title?: React.ReactNode;
  sub?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClass?: string;
  id?: string;
  /** optional section-identity icon (tonal circle) */
  icon?: MaterialIconName;
  iconTone?: Tone;
}) {
  const hasHead = !!(title || actions);
  return (
    <section className={cn("card flex flex-col", className)} id={id}>
      {hasHead && (
        <header className="flex min-h-[72px] flex-wrap items-center gap-x-4 gap-y-3 px-6 pb-2 pt-5">
          {icon && <IconCircle name={icon} tone={iconTone} />}
          <div className="min-w-0 flex-1 basis-[180px]">
            {title && <h2 className="truncate text-[16px] font-medium leading-6 tracking-[0.1px] text-[var(--on-surface)]">{title}</h2>}
            {sub && <div className="truncate text-[12px] leading-4 tracking-[0.3px] text-[var(--muted)]">{sub}</div>}
          </div>
          {actions && <div className="flex flex-none flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cn("min-h-0 flex-1", bodyClass ?? (hasHead ? "px-6 pb-6 pt-2" : "p-6"))}>{children}</div>
    </section>
  );
}

/** M3 tonal banner: icon, title, body, trailing actions. */
export function Banner({ tone = "info", icon, title, children, actions, className }: { tone?: Tone; icon?: MaterialIconName; title: React.ReactNode; children?: React.ReactNode; actions?: React.ReactNode; className?: string }) {
  const t = TONE_VARS[tone];
  return (
    <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[20px] px-5 py-4", className)} style={{ background: t.bg }} role="status">
      {icon && (
        <span className="grid h-10 w-10 flex-none place-items-center rounded-full bg-[var(--surface)]" style={{ color: tone === "neutral" ? "var(--on-surface-var)" : t.fg }}>
          <MIcon name={icon} size={22} fill />
        </span>
      )}
      <div className="min-w-0 flex-1 basis-[260px]">
        <div className="text-[14px] font-medium leading-5 tracking-[0.1px]" style={{ color: tone === "neutral" ? "var(--on-surface)" : t.fg }}>
          {title}
        </div>
        {children && <div className="mt-0.5 text-[14px] leading-5 tracking-[0.25px] text-[var(--on-surface-var)]">{children}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** KPI tile: label → 36px numeral → foot (delta / sparkline slot). */
export function StatTile({ label, value, foot, right, icon, className, tone }: { label: React.ReactNode; value: React.ReactNode; foot?: React.ReactNode; right?: React.ReactNode; icon?: MaterialIconName; className?: string; tone?: string }) {
  return (
    <div className={cn("card flex min-w-0 flex-col gap-3 p-5", className)}>
      <div className="flex items-center gap-2 text-[12px] font-medium leading-4 tracking-[0.5px] text-[var(--muted)]">
        {icon && <MIcon name={icon} size={18} className="text-[var(--on-surface-var)]" />}
        <span className="truncate">{label}</span>
      </div>
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0 truncate text-[36px] font-normal leading-[44px] tnum" style={{ color: tone ?? "var(--on-surface)" }}>
          {value}
        </div>
        {right && <div className="mb-1.5 flex-none">{right}</div>}
      </div>
      {foot && <div className="truncate text-[12px] leading-4 tracking-[0.3px] text-[var(--muted)]">{foot}</div>}
    </div>
  );
}

/** Small section heading inside cards / sheets. */
export function SectionLabel({ children, right, className }: { children: React.ReactNode; right?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("mb-3 flex items-center justify-between gap-3", className)}>
      <span className="text-[14px] font-medium leading-5 tracking-[0.1px] text-[var(--on-surface)]">{children}</span>
      {right && <span className="text-[12px] leading-4 text-[var(--muted)]">{right}</span>}
    </div>
  );
}

export function Empty({ icon, title, body, action, iconName }: { icon?: React.ReactNode; title: string; body?: string; action?: React.ReactNode; iconName?: MaterialIconName }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1 px-6 py-12 text-center">
      {(icon || iconName) && <div className="mb-3 grid h-14 w-14 place-items-center rounded-full bg-[var(--primary-container)] text-[var(--primary)]">{iconName ? <MIcon name={iconName} size={28} /> : icon}</div>}
      <div className="text-[16px] font-medium leading-6 text-[var(--on-surface)]">{title}</div>
      {body && <div className="max-w-[340px] text-[14px] leading-5 text-[var(--muted)]">{body}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton", className)} />;
}

export function Drawer({ open, onClose, title, sub, children, footer, width, icon, iconTone }: { open: boolean; onClose: () => void; title: React.ReactNode; sub?: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode; width?: number; icon?: MaterialIconName; iconTone?: Tone }) {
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
      <aside className="drawer" role="dialog" aria-modal="true" style={width ? { width: `min(${width}px, calc(100vw - 24px))` } : undefined}>
        <header className="flex items-start gap-4 px-6 pb-4 pt-6">
          {icon && <IconCircle name={icon} tone={iconTone} />}
          <div className="min-w-0 flex-1">
            <div className="flex min-h-[28px] flex-wrap items-center gap-2 text-[22px] font-normal leading-7 text-[var(--on-surface)]">{title}</div>
            {sub && <div className="mt-1.5 text-[14px] leading-5 tracking-[0.25px] text-[var(--on-surface-var)]">{sub}</div>}
          </div>
          <button className="icon-btn -mr-2 -mt-1.5" onClick={onClose} aria-label="Close" autoFocus>
            <MIcon name="close" size={22} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 pt-2">{children}</div>
        {footer && <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--outline-var)] px-6 py-4">{footer}</footer>}
      </aside>
    </>
  );
}

export function KV({ k, v, mono }: { k: string; v: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex min-h-[40px] items-center justify-between gap-4 border-b border-[var(--outline-var)] py-2 last:border-b-0">
      <span className="flex-none text-[14px] leading-5 tracking-[0.25px] text-[var(--muted)]">{k}</span>
      <span className={cn("min-w-0 truncate text-right text-[14px] leading-5 text-[var(--on-surface)]", mono && "font-mono text-[13px]")}>{v}</span>
    </div>
  );
}

/** M3 segmented button (outlined, selected = secondary container + check). */
export function Segmented<T extends string>({ value, onChange, options, label, size = "md" }: { value: T; onChange: (v: T) => void; options: { value: T; label: React.ReactNode }[]; label?: string; size?: "sm" | "md" }) {
  return (
    <div className="inline-flex max-w-full overflow-x-auto rounded-full shadow-[inset_0_0_0_1px_var(--outline)]" role="group" aria-label={label}>
      {options.map((o, i) => {
        const on = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.value)}
            className={cn(
              "relative inline-flex flex-none items-center justify-center gap-1.5 whitespace-nowrap font-medium tracking-[0.1px] transition-colors duration-200",
              size === "sm" ? "h-8 px-3 text-[13px]" : "h-9 px-4 text-[14px]",
              i > 0 && "shadow-[inset_1px_0_0_var(--outline)]",
              i === 0 && "rounded-l-full pl-4",
              i === options.length - 1 && "rounded-r-full pr-4",
              on ? "bg-[var(--secondary-container)] text-[var(--on-secondary-container)]" : "text-[var(--on-surface)] hover:bg-[var(--state-hover)]",
            )}
          >
            {on && <MIcon name="check" size={16} className="-ml-0.5" />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Meter({ value, color, className }: { value: number; color: string; className?: string }) {
  return (
    <div className={cn("h-1.5 overflow-hidden rounded-full bg-[var(--surface-2x)]", className)}>
      <span className="block h-full rounded-full transition-[width] duration-500 ease-[cubic-bezier(.2,0,0,1)]" style={{ width: `${Math.max(0, Math.min(100, value * 100))}%`, background: color }} />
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
