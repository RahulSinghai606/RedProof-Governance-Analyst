# RedProof Voice — Design system v2 ("Google Cloud product" look)

Goal: the console and landing must read like a first-party Google Cloud / Gemini product designed by a
professional product designer: Material 3 structure, Google Sans type, Google's four-colour palette used
with restraint, Gemini gradient only for AI moments. Calm, spacious, precise. NOT a dense hacker dashboard.

We are NOT Google: never use the Google "G" logo, the Google wordmark, or say "by Google". Credit line is
"Built with Gemini on Google Cloud".

## Type
- `Google Sans Flex` (variable 400–700) — everything: display, headings, UI. `var(--font-sans)`.
- `Google Sans Code` — IDs, hashes, latency numbers, code. `var(--font-mono)`.
- Scale (px / line-height / weight / tracking):
  - Display L 64/72/400/-0.5px (landing hero 88/96/400/-1.5px) · Display S 44/52/400/-0.25px
  - Headline 32/40/400 · Title L 22/28/500 · Title M 16/24/500/0.1px · Title S 14/20/500/0.1px
  - Body L 16/24/400 · Body M 14/20/400/0.25px · Body S 12/16/400/0.4px
  - Label L 14/20/500/0.1px · Label M 12/16/500/0.5px · Label S 11/16/500/0.5px
- Page title = Headline (32px, weight 400). Card titles = Title M (16/500). Never bold 700 except numerals in KPI.
- Numbers: `font-variant-numeric: tabular-nums`. KPI numerals: 36/44/400 Google Sans.

## Colour tokens (CSS vars on :root, dark overrides on [data-theme="dark"])
Light (default for console):
- `--surface` #FFFFFF · `--surface-dim` #F8FAFD (page ground) · `--surface-1` #F0F4F9 · `--surface-2` #E9EEF6 · `--surface-3` #DDE3EA
- `--on-surface` #1F1F1F · `--on-surface-var` #444746 · `--muted` #5E5E5E (min contrast 4.5 on surface) · `--faint` #8E918F
- `--outline` #C4C7C5 · `--outline-var` #E1E3E1
- `--primary` #0B57D0 · `--on-primary` #FFFFFF · `--primary-container` #D3E3FD · `--on-primary-container` #041E49
- Google palette accents: `--g-blue` #4285F4 · `--g-red` #EA4335 · `--g-yellow` #FBBC04 · `--g-green` #34A853
- Status (text / container): success #146C2E / #C4EED0 · warning #8C4A00 / #FFE2A8 (escalate) · error #B3261E / #F9DEDC · info #0B57D0 / #D3E3FD · tertiary (step-up) #7438C9 / #EADDFF
- Gemini gradient (AI moments only: Gemini Live state, Live Guard verdict accent, analyst): `linear-gradient(90deg,#4285F4 0%,#9B72CB 55%,#D96570 100%)`
Dark (Gemini dark):
- surface #1B1C1D · surface-dim #131314 · surface-1 #1E1F20 · surface-2 #282A2C · surface-3 #333537
- on-surface #E3E3E3 · on-surface-var #C4C7C5 · muted #A8ABAE · outline #444746 · outline-var #333537
- primary #A8C7FA · on-primary #062E6F · primary-container #0842A0 · status containers at 24–28% alpha

Decision chips: ALLOW=success · REDACT=info · STEP_UP=tertiary · ESCALATE=warning · BLOCK=error.
Severity: critical=error filled · high=error tonal · medium=warning tonal · low=neutral tonal.

## Shape & elevation (Material 3)
- Radius: chips 8 · inputs 12 (search pill 28) · buttons full (999) · cards 24 · large panels/hero 32 · dialogs 28 · landing hero bottom 80.
- Cards: `--surface` on `--surface-dim` ground, NO border in light theme (separation by tone), 1px `--outline-var` border in dark.
- Elevation used only for floating UI (dock, menus, dialogs, toasts): `0 1px 3px rgba(60,64,67,.15), 0 4px 8px 3px rgba(60,64,67,.08)`.
- Spacing: 4px grid. Page side padding 32 (≥1440: auto-centered max-width 1440). Card padding 24. Gap between cards 16.

