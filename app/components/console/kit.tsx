"use client";
// Local Material 3 building blocks for the Monitor pages (Overview, Command Centre, Live Guard,
// Approvals). Kept here, not in components/ui/primitives.tsx, so these pages can be restyled
// independently. Spec: docs/DESIGN.md.
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { motion } from "framer-motion";
import type { Decision, Lang } from "@/lib/trace-types";
import { LANG_META } from "@/lib/domain";
import type { MaterialIconName } from "@/lib/material-icons";
import { cn } from "@/lib/format";
import { MIcon } from "@/components/ui/MIcon";
import { isLive } from "@/components/ui/primitives";

export const EASE = [0.2, 0, 0, 1] as const;

/* ------------------------------------------------------------------ tones */
export type Tone = "primary" | "success" | "warning" | "error" | "tertiary" | "neutral" | "info";
export const TONE: Record<Tone, { fg: string; bg: string }> = {
  primary: { fg: "var(--on-primary-container)", bg: "var(--primary-container)" },
  info: { fg: "var(--info)", bg: "var(--info-c)" },
  success: { fg: "var(--success)", bg: "var(--success-c)" },
  warning: { fg: "var(--warning)", bg: "var(--warning-c)" },
  error: { fg: "var(--error)", bg: "var(--error-c)" },
  tertiary: { fg: "var(--tertiary)", bg: "var(--tertiary-c)" },
  neutral: { fg: "var(--on-surface-var)", bg: "var(--surface-2x)" },
};

export function riskColor(r: number) {
  return r >= 85 ? "var(--error)" : r >= 65 ? "var(--orange-t)" : r >= 40 ? "var(--warning)" : "var(--success)";
}
/** Fill colour (Google palette) for gauges and meters; riskColor is the text-safe variant. */
export function riskFill(r: number) {
  return r >= 85 ? "var(--g-red)" : r >= 65 ? "#FA7B17" : r >= 40 ? "var(--g-yellow)" : "var(--g-green)";
}
export function riskToneOf(r: number): Tone {
  return r >= 65 ? "error" : r >= 40 ? "warning" : "success";
}

/** 40px tonal circle carrying a Material icon — section identity. */
export function IconTile({ icon, tone = "primary", size = 40, fill, className }: { icon: MaterialIconName; tone?: Tone; size?: number; fill?: boolean; className?: string }) {
  const t = TONE[tone];
  return (
    <span className={cn("grid flex-none place-items-center rounded-full", className)} style={{ width: size, height: size, background: t.bg, color: t.fg }}>
      <MIcon name={icon} size={Math.round(size * 0.5)} fill={fill} />
    </span>
  );
}

/** Theme-aware tone for tiles nested inside a card: surface-1 in light, surface-2 in dark (dark
 * surface-1 is almost identical to the card colour). Hoisted + de-duplicated by React 19. */
export function NestStyle() {
  return (
    <style href="rp-nest" precedence="default">{`:root,[data-theme="light"]{--rp-nest:var(--surface-1)}[data-theme="dark"]{--rp-nest:var(--surface-2x)}`}</style>
  );
}

/* ------------------------------------------------------------------ page header */
export function PageHead({
  eyebrow,
  dot = "green",
  title,
  description,
  actions,
}: {
  eyebrow: ReactNode;
  dot?: "green" | "amber" | "red" | "blue" | "off";
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <motion.header initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: EASE }} className="mb-8 flex flex-wrap items-end justify-between gap-x-8 gap-y-5 pt-2">
      <NestStyle />
      <div className="min-w-0 max-w-[760px]">
        <div className="mb-2 flex items-center gap-2 text-[12px] font-medium leading-4 tracking-[0.5px] text-[var(--muted)]">
          <span className="live-dot" data-tone={dot === "green" ? undefined : dot} />
          {eyebrow}
        </div>
        <h1 className="t-headline text-[var(--on-surface)]">{title}</h1>
        {description && <p className="mt-2 max-w-[720px] text-[14px] leading-5 tracking-[0.25px] text-[var(--muted)]">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </motion.header>
  );
}

