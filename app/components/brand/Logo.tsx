// RedProof mark: a shield whose voice-wave is drawn in the four Google accent colours.
export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <path d="M16 2.5 5 6.6v8.2c0 6.9 4.6 12.6 11 14.7 6.4-2.1 11-7.8 11-14.7V6.6L16 2.5Z" fill="var(--primary)" />
      <g strokeWidth="2.4" strokeLinecap="round">
        <path d="M10.5 13.5v5" stroke="#4285F4" />
        <path d="M14.2 11v10" stroke="#EA4335" />
        <path d="M17.8 9.5v13" stroke="#FBBC04" />
        <path d="M21.5 12.5v7" stroke="#34A853" />
      </g>
      <path d="M16 2.5 5 6.6v8.2c0 6.9 4.6 12.6 11 14.7" fill="none" stroke="rgba(255,255,255,.18)" />
    </svg>
  );
}

export function Wordmark({ size = 22, tone = "auto" }: { size?: number; tone?: "auto" | "light" }) {
  const c = tone === "light" ? "#F8FAFD" : "var(--on-surface)";
  const m = tone === "light" ? "rgba(248,250,253,.66)" : "var(--muted)";
  return (
    <span className="inline-flex items-center gap-2.5" style={{ fontSize: size, lineHeight: 1 }}>
      <Mark size={Math.round(size * 1.3)} />
      <span style={{ color: c, fontWeight: 500, letterSpacing: "-0.2px" }}>
        RedProof <span style={{ color: m, fontWeight: 400 }}>Voice</span>
      </span>
    </span>
  );
}
