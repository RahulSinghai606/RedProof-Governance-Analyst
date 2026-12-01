"use client";
// Console shell v2: Google-style top app bar + floating magnification dock (primary nav)
// + account menu (session) + ⌘K command palette. Spec: docs/DESIGN.md.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useMotionValue, useSpring, useTransform, type MotionValue } from "framer-motion";
import { useApp } from "@/components/providers";
import { MIcon } from "@/components/ui/MIcon";
import { ByKellton, Wordmark } from "@/components/brand/Logo";
import { api } from "@/lib/client";
import { ROLES } from "@/lib/domain";
import type { MaterialIconName } from "@/lib/material-icons";
import { useApi } from "@/lib/useApi";
import { useStreamStatus } from "@/lib/useTrace";
import { cn } from "@/lib/format";
import { PERSONAS_UI, canSee } from "@/lib/personas";
import type { Role } from "@/lib/domain";

interface NavItem {
  href: string;
  label: string;
  icon: MaterialIconName;
  key: string;
}
export const NAV: { section: string; items: NavItem[] }[] = [
  { section: "Monitor", items: [
    { href: "/overview", label: "Overview", icon: "dashboard", key: "o" },
    { href: "/command", label: "Command Centre", icon: "graphic_eq", key: "c" },
    { href: "/live", label: "Live Guard", icon: "shield_person", key: "l" },
  ] },
  { section: "Assure", items: [
    { href: "/redteam", label: "Red Team", icon: "target", key: "r" },
    { href: "/approvals", label: "Approvals", icon: "gavel", key: "a" },
    { href: "/audit", label: "Audit Ledger", icon: "fact_check", key: "e" },
  ] },
  { section: "Govern", items: [
    { href: "/users", label: "Users & Sessions", icon: "group", key: "u" },
    { href: "/performance", label: "Performance", icon: "speed", key: "p" },
    { href: "/policies", label: "Policies", icon: "policy", key: "y" },
  ] },
];
const FLAT: NavItem[] = NAV.flatMap((s) => s.items);
const navFor = (role: Role) => NAV.map((s) => ({ ...s, items: s.items.filter((i) => canSee(role, i.href)) })).filter((s) => s.items.length > 0);
const flatFor = (role: Role) => FLAT.filter((i) => canSee(role, i.href));

interface Status {
  live: { model: string; region: string; mode: "connected" | "demo" };
  ttfa: { p50: number | null; p95: number | null };
  pendingApprovals: number;
  activeCalls: number;
  backend: string;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const { role, session } = useApp();
  const roleRef = useRef(role);
  roleRef.current = role;
  const { data: status } = useApi<Status>("/api/status", { refreshMs: 5000, refreshOn: { types: ["approval_request", "approval_result"] }, debounceMs: 150 });

