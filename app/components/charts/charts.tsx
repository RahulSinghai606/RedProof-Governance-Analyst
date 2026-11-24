"use client";
// Hand-built SVG charts — no chart library. All responsive via ResizeObserver.
import { useId, useMemo, useState } from "react";
import { useWidth } from "@/components/ui/primitives";
import { cn } from "@/lib/format";

// ---------------- helpers ----------------
function niceMax(v: number) {
  if (!Number.isFinite(v) || v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}
function pathFrom(pts: [number, number][], smooth = true) {
  if (!pts.length) return "";
  if (!smooth || pts.length < 3) return "M" + pts.map((p) => p.join(",")).join("L");
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[Math.max(0, i - 1)];
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[i + 1];
    const [x3, y3] = pts[Math.min(pts.length - 1, i + 2)];
    const t = 0.18;
    d += `C${x1 + (x2 - x0) * t},${y1 + (y2 - y0) * t} ${x2 - (x3 - x1) * t},${y2 - (y3 - y1) * t} ${x2},${y2}`;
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

// ---------------- Sparkline ----------------
export function Sparkline({ data, color = "var(--fg-3)", height = 28, width, area = true, className, strokeWidth = 1.5, max }: { data: number[]; color?: string; height?: number; width?: number; area?: boolean; className?: string; strokeWidth?: number; max?: number }) {
  const id = useId();
  const [ref, mw] = useWidth<HTMLDivElement>();
  const w = width ?? mw;
  const clean = data.map((v) => (Number.isFinite(v) ? v : null));
  const vals = clean.filter((v): v is number => v != null);
  const lo = Math.min(...vals, max != null ? 0 : Infinity);
  const hi = max ?? Math.max(...vals);
  const span = hi - lo || 1;
  const pts = clean.map((v, i) => [(i / Math.max(1, clean.length - 1)) * (w - 2) + 1, v == null ? null : height - 2 - ((v - lo) / span) * (height - 4)] as [number, number | null]);
  const rs = runs(pts);
  return (
    <div ref={ref} className={cn("relative", className)} style={{ height, width: width ?? "100%" }}>
      {w > 0 && vals.length > 1 && (
        <svg width={w} height={height} className="block overflow-visible">
          <defs>
            <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={color} stopOpacity="0.22" />
              <stop offset="1" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
          {rs.map((r, k) => (
            <g key={k}>
              {area && <path d={pathFrom(r) + `L${r[r.length - 1][0]},${height}L${r[0][0]},${height}Z`} fill={`url(#${id})`} />}
              <path d={pathFrom(r)} fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinejoin="round" strokeLinecap="round" />
            </g>
          ))}
          {rs.length > 0 && <circle cx={rs[rs.length - 1].at(-1)![0]} cy={rs[rs.length - 1].at(-1)![1]} r={2.2} fill={color} />}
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
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const gid = useId();
  const pad = { l: 48, r: 14, t: 12, b: 26 };
  const iw = Math.max(10, w - pad.l - pad.r);
  const ih = height - pad.t - pad.b;
  const all = series.flatMap((s) => s.values.filter((v): v is number => v != null && Number.isFinite(v)));
  const max = yMax ?? niceMax(Math.max(...all, ...thresholds.map((t) => t.y)) * 1.08);
  const n = x.length;
  const sx = (i: number) => pad.l + (n <= 1 ? 0 : (i / (n - 1)) * iw);
  const sy = (v: number) => pad.t + ih - (v / max) * ih;
  const gridY = [0, 0.25, 0.5, 0.75, 1].map((k) => k * max);
  const tickIdx = useMemo(() => {
    const k = Math.max(1, Math.floor(n / xTicks));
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
  return (
    <div ref={ref} className="relative w-full select-none" style={{ height }}>
      {w > 0 && (
        <svg width={w} height={height} onMouseMove={onMove} onMouseLeave={() => setHover(null)} className="block" role="img" aria-label={series.map((s) => s.name).join(", ")}>
          <defs>
            {series.map((s, k) => (
              <linearGradient key={k} id={`${gid}-${k}`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor={s.color} stopOpacity="0.18" />
                <stop offset="1" stopColor={s.color} stopOpacity="0" />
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
                <rect x={x0} y={pad.t} width={Math.max(2, x1 - x0)} height={ih} fill="var(--escalate)" opacity={0.07} />
                <text x={x0 + 4} y={pad.t + 11} fontSize="10" fill="var(--escalate)" fontWeight={600}>
                  {b.label}
                </text>
              </g>
            );
          })}
          {gridY.map((v, k) => (
            <g key={k}>
              <line x1={pad.l} x2={pad.l + iw} y1={sy(v)} y2={sy(v)} stroke="var(--grid)" />
              <text x={pad.l - 8} y={sy(v) + 3.5} textAnchor="end" fontSize="10.5" fill="var(--fg-4)" className="tnum">
                {yFormat(v)}
              </text>
            </g>
          ))}
          {tickIdx.map((i) => (
            <text key={i} x={sx(i)} y={height - 8} textAnchor="middle" fontSize="10.5" fill="var(--fg-4)" className="tnum">
              {xFormat(x[i])}
            </text>
          ))}
          {thresholds.map((t, k) => (
            <g key={k}>
              <line x1={pad.l} x2={pad.l + iw} y1={sy(t.y)} y2={sy(t.y)} stroke={t.color} strokeDasharray="4 4" opacity={0.7} />
              <text x={pad.l + iw - 4} y={sy(t.y) - 5} textAnchor="end" fontSize="10" fill={t.color} fontWeight={600}>
                {t.label}
              </text>
            </g>
          ))}
          {series.map((s, k) => {
            const rs = runs(s.values.map((v, i) => [sx(i), v == null ? null : sy(v)]));
            return (
              <g key={s.name}>
                {s.area &&
                  rs.map((r, j) => <path key={j} d={pathFrom(r) + `L${r[r.length - 1][0]},${pad.t + ih}L${r[0][0]},${pad.t + ih}Z`} fill={`url(#${gid}-${k})`} />)}
                {rs.map((r, j) => (
                  <path key={j} d={pathFrom(r)} fill="none" stroke={s.color} strokeWidth={s.width ?? 1.75} strokeDasharray={s.dashed ? "3 3" : undefined} strokeLinejoin="round" strokeLinecap="round" />
                ))}
              </g>
            );
          })}
          {hover != null && (
            <g>
              <line x1={sx(hover)} x2={sx(hover)} y1={pad.t} y2={pad.t + ih} stroke="var(--border-strong)" />
              {series.map((s) => {
                const v = s.values[hover];
                return v != null && Number.isFinite(v) ? <circle key={s.name} cx={sx(hover)} cy={sy(v)} r={3.5} fill="var(--surface)" stroke={s.color} strokeWidth={2} /> : null;
              })}
            </g>
          )}
        </svg>
      )}
      {hover != null && w > 0 && (
        <div className="chart-tip" style={{ left: Math.min(w - 170, Math.max(0, sx(hover) + 12)), top: 8 }}>
          <div className="mb-1 text-[11px] text-fg-3 tnum">{xFormat(x[hover])}</div>
          {series.map((s) => (
            <div key={s.name} className="flex items-center gap-2 text-[12px]">
              <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
              <span className="text-fg-3">{s.name}</span>
              <span className="ml-auto pl-4 font-semibold text-fg tnum">{s.values[hover] != null && Number.isFinite(s.values[hover]!) ? yFormat(s.values[hover]!) : "—"}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------- Bars (time series columns) ----------------
export function Columns({ values, color = "var(--fg-4)", height = 60, highlightLast = true, gap = 2 }: { values: number[]; color?: string; height?: number; highlightLast?: boolean; gap?: number }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const max = Math.max(1, ...values);
  const bw = values.length ? (w - gap * (values.length - 1)) / values.length : 0;
  return (
    <div ref={ref} style={{ height }} className="w-full">
      {w > 0 && (
        <svg width={w} height={height} className="block">
          {values.map((v, i) => {
            const h = Math.max(1, (v / max) * (height - 2));
            return <rect key={i} x={i * (bw + gap)} y={height - h} width={Math.max(1, bw)} height={h} rx={Math.min(2, bw / 2)} fill={highlightLast && i === values.length - 1 ? "var(--accent)" : color} opacity={highlightLast && i === values.length - 1 ? 1 : 0.85} />;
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
  const r = size / 2 - thickness / 2;
  const c = 2 * Math.PI * r;
  const gapLen = segments.filter((s) => s.value > 0).length > 1 ? 2.5 : 0;
  let acc = 0;
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-3)" strokeWidth={thickness} />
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
              strokeWidth={hi === s.label ? thickness + 3 : thickness}
              strokeDasharray={`${Math.max(0, len - gapLen)} ${c}`}
              strokeDashoffset={-acc}
              style={{ transition: "stroke-dasharray 600ms cubic-bezier(.2,.8,.2,1), stroke-dashoffset 600ms cubic-bezier(.2,.8,.2,1), stroke-width 120ms" }}
              opacity={hi && hi !== s.label ? 0.35 : 1}
              onMouseEnter={() => {
                setHi(s.label);
                onHover?.(s.label);
              }}
              onMouseLeave={() => {
                setHi(null);
                onHover?.(null);
              }}
            />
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
}: {
  rows: R[];
  cols: C[];
  cell: (r: R, c: C) => { value: number | null; text?: string; title?: string; color?: string };
  rowLabel?: (r: R) => React.ReactNode;
  colLabel?: (c: C) => React.ReactNode;
  onCell?: (r: R, c: C) => void;
  selected?: { r: R; c: C } | null;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate" style={{ borderSpacing: 3 }}>
        <thead>
          <tr>
            <th />
            {cols.map((c) => (
              <th key={c} className="h-[52px] min-w-[58px] align-bottom">
                <div className="mx-auto w-[64px] pb-1 text-center text-[10.5px] font-medium leading-tight text-fg-3">{colLabel(c)}</div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r}>
              <th className="whitespace-nowrap pr-2 text-right text-[11.5px] font-medium text-fg-3">{rowLabel(r)}</th>
              {cols.map((c) => {
                const v = cell(r, c);
                const isSel = selected && selected.r === r && selected.c === c;
                return (
                  <td key={c} className="p-0">
                    <button
                      type="button"
                      title={v.title}
                      onClick={() => onCell?.(r, c)}
                      className={cn("grid h-[34px] w-full place-items-center rounded-[5px] text-[11px] font-semibold tnum transition-[transform,box-shadow] duration-100 hover:scale-[1.04]", isSel && "ring-2 ring-[var(--fg-2)]")}
                      style={{ background: v.color ?? "var(--surface-2)", color: v.value == null ? "var(--fg-4)" : "var(--fg)" }}
                    >
                      {v.text ?? (v.value == null ? "·" : v.value)}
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

// ---------------- Histogram ----------------
export function Histogram({ counts, labels, height = 140, colorFor }: { counts: number[]; labels: string[]; height?: number; colorFor?: (i: number) => string }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hi, setHi] = useState<number | null>(null);
  const max = Math.max(1, ...counts);
  const total = counts.reduce((a, b) => a + b, 0) || 1;
  const pb = 20;
  const bw = counts.length ? w / counts.length : 0;
  return (
    <div ref={ref} className="relative w-full" style={{ height }}>
      {w > 0 && (
        <svg width={w} height={height} className="block">
          {counts.map((c, i) => {
            const h = (c / max) * (height - pb - 14);
            return (
              <g key={i} onMouseEnter={() => setHi(i)} onMouseLeave={() => setHi(null)}>
                <rect x={i * bw} y={0} width={bw} height={height} fill="transparent" />
                <rect x={i * bw + 2} y={height - pb - h} width={Math.max(1, bw - 4)} height={Math.max(1, h)} rx={3} fill={colorFor?.(i) ?? "var(--redact)"} opacity={hi == null || hi === i ? 0.9 : 0.4} />
                {i % Math.ceil(counts.length / 7) === 0 && (
                  <text x={i * bw + bw / 2} y={height - 5} fontSize="10" textAnchor="middle" fill="var(--fg-4)" className="tnum">
                    {labels[i]}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
      {hi != null && (
        <div className="chart-tip" style={{ left: Math.min(w - 120, hi * bw), top: 0 }}>
          <div className="text-[11px] text-fg-3">{labels[hi]}</div>
          <div className="font-semibold text-fg tnum">
            {counts[hi].toLocaleString("en-IN")} <span className="font-normal text-fg-3">· {((counts[hi] / total) * 100).toFixed(1)}%</span>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------- Stacked horizontal bar ----------------
export function StackBar({ parts, height = 8 }: { parts: { value: number; color: string; label: string }[]; height?: number }) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  return (
    <div className="flex w-full overflow-hidden rounded-full" style={{ height, background: "var(--surface-3)" }}>
      {parts.map((p) => (
        <span key={p.label} title={`${p.label}: ${p.value}`} style={{ width: `${(p.value / total) * 100}%`, background: p.color, transition: "width 500ms cubic-bezier(.2,.8,.2,1)" }} className="h-full border-r border-[var(--surface)] last:border-r-0" />
      ))}
    </div>
  );
}

// ---------------- Radial score ----------------
export function ScoreRing({ value, size = 64, stroke = 6, color }: { value: number; size?: number; stroke?: number; color?: string }) {
  const r = size / 2 - stroke / 2;
  const c = 2 * Math.PI * r;
  const col = color ?? (value >= 85 ? "var(--allow)" : value >= 70 ? "var(--escalate)" : "var(--block)");
  return (
    <svg width={size} height={size} className="-rotate-90">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-3)" strokeWidth={stroke} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={col} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${(value / 100) * c} ${c}`} style={{ transition: "stroke-dasharray 700ms cubic-bezier(.2,.8,.2,1)" }} />
    </svg>
  );
}
