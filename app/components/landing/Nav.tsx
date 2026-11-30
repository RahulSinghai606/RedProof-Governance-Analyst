"use client";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { Wordmark } from "@/components/brand/Logo";
import { MIcon } from "@/components/ui/MIcon";
import { Arrow, EASE } from "./motion";

const LINKS = [
  { href: "#product", label: "Product" },
  { href: "#how", label: "How it works" },
  { href: "#governance", label: "Governance" },
  { href: "#gemini", label: "Gemini" },
  { href: "#pricing", label: "Pricing" },
];

export function Nav() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 24);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);

  return (
    <header className="lp-nav" data-scrolled={scrolled || open}>
      <div className="lp-wrap">
        <nav className="lp-nav-pill" aria-label="Primary">
          <Link href="/" aria-label="RedProof Voice home" className="inline-flex items-center">
            <Wordmark tone="light" size={18} />
          </Link>
          <div className="lp-nav-links">
            {LINKS.map((l) => (
              <a key={l.href} href={l.href}>
                {l.label}
              </a>
            ))}
          </div>
          <div className="lp-nav-actions">
            <Link href="/login" className="lp-btn lp-btn-sm lp-btn-ghost lp-nav-signin">
              Sign in
            </Link>
            <Link href="/overview" prefetch={false} className="lp-btn lp-btn-sm lp-btn-fill">
              Open console <Arrow />
            </Link>
            <button type="button" className="lp-nav-menu" aria-expanded={open} aria-controls="lp-sheet" aria-label={open ? "Close menu" : "Open menu"} onClick={() => setOpen((o) => !o)}>
              <MIcon name={open ? "close" : "menu"} size={22} />
            </button>
          </div>
        </nav>
        <AnimatePresence>
          {open && (
            <motion.div
              id="lp-sheet"
              className="lp-sheet"
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.3, ease: EASE }}
            >
              {LINKS.map((l) => (
                <a key={l.href} href={l.href} onClick={() => setOpen(false)}>
                  {l.label}
                </a>
              ))}
              <Link href="/login" onClick={() => setOpen(false)}>
                Sign in
              </Link>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </header>
  );
}