## Components (class names in globals.css — pages use these, never ad-hoc colours)
- Buttons (height 40, padding 0 24, Label L): `.btn` (= tonal), `.btn-primary` (filled primary), `.btn-outline`, `.btn-text`, `.btn-danger`, `.btn-success`, sizes `.btn-sm` (32) `.btn-lg` (48). Icon buttons `.icon-btn` 40 circle.
- Chips `.chip` (32 high, 8 radius, outline) / `.chip[aria-pressed=true]` (secondary container). Status badge `.badge` 24 high pill, tonal container + dot.
- Segmented `.seg` = M3 segmented button (outlined, 40 high, selected = secondary container + check).
- Inputs `.input` filled-tonal 48 high radius 12; search pill radius 28.
- Tables `.tbl`: 52px rows, header Label M muted on surface, row hover `--surface-1`, no vertical rules, 1px `--outline-var` row separators.
- Cards `.card`, header `.card-h` (padding 20 24 0, Title M + optional Body S muted sub), body padding 24.
- KPI tile: label (Label M muted) → numeral 36/44 → delta chip + sparkline.
- Icons: **Material Symbols Rounded** (Google Fonts icon font), weight 400, opsz 24, FILL 0 (1 when active). Component `<MIcon name="shield" />`.

## Motion
- Easing `cubic-bezier(.2,0,0,1)` (M3 emphasized) 300–500ms for enter; standard `cubic-bezier(.2,0,0,1)` 200ms for state.
- Page enter: content fades + rises 8px, staggered 40ms per card. Numbers tick. Respect `prefers-reduced-motion`.
- framer-motion is available (`framer-motion`), used for the dock and page/route transitions.

## App shell
- Top app bar 64px: product mark + "RedProof Voice" (Title L) + workspace chip "Kosha Finance · Production"; centred search pill (⌘K opens palette); right: live status chip (Gemini Live ● p95), help, theme toggle, avatar (Google-account-style circle) → account menu (name, email, role, switch persona, sign out).
- Primary navigation = **floating magnification dock** at bottom centre (macOS-style spring magnification, tooltips, active dot, approvals badge). Glass: `--surface` at 72% + backdrop-blur 20, radius 28, elevation.
- Content: max-width 1440, padding 32, bottom padding 128 (clear of dock).
- Loader: the "speeder" character loader (Google-coloured speed lines) for route loading, session start and "Connecting to Gemini Live".

## Landing (public, `/`)
Editorial, cinematic, Google-product polish:
1. Hero 100vh-ish (min 880), deep ground #0B0F1A, **interactive 3D neon tubes** following the cursor in Google colours, scrim, bottom radius 80px. Glass nav pill row (logo · Product, How it works, Governance, Gemini, Pricing · "Sign in" ghost + "Open console" filled). Headline one line Google Sans 88/96 weight 400: "Every word. Every action. Governed." Lede 18/30 muted. Filled + ghost buttons. Small trust row: "Gemini Live · Vertex AI · Gemini Enterprise · Cloud Run · asia-south1".
2. Light paper sections (#F8FAFD): problem statement with big numerals; "How a governed turn flows" 5-step horizontal flow; bento grid (6 cards) of capabilities with Hairline figures where useful; spec card with precision 30px spec rows (measured latencies); Gemini usage table; Gemini Enterprise screenshot card.
3. Closing CTA dark section with headline + Sign in.

## Do / Don't
- Do: generous whitespace, tone-based separation, one primary action per view, real data.
- Don't: neon on everything, gradients on cards, more than one accent per component, 10px text, uppercase everywhere, borders on every element, emoji in UI.
