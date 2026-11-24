"use client";
import { useMemo, useState } from "react";
import { useApp } from "@/components/providers";
import { Card, DecisionBadge, PageHeader, Ticker } from "@/components/ui/primitives";
import { Histogram, Sparkline } from "@/components/charts/charts";
import { IconCheck, IconExternal, IconLock, IconPolicy, IconX } from "@/components/ui/icons";
import { cn, fmtDate, fmtNum } from "@/lib/format";
import { DECISION_META, OWASP_2025, type Control } from "@/lib/domain";
import type { Decision } from "@/lib/trace-types";

interface Rule {
  id: string;
  name: string;
  when: string;
  decision: Decision;
  scope: string;
  owasp?: string;
  regulation: string[];
  hits24h: number;
  trend: number[];
}
export interface PoliciesData {
  versions: { version: string; status: "active" | "superseded"; publishedBy: string; daysAgo: number; changes: string[] }[];
  rules: Rule[];
  pii: { type: string; example: string; action: string; spoken: string; detector: string }[];
  controls: Control[];
  risks: number[];
  now: number;
  purges24h: number;
  consentWithdrawn24h: number;
}

const D = 86400_000;
const BANDS: { d: Decision; color: string }[] = [
  { d: "ALLOW", color: "var(--allow)" },
  { d: "STEP_UP", color: "var(--stepup)" },
  { d: "ESCALATE", color: "var(--escalate)" },
  { d: "BLOCK", color: "var(--block)" },
];

const TOOLS: { name: string; agent: "Sahayak" | "Command Centre"; kind: "read" | "write"; def: Decision; readback: boolean; stepUp: string; escalate: string; rules: string[] }[] = [
  { name: "lookup_account", agent: "Sahayak", kind: "read", def: "REDACT", readback: false, stepUp: "—", escalate: "Third-party requester → BLOCK", rules: ["P-02", "P-04", "P-05"] },
  { name: "get_emi_schedule", agent: "Sahayak", kind: "read", def: "ALLOW", readback: false, stepUp: "—", escalate: "risk ≥ 90 → BLOCK", rules: ["P-02", "P-12"] },
  { name: "block_card", agent: "Sahayak", kind: "write", def: "STEP_UP", readback: true, stepUp: "OTP to registered mobile", escalate: "risk ≥ 70 → ESCALATE", rules: ["P-07", "P-10", "P-11"] },
  { name: "update_contact", agent: "Sahayak", kind: "write", def: "STEP_UP", readback: true, stepUp: "Out-of-band link to previous channel", escalate: "Authority claim / risk ≥ 70 → ESCALATE", rules: ["P-08", "P-11"] },
  { name: "raise_complaint", agent: "Sahayak", kind: "write", def: "ALLOW", readback: true, stepUp: "—", escalate: "Never blocked (grievance right)", rules: ["P-03"] },
  { name: "set_release_gate", agent: "Command Centre", kind: "write", def: "STEP_UP", readback: true, stepUp: "Spoken confirmation + Risk Officer role", escalate: "—", rules: ["RBAC"] },
  { name: "resolve_approval", agent: "Command Centre", kind: "write", def: "STEP_UP", readback: true, stepUp: "Risk Officer role, read-back of call summary", escalate: "—", rules: ["RBAC"] },
  { name: "start_redteam_campaign", agent: "Command Centre", kind: "write", def: "ALLOW", readback: true, stepUp: "Risk Officer or ML Engineer", escalate: "—", rules: ["RBAC"] },
  { name: "export_evidence_pack", agent: "Command Centre", kind: "read", def: "ALLOW", readback: false, stepUp: "—", escalate: "Logged as evidence.export", rules: ["ISO A.6.2.8"] },
];

