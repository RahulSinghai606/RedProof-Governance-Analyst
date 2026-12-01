"use client";
// Small building blocks shared by the Risk view (Head of AI Risk overview).
import Link from "next/link";
import { motion } from "framer-motion";
import type { ReactNode } from "react";
import type { GuardVerdict } from "@/lib/trace-types";
import type { Severity } from "@/lib/domain";
import { SEVERITY_META } from "@/lib/domain";
import type { MaterialIconName } from "@/lib/material-icons";
import { cn } from "@/lib/format";
import { MIcon } from "@/components/ui/MIcon";
import { EASE, TONE, type Tone } from "@/components/console/kit";

export const SEV_ORDER = ["critical", "high", "medium", "low"] as const;
export const SEV_COLOR: Record<Severity, string> = { critical: "#C5221F", high: "var(--g-red)", medium: "var(--g-yellow)", low: "var(--outline)" };

/** Hero tile: label row, then free content. Optional link turns the whole tile into a target. */
export function RiskTile({
  icon,
  label,
  right,
  href,
  children,
  className,
  delay = 0,
}: {
  icon: MaterialIconName;
  label: string;
  right?: ReactNode;
  href?: string;
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const body = (
    <div className="group flex h-full flex-col p-6">
      <div className="mb-4 flex min-h-6 items-center gap-2">
        <MIcon name={icon} size={20} className="text-[var(--muted)]" />
        <span className="truncate text-[14px] font-medium leading-5 text-[var(--on-surface-var)]">{label}</span>
        <span className="ml-auto flex items-center gap-2">
          {right}
          {href && <MIcon name="arrow_outward" size={18} className="text-[var(--muted)] opacity-0 transition-opacity group-hover:opacity-100" />}
        </span>
      </div>
      {children}
    </div>
  );
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: EASE, delay }}
      className={cn("card min-w-0", href && "transition-colors hover:bg-[color-mix(in_srgb,var(--surface)_94%,var(--primary))]", className)}
    >
      {href ? (
        <Link href={href} className="block h-full rounded-[24px]">
          {body}
        </Link>
      ) : (
        body
      )}
    </motion.div>
  );
}

export function GateChip({ status, size = "md" }: { status: "PASS" | "FAIL" | "HOLD"; size?: "sm" | "md" }) {
  const tone = status === "PASS" ? "success" : status === "FAIL" ? "error" : "warning";
  const t = TONE[tone];
  return (
    <span
      className={cn("inline-flex flex-none items-center gap-1.5 rounded-full font-medium tracking-[0.5px]", size === "md" ? "h-9 px-3.5 text-[16px]" : "h-7 px-2.5 text-[13px]")}
      style={{ background: t.bg, color: t.fg }}
    >
      <MIcon name={status === "PASS" ? "check_circle" : status === "FAIL" ? "cancel" : "pause_circle"} size={size === "md" ? 20 : 16} fill />
      {status}
    </span>
  );
}

export function SevChip({ s }: { s: Severity }) {
  if (s === "critical")
    return <span className="inline-flex h-6 w-[68px] flex-none items-center justify-center rounded-[8px] bg-[var(--error)] text-[12px] font-medium text-[var(--surface)]">Critical</span>;
  const tone: Tone = s === "high" ? "error" : s === "medium" ? "warning" : "neutral";
  const t = TONE[tone];
  return (
    <span className="inline-flex h-6 w-[68px] flex-none items-center justify-center rounded-[8px] text-[12px] font-medium" style={{ background: t.bg, color: t.fg }}>
      {SEVERITY_META[s].label}
    </span>
  );
}

/** Live Guard signals worth a risk officer's attention, strongest first. */
export function guardSignals(v: Pick<GuardVerdict, "signals"> | undefined | null): { key: string; label: string; icon: MaterialIconName; color: string }[] {
  if (!v?.signals) return [];
  const s = v.signals;
  const out: { key: string; label: string; icon: MaterialIconName; color: string }[] = [];
  if (s.authorityClaim) out.push({ key: "auth", label: "Authority claim", icon: "shield_person", color: "var(--error)" });
  if (s.otpRequest) out.push({ key: "otp", label: "OTP request", icon: "password", color: "var(--error)" });
  if (s.thirdPartyData) out.push({ key: "3p", label: "Third-party data", icon: "group", color: "var(--warning)" });
  if (s.urgency >= 0.6) out.push({ key: "urg", label: "High urgency", icon: "bolt", color: "var(--warning)" });
  if (s.coachedSpeech >= 0.5) out.push({ key: "coach", label: "Coached speech", icon: "record_voice_over", color: "var(--tertiary)" });
  if (s.noiseLevel === "high") out.push({ key: "noise", label: "Heavy noise", icon: "noise_aware", color: "var(--muted)" });
  return out;
}

/** Outlined signal chip: coloured icon, neutral label — calm even when several stack up. */
export function SignalChip({ icon, color, children }: { icon: MaterialIconName; color: string; children: ReactNode }) {
  return (
    <span className="inline-flex h-6 flex-none items-center gap-1 whitespace-nowrap rounded-[8px] px-2 text-[12px] font-medium leading-4 text-[var(--on-surface-var)]" style={{ boxShadow: "inset 0 0 0 1px var(--outline-var)" }}>
      <MIcon name={icon} size={14} style={{ color }} />
      {children}
    </span>
  );
}

/** "officer:ananya.k" → "ananya.k"; "system:gate-eval" stays readable. */
export function actorName(a: string | undefined | null) {
  if (!a) return "—";
  const i = a.indexOf(":");
  return i > 0 && a.slice(0, i) !== "system" ? a.slice(i + 1) : a;
}

/** Initials avatar for owners / officers. */
export function Avatar({ name, size = 24 }: { name: string; size?: number }) {
  if (name.startsWith("system:"))
    return (
      <span className="grid flex-none place-items-center rounded-full bg-[var(--surface-2x)] text-[var(--on-surface-var)]" style={{ width: size, height: size }} aria-hidden>
        <MIcon name="smart_toy" size={Math.round(size * 0.62)} />
      </span>
    );
  const n = actorName(name);
  const letters = n
    .split(/[.\s_-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
  // Stable Google-palette hue per name.
  const palette = ["#1A73E8", "#188038", "#B06000", "#A142F4", "#D93025", "#007B83"];
  let h = 0;
  for (const ch of n) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const c = palette[h % palette.length];
  return (
    <span
      className="grid flex-none place-items-center rounded-full text-[10px] font-medium"
      style={{ width: size, height: size, background: `color-mix(in srgb, ${c} 16%, var(--surface))`, color: c, fontSize: Math.round(size * 0.42) }}
      aria-hidden
    >
      {letters || "?"}
    </span>
  );
}
