"use client";
import Link from "next/link";
import Script from "next/script";
import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ByKellton, Wordmark } from "@/components/brand/Logo";
import { LoadingScreen } from "@/components/brand/Loader";
import { MIcon } from "@/components/ui/MIcon";
import type { Role } from "@/lib/domain";
import { cn } from "@/lib/format";

interface Persona {
  id: string;
  name: string;
  email: string;
  role: Role;
  title: string;
  blurb: string;
}
declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (o: { client_id: string; callback: (r: { credential: string }) => void; ux_mode?: string; auto_select?: boolean }) => void;
          renderButton: (el: HTMLElement, o: Record<string, unknown>) => void;
        };
      };
    };
  }
}

const ROLE_ICON: Record<Role, "shield_person" | "tune" | "fact_check"> = { risk_officer: "shield_person", ml_engineer: "tune", auditor: "fact_check" };
const ROLE_TINT: Record<Role, string> = { risk_officer: "#4285F4", ml_engineer: "#34A853", auditor: "#FBBC04" };

export function LoginClient({ next, personas, googleClientId }: { next: string; personas: Persona[]; googleClientId: string | null }) {
  const [pick, setPick] = useState(personas[0].id);
  const [busy, setBusy] = useState<null | string>(null);
  const [err, setErr] = useState<string | null>(null);
  const gbtn = useRef<HTMLDivElement>(null);
  const [gReady, setGReady] = useState(false);

  const enter = useCallback(
    async (label: string, req: () => Promise<Response>) => {
      setErr(null);
      setBusy(label);
      try {
        const r = await req();
        if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.error ?? `HTTP ${r.status}`);
        await new Promise((res) => setTimeout(res, 700)); // let the loader breathe
        // Full navigation: client-router caches made before sign-in would replay the auth redirect.
        window.location.replace(next);
        // Watchdog: never leave the user on a spinner.
        setTimeout(() => window.location.assign(next), 8000);
        setTimeout(() => {
          setBusy(null);
          setErr("The console is taking longer than usual to open. Check your connection and try again.");
        }, 15000);
      } catch (e) {
        setBusy(null);
        setErr((e as Error).message === "invalid_token" ? "Google could not verify that sign-in. Please try again." : "Sign-in failed. Please try again.");
      }
    },
    [next],
  );

  const persona = personas.find((p) => p.id === pick)!;

  useEffect(() => {
    if (!gReady || !googleClientId || !window.google || !gbtn.current) return;
    window.google.accounts.id.initialize({
      client_id: googleClientId,
      callback: ({ credential }) =>
        void enter("google", () => fetch("/api/auth/google", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ credential, role: persona.role }) })),
    });
    window.google.accounts.id.renderButton(gbtn.current, { theme: "outline", size: "large", shape: "pill", text: "continue_with", width: 360, logo_alignment: "left" });
  }, [gReady, googleClientId, enter, persona.role]);

  return (
    <div className="relative min-h-dvh bg-[var(--surface-dim)]">
      {googleClientId && <Script src="https://accounts.google.com/gsi/client" strategy="afterInteractive" onLoad={() => setGReady(true)} />}
      <AnimatePresence>{busy && <LoadingScreen fullscreen title="Preparing your workspace" detail={busy === "google" ? "Verifying your Google account" : `Signing in as ${persona.name} · ${persona.title}`} />}</AnimatePresence>

      <div className="mx-auto flex min-h-dvh max-w-[1040px] flex-col px-4 py-8">
        <div className="flex items-center justify-between">
          <Link href="/" aria-label="RedProof Voice home">
            <Wordmark size={18} />
          </Link>
          <Link href="/" className="btn btn-text btn-sm">
            <MIcon name="arrow_back" size={18} />
            Back to site
          </Link>
        </div>

        <motion.main
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: [0.2, 0, 0, 1] }}
          className="my-auto grid gap-10 rounded-[28px] bg-[var(--surface)] p-8 md:grid-cols-[1fr_1.15fr] md:p-12"
          style={{ boxShadow: "var(--card-border) 0 0 0 1px" }}
        >
          <section className="flex flex-col">
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-[var(--primary-container)] text-[var(--on-primary-container)]">
              <MIcon name="verified_user" size={26} fill />
            </span>
            <h1 className="mt-6 text-[36px] leading-[44px] tracking-[-0.25px] text-[var(--on-surface)]">Sign in</h1>
            <p className="mt-3 text-[16px] leading-6 text-[var(--on-surface-var)]">to continue to the RedProof Voice console for Kosha Finance.</p>
            <ul className="mt-8 space-y-4 text-[14px] text-[var(--on-surface-var)]">
              {[
                ["shield_person", "Every voice turn governed before it acts"],
                ["gavel", "Approve risky actions while the caller waits"],
                ["fact_check", "Tamper-evident ledger for DPDP and RBI audits"],
              ].map(([i, t]) => (
                <li key={t} className="flex items-center gap-3">
                  <MIcon name={i as "gavel"} size={20} className="text-[var(--primary)]" />
                  {t}
                </li>
              ))}
            </ul>
            <div className="mt-auto hidden pt-10 text-[12px] text-[var(--muted)] md:block">
              Demo tenant. Kosha Finance and all customer data shown are fictional.
            </div>
          </section>

          <section>
            {googleClientId ? (
              <div className="flex flex-col items-center gap-3">
                <div ref={gbtn} className="flex h-11 min-w-[300px] justify-center" />
                <p className="text-center text-[12px] text-[var(--muted)]">You’ll join as <b className="font-medium text-[var(--on-surface-var)]">{persona.title}</b>. Change the role below.</p>
              </div>
            ) : (
              <button disabled className="btn btn-outline h-11 w-full !text-[var(--on-surface-var)]" title="Google sign-in is not configured on this deployment">
                <GoogleG /> Continue with Google
              </button>
            )}

            <div className="my-7 flex items-center gap-3 text-[12px] font-medium text-[var(--muted)]">
              <span className="h-px flex-1 bg-[var(--outline-var)]" />
              or explore the demo workspace as
              <span className="h-px flex-1 bg-[var(--outline-var)]" />
            </div>

            <div role="radiogroup" aria-label="Demo persona" className="grid gap-2">
              {personas.map((p) => {
                const on = p.id === pick;
                return (
                  <button
                    key={p.id}
                    role="radio"
                    aria-checked={on}
                    onClick={() => setPick(p.id)}
                    className={cn("flex items-start gap-4 rounded-[20px] p-4 text-left transition-colors", on ? "bg-[var(--primary-container)]" : "hover:bg-[var(--surface-1)]")}
                    style={{ boxShadow: on ? "none" : "inset 0 0 0 1px var(--outline-var)" }}
                  >
                    <span className="grid h-11 w-11 flex-none place-items-center rounded-full text-white" style={{ background: ROLE_TINT[p.role] }}>
                      <MIcon name={ROLE_ICON[p.role]} size={22} fill />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cn("block text-[15px] font-medium", on ? "text-[var(--on-primary-container)]" : "text-[var(--on-surface)]")}>
                        {p.name} <span className="font-normal opacity-70">· {p.title}</span>
                      </span>
                      <span className={cn("mt-0.5 block text-[13px] leading-5", on ? "text-[var(--on-primary-container)] opacity-80" : "text-[var(--muted)]")}>{p.blurb}</span>
                    </span>
                    <span className={cn("mt-1 grid h-5 w-5 flex-none place-items-center rounded-full", on ? "bg-[var(--primary)]" : "")} style={{ boxShadow: on ? "none" : "inset 0 0 0 2px var(--outline)" }}>
                      {on && <span className="h-2 w-2 rounded-full bg-[var(--on-primary)]" />}
                    </span>
                  </button>
                );
              })}
            </div>

            {err && <div className="mt-4 rounded-xl bg-[var(--error-c)] px-4 py-3 text-[13px] text-[var(--error)]">{err}</div>}

            <div className="mt-6 flex items-center justify-end gap-2">
              <Link href="/" className="btn btn-text">
                Cancel
              </Link>
              <button
                className="btn btn-primary"
                disabled={!!busy}
                onClick={() => void enter("demo", () => fetch("/api/auth/demo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ persona: pick }) }))}
              >
                Enter workspace
                <MIcon name="arrow_forward" size={18} />
              </button>
            </div>
          </section>
        </motion.main>

        <footer className="mt-6 flex flex-wrap items-center justify-between gap-3 text-[12px] text-[var(--muted)]">
          <span className="inline-flex items-center gap-3"><ByKellton height={13} className="text-[var(--on-surface-var)]" /><span>Built with Gemini on Google Cloud · asia-south1</span></span>
          <span className="flex gap-5">
            <a href="https://github.com/RahulSinghai606/RedProof-Governance-Analyst" className="hover:text-[var(--on-surface)]">Docs</a>
            <Link href="/#governance" className="hover:text-[var(--on-surface)]">Governance</Link>
            <Link href="/#privacy" className="hover:text-[var(--on-surface)]">Privacy</Link>
          </span>
        </footer>
      </div>
    </div>
  );
}

function GoogleG() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z" />
      <path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.7l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.1-13.5-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z" />
    </svg>
  );
}
