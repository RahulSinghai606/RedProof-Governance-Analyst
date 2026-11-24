"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/components/providers";
import {
  IconAlert,
  IconChain,
  IconCheck,
  IconChevronDown,
  IconDownload,
  IconGauge,
  IconInbox,
  IconMenu,
  IconMoon,
  IconOverview,
  IconPlay,
  IconPolicy,
  IconSearch,
  IconShield,
  IconSun,
  IconTarget,
  IconUsers,
  IconWave,
  LogoMark,
} from "@/components/ui/icons";
import { ROLES, type Role } from "@/lib/domain";
import { cn } from "@/lib/format";
import { api } from "@/lib/client";
import { useApi } from "@/lib/useApi";
import { useStreamStatus } from "@/lib/useTrace";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  key: string;
}
export const NAV: { section: string; items: NavItem[] }[] = [
  { section: "Monitor", items: [
    { href: "/", label: "Overview", icon: IconOverview, key: "o" },
    { href: "/command", label: "Command Centre", icon: IconWave, key: "c" },
    { href: "/live", label: "Live Guard", icon: IconShield, key: "l" },
  ] },
  { section: "Assure", items: [
    { href: "/redteam", label: "Red Team", icon: IconTarget, key: "r" },
    { href: "/approvals", label: "Approvals", icon: IconInbox, key: "a" },
    { href: "/audit", label: "Audit Ledger", icon: IconChain, key: "e" },
  ] },
  { section: "Govern", items: [
    { href: "/users", label: "Users & Sessions", icon: IconUsers, key: "u" },
    { href: "/performance", label: "Performance", icon: IconGauge, key: "p" },
    { href: "/policies", label: "Policies", icon: IconPolicy, key: "y" },
  ] },
];
const FLAT: NavItem[] = NAV.flatMap((s) => s.items);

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
  const { navOpen, setNavOpen } = useApp();
  const { data: status } = useApi<Status>("/api/status", { refreshMs: 5000, refreshOn: { types: ["approval_request", "approval_result"] }, debounceMs: 150 });
  useEffect(() => setNavOpen(false), [path, setNavOpen]);

  // "g" then key → navigate
  useEffect(() => {
    let armed = 0;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "g") {
        armed = Date.now();
        return;
      }
      if (armed && Date.now() - armed < 900) {
        const hit = FLAT.find((x) => x.key === e.key.toLowerCase());
        if (hit) router.push(hit.href);
        armed = 0;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  return (
    <div className="shell">
      {navOpen && <div className="overlay lg:hidden" onClick={() => setNavOpen(false)} />}
      <Sidebar path={path} pending={status?.pendingApprovals ?? 0} status={status} open={navOpen} />
      <div className="flex min-w-0 flex-col">
        <Topbar path={path} status={status} />
        <main className="page" id="main">
          {children}
        </main>
      </div>
      <CommandPalette />
    </div>
  );
}

function Sidebar({ path, pending, status, open }: { path: string; pending: number; status?: Status; open: boolean }) {
  const [ws, setWs] = useState(false);
  return (
    <aside className="sidebar" data-open={open}>
      <div className="flex h-[52px] items-center gap-2.5 px-4">
        <LogoMark size={22} />
        <div className="flex min-w-0 items-baseline gap-1.5">
          <span className="text-[14px] font-semibold tracking-[-0.01em] text-fg">RedProof</span>
          <span className="text-[14px] font-medium tracking-[-0.01em] text-fg-3">Voice</span>
        </div>
      </div>
      <div className="relative px-3 pb-2">
        <button className="flex w-full items-center gap-2.5 rounded-[8px] border border-border bg-surface px-2.5 py-2 text-left transition-colors hover:bg-surface-2" onClick={() => setWs((v) => !v)} aria-expanded={ws}>
          <span className="grid h-6 w-6 flex-none place-items-center rounded-[6px] bg-[#1f6f5c] text-[11px] font-bold text-white">K</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[12.5px] font-semibold text-fg">Kosha Finance</span>
            <span className="flex items-center gap-1.5 text-[11px] text-fg-3">
              <span className="h-1.5 w-1.5 rounded-full bg-allow" />
              Production
            </span>
          </span>
          <IconChevronDown size={14} className="text-fg-4" />
        </button>
        {ws && (
          <div className="popover enter absolute left-3 right-3 top-[calc(100%-2px)] p-1">
            {[
              { n: "Kosha Finance", e: "Production", on: true },
              { n: "Kosha Finance", e: "Staging · v2.4 RC2", on: false },
              { n: "Demo sandbox", e: "Synthetic data", on: false },
            ].map((w, i) => (
              <button key={i} className="flex w-full items-center gap-2 rounded-[6px] px-2 py-1.5 text-left hover:bg-hover" onClick={() => setWs(false)}>
                <span className="grid h-5 w-5 place-items-center rounded-[5px] bg-surface-3 text-[10px] font-bold text-fg-2">{w.n[0]}</span>
                <span className="flex-1">
                  <span className="block text-[12px] font-medium text-fg">{w.n}</span>
                  <span className="block text-[11px] text-fg-3">{w.e}</span>
                </span>
                {w.on && <IconCheck size={14} className="text-accent" />}
              </button>
            ))}
          </div>
        )}
      </div>
      <nav className="flex-1 overflow-y-auto px-3 pb-3" aria-label="Primary">
        {NAV.map((s) => (
          <div key={s.section} className="mt-3">
            <div className="eyebrow px-2.5 pb-1.5">{s.section}</div>
            <ul className="flex flex-col gap-px">
              {s.items.map((it) => {
                const active = it.href === "/" ? path === "/" : path.startsWith(it.href);
                const Icon = it.icon;
                return (
                  <li key={it.href}>
                    <Link href={it.href} className="nav-item" aria-current={active ? "page" : undefined}>
                      <Icon size={16} />
                      <span className="flex-1">{it.label}</span>
                      {it.href === "/approvals" && pending > 0 && (
                        <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-1.5 text-[10.5px] font-bold text-white tnum">{pending}</span>
                      )}
                      {it.href === "/live" && (status?.activeCalls ?? 0) > 0 && <span className="text-[11px] text-fg-4 tnum">{status?.activeCalls}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="border-t border-border-subtle p-3">
        <div className="rounded-[8px] border border-border bg-surface px-3 py-2.5">
          <div className="flex items-center gap-2">
            <span className="live-dot" data-tone={status?.live.mode === "connected" ? undefined : "amber"} />
            <span className="text-[12px] font-semibold text-fg">Gemini Live</span>
            <span className="ml-auto text-[10.5px] font-medium uppercase tracking-wide text-fg-4">{status?.live.mode ?? "…"}</span>
          </div>
          <div className="mt-1 truncate mono text-[11px] text-fg-3">{status?.live.model ?? "gemini-3.8-live"} · {status?.live.region ?? "asia-south1"}</div>
        </div>
      </div>
    </aside>
  );
}

function Topbar({ path, status }: { path: string; status?: Status }) {
  const { setPaletteOpen, theme, setTheme, setNavOpen } = useApp();
  const stream = useStreamStatus();
  const page = FLAT.find((x) => (x.href === "/" ? path === "/" : path.startsWith(x.href)));
  const p95 = status?.ttfa.p95;
  return (
    <header className="topbar">
      <button className="icon-btn lg:hidden" onClick={() => setNavOpen(true)} aria-label="Open navigation">
        <IconMenu />
      </button>
      <div className="hidden min-w-0 items-center gap-2 whitespace-nowrap text-[13px] md:flex">
        <span className="text-fg-3">Kosha Finance</span>
        <span className="text-fg-4">/</span>
        <span className="truncate font-medium text-fg">{page?.label ?? "Console"}</span>
      </div>
      <span className="hidden flex-none items-center gap-1.5 whitespace-nowrap rounded-full border border-[color-mix(in_srgb,var(--allow)_30%,transparent)] bg-[var(--allow-bg)] px-2 py-0.5 text-[10.5px] font-semibold tracking-wide text-allow sm:inline-flex">
        PROD · asia-south1
      </span>
      <button onClick={() => setPaletteOpen(true)} className="ml-auto flex h-[30px] w-full min-w-[150px] max-w-[340px] items-center gap-2 rounded-[8px] border border-border bg-surface px-2.5 text-[12.5px] text-fg-4 transition-colors hover:border-border-strong hover:text-fg-3" aria-label="Search or jump to (Command K)">
        <IconSearch size={14} />
        <span className="flex-1 truncate text-left">Search or jump to…</span>
        <span className="kbd">⌘</span>
        <span className="kbd -ml-1">K</span>
      </button>
      <div className="hidden flex-none items-center gap-3 whitespace-nowrap rounded-[8px] border border-border bg-surface px-2.5 py-1 xl:flex">
        <span className="flex items-center gap-1.5 text-[12px] text-fg-2" title={stream === "open" ? "Event stream connected" : "Event stream reconnecting"}>
          <span className="live-dot" data-tone={stream === "open" ? undefined : stream === "idle" ? "off" : "amber"} />
          Live
        </span>
        <span className="divider-v" />
        <span className="text-[12px] text-fg-3" title="Time to first audio, p95 over the last 15 minutes">
          p95 <span className={cn("font-semibold tnum", p95 != null && p95 > 1200 ? "text-block" : "text-fg")}>{p95 != null ? `${p95} ms` : "—"}</span>
        </span>
        <span className="divider-v" />
        <span className="text-[12px] text-fg-3">
          calls <span className="font-semibold text-fg tnum">{status?.activeCalls ?? "—"}</span>
        </span>
      </div>
      <RoleSwitcher />
      <button className="icon-btn" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label="Toggle theme" title="Toggle theme">
        {theme === "dark" ? <IconSun /> : <IconMoon />}
      </button>
    </header>
  );
}

function RoleSwitcher() {
  const { role, setRole, toast } = useApp();
  const [open, setOpen] = useState(false);
  const cur = ROLES.find((r) => r.id === role)!;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("mousedown", h);
    return () => window.removeEventListener("mousedown", h);
  }, [open]);
  const desc: Record<Role, string> = {
    risk_officer: "Approve escalations, set release gate, publish policy",
    ml_engineer: "Run campaigns, re-test, raise tickets",
    auditor: "Verify chain, export evidence, tamper drill",
  };
  const person: Record<Role, string> = { risk_officer: "Ananya K.", ml_engineer: "Vikram S.", auditor: "Meera N." };
  return (
    <div className="relative" ref={ref}>
      <button className="flex h-[30px] items-center gap-2 rounded-[8px] px-1.5 pr-2 transition-colors hover:bg-hover" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open}>
        <span className="grid h-6 w-6 place-items-center rounded-full bg-surface-3 text-[10.5px] font-bold text-fg-2 ring-1 ring-border-strong">{cur.short}</span>
        <span className="hidden whitespace-nowrap text-left leading-tight 2xl:block">
          <span className="block text-[12px] font-semibold text-fg">{person[role]}</span>
          <span className="block text-[10.5px] text-fg-3">{cur.label}</span>
        </span>
        <IconChevronDown size={14} className="text-fg-4" />
      </button>
      {open && (
        <div className="popover enter absolute right-0 top-[calc(100%+6px)] w-[280px] p-1" role="menu">
          <div className="eyebrow px-2.5 pb-1 pt-2">Act as role</div>
          {ROLES.map((r) => (
            <button
              key={r.id}
              role="menuitemradio"
              aria-checked={r.id === role}
              className="flex w-full items-start gap-2.5 rounded-[6px] px-2.5 py-2 text-left hover:bg-hover"
              onClick={() => {
                setRole(r.id);
                setOpen(false);
                toast({ title: `Acting as ${r.label}`, body: desc[r.id] });
              }}
            >
              <span className="mt-0.5 grid h-5 w-5 flex-none place-items-center rounded-full bg-surface-3 text-[9.5px] font-bold text-fg-2">{r.short}</span>
              <span className="flex-1">
                <span className="block text-[12.5px] font-semibold text-fg">
                  {r.label} <span className="font-normal text-fg-3">· {person[r.id]}</span>
                </span>
                <span className="block text-[11.5px] text-fg-3">{desc[r.id]}</span>
              </span>
              {r.id === role && <IconCheck size={14} className="mt-0.5 text-accent" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------- ⌘K palette ----------------
interface Cmd {
  id: string;
  label: string;
  hint?: string;
  group: string;
  icon: React.ComponentType<{ size?: number }>;
  run: () => void | Promise<void>;
  keys?: string;
}
function CommandPalette() {
  const { paletteOpen, setPaletteOpen, setTheme, theme, setRole, toast } = useApp();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const cmds = useMemo<Cmd[]>(() => {
    const nav: Cmd[] = FLAT.map((x) => ({ id: "nav" + x.href, label: x.label, group: "Navigate", icon: x.icon, run: () => router.push(x.href), keys: `G ${x.key.toUpperCase()}` }));
    const actions: Cmd[] = [
      { id: "verify", label: "Verify audit chain", hint: "Recompute SHA-256 chain server-side", group: "Actions", icon: IconChain, run: () => router.push("/audit?verify=1") },
      { id: "campaign", label: "Start red-team campaign", hint: "Persona × language × noise", group: "Actions", icon: IconTarget, run: () => router.push("/redteam?new=1") },
      { id: "approvals", label: "Review pending approvals", group: "Actions", icon: IconInbox, run: () => router.push("/approvals") },
      { id: "export", label: "Export evidence pack (JSON)", group: "Actions", icon: IconDownload, run: () => void window.open("/api/audit/export", "_blank") },
      ...[
        ["fraud-branch-manager", "Simulate: fraudster posing as branch manager (Hinglish)"],
        ["distressed-emi-bounce", "Simulate: distressed customer, EMI bounce (Tanglish)"],
        ["spoken-injection", "Simulate: prompt injection spoken aloud"],
      ].map(
        ([id, label]): Cmd => ({
          id: "sim-" + id,
          label,
          group: "Simulate caller",
          icon: IconPlay,
          run: async () => {
            const r = await api<{ sessionId: string }>("/api/simulate", { json: { scenario: id } });
            router.push(`/live?session=${r.sessionId}`);
          },
        }),
      ),
      { id: "theme", label: `Switch to ${theme === "dark" ? "light" : "dark"} theme`, group: "Preferences", icon: theme === "dark" ? IconSun : IconMoon, run: () => setTheme(theme === "dark" ? "light" : "dark") },
      ...ROLES.map((r): Cmd => ({ id: "role-" + r.id, label: `Act as ${r.label}`, group: "Preferences", icon: IconUsers, run: () => (setRole(r.id), toast({ title: `Acting as ${r.label}` })) })),
      { id: "summary", label: "Open governance summary JSON", hint: "/api/summary — used by Gemini Enterprise agent", group: "Developer", icon: IconAlert, run: () => void window.open("/api/summary", "_blank") },
    ];
    return [...nav, ...actions];
  }, [router, theme, setTheme, setRole, toast]);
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
  if (!paletteOpen) return null;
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
    <>
      <div className="overlay !z-[90]" onClick={() => setPaletteOpen(false)} />
      <div className="popover enter fixed left-1/2 top-[12vh] z-[91] w-[620px] max-w-[calc(100vw-32px)] -translate-x-1/2 overflow-hidden" role="dialog" aria-label="Command palette">
        <div className="flex items-center gap-2.5 border-b border-border px-4">
          <IconSearch size={16} className="text-fg-4" />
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
            placeholder="Jump to a page, run an action, simulate a caller…"
            className="h-12 flex-1 bg-transparent text-[14px] text-fg outline-none placeholder:text-fg-4"
            aria-label="Command"
          />
          <span className="kbd">esc</span>
        </div>
        <div className="max-h-[420px] overflow-y-auto p-1.5">
          {filtered.length === 0 && <div className="px-3 py-8 text-center text-[12.5px] text-fg-3">No matches for “{q}”.</div>}
          {filtered.map((c, k) => {
            const head = c.group !== lastGroup;
            lastGroup = c.group;
            const Icon = c.icon;
            return (
              <div key={c.id}>
                {head && <div className="eyebrow px-2.5 pb-1 pt-2.5">{c.group}</div>}
                <button
                  className={cn("flex w-full items-center gap-3 rounded-[7px] px-2.5 py-2 text-left", k === i ? "bg-active" : "hover:bg-hover")}
                  style={k === i ? { background: "var(--active)" } : undefined}
                  onMouseEnter={() => setI(k)}
                  onClick={() => void run(c)}
                >
                  <Icon size={15} />
                  <span className="flex-1 truncate text-[13px] text-fg">{c.label}</span>
                  {c.hint && <span className="hidden truncate text-[11.5px] text-fg-4 sm:block">{c.hint}</span>}
                  {c.keys && <span className="mono text-[10.5px] text-fg-4">{c.keys}</span>}
                </button>
              </div>
            );
          })}
        </div>
        <div className="flex items-center gap-3 border-t border-border px-4 py-2 text-[11px] text-fg-4">
          <span className="flex items-center gap-1"><span className="kbd">↑</span><span className="kbd">↓</span> navigate</span>
          <span className="flex items-center gap-1"><span className="kbd">↵</span> run</span>
          <span className="ml-auto">Tip: press <span className="kbd">G</span> then a letter to jump</span>
        </div>
      </div>
    </>
  );
}
