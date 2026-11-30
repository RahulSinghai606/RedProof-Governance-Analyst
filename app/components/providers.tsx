"use client";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { ROLES, roleCan, type Role } from "@/lib/domain";
import { setClientRole } from "@/lib/client";
import type { Session } from "@/lib/session";

type Theme = "dark" | "light";
interface Toast {
  id: number;
  title: string;
  body?: string;
  tone?: "default" | "success" | "error" | "warn";
}
interface Ctx {
  session: Session | null;
  role: Role;
  setRole: (r: Role) => Promise<void>;
  can: (action: string) => boolean;
  theme: Theme;
  setTheme: (t: Theme) => void;
  paletteOpen: boolean;
  setPaletteOpen: (v: boolean) => void;
  toast: (t: Omit<Toast, "id">) => void;
  navOpen: boolean;
  setNavOpen: (v: boolean) => void;
}
const AppCtx = createContext<Ctx | null>(null);

export function useApp() {
  const c = useContext(AppCtx);
  if (!c) throw new Error("useApp outside provider");
  return c;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [role, setRoleState] = useState<Role>("risk_officer");
  const [session, setSession] = useState<Session | null>(null);
  const [theme, setThemeState] = useState<Theme>("light");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const pathname = usePathname();
  useEffect(() => {
    if (pathname === "/" || pathname === "/login") return;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { session: Session | null }) => {
        if (!d.session) return;
        setSession(d.session);
        if (ROLES.some((x) => x.id === d.session!.role)) {
          setRoleState(d.session.role);
          setClientRole(d.session.role);
        }
      })
      .catch(() => {});
  }, [pathname]);

  useEffect(() => {
    try {
      const t = document.documentElement.dataset.theme as Theme | undefined;
      if (t === "light" || t === "dark") setThemeState(t);
    } catch {}
  }, []);

  const setRole = useCallback(async (r: Role) => {
    setRoleState(r);
    setClientRole(r);
    try {
      const res = await fetch("/api/auth/me", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ role: r }) });
      if (res.ok) setSession((s) => (s ? { ...s, role: r } : s));
    } catch {}
  }, []);
  const setTheme = useCallback((t: Theme) => {
    setThemeState(t);
    document.documentElement.dataset.theme = t;
    try {
      localStorage.setItem("rp-theme", t);
    } catch {}
  }, []);
  const toast = useCallback((t: Omit<Toast, "id">) => {
    const id = Date.now() + Math.random();
    setToasts((xs) => [...xs.slice(-3), { ...t, id }]);
    setTimeout(() => setToasts((xs) => xs.filter((x) => x.id !== id)), 4200);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const value = useMemo<Ctx>(
    () => ({ session, role, setRole, can: (a) => roleCan(role, a), theme, setTheme, paletteOpen, setPaletteOpen, toast, navOpen, setNavOpen }),
    [session, role, setRole, theme, setTheme, paletteOpen, toast, navOpen],
  );
  return (
    <AppCtx.Provider value={value}>
      {children}
      <div className="fixed bottom-28 right-6 z-[80] flex w-[360px] max-w-[calc(100vw-32px)] flex-col gap-2" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="enter flex gap-3 rounded-2xl px-4 py-3.5" style={{ background: "var(--on-surface)", color: "var(--surface)", boxShadow: "var(--elev-3)" }}>
            <span
              className="mt-1.5 h-2 w-2 flex-none rounded-full"
              style={{ background: t.tone === "success" ? "var(--allow)" : t.tone === "error" ? "var(--block)" : t.tone === "warn" ? "var(--escalate)" : "var(--redact)" }}
            />
            <div className="min-w-0">
              <div className="text-[14px] font-medium">{t.title}</div>
              {t.body && <div className="mt-0.5 text-[13px] opacity-75">{t.body}</div>}
            </div>
          </div>
        ))}
      </div>
    </AppCtx.Provider>
  );
}