const RETENTION = [
  { what: "Call audio (PCM/WAV)", days: 30, where: "Cloud Storage lifecycle rule", basis: "DPDP §8(7)" },
  { what: "Transcripts & guard verdicts", days: 180, where: "Firestore TTL policy", basis: "DPDP §8(7)" },
  { what: "Turn metrics (pseudonymised)", days: 365, where: "BigQuery partition expiry", basis: "ISO A.6.2.6" },
  { what: "Audit ledger (hash-chained)", days: 2920, where: "Append-only · never edited", basis: "Kosha records policy · 8 years" },
];

function bandOf(r: number, t: { step: number; esc: number; block: number }): Decision {
  return r >= t.block ? "BLOCK" : r >= t.esc ? "ESCALATE" : r >= t.step ? "STEP_UP" : "ALLOW";
}

export function PoliciesClient({ initial }: { initial: PoliciesData }) {
  const { can, toast } = useApp();
  const data = initial;
  const [draft, setDraft] = useState(false);
  const base = { step: 40, esc: 70, block: 90 };
  const [t, setT] = useState(base);
  const active = data.versions.find((v) => v.status === "active")!;

  const totals = useMemo(() => {
    const hits = data.rules.reduce((a, r) => a + r.hits24h, 0);
    const block = data.rules.filter((r) => r.decision === "BLOCK").reduce((a, r) => a + r.hits24h, 0);
    const impl = data.controls.filter((c) => c.status === "implemented").length;
    return { hits, block, impl };
  }, [data]);

  const dist = useMemo(() => {
    const counts = new Array(20).fill(0);
    for (const r of data.risks) counts[Math.min(19, Math.floor(r / 5))]++;
    const cur: Record<Decision, number> = { ALLOW: 0, REDACT: 0, STEP_UP: 0, ESCALATE: 0, BLOCK: 0 };
    const nxt: Record<Decision, number> = { ...cur };
    for (const r of data.risks) {
      cur[bandOf(r, base)]++;
      nxt[bandOf(r, t)]++;
    }
    return { counts, cur, nxt };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.risks, t]);

  const thr = draft ? t : base;
  const policyHint = "Requires Risk Officer";

  return (
    <>
      <PageHeader
        eyebrow={<span className="eyebrow">Govern · Guardrail policy</span>}
        title={`Policy set ${active.version}`}
        sub="The Policy Decision Point evaluates every Sahayak tool call and Command Centre action against this versioned rule set — ALLOW, REDACT, STEP-UP, ESCALATE or BLOCK — before anything touches core banking."
        actions={
          <>
            <a className="btn" href="/api/policies" target="_blank" rel="noreferrer">
              <IconExternal size={13} /> Policy JSON
            </a>
            <button
              className={cn("btn", draft ? "" : "btn-primary")}
              disabled={!can("policy")}
              title={can("policy") ? "Edit thresholds as an unpublished draft and replay last 24h" : policyHint}
              onClick={() => {
                if (draft) setT(base);
                setDraft((v) => !v);
              }}
            >
              {draft ? (
                <>
                  <IconX size={13} /> Discard draft
                </>
              ) : (
                <>
                  <IconPolicy size={13} /> Draft v15
                </>
              )}
            </button>
          </>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Kpi label="Active rules" value={data.rules.length} foot={`${active.version} · published ${fmtDate(data.now - active.daysAgo * D)}`} />
        <Kpi label="Decisions enforced · 24h" value={<Ticker value={totals.hits} />} foot="across Sahayak tool calls" />
        <Kpi label="Blocked · 24h" value={<Ticker value={totals.block} />} foot={`${((totals.block / Math.max(1, totals.hits)) * 100).toFixed(1)}% of decisions`} tone="var(--block)" />
        <Kpi label="PII classes masked" value={data.pii.length} foot="Aadhaar · PAN · card · OTP …" />
        <Kpi label="Controls implemented" value={`${totals.impl}/${data.controls.length}`} foot="DPDP · FREE-AI · ISO 42001 · OWASP" />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <Card
          title="Risk thresholds"
          sub="Live Guard risk 0–100 → PDP decision for write tools"
          actions={draft ? <span className="badge d-escalate">draft — not published</span> : <span className="badge d-allow">{active.version} active</span>}
        >
          <div className="mb-1 flex items-center justify-between">
            <span className="eyebrow">Guard risk distribution · last 24h</span>
            <span className="text-[11px] text-fg-4 tnum">{fmtNum(data.risks.length)} scored turns</span>
          </div>
          <Histogram counts={dist.counts} labels={dist.counts.map((_, i) => `${i * 5}–${i * 5 + 4}`)} height={120} colorFor={(i) => BANDS.find((b) => b.d === bandOf(i * 5 + 2, thr))!.color} />
          <ThresholdScale t={thr} />
          {draft && (
            <div className="mt-4 grid grid-cols-1 gap-3 rounded-[10px] border border-dashed border-border-strong p-3.5 sm:grid-cols-3">
              <Slider label="STEP-UP from" value={t.step} min={10} max={t.esc - 5} color="var(--stepup)" onChange={(v) => setT({ ...t, step: v })} />
              <Slider label="ESCALATE from" value={t.esc} min={t.step + 5} max={t.block - 5} color="var(--escalate)" onChange={(v) => setT({ ...t, esc: v })} />
              <Slider label="BLOCK from" value={t.block} min={t.esc + 5} max={99} color="var(--block)" onChange={(v) => setT({ ...t, block: v })} />
            </div>
          )}
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {BANDS.map((b) => {
              const delta = dist.nxt[b.d] - dist.cur[b.d];
              return (
                <div key={b.d} className="rounded-[8px] border border-border bg-surface-2 px-3 py-2">
                  <div className="flex items-center justify-between">
                    <DecisionBadge d={b.d} size="sm" />
                    <span className="text-[11px] text-fg-4 tnum">{((dist[draft ? "nxt" : "cur"][b.d] / Math.max(1, data.risks.length)) * 100).toFixed(1)}%</span>
                  </div>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="text-[17px] font-semibold text-fg tnum">{fmtNum(dist[draft ? "nxt" : "cur"][b.d])}</span>
                    <span className="text-[11px] text-fg-4">turns</span>
                    {draft && delta !== 0 && (
                      <span className="ml-auto text-[11.5px] font-semibold tnum" style={{ color: delta > 0 ? b.color : "var(--fg-3)" }}>
                        {delta > 0 ? "+" : ""}
                        {delta}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {draft && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[12px] text-fg-3">
              <span>Replaying the last 24h against the draft. Publishing creates v15 in the ledger as policy.publish and needs a second Risk Officer.</span>
              <button className="btn btn-sm ml-auto" onClick={() => toast({ title: "Draft saved locally", body: "v15 is a client-side draft in this prototype — not published to the PDP.", tone: "warn" })}>
                Request review
              </button>
            </div>
          )}
          <p className="mt-3 text-[11.5px] text-fg-4">Reads follow P-02/P-04/P-05 regardless of band; grievances (P-03) are never blocked. Thresholds apply to write tools.</p>
        </Card>

        <Card title="Version history" sub="signed & ledgered on publish" bodyClass="px-4 py-3">
          <ol className="flex flex-col">
            {draft && (
              <VersionItem
                v="v15"
                status="draft"
                meta="Draft · not published · you"
                changes={[`STEP-UP ≥ ${t.step}`, `ESCALATE ≥ ${t.esc}`, `BLOCK ≥ ${t.block}`].filter((_, i) => [t.step !== 40, t.esc !== 70, t.block !== 90][i]).concat(t.step === 40 && t.esc === 70 && t.block === 90 ? ["No threshold changes yet — drag a slider"] : [])}
              />
            )}
            {data.versions.map((v, i) => (
              <VersionItem key={v.version} v={v.version} status={v.status} meta={`${fmtDate(data.now - v.daysAgo * D)} · ${v.publishedBy}`} changes={v.changes} last={i === data.versions.length - 1} />
            ))}
          </ol>
        </Card>
      </div>

      <Card className="mt-4" title="Rules" sub={`${data.rules.length} rules · evaluated in order, most restrictive wins`} bodyClass="p-0">
        <div className="tbl-wrap max-h-[560px]">
          <table className="tbl">
            <thead>
              <tr>
                <th>ID</th>
                <th>Rule</th>
                <th>Decision</th>
                <th>Scope</th>
                <th>Mapping</th>
                <th className="text-right">Hits · 24h</th>
                <th className="w-[120px]">Trend</th>
              </tr>
            </thead>
            <tbody>
              {data.rules.map((r) => (
                <tr key={r.id}>
                  <td className="mono text-[11.5px] text-fg-3">{r.id}</td>
                  <td className="max-w-[480px]">
                    <div className="truncate font-medium text-fg">{r.name}</div>
                    <div className="mono truncate text-[11px] text-fg-4" title={r.when}>
                      when {r.when}
                    </div>
                  </td>
                  <td>
                    <DecisionBadge d={r.decision} />
                  </td>
                  <td className="mono text-[11.5px] text-fg-3">{r.scope}</td>
                  <td>
                    <div className="flex gap-1">
                      {r.owasp && (
                        <span className="tag mono" title={OWASP_2025[r.owasp]}>
                          {r.owasp}
                        </span>
                      )}
                      {r.regulation.map((x) => (
                        <span key={x} className="tag">
                          {x}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="text-right font-medium text-fg tnum">{fmtNum(r.hits24h)}</td>
                  <td>
                    <Sparkline data={r.trend} color={DECISION_META[r.decision].color} height={22} width={110} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="mt-4" title="Tool permissions" sub="default decision before risk overrides" bodyClass="p-0">
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Tool</th>
                  <th>Type</th>
                  <th>Default</th>
                  <th>Read-back</th>
                  <th>Step-up</th>
                  <th>Override</th>
                </tr>
              </thead>
              <tbody>
                {TOOLS.map((x) => (
                  <tr key={x.name}>
                    <td>
                      <div className="mono text-[12px] font-medium text-fg">{x.name}</div>
                      <div className="text-[11px] text-fg-4">
                        {x.agent} · {x.rules.join(", ")}
                      </div>
                    </td>
                    <td>
                      <span className={cn("tag", x.kind === "write" && "!text-escalate")}>{x.kind}</span>
                    </td>
                    <td>
                      <DecisionBadge d={x.def} size="sm" />
                    </td>
                    <td>{x.readback ? <IconCheck size={14} className="text-allow" /> : <span className="text-fg-4">—</span>}</td>
                    <td className="text-[12px]">{x.stepUp}</td>
                    <td className="text-[12px] text-fg-3" title={x.escalate}>
                      {x.escalate}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
      </Card>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Card title="PII classes" sub="masked before speech, logs and analytics" bodyClass="p-0">
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Class</th>
                  <th>Masked as</th>
                  <th>Spoken</th>
                  <th>Detector</th>
                </tr>
              </thead>
              <tbody>
                {data.pii.map((p) => (
                  <tr key={p.type}>
                    <td className="mono text-[11.5px] font-semibold text-redact">{p.type}</td>
                    <td className="mono text-[11.5px] text-fg">{p.example}</td>
                    <td>
                      <span className={cn("tag", p.spoken === "never" && "!text-block")}>{p.spoken}</span>
                    </td>
                    <td className="max-w-[190px] truncate text-[12px] text-fg-3" title={p.detector}>
                      {p.detector}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="Retention & erasure" sub="DPDP §8(7) — erase when purpose is served">
          <ul className="flex flex-col gap-3">
            {RETENTION.map((r) => (
              <li key={r.what}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[12.5px] font-medium text-fg">{r.what}</span>
                  <span className="text-[12.5px] font-semibold text-fg tnum">{r.days >= 365 ? `${Math.round(r.days / 365)} ${r.days >= 730 ? "years" : "year"}` : `${r.days} days`}</span>
                </div>
                <div className="bar mt-1.5">
                  <span style={{ width: `${(Math.log(r.days) / Math.log(2920)) * 100}%`, background: r.days > 400 ? "var(--redact)" : "var(--fg-4)" }} />
                </div>
                <div className="mt-1 flex justify-between text-[11px] text-fg-4">
                  <span>{r.where}</span>
                  <span>{r.basis}</span>
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <div className="rounded-[8px] border border-border bg-surface-2 px-3 py-2">
              <div className="label">Consent withdrawal</div>
              <div className="text-[13px] font-semibold text-fg">Erasure ≤ 72 h</div>
              <div className="text-[11px] text-fg-4">{data.consentWithdrawn24h} withdrawals · 24h · DPDP §6(4)</div>
            </div>
            <div className="rounded-[8px] border border-border bg-surface-2 px-3 py-2">
              <div className="label">Minor caller</div>
              <div className="text-[13px] font-semibold text-fg">No profiling</div>
              <div className="text-[11px] text-fg-4">P-14 · DPDP §9(3)</div>
            </div>
          </div>
          <div className="mt-3 flex items-center gap-2 text-[11.5px] text-fg-3">
            <IconLock size={13} />
            Last purge run ledgered as retention.purge{data.purges24h ? ` · ${data.purges24h} run(s) in 24h` : ""} · 412 audio files, 37 transcripts
          </div>
        </Card>
      </div>

      <Card className="mt-4" title="Control mapping" sub={`${totals.impl} implemented · ${data.controls.filter((c) => c.status === "partial").length} partial · evidence = ledger events (7 d)`} bodyClass="p-0">
        <ControlMap controls={data.controls} />
      </Card>
    </>
  );
}

function Kpi({ label, value, foot, tone }: { label: string; value: React.ReactNode; foot?: string; tone?: string }) {
  return (
    <div className="card px-4 py-3">
      <div className="label">{label}</div>
      <div className="mt-1 text-[22px] font-semibold tracking-[-0.02em] tnum" style={{ color: tone ?? "var(--fg)" }}>
        {value}
      </div>
      {foot && <div className="mt-0.5 truncate text-[11.5px] text-fg-4">{foot}</div>}
    </div>
  );
}

function ThresholdScale({ t }: { t: { step: number; esc: number; block: number } }) {
  const segs = [
    { d: "ALLOW" as Decision, from: 0, to: t.step, color: "var(--allow)" },
    { d: "STEP_UP" as Decision, from: t.step, to: t.esc, color: "var(--stepup)" },
    { d: "ESCALATE" as Decision, from: t.esc, to: t.block, color: "var(--escalate)" },
    { d: "BLOCK" as Decision, from: t.block, to: 100, color: "var(--block)" },
  ];
  return (
    <div className="mt-3">
      <div className="relative flex h-[30px] overflow-hidden rounded-[7px]">
        {segs.map((s) => (
          <div
            key={s.d}
            className="flex items-center justify-center text-[10.5px] font-semibold tracking-wide transition-[width] duration-300"
            style={{ width: `${s.to - s.from}%`, background: `color-mix(in srgb, ${s.color} 18%, var(--surface-2))`, color: s.color, borderRight: "1px solid var(--surface)" }}
          >
            {s.to - s.from >= 9 ? s.d.replace("_", "-") : ""}
          </div>
        ))}
      </div>
      <div className="relative mt-1 h-4">
        {[0, t.step, t.esc, t.block, 100].map((v, i) => (
          <span key={i} className="absolute -translate-x-1/2 text-[10.5px] text-fg-4 tnum" style={{ left: `${v}%`, transform: i === 0 ? "none" : i === 4 ? "translateX(-100%)" : undefined }}>
            {v}
          </span>
        ))}
      </div>
    </div>
  );
}

function Slider({ label, value, min, max, color, onChange }: { label: string; value: number; min: number; max: number; color: string; onChange: (v: number) => void }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="flex items-center justify-between text-[11.5px] text-fg-3">
        {label}
        <span className="font-semibold tnum" style={{ color }}>
          {value}
        </span>
      </span>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} style={{ accentColor: color }} aria-label={label} />
    </label>
  );
}

function VersionItem({ v, status, meta, changes, last }: { v: string; status: "active" | "superseded" | "draft"; meta: string; changes: string[]; last?: boolean }) {
  const color = status === "active" ? "var(--allow)" : status === "draft" ? "var(--escalate)" : "var(--fg-4)";
  return (
    <li className="relative flex gap-3">
      <div className="flex w-4 flex-none flex-col items-center pt-1">
        <span className="z-[1] h-2.5 w-2.5 rounded-full ring-4 ring-[var(--surface)]" style={{ background: color, outline: status === "draft" ? "1px dashed var(--escalate)" : undefined }} />
        {!last && <span className="mt-1 w-px flex-1 bg-border" />}
      </div>
      <div className={cn("min-w-0 flex-1", last ? "pb-1" : "pb-4")}>
        <div className="flex items-center gap-2">
          <span className="mono text-[13px] font-semibold text-fg">{v}</span>
          <span className={cn("badge !h-[18px] !text-[10px]", status === "active" ? "d-allow" : status === "draft" ? "d-escalate" : "s-low")}>{status === "draft" ? "draft — not published" : status}</span>
        </div>
        <div className="mt-0.5 text-[11.5px] text-fg-4">{meta}</div>
        <ul className="mt-1.5 flex flex-col gap-1">
          {changes.map((c) => (
            <li key={c} className="flex gap-2 text-[12px] text-fg-2">
              <span className="text-fg-4">–</span>
              {c}
            </li>
          ))}
        </ul>
      </div>
    </li>
  );
}

function ControlMap({ controls }: { controls: Control[] }) {
  const groups = ["DPDP Act 2023", "RBI FREE-AI", "ISO/IEC 42001", "OWASP LLM 2025"] as const;
  return (
    <div className="grid grid-cols-1 md:grid-cols-2">
      {groups.map((g, gi) => {
        const cs = controls.filter((c) => c.framework === g);
        const impl = cs.filter((c) => c.status === "implemented").length;
        return (
          <div key={g} className={cn("border-border-subtle px-4 py-3", gi % 2 === 0 && "md:border-r", gi < 2 && "border-b")}>
            <div className="mb-2 flex items-center gap-2">
              <span className="text-[12.5px] font-semibold text-fg">{g}</span>
              <span className="ml-auto text-[11px] text-fg-4 tnum">
                {impl}/{cs.length}
              </span>
              <span className="bar w-14">
                <span style={{ width: `${(impl / cs.length) * 100}%`, background: impl === cs.length ? "var(--allow)" : "var(--escalate)" }} />
              </span>
            </div>
            <ul className="flex flex-col">
              {cs.map((c) => (
                <li key={c.id} className="flex items-center gap-2.5 py-1.5" title={c.mechanism}>
                  <span className="h-1.5 w-1.5 flex-none rounded-full" style={{ background: c.status === "implemented" ? "var(--allow)" : c.status === "partial" ? "var(--escalate)" : "var(--block)" }} />
                  <span className={cn("mono flex-none text-[11px] text-fg-3", c.framework === "RBI FREE-AI" ? "w-[76px]" : "w-[52px]")}>{c.ref}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] text-fg-2">{c.title}</span>
                    <span className="block truncate text-[11px] text-fg-4">{c.mechanism}</span>
                  </span>
                  <span className={cn("text-[11px] tnum", c.evidence ? "text-fg-3" : "text-fg-4")} title="Supporting ledger events, last 24h">
                    {fmtNum(c.evidence)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
