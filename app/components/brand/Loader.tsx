// The "speeder": RedProof's loading character, with Google-coloured speed lines.
export function Speeder({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <div className={`speeder ${className ?? ""}`} style={style} aria-hidden>
      <div className="ship">
        <span>
          <span />
          <span />
          <span />
          <span />
        </span>
        <div className="base">
          <span />
          <div className="face" />
        </div>
      </div>
    </div>
  );
}

export function SpeedLines() {
  return (
    <div className="speedlines" aria-hidden>
      <span />
      <span />
      <span />
      <span />
    </div>
  );
}

/** Full-area loading state: speeder + speed lines + title + indeterminate bar. */
export function LoadingScreen({ title = "Loading", detail, fullscreen = false }: { title?: string; detail?: string; fullscreen?: boolean }) {
  return (
    <div className={`relative flex flex-col items-center justify-center overflow-hidden ${fullscreen ? "fixed inset-0 z-[90] bg-[var(--surface-dim)]" : "min-h-[60vh]"}`} role="status" aria-live="polite">
      <SpeedLines />
      <Speeder />
      <div className="relative mt-10 text-center">
        <div className="t-title-l text-[var(--on-surface)]">{title}</div>
        {detail && <div className="mt-1 text-[13px] text-[var(--muted)]">{detail}</div>}
        <div className="relative mx-auto mt-6 h-1 w-56 overflow-hidden rounded-full bg-[var(--surface-2x)]">
          <div className="absolute inset-y-0 w-1/3 rounded-full" style={{ background: "var(--gemini)", animation: "rp-progress 1.6s cubic-bezier(.2,0,0,1) infinite" }} />
        </div>
      </div>
      <style>{`@keyframes rp-progress{0%{transform:translateX(-110%)}100%{transform:translateX(330%)}}`}</style>
    </div>
  );
}