/* ------------------------------------------------------------------ panel (card) */
export function Panel({
  icon,
  tone = "primary",
  title,
  sub,
  actions,
  children,
  className,
  bodyClass,
  id,
  style,
  delay = 0,
}: {
  icon?: MaterialIconName;
  tone?: Tone;
  title?: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClass?: string;
  id?: string;
  style?: CSSProperties;
  delay?: number;
}) {
  return (
    <motion.section
      id={id}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: EASE, delay }}
      className={cn("card flex min-w-0 flex-col", className)}
      style={style}
    >
      {(title || actions) && (
        <header className="flex min-h-[72px] items-center gap-4 px-6 pb-2 pt-5">
          {icon && <IconTile icon={icon} tone={tone} />}
          <div className="min-w-0 flex-1">
            {title && <h2 className="truncate text-[16px] font-medium leading-6 tracking-[0.1px] text-[var(--on-surface)]">{title}</h2>}
            {sub && <div className="truncate text-[12px] leading-4 tracking-[0.4px] text-[var(--muted)]">{sub}</div>}
          </div>
          {actions && <div className="flex flex-none items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cn("min-h-0 flex-1", bodyClass ?? "px-6 pb-6 pt-3")}>{children}</div>
    </motion.section>
  );
}

/** Text button with trailing arrow, for "View all" style card actions. */
export function MoreLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="btn btn-text btn-sm !gap-1 !px-3">
      {children}
      <MIcon name="arrow_forward" size={18} />
    </Link>
  );
}

/* ------------------------------------------------------------------ chips */
const DECISION_UI: Record<Decision, { tone: Tone; icon: MaterialIconName; label: string }> = {
  ALLOW: { tone: "success", icon: "check_circle", label: "Allow" },
  REDACT: { tone: "info", icon: "visibility", label: "Redact" },
  STEP_UP: { tone: "tertiary", icon: "password", label: "Step-up" },
  ESCALATE: { tone: "warning", icon: "front_hand", label: "Escalate" },
  BLOCK: { tone: "error", icon: "block", label: "Block" },
};
export const decisionUi = (d: Decision) => DECISION_UI[d];

export function DecisionChip({ d, size = "md" }: { d: Decision; size?: "sm" | "md" }) {
  const m = DECISION_UI[d] ?? DECISION_UI.ALLOW;
  const t = TONE[m.tone];
  return (
    <span
      className={cn("inline-flex flex-none items-center gap-1 whitespace-nowrap rounded-[8px] font-medium", size === "sm" ? "h-6 px-2 text-[12px]" : "h-7 px-2.5 text-[13px]")}
      style={{ background: t.bg, color: t.fg }}
    >
      <MIcon name={m.icon} size={size === "sm" ? 14 : 16} fill />
      {m.label}
    </span>
  );
}

export function ToneChip({ tone = "neutral", icon, children, className, title }: { tone?: Tone; icon?: MaterialIconName; children: ReactNode; className?: string; title?: string }) {
  const t = TONE[tone];
  return (
    <span title={title} className={cn("inline-flex h-6 flex-none items-center gap-1 whitespace-nowrap rounded-[8px] px-2 text-[12px] font-medium leading-4", className)} style={{ background: t.bg, color: t.fg }}>
      {icon && <MIcon name={icon} size={14} />}
      {children}
    </span>
  );
}

/** Outlined assist chip (M3), 32 high — or 28 when `dense`. */
export function AssistChip({ icon, children, color, title, dense, className }: { icon?: MaterialIconName; children: ReactNode; color?: string; title?: string; dense?: boolean; className?: string }) {
  return (
    <span
      title={title}
      className={cn("inline-flex flex-none items-center gap-1.5 whitespace-nowrap rounded-[8px] font-medium text-[var(--on-surface-var)]", dense ? "h-7 px-2.5 text-[12px]" : "h-8 px-3 text-[13px]", className)}
      style={{ boxShadow: "inset 0 0 0 1px var(--outline-var)" }}
    >
      {icon && <MIcon name={icon} size={dense ? 16 : 18} style={color ? { color } : undefined} />}
      {children}
    </span>
  );
}

