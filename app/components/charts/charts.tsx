"use client";
// Hand-built SVG charts — no chart library. All responsive via ResizeObserver.
// v2 look: Google palette series, 1px outline-var gridlines, Google Sans Code tabular axis labels,
// ~12% area fills, monotone curves, dark tooltip chip (.chart-tip), dot + label legends.
import { useId, useMemo, useState } from "react";
import { useWidth } from "@/components/ui/primitives";
import { cn } from "@/lib/format";

export const G = { blue: "#4285F4", red: "#EA4335", yellow: "#FBBC04", green: "#34A853", primary: "var(--primary)" } as const;
const AXIS = { fontSize: 11, fill: "var(--muted)", fontFamily: "var(--font-mono)" } as const;

// ---------------- helpers ----------------
function niceMax(v: number) {
  if (!Number.isFinite(v) || v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}
/** Monotone cubic (Fritsch–Carlson) path — smooth without overshooting the data. */
function pathFrom(pts: [number, number][], smooth = true) {
  const n = pts.length;
  if (!n) return "";
  if (!smooth || n < 3) return "M" + pts.map((p) => p.join(",")).join("L");
  const dx: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = pts[i + 1][0] - pts[i][0];
    m[i] = dx[i] === 0 ? 0 : (pts[i + 1][1] - pts[i][1]) / dx[i];
  }
  const t: number[] = [m[0]];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (3 * (dx[i - 1] + dx[i])) / ((2 * dx[i] + dx[i - 1]) / m[i - 1] + (dx[i] + 2 * dx[i - 1]) / m[i]);
  t[n - 1] = m[n - 2];
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += `C${pts[i][0] + h},${pts[i][1] + h * t[i]} ${pts[i + 1][0] - h},${pts[i + 1][1] - h * t[i + 1]} ${pts[i + 1][0]},${pts[i + 1][1]}`;
  }
  return d;
}
/** split a series into contiguous finite runs */
function runs(pts: [number, number | null][]): [number, number][][] {
  const out: [number, number][][] = [];
  let cur: [number, number][] = [];
  for (const [x, y] of pts) {
    if (y == null || !Number.isFinite(y)) {
      if (cur.length) out.push(cur);
      cur = [];
    } else cur.push([x, y]);
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Sequential blue scale (light → #0B57D0; brighter blue in dark theme). t in 0..1. */
export function seqBlue(t: number) {
  const p = Math.round(8 + Math.max(0, Math.min(1, t)) * 92);
  return `color-mix(in srgb, light-dark(#0B57D0, #4C8DF6) ${p}%, var(--surface-1))`;
}
/** Readable label colour on a seqBlue cell. */
export const seqBlueText = (t: number) => (t > 0.5 ? "#FFFFFF" : "var(--on-surface)");

/** Legend: small dot + label. */
export function ChartLegend({ items, className }: { items: { label: string; color: string; dashed?: boolean }[]; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-1.5", className)}>
      {items.map((it) => (
        <span key={it.label} className="inline-flex items-center gap-2 text-[12px] leading-4 text-[var(--on-surface-var)]">
          {it.dashed ? <span className="h-0 w-3.5 border-t-2 border-dashed" style={{ borderColor: it.color }} /> : <span className="h-2 w-2 rounded-full" style={{ background: it.color }} />}
          {it.label}
        </span>
      ))}
    </div>
  );
}

// ---------------- Sparkline ----------------
export function Sparkline({ data, color = "var(--g-blue)", height = 28, width, area = true, className, strokeWidth = 1.5, max }: { data: number[]; color?: string; height?: number; width?: number; area?: boolean; className?: string; strokeWidth?: number; max?: number }) {
  const id = useId();
  const [ref, mw] = useWidth<HTMLDivElement>();
  const w = width ?? mw;
  const clean = data.map((v) => (Number.isFinite(v) ? v : null));
  const vals = clean.filter((v): v is number => v != null);
  const lo = Math.min(...vals, max != null ? 0 : Infinity);
  const hi = max ?? Math.max(...vals);
  const span = hi - lo || 1;
  const pts = clean.map((v, i) => [(i / Math.max(1, clean.length - 1)) * (w - 4) + 2, v == null ? null : height - 3 - ((v - lo) / span) * (height - 6)] as [number, number | null]);
  const rs = runs(pts);
  return (
    <div ref={ref} className={cn("relative", className)} style={{ height, width: width ?? "100%" }}>
      {w > 0 && vals.length > 1 && (
        <svg width={w} height={height} className="block overflow-visible" aria-hidden>
          <defs>
            <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={color} stopOpacity="0.16" />
              <stop offset="1" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
          {rs.map((r, k) => (
            <g key={k}>
              {area && <path d={pathFrom(r) + `L${r[r.length - 1][0]},${height}L${r[0][0]},${height}Z`} fill={`url(#${id})`} />}
              <path d={pathFrom(r)} fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinejoin="round" strokeLinecap="round" />
            </g>
          ))}
          {rs.length > 0 && <circle cx={rs[rs.length - 1].at(-1)![0]} cy={rs[rs.length - 1].at(-1)![1]} r={2.5} fill={color} stroke="var(--surface)" strokeWidth={1.5} />}
        </svg>
      )}
    </div>
  );
}

// ---------------- LineChart ----------------
export interface LineSeries {
  name: string;
  color: string;
  values: (number | null)[];
  dashed?: boolean;
  area?: boolean;
  width?: number;
}
export function LineChart({
  x,
  series,
  height = 240,
  yFormat = (v) => String(Math.round(v)),
  xFormat = (v) => String(v),
  thresholds = [],
  yMax,
  bands = [],
  xTicks = 6,
  legend = false,
}: {
  x: number[];
  series: LineSeries[];
  height?: number;
  yFormat?: (v: number) => string;
  xFormat?: (v: number) => string;
  thresholds?: { y: number; label: string; color: string }[];
  yMax?: number;
  bands?: { from: number; to: number; label: string }[];
  xTicks?: number;
  /** render a dot + label legend above the plot */
  legend?: boolean;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const gid = useId();
  const all = series.flatMap((s) => s.values.filter((v): v is number => v != null && Number.isFinite(v)));
  const max = yMax ?? niceMax(Math.max(...all, ...thresholds.map((t) => t.y)) * 1.08);
  const gridY = [0, 0.25, 0.5, 0.75, 1].map((k) => k * max);
  const labelW = Math.max(28, ...gridY.map((v) => yFormat(v).length * 6.8));
  const pad = { l: labelW + 12, r: 8, t: 12, b: 28 };
  const iw = Math.max(10, w - pad.l - pad.r);
  const ih = height - pad.t - pad.b;
  const n = x.length;
  const sx = (i: number) => pad.l + (n <= 1 ? 0 : (i / (n - 1)) * iw);
  const sy = (v: number) => pad.t + ih - (v / max) * ih;
  const tickIdx = useMemo(() => {
    const k = Math.max(1, Math.ceil(n / xTicks));
    const out: number[] = [];
    for (let i = 0; i < n; i += k) out.push(i);
    return out;
  }, [n, xTicks]);
  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - r.left - pad.l;
    const i = Math.round((px / iw) * (n - 1));
    setHover(i >= 0 && i < n ? i : null);
  };
  const tipLeft = hover == null ? 0 : sx(hover) + 14 + 180 > w ? sx(hover) - 14 - 180 : sx(hover) + 14;
  return (
    <div className="w-full">
      {legend && <ChartLegend className="mb-3" items={[...series.map((s) => ({ label: s.name, color: s.color, dashed: s.dashed })), ...thresholds.map((t) => ({ label: t.label, color: t.color, dashed: true }))]} />}
      <div ref={ref} className="relative w-full select-none" style={{ height }}>
        {w > 0 && (
          <svg width={w} height={height} onMouseMove={onMove} onMouseLeave={() => setHover(null)} className="block" role="img" aria-label={series.map((s) => s.name).join(", ")}>
            <defs>
              {series.map((s, k) => (
                <linearGradient key={k} id={`${gid}-${k}`} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0" stopColor={s.color} stopOpacity="0.14" />
                  <stop offset="1" stopColor={s.color} stopOpacity="0.01" />
                </linearGradient>
              ))}
            </defs>
            {bands.map((b, k) => {
              const i0 = x.findIndex((v) => v >= b.from);
              const i1 = x.findIndex((v) => v >= b.to);
              if (i0 < 0) return null;
              const x0 = sx(i0);
              const x1 = sx(i1 < 0 ? n - 1 : i1);
              return (
                <g key={k}>
                  <rect x={x0} y={pad.t} width={Math.max(2, x1 - x0)} height={ih} fill="var(--warning-c)" opacity={0.55} />
                  <text x={x0 + 6} y={pad.t + 14} fontSize="11" fill="var(--warning)" fontWeight={500}>
                    {b.label}
                  </text>
                </g>
              );
            })}
            {gridY.map((v, k) => (
              <g key={k}>
                <line x1={pad.l} x2={pad.l + iw} y1={sy(v)} y2={sy(v)} stroke="var(--outline-var)" strokeWidth={1} shapeRendering="crispEdges" />
                <text x={pad.l - 10} y={sy(v) + 4} textAnchor="end" {...AXIS} className="tnum">
                  {yFormat(v)}
                </text>
              </g>
            ))}
            {tickIdx.map((i) => (
              <text key={i} x={sx(i)} y={height - 8} textAnchor={i === 0 ? "start" : "middle"} {...AXIS} className="tnum">
                {xFormat(x[i])}
              </text>
            ))}
            {series.map((s, k) => {
              const rs = runs(s.values.map((v, i) => [sx(i), v == null ? null : sy(v)]));
              return (
                <g key={s.name}>
                  {s.area && rs.map((r, j) => <path key={j} d={pathFrom(r) + `L${r[r.length - 1][0]},${pad.t + ih}L${r[0][0]},${pad.t + ih}Z`} fill={`url(#${gid}-${k})`} />)}
                  {rs.map((r, j) => (
                    <path key={j} d={pathFrom(r)} fill="none" stroke={s.color} strokeWidth={s.width ?? 2} strokeDasharray={s.dashed ? "4 4" : undefined} strokeLinejoin="round" strokeLinecap="round" />
                  ))}
                </g>
              );
            })}
            {thresholds.map((t, k) => {
              const lw = t.label.length * 6.2 + 14;
              return (
                <g key={k}>
                  <line x1={pad.l} x2={pad.l + iw} y1={sy(t.y)} y2={sy(t.y)} stroke={t.color} strokeDasharray="4 4" strokeWidth={1.25} />
                  <rect x={pad.l + iw - lw} y={sy(t.y) - 20} width={lw} height={18} rx={6} fill="var(--surface)" />
                  <text x={pad.l + iw - 7} y={sy(t.y) - 7} textAnchor="end" fontSize="11" fill={t.color} fontWeight={500}>
                    {t.label}
                  </text>
                </g>
              );
            })}
            {hover != null && (
              <g>
                <line x1={sx(hover)} x2={sx(hover)} y1={pad.t} y2={pad.t + ih} stroke="var(--outline)" strokeWidth={1} />
                {series.map((s) => {
                  const v = s.values[hover];
                  return v != null && Number.isFinite(v) ? <circle key={s.name} cx={sx(hover)} cy={sy(v)} r={4} fill={s.color} stroke="var(--surface)" strokeWidth={2} /> : null;
                })}
              </g>
            )}
          </svg>
        )}
        {hover != null && w > 0 && (
          <div className="chart-tip min-w-[160px]" style={{ left: Math.max(0, tipLeft), top: 4 }}>
            <div className="mb-1.5 font-mono text-[11px] opacity-70 tnum">{xFormat(x[hover])}</div>
            {series.map((s) => (
              <div key={s.name} className="flex items-center gap-2 text-[12px] leading-5">
                <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
                <span className="opacity-80">{s.name}</span>
                <span className="ml-auto pl-4 font-mono font-medium tnum">{s.values[hover] != null && Number.isFinite(s.values[hover]!) ? yFormat(s.values[hover]!) : "—"}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------- Bars (time series columns) ----------------
export function Columns({ values, color = "var(--outline)", height = 60, highlightLast = true, gap = 2 }: { values: number[]; color?: string; height?: number; highlightLast?: boolean; gap?: number }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const max = Math.max(1, ...values);
  const bw = values.length ? (w - gap * (values.length - 1)) / values.length : 0;
  return (
    <div ref={ref} style={{ height }} className="w-full">
      {w > 0 && (
        <svg width={w} height={height} className="block" aria-hidden>
          {values.map((v, i) => {
            const h = Math.max(2, (v / max) * (height - 2));
            const last = highlightLast && i === values.length - 1;
            return <rect key={i} x={i * (bw + gap)} y={height - h} width={Math.max(1, bw)} height={h} rx={Math.min(2, bw / 2)} fill={last ? "var(--g-blue)" : color} />;
          })}
        </svg>
      )}
    </div>
  );
}

// ---------------- Donut ----------------
export function Donut({ segments, size = 168, thickness = 16, center, onHover }: { segments: { label: string; value: number; color: string }[]; size?: number; thickness?: number; center?: React.ReactNode; onHover?: (label: string | null) => void }) {
  const [hi, setHi] = useState<string | null>(null);
  const total = segments.reduce((a, s) => a + s.value, 0) || 1;
  const r = size / 2 - thickness / 2 - 2;
  const c = 2 * Math.PI * r;
  const gapLen = segments.filter((s) => s.value > 0).length > 1 ? 3 : 0;
  let acc = 0;
  return (
    <div className="relative flex-none" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-1)" strokeWidth={thickness} />
        {segments.map((s) => {
          const len = (s.value / total) * c;
          const el = (
            <circle
              key={s.label}
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={s.color}
              strokeWidth={hi === s.label ? thickness + 4 : thickness}
              strokeDasharray={`${Math.max(0, len - gapLen)} ${c}`}
              strokeDashoffset={-acc}
              style={{ transition: "stroke-dasharray 600ms cubic-bezier(.2,0,0,1), stroke-dashoffset 600ms cubic-bezier(.2,0,0,1), stroke-width 150ms, opacity 150ms" }}
              opacity={hi && hi !== s.label ? 0.3 : 1}
              onMouseEnter={() => {
                setHi(s.label);
                onHover?.(s.label);
              }}
              onMouseLeave={() => {
                setHi(null);
                onHover?.(null);
              }}
            >
              <title>{`${s.label}: ${s.value.toLocaleString("en-IN")}`}</title>
            </circle>
          );
          acc += len;
          return el;
        })}
      </svg>
      {center && <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">{center}</div>}
    </div>
  );
}

// ---------------- Heatmap ----------------
export function Heatmap<R extends string, C extends string>({
  rows,
  cols,
  cell,
  rowLabel = (r) => r,
  colLabel = (c) => c,
  onCell,
  selected,
  max,
  cellHeight = 40,
}: {
  rows: R[];
  cols: C[];
  /** `color` overrides the default sequential-blue fill; `t` (0..1) sets the scale position directly. */
  cell: (r: R, c: C) => { value: number | null; text?: string; title?: string; color?: string; t?: number; textColor?: string };
  rowLabel?: (r: R) => React.ReactNode;
  colLabel?: (c: C) => React.ReactNode;
  onCell?: (r: R, c: C) => void;
  selected?: { r: R; c: C } | null;
  /** value that maps to the darkest blue (defaults to the max value present) */
  max?: number;
  cellHeight?: number;
}) {
  const vals = rows.flatMap((r) => cols.map((c) => cell(r, c).value)).filter((v): v is number => v != null && Number.isFinite(v));
  const hi = max ?? Math.max(1, ...vals);
  return (
    <div className="-mx-1 overflow-x-auto px-1 pb-1">
      <table className="w-full border-separate" style={{ borderSpacing: 4 }}>
        <thead>
          <tr>
            <th />
            {cols.map((c) => (
              <th key={c} className="min-w-[60px] align-bottom font-normal">
                <div className="mx-auto max-w-[96px] pb-1.5 text-center text-[12px] font-medium leading-4 text-[var(--muted)]">{colLabel(c)}</div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r}>
              <th className="whitespace-nowrap pr-3 text-right text-[12px] font-medium leading-4 text-[var(--on-surface-var)]">{rowLabel(r)}</th>
              {cols.map((c) => {
                const v = cell(r, c);
                const isSel = !!selected && selected.r === r && selected.c === c;
                const t = v.t ?? (v.value == null ? 0 : v.value / hi);
                const bg = v.color ?? (v.value == null ? "transparent" : seqBlue(t));
                const fg = v.textColor ?? (v.value == null ? "var(--faint)" : v.color ? "var(--on-surface)" : seqBlueText(t));
                return (
                  <td key={c} className="p-0">
                    <button
                      type="button"
                      title={v.title}
                      onClick={() => onCell?.(r, c)}
                      disabled={!onCell}
                      className={cn(
                        "grid w-full place-items-center rounded-[6px] font-mono text-[12px] font-medium tnum transition-[box-shadow,transform] duration-150 disabled:cursor-default",
                        onCell && "hover:shadow-[0_0_0_2px_var(--outline)]",
                        v.value == null && "shadow-[inset_0_0_0_1px_var(--outline-var)]",
                        isSel && "!shadow-[0_0_0_2px_var(--surface),0_0_0_4px_var(--on-surface)]",
                      )}
                      style={{ background: bg, color: fg, height: cellHeight }}
                    >
                      {v.text ?? (v.value == null ? "—" : v.value)}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Gradient legend for seqBlue heatmaps. */
export function SeqLegend({ from, to, className }: { from: string; to: string; className?: string }) {
  return (
    <div className={cn("flex items-center gap-2 text-[12px] leading-4 text-[var(--muted)]", className)}>
      <span>{from}</span>
      <span className="flex h-2 w-24 overflow-hidden rounded-full">
        {[0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => (
          <span key={t} className="h-full flex-1" style={{ background: seqBlue(t) }} />
        ))}
      </span>
      <span>{to}</span>
    </div>
  );
}

// ---------------- Histogram ----------------
export function Histogram({ counts, labels, height = 140, colorFor }: { counts: number[]; labels: string[]; height?: number; colorFor?: (i: number) => string }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hi, setHi] = useState<number | null>(null);
  const max = Math.max(1, ...counts);
  const total = counts.reduce((a, b) => a + b, 0) || 1;
  const pb = 24;
  const bw = counts.length ? w / counts.length : 0;
  const every = Math.ceil(counts.length / Math.max(2, Math.floor(w / 72)));
  return (
    <div ref={ref} className="relative w-full" style={{ height }}>
      {w > 0 && (
        <svg width={w} height={height} className="block">
          <line x1={0} x2={w} y1={height - pb + 0.5} y2={height - pb + 0.5} stroke="var(--outline-var)" />
          {counts.map((c, i) => {
            const h = (c / max) * (height - pb - 12);
            const gap = Math.min(4, bw * 0.2);
            return (
              <g key={i} onMouseEnter={() => setHi(i)} onMouseLeave={() => setHi(null)}>
                <rect x={i * bw} y={0} width={bw} height={height} fill="transparent" />
                <path
                  d={(() => {
                    const x0 = i * bw + gap / 2;
                    const x1 = (i + 1) * bw - gap / 2;
                    const y0 = height - pb;
                    const y1 = y0 - Math.max(1, h);
                    const rr = Math.min(4, (x1 - x0) / 2, Math.max(0, h));
                    return `M${x0},${y0}L${x0},${y1 + rr}Q${x0},${y1} ${x0 + rr},${y1}L${x1 - rr},${y1}Q${x1},${y1} ${x1},${y1 + rr}L${x1},${y0}Z`;
                  })()}
                  fill={colorFor?.(i) ?? "var(--g-blue)"}
                  opacity={hi == null || hi === i ? 1 : 0.45}
                  style={{ transition: "opacity 150ms" }}
                />
                {i % every === 0 && (
                  <text x={i * bw + bw / 2} y={height - 7} textAnchor="middle" {...AXIS} className="tnum">
                    {labels[i]}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
      {hi != null && (
        <div className="chart-tip" style={{ left: Math.max(0, Math.min(w - 140, hi * bw)), top: 0 }}>
          <div className="font-mono text-[11px] opacity-70">{labels[hi]}</div>
          <div className="font-medium tnum">
            {counts[hi].toLocaleString("en-IN")} <span className="font-normal opacity-70">· {((counts[hi] / total) * 100).toFixed(1)}%</span>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------- Stacked horizontal bar ----------------
export function StackBar({ parts, height = 8 }: { parts: { value: number; color: string; label: string }[]; height?: number }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  const live = parts.filter((p) => p.value > 0);
  return (
    <div className="flex w-full gap-[2px] overflow-hidden rounded-full" style={{ height, background: total ? undefined : "var(--surface-2x)" }}>
      {live.map((p) => (
        <span key={p.label} title={`${p.label}: ${p.value}`} style={{ flexGrow: p.value, flexBasis: 0, background: p.color, transition: "flex-grow 500ms cubic-bezier(.2,0,0,1)" }} className="h-full min-w-[3px]" />
      ))}
    </div>
  );
}

// ---------------- Radial score ----------------
export function ScoreRing({ value, size = 64, stroke = 6, color }: { value: number; size?: number; stroke?: number; color?: string }) {
  const r = size / 2 - stroke / 2;
  const c = 2 * Math.PI * r;
  const col = color ?? (value >= 85 ? "var(--g-green)" : value >= 70 ? "var(--g-yellow)" : "var(--g-red)");
  return (
    <svg width={size} height={size} className="-rotate-90">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-2x)" strokeWidth={stroke} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={col} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${(Math.max(0, Math.min(100, value)) / 100) * c} ${c}`} style={{ transition: "stroke-dasharray 700ms cubic-bezier(.2,0,0,1)" }} />
    </svg>
  );
}
