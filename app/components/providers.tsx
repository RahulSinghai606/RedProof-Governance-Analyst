"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { ROLES, roleCan, type Role } from "@/lib/domain";
import { setClientRole } from "@/lib/client";

type Theme = "dark" | "light";
interface Toast {
  id: number;
  title: string;
  body?: string;
  tone?: "default" | "success" | "error" | "warn";
}
interface Ctx {
  role: Role;
  setRole: (r: Role) => void;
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
  const [theme, setThemeState] = useState<Theme>("dark");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);

  useEffect(() => {
    try {
      const r = localStorage.getItem("rp-role") as Role | null;
      if (r && ROLES.some((x) => x.id === r)) {
        setRoleState(r);
        setClientRole(r);
      }
      const t = document.documentElement.dataset.theme as Theme | undefined;
      if (t === "light" || t === "dark") setThemeState(t);
    } catch {}
  }, []);

  const setRole = useCallback((r: Role) => {
    setRoleState(r);
    setClientRole(r);
    try {
      localStorage.setItem("rp-role", r);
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
    () => ({ role, setRole, can: (a) => roleCan(role, a), theme, setTheme, paletteOpen, setPaletteOpen, toast, navOpen, setNavOpen }),
    [role, setRole, theme, setTheme, paletteOpen, toast, navOpen],
  );
  return (
    <AppCtx.Provider value={value}>
      {children}
      <div className="fixed bottom-4 right-4 z-[80] flex w-[340px] max-w-[calc(100vw-32px)] flex-col gap-2" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="popover enter flex gap-3 px-3.5 py-3">
            <span
              className="mt-1.5 h-2 w-2 flex-none rounded-full"
              style={{ background: t.tone === "success" ? "var(--allow)" : t.tone === "error" ? "var(--block)" : t.tone === "warn" ? "var(--escalate)" : "var(--redact)" }}
            />
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-fg">{t.title}</div>
              {t.body && <div className="mt-0.5 text-[12px] text-fg-3">{t.body}</div>}
            </div>
          </div>
        ))}
      </div>
    </AppCtx.Provider>
  );
}