/** Honest data-provenance tag (SIM / SEED / RT·SIM) as a subtle outline chip. */
export function SourceChip({ sessionId, source }: { sessionId?: string; source?: string }) {
  const sim = source ? source !== "live" : sessionId ? !isLive(sessionId) : false;
  if (!sim) return null;
  const rt = sessionId?.startsWith("rt-") || source === "redteam";
  const seed = sessionId?.startsWith("hist-") || source === "seed";
  return <SimChip label={rt ? "RT·SIM" : seed ? "SEED" : "SIM"} title={rt ? "Red-team campaign call (simulated)" : seed ? "Seeded historical data" : "Simulated caller, not production traffic"} />;
}
export function SimChip({ label = "SIM", title }: { label?: string; title?: string }) {
  return (
    <span
      title={title}
      className="mono inline-flex h-5 flex-none items-center rounded-[6px] px-1.5 text-[11px] font-medium leading-none tracking-[0.4px] text-[var(--muted)]"
      style={{ boxShadow: "inset 0 0 0 1px var(--outline)" }}
    >
      {label}
    </span>
  );
}

export function LangChip({ lang }: { lang: Lang }) {
  return (
    <span title={LANG_META[lang]?.label} className="inline-flex h-6 flex-none items-center gap-1 rounded-[8px] bg-[var(--rp-nest,var(--surface-1))] px-2 text-[12px] font-medium text-[var(--on-surface-var)]">
      <MIcon name="translate" size={14} />
      {LANG_META[lang]?.label ?? lang}
    </span>
  );
}

/** Risk score: numeral + short meter. */
export function RiskMeter({ risk, width = 40 }: { risk: number; width?: number }) {
  const c = riskColor(risk);
  return (
    <span className="inline-flex items-center gap-2 tnum" title={`Live Guard risk ${Math.round(risk)} / 100`}>
      <span className="relative inline-block h-1.5 overflow-hidden rounded-full bg-[var(--surface-2x)]" style={{ width }}>
        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.max(6, risk)}%`, backgroundColor: riskFill(risk) }} />
      </span>
      <span className="w-6 text-[14px] font-medium" style={{ color: c }}>
        {Math.round(risk)}
      </span>
    </span>
  );
}

/* ------------------------------------------------------------------ ring gauge */
export function Ring({ value, size = 120, stroke = 10, color, track = "var(--surface-2x)", children, max = 100 }: { value: number; size?: number; stroke?: number; color: string; track?: string; children?: ReactNode; max?: number }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const f = Math.max(0, Math.min(1, value / max));
  return (
    <div className="relative flex-none" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c * (1 - f) }}
          transition={{ duration: 0.9, ease: EASE }}
        />
      </svg>
      {children && <div className="absolute inset-0 grid place-items-center text-center">{children}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ empty state */
export function EmptyState({ icon, title, body, action, tone = "neutral", className }: { icon: MaterialIconName; title: string; body?: ReactNode; action?: ReactNode; tone?: Tone; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-10 text-center", className)}>
      <IconTile icon={icon} tone={tone} size={56} />
      <div className="mt-4 text-[16px] font-medium leading-6 text-[var(--on-surface)]">{title}</div>
      {body && <div className="mt-1 max-w-[360px] text-[14px] leading-5 text-[var(--muted)]">{body}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <span className="kbd !h-6 !min-w-6 !rounded-[6px] !text-[12px]">{children}</span>;
}

/** Thin labelled meter row (signal strengths). */
export function SignalRow({ label, value, color }: { label: string; value: number; color: string }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div className="flex items-center gap-3">
      <span className="w-[112px] flex-none text-[12px] leading-4 text-[var(--muted)]">{label}</span>
      <span className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--surface-2x)]">
        <motion.span className="absolute inset-y-0 left-0 rounded-full" style={{ background: color }} initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.6, ease: EASE }} />
      </span>
      <span className="w-8 flex-none text-right text-[12px] font-medium text-[var(--on-surface-var)] tnum">{pct}</span>
    </div>
  );
}