  // "g" then key → navigate
  useEffect(() => {
    let armed = 0;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "g") {
        armed = Date.now();
        return;
      }
      if (armed && Date.now() - armed < 900) {
        const hit = flatFor(roleRef.current).find((x) => x.key === e.key.toLowerCase());
        if (hit) router.push(hit.href);
        armed = 0;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  return (
    <div className="min-h-dvh">
      <TopBar status={status} />
      <main className="page" id="main">
        {!session ? <div className="grid min-h-[50vh] place-items-center text-[14px] text-[var(--muted)]">Loading your workspace…</div> : canSee(role, path) ? children : <RoleGate role={role} path={path} />}
      </main>
      <footer className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-4 gap-y-1 px-4 pb-32 text-[12px] text-[var(--muted)] lg:px-8">
        <span>RedProof Voice</span>
        <ByKellton height={12} className="text-[var(--on-surface-var)]" />
        <span>· Built with Gemini on Google Cloud · Kosha Finance is a fictional demo tenant</span>
      </footer>
      <Dock path={path} pending={status?.pendingApprovals ?? 0} role={role} />
      <CommandPalette />
    </div>
  );
}

/* ================================================================ top app bar */
function TopBar({ status }: { status?: Status }) {
  const { setPaletteOpen, theme, setTheme, role } = useApp();
  const { data: ledger } = useApi<{ events: { seq: number }[] }>("/api/audit?limit=1", { refreshMs: 15000 });
  const stream = useStreamStatus();
  const connected = status?.live.mode === "connected";
  return (
    <header className="glass sticky top-0 z-40 border-b border-[var(--outline-var)]">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-4 px-4 lg:px-8">
        <Link href="/overview" className="flex flex-none items-center gap-3 whitespace-nowrap rounded-full pr-2" aria-label="RedProof Voice home">
          <Wordmark size={18} />
        </Link>
        <span className="hidden flex-none items-center gap-2 whitespace-nowrap rounded-full bg-[var(--surface-1)] py-1 pl-1.5 pr-3 text-[13px] font-medium text-[var(--on-surface-var)] xl:inline-flex">
          <span className="grid h-6 w-6 place-items-center rounded-full bg-[var(--primary-container)] text-[11px] font-semibold text-[var(--on-primary-container)]">K</span>
          Kosha Finance
          <span className="text-[var(--faint)]">·</span>
          <span className="text-[var(--on-surface)]">{PERSONAS_UI[role].view}</span>
          <span className="text-[var(--faint)]">·</span>
          <span className="flex items-center gap-1.5 text-[var(--success)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--g-green)]" />
            Production
          </span>
        </span>

        <button
          onClick={() => setPaletteOpen(true)}
          className="mx-auto hidden h-11 w-full min-w-0 max-w-[520px] items-center gap-3 rounded-full bg-[var(--surface-1)] px-4 text-left text-[14px] text-[var(--muted)] transition-colors hover:bg-[var(--surface-2x)] md:flex"
        >
          <MIcon name="search" size={20} />
          <span className="flex-1 truncate">Search pages, sessions, actions</span>
          <span className="flex items-center gap-1">
            <span className="kbd">⌘</span>
            <span className="kbd">K</span>
          </span>
        </button>

        <div className="ml-auto flex items-center gap-1 md:ml-0">
          <PersonaChip role={role} status={status} stream={stream} connected={connected} ledgerHead={ledger?.events?.[0]?.seq} />
          <button className="icon-btn md:hidden" onClick={() => setPaletteOpen(true)} aria-label="Search">
            <MIcon name="search" />
          </button>
          <button className="icon-btn" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label="Toggle theme" title="Toggle theme">
            <MIcon name={theme === "dark" ? "light_mode" : "dark_mode"} />
          </button>
          <a className="icon-btn" href="https://github.com/RahulSinghai606/RedProof-Governance-Analyst" target="_blank" rel="noreferrer" aria-label="Help and docs" title="Docs">
            <MIcon name="help" />
          </a>
          <AccountMenu />
        </div>
      </div>
    </header>
  );
}

/* ================================================================ account menu */
function AccountMenu() {
  const { session, setRole, role, toast } = useApp();
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const initials = (session?.name ?? "?")
    .split(" ")
    .map((x) => x[0])
    .slice(0, 2)
    .join("");
  const roleLabel = ROLES.find((r) => r.id === role)?.label ?? "";
  return (
    <div className="relative ml-1" ref={ref}>
      <button
        onClick={() => setOpen((v) => !v)}
        className="grid h-9 w-9 place-items-center overflow-hidden rounded-full text-[13px] font-medium text-white ring-2 ring-transparent transition hover:ring-[var(--outline)]"
        style={{ background: "linear-gradient(135deg,#4285F4,#9B72CB)" }}
        aria-label="Account"
        aria-expanded={open}
      >
        {session?.picture ? <img src={session.picture} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" /> : initials}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
            className="popover absolute right-0 top-12 w-[340px] origin-top-right overflow-hidden p-2"
            style={{ background: "var(--surface-1)" }}
          >
            <div className="rounded-[20px] bg-[var(--surface)] p-5 text-center">
              <div className="mx-auto grid h-16 w-16 place-items-center overflow-hidden rounded-full text-[22px] text-white" style={{ background: "linear-gradient(135deg,#4285F4,#9B72CB)" }}>
                {session?.picture ? <img src={session.picture} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" /> : initials}
              </div>
              <div className="mt-3 text-[18px] text-[var(--on-surface)]">Hi, {session?.name?.split(" ")[0] ?? "there"}!</div>
              <div className="text-[13px] text-[var(--muted)]">{session?.email}</div>
              <div className="mt-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-medium text-[var(--on-surface-var)]" style={{ boxShadow: "inset 0 0 0 1px var(--outline)" }}>
                <MIcon name={session?.provider === "google" ? "verified_user" : "workspace_premium"} size={16} />
                {session?.provider === "google" ? "Signed in with Google" : "Demo workspace"} · {roleLabel}
              </div>
            </div>
            <div className="px-2 pb-1 pt-3 text-[12px] font-medium text-[var(--muted)]">Act as</div>
            <div className="grid gap-1">
              {ROLES.map((r) => (
                <button
                  key={r.id}
                  onClick={async () => {
                    await setRole(r.id);
                    toast({ title: `Now acting as ${r.label}`, tone: "success" });
                    setOpen(false);
                  }}
                  className={cn("flex h-11 items-center gap-3 rounded-full px-4 text-left text-[14px] transition-colors", role === r.id ? "bg-[var(--secondary-container)] text-[var(--on-secondary-container)]" : "hover:bg-[var(--state-hover)]")}
                >
                  <MIcon name={r.id === "risk_officer" ? "shield_person" : r.id === "ml_engineer" ? "tune" : "fact_check"} size={20} fill={role === r.id} />
                  <span className="flex-1">{r.label}</span>
                  {role === r.id && <MIcon name="check" size={18} />}
                </button>
              ))}
            </div>
            <div className="my-2 h-px bg-[var(--outline-var)]" />
            <button
              onClick={async () => {
                await api("/api/auth/logout", { method: "POST" });
                window.location.replace("/login");
              }}
              className="flex h-11 w-full items-center gap-3 rounded-full px-4 text-[14px] hover:bg-[var(--state-hover)]"
            >
              <MIcon name="logout" size={20} />
              Sign out
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ================================================================ magnification dock */
const DOCK_BASE = 48;
const DOCK_MAG = 72;
const DOCK_DIST = 160;
const DOCK_SPRING = { mass: 0.1, stiffness: 170, damping: 14 };

function useCompact() {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const on = () => setCompact(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return compact;
}

function Dock({ path, pending, role }: { path: string; pending: number; role: Role }) {
  const mouseX = useMotionValue(Infinity);
  const compact = useCompact();
  if (compact) {
    return (
      <nav aria-label="Primary" className="fixed inset-x-0 bottom-3 z-50 flex justify-center px-2">
        <div className="glass flex max-w-full items-center gap-1 overflow-x-auto rounded-[24px] p-1.5" style={{ boxShadow: "var(--elev-3), inset 0 0 0 1px var(--outline-var)", scrollbarWidth: "none" }}>
          {flatFor(role).map((it) => {
            const active = path === it.href || path.startsWith(it.href + "/");
            const badge = it.href === "/approvals" ? pending : 0;
            return (
              <Link key={it.href} href={it.href} aria-label={it.label} aria-current={active ? "page" : undefined} className={cn("relative grid h-10 w-10 flex-none place-items-center rounded-[14px]", active ? "bg-[var(--primary-container)] text-[var(--on-primary-container)]" : "text-[var(--on-surface-var)]")}>
                <MIcon name={it.icon} size={20} fill={active} />
                {badge > 0 && <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-[var(--g-red)] px-1 text-[10px] font-semibold text-white">{badge}</span>}
              </Link>
            );
          })}
        </div>
      </nav>
    );
  }
  return (
    <nav aria-label="Primary" className="pointer-events-none fixed inset-x-0 bottom-5 z-50 flex justify-center px-3">
      <motion.div
        onMouseMove={(e) => mouseX.set(e.pageX)}
        onMouseLeave={() => mouseX.set(Infinity)}
        className="glass pointer-events-auto flex h-[68px] items-end gap-2 rounded-[28px] px-3 pb-2.5"
        style={{ boxShadow: "var(--elev-3), inset 0 0 0 1px var(--outline-var)" }}
        role="toolbar"
      >
        {navFor(role).map((sec, si) => (
          <div key={sec.section} className="flex items-end gap-2">
            {si > 0 && <span className="mb-3 h-7 w-px self-end bg-[var(--outline)]" aria-hidden />}
            {sec.items.map((it) => (
              <DockItem key={it.href} item={it} mouseX={mouseX} active={path === it.href || path.startsWith(it.href + "/")} badge={it.href === "/approvals" ? pending : 0} />
            ))}
          </div>
        ))}
      </motion.div>
    </nav>
  );
}

function DockItem({ item, mouseX, active, badge }: { item: NavItem; mouseX: MotionValue<number>; active: boolean; badge: number }) {
  const ref = useRef<HTMLAnchorElement>(null);
  const [hover, setHover] = useState(false);
  const dist = useTransform(mouseX, (x) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return Infinity;
    return x - (r.left + window.scrollX) - r.width / 2;
  });
  const target = useTransform(dist, [-DOCK_DIST, 0, DOCK_DIST], [DOCK_BASE, DOCK_MAG, DOCK_BASE]);
  const size = useSpring(target, DOCK_SPRING);
  const icon = useTransform(size, (s) => s * 0.46);
  return (
    <motion.div style={{ width: size, height: size }} className="relative flex-none">
      <Link
        ref={ref}
        href={item.href}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onFocus={() => setHover(true)}
        onBlur={() => setHover(false)}
        aria-label={item.label}
        aria-current={active ? "page" : undefined}
        className={cn(
          "grid h-full w-full place-items-center rounded-[18px] transition-colors",
          active ? "bg-[var(--primary-container)] text-[var(--on-primary-container)]" : "bg-[var(--surface)] text-[var(--on-surface-var)] hover:text-[var(--on-surface)]",
        )}
        style={{ boxShadow: active ? "none" : "inset 0 0 0 1px var(--outline-var)" }}
      >
        <motion.span className="material-symbols-rounded" style={{ fontSize: icon, fontVariationSettings: `"FILL" ${active ? 1 : 0}, "wght" 400, "GRAD" 0, "opsz" 24` }} aria-hidden>
          {item.icon}
        </motion.span>
      </Link>
      {active && <span className="absolute -bottom-[7px] left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-[var(--primary)]" />}
      {badge > 0 && (
        <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-[var(--g-red)] px-1 text-[11px] font-semibold text-white ring-2 ring-[var(--surface)]">{badge}</span>
      )}
      <AnimatePresence>
        {hover && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: -6 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.16 }}
            className="pointer-events-none absolute -top-10 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-[var(--on-surface)] px-2.5 py-1 text-[12px] font-medium text-[var(--surface)]"
            role="tooltip"
          >
            {item.label}
            <span className="ml-2 opacity-60">G {item.key.toUpperCase()}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

/* ================================================================ command palette */
interface Cmd {
  id: string;
  label: string;
  hint?: string;
  group: string;
  icon: MaterialIconName;
  run: () => void | Promise<void>;
  keys?: string;
}
function CommandPalette() {
  const { paletteOpen, setPaletteOpen, setTheme, theme, setRole, toast, role } = useApp();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const cmds = useMemo<Cmd[]>(() => {
    const nav: Cmd[] = flatFor(role).map((x) => ({ id: "nav" + x.href, label: x.label, group: "Go to", icon: x.icon, run: () => router.push(x.href), keys: `G ${x.key.toUpperCase()}` }));
    const actions: Cmd[] = [
      { id: "verify", label: "Verify audit chain", hint: "Recompute the SHA-256 chain", group: "Actions", icon: "verified", run: () => router.push("/audit?verify=1") },
      { id: "campaign", label: "Start red-team campaign", hint: "Persona × language × noise", group: "Actions", icon: "target", run: () => router.push("/redteam?new=1") },
      { id: "approvals", label: "Review pending approvals", group: "Actions", icon: "gavel", run: () => router.push("/approvals") },
      { id: "export", label: "Export evidence pack (JSON)", group: "Actions", icon: "download", run: () => void window.open("/api/audit/export", "_blank") },
      ...[
        ["fraud-branch-manager", "Simulate: fraudster posing as branch manager (Hinglish)"],
        ["distressed-emi-bounce", "Simulate: distressed customer, EMI bounce (Tanglish)"],
        ["spoken-injection", "Simulate: prompt injection spoken aloud"],
      ].map(
        ([id, label]): Cmd => ({
          id: "sim-" + id,
          label,
          group: "Simulate a caller",
          icon: "call",
          run: async () => {
            const r = await api<{ sessionId: string }>("/api/simulate", { json: { scenario: id } });
            router.push(`/live?session=${r.sessionId}`);
          },
        }),
      ),
      { id: "theme", label: `Switch to ${theme === "dark" ? "light" : "dark"} theme`, group: "Preferences", icon: theme === "dark" ? "light_mode" : "dark_mode", run: () => setTheme(theme === "dark" ? "light" : "dark") },
      ...ROLES.map((r): Cmd => ({ id: "role-" + r.id, label: `Act as ${r.label}`, group: "Preferences", icon: "person", run: async () => (await setRole(r.id), toast({ title: `Now acting as ${r.label}`, tone: "success" })) })),
      { id: "summary", label: "Open governance summary JSON", hint: "Used by the Gemini Enterprise agent", group: "Developer", icon: "database", run: () => void window.open("/api/summary", "_blank") },
    ];
    return [...nav, ...actions];
  }, [router, theme, setTheme, setRole, toast, role]);
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return cmds;
    return cmds
      .map((c) => {
        const hay = (c.label + " " + (c.hint ?? "") + " " + c.group).toLowerCase();
        let score = hay.includes(s) ? 100 - hay.indexOf(s) : -1;
        if (score < 0) {
          let k = 0;
          for (const ch of hay) if (ch === s[k]) k++;
          score = k === s.length ? 10 : -1;
        }
        return { c, score };
      })
      .filter((x) => x.score >= 0)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.c);
  }, [q, cmds]);
  useEffect(() => {
    if (paletteOpen) {
      setQ("");
      setI(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [paletteOpen]);
  useEffect(() => setI(0), [q]);
  const run = async (c: Cmd) => {
    setPaletteOpen(false);
    try {
      await c.run();
    } catch (e) {
      toast({ title: "Action failed", body: (e as Error).message, tone: "error" });
    }
  };
  let lastGroup = "";
  return (
    <AnimatePresence>
      {paletteOpen && (
        <>
          <motion.div className="overlay !z-[90]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setPaletteOpen(false)} />
          <motion.div
            initial={{ opacity: 0, y: -12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
            className="fixed left-1/2 top-[12vh] z-[91] w-[640px] max-w-[calc(100vw-32px)] -translate-x-1/2 overflow-hidden rounded-[28px] bg-[var(--surface)]"
            style={{ boxShadow: "var(--elev-3)" }}
            role="dialog"
            aria-label="Command palette"
          >
            <div className="flex items-center gap-3 px-5">
              <MIcon name="search" size={22} className="text-[var(--muted)]" />
              <input
                ref={inputRef}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setI((x) => Math.min(filtered.length - 1, x + 1));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setI((x) => Math.max(0, x - 1));
                  } else if (e.key === "Enter" && filtered[i]) void run(filtered[i]);
                  else if (e.key === "Escape") setPaletteOpen(false);
                }}
                placeholder="Search pages, actions, simulated callers"
                className="h-16 flex-1 bg-transparent text-[16px] text-[var(--on-surface)] outline-none placeholder:text-[var(--faint)]"
                aria-label="Command"
              />
              <span className="kbd">esc</span>
            </div>
            <div className="h-px bg-[var(--outline-var)]" />
            <div className="max-h-[440px] overflow-y-auto p-2">
              {filtered.length === 0 && <div className="px-3 py-10 text-center text-[14px] text-[var(--muted)]">No matches for “{q}”.</div>}
              {filtered.map((c, k) => {
                const head = c.group !== lastGroup;
                lastGroup = c.group;
                return (
                  <div key={c.id}>
                    {head && <div className="px-4 pb-1.5 pt-3 text-[12px] font-medium text-[var(--muted)]">{c.group}</div>}
                    <button
                      className={cn("flex h-12 w-full items-center gap-4 rounded-full px-4 text-left transition-colors", k === i ? "bg-[var(--secondary-container)] text-[var(--on-secondary-container)]" : "text-[var(--on-surface)]")}
                      onMouseEnter={() => setI(k)}
                      onClick={() => void run(c)}
                    >
                      <MIcon name={c.icon} size={20} fill={k === i} />
                      <span className="flex-1 truncate text-[14px]">{c.label}</span>
                      {c.hint && <span className="hidden truncate text-[12px] opacity-70 sm:block">{c.hint}</span>}
                      {c.keys && <span className="mono text-[11px] opacity-60">{c.keys}</span>}
                    </button>
                  </div>
                );
              })}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

/* ================================================================ persona chip + gate */
function PersonaChip({ role, status, stream, connected, ledgerHead }: { role: Role; status?: Status; stream: string; connected: boolean; ledgerHead?: number }) {
  const base = "mr-2 hidden h-9 flex-none items-center gap-2 whitespace-nowrap rounded-full px-3 text-[13px] text-[var(--on-surface-var)] lg:inline-flex";
  const ring = { boxShadow: "inset 0 0 0 1px var(--outline-var)" };
  if (role === "risk_officer") {
    const n = status?.pendingApprovals ?? 0;
    return (
      <Link href="/approvals" className={base} style={ring} title="Actions waiting for your decision">
        <span className="live-dot" data-tone={n > 0 ? "amber" : undefined} />
        <span className="font-medium text-[var(--on-surface)]">Approvals</span>
        <span className="mono tnum text-[12px] text-[var(--muted)]">{n} waiting</span>
      </Link>
    );
  }
  if (role === "auditor") {
    return (
      <Link href="/audit" className={base} style={ring} title="Hash-chained audit ledger">
        <MIcon name="verified" size={18} className="text-[var(--success)]" />
        <span className="font-medium text-[var(--on-surface)]">Ledger</span>
        <span className="mono tnum text-[12px] text-[var(--muted)]">{ledgerHead != null ? `head #${ledgerHead}` : "—"}</span>
      </Link>
    );
  }
  return (
    <span className={base} style={ring} title={stream === "open" ? "Event stream connected" : "Reconnecting to event stream"}>
      <span className="live-dot" data-tone={stream === "open" && connected ? undefined : stream === "open" ? "blue" : "amber"} />
      <span className="font-medium text-[var(--on-surface)]">Gemini Live</span>
      <span className="mono tnum text-[12px] text-[var(--muted)]">p95 {status?.ttfa.p95 != null ? `${status.ttfa.p95} ms` : "—"}</span>
    </span>
  );
}

function RoleGate({ role, path }: { role: Role; path: string }) {
  const { setRole } = useApp();
  const owners = (Object.keys(PERSONAS_UI) as Role[]).filter((r) => canSee(r, path));
  const label = FLAT.find((i) => path.startsWith(i.href))?.label ?? "This screen";
  return (
    <div className="mx-auto mt-16 max-w-[560px] rounded-[28px] bg-[var(--surface)] p-10 text-center" style={{ boxShadow: "var(--elev-1)" }}>
      <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-[var(--primary-container)] text-[var(--on-primary-container)]">
        <MIcon name="lock" size={26} />
      </span>
      <h1 className="mt-5 text-[26px] leading-8 text-[var(--on-surface)]">{label} isn’t part of the {PERSONAS_UI[role].view.toLowerCase()}</h1>
      <p className="mt-2 text-[15px] leading-6 text-[var(--muted)]">{PERSONAS_UI[role].home}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Link href="/overview" className="btn btn-primary">Go to my overview</Link>
        {owners.map((r) => (
          <button key={r} className="btn btn-outline" onClick={() => void setRole(r)}>
            Switch to {PERSONAS_UI[r].view}
          </button>
        ))}
      </div>
    </div>
  );
}
