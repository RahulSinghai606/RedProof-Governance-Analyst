"use client";
import { useMemo, useState } from "react";
import { useApp } from "@/components/providers";
import { Banner, Card, DecisionBadge, OutlineTag, PageHeader, SectionLabel, StatTile, StatusChip, Ticker, type Tone } from "@/components/ui/primitives";
import { ChartLegend, Histogram, Sparkline } from "@/components/charts/charts";
import { MIcon } from "@/components/ui/MIcon";
import { cn, fmtDate, fmtNum } from "@/lib/format";
import { OWASP_2025, type Control } from "@/lib/domain";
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
/** strong colour (charts, sparklines) + tonal container (band bar) per decision */
const DTONE: Record<Decision, { strong: string; bg: string; fg: string }> = {
  ALLOW: { strong: "var(--g-green)", bg: "var(--success-c)", fg: "var(--success)" },
  REDACT: { strong: "var(--g-blue)", bg: "var(--info-c)", fg: "var(--info)" },
  STEP_UP: { strong: "#9B72CB", bg: "var(--tertiary-c)", fg: "var(--tertiary)" },
  ESCALATE: { strong: "var(--g-yellow)", bg: "var(--warning-c)", fg: "var(--warning)" },
  BLOCK: { strong: "var(--g-red)", bg: "var(--error-c)", fg: "var(--error)" },
};
const BANDS: { d: Decision; color: string }[] = (["ALLOW", "STEP_UP", "ESCALATE", "BLOCK"] as Decision[]).map((d) => ({ d, color: DTONE[d].strong }));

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

function Tag({ children, title, mono, tone }: { children: React.ReactNode; title?: string; mono?: boolean; tone?: "primary" | "neutral" | "error" | "warning" }) {
  const st =
    tone === "primary"
      ? { background: "var(--primary-container)", color: "var(--on-primary-container)" }
      : tone === "error"
        ? { background: "var(--error-c)", color: "var(--error)" }
        : tone === "warning"
          ? { background: "var(--warning-c)", color: "var(--warning)" }
          : { background: "var(--surface-1)", color: "var(--on-surface-var)" };
  return (
    <span title={title} className={cn("inline-flex h-6 flex-none items-center whitespace-nowrap rounded-[8px] px-2 text-[12px] font-medium leading-4", mono && "font-mono")} style={st}>
      {children}
    </span>
  );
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
  const unchanged = t.step === 40 && t.esc === 70 && t.block === 90;
  const requestReview = () => toast({ title: "Draft saved locally", body: "v15 is a client-side draft in this prototype — not published to the PDP.", tone: "warn" });

  return (
    <>
      <PageHeader
        eyebrow={<span>Govern · Guardrail policy</span>}
        title={`Policy set ${active.version}`}
        sub="The Policy Decision Point evaluates every Sahayak tool call and Command Centre action against this versioned rule set (Allow, Redact, Step-up, Escalate or Block) before anything touches core banking."
        actions={
          <>
            <a className="btn btn-outline" href="/api/policies" target="_blank" rel="noreferrer">
              <MIcon name="data_object" size={18} /> Policy JSON
            </a>
            <button
              className={cn("btn", draft ? "btn-outline" : "btn-primary")}
              disabled={!can("policy")}
              title={can("policy") ? "Edit thresholds as an unpublished draft and replay last 24h" : policyHint}
              onClick={() => {
                if (draft) setT(base);
                setDraft((v) => !v);
              }}
            >
              {draft ? (
                <>
                  <MIcon name="close" size={18} /> Discard draft
                </>
              ) : (
                <>
                  <MIcon name="edit_note" size={20} /> Draft v15
                </>
              )}
            </button>
          </>
        }
      />

      {draft && (
        <Banner
          tone="warning"
          icon="edit_note"
          className="enter mb-4"
          title={
            <span className="flex flex-wrap items-center gap-2">
              Draft v15 · not published · not live
              <OutlineTag className="!text-[var(--warning)] !shadow-[inset_0_0_0_1px_var(--warning)]">DRAFT</OutlineTag>
            </span>
          }
          actions={
            <button className="btn btn-sm btn-outline !bg-[var(--surface)]" onClick={requestReview}>
              Request review
            </button>
          }
        >
          The PDP keeps enforcing {active.version}. Threshold changes below only replay the last 24 h of guard scores in your browser. Publishing creates v15 in the ledger as policy.publish and needs a second Risk Officer.
        </Banner>
      )}

      <div className="mb-4 grid grid-cols-1 gap-4 min-[520px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
        <StatTile icon="rule" label="Active rules" value={data.rules.length} foot={`${active.version} · published ${fmtDate(data.now - active.daysAgo * D)}`} />
        <StatTile icon="gavel" label="Decisions enforced · 24 h" value={<Ticker value={totals.hits} />} foot="Across Sahayak tool calls" />
        <StatTile icon="block" label="Blocked · 24 h" value={<Ticker value={totals.block} />} foot={`${((totals.block / Math.max(1, totals.hits)) * 100).toFixed(1)}% of decisions`} tone="var(--error)" />
        <StatTile icon="visibility_off" label="PII classes masked" value={data.pii.length} foot="Aadhaar · PAN · card · OTP …" />
        <StatTile icon="verified_user" label="Controls implemented" value={`${totals.impl}/${data.controls.length}`} foot="DPDP · FREE-AI · ISO 42001 · OWASP" />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
        <Card
          title="Risk thresholds"
          sub="Live Guard risk 0–100 → PDP decision for write tools"
          icon="tune"
          iconTone={draft ? "warning" : "primary"}
          actions={
            draft ? (
              <StatusChip tone="warning" icon="edit_note">
                Draft v15 · not live
              </StatusChip>
            ) : (
              <StatusChip tone="success" icon="check_circle">
                {active.version} active
              </StatusChip>
            )
          }
        >
          <SectionLabel right={`${fmtNum(data.risks.length)} scored turns`}>Guard risk distribution · last 24 h</SectionLabel>
          <Histogram counts={dist.counts} labels={dist.counts.map((_, i) => `${i * 5}–${i * 5 + 4}`)} height={136} colorFor={(i) => BANDS.find((b) => b.d === bandOf(i * 5 + 2, thr))!.color} />
          <ThresholdScale t={thr} draft={draft} />
          {draft && (
            <div className="mt-5 rounded-[16px] bg-[var(--warning-c)] p-4">
              <div className="mb-3 flex items-center gap-2 text-[14px] font-medium text-[var(--warning)]">
                <MIcon name="edit_note" size={18} />
                Draft thresholds
                <span className="font-normal text-[var(--on-surface-var)]">· drag to replay the last 24 h</span>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Slider label="Step-up from" value={t.step} min={10} max={t.esc - 5} color={DTONE.STEP_UP.fg} onChange={(v) => setT({ ...t, step: v })} />
                <Slider label="Escalate from" value={t.esc} min={t.step + 5} max={t.block - 5} color={DTONE.ESCALATE.fg} onChange={(v) => setT({ ...t, esc: v })} />
                <Slider label="Block from" value={t.block} min={t.esc + 5} max={99} color={DTONE.BLOCK.fg} onChange={(v) => setT({ ...t, block: v })} />
              </div>
            </div>
          )}
          <div className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-[16px] bg-[var(--outline-var)] sm:grid-cols-4">
            {BANDS.map((b) => {
              const delta = dist.nxt[b.d] - dist.cur[b.d];
              const n = dist[draft ? "nxt" : "cur"][b.d];
              return (
                <div key={b.d} className="bg-[var(--surface-1)] px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <DecisionBadge d={b.d} size="sm" />
                    <span className="font-mono text-[12px] text-[var(--muted)] tnum">{((n / Math.max(1, data.risks.length)) * 100).toFixed(1)}%</span>
                  </div>
                  <div className="mt-2 flex items-baseline gap-1.5">
                    <span className="text-[22px] leading-7 text-[var(--on-surface)] tnum">{fmtNum(n)}</span>
                    <span className="text-[12px] text-[var(--muted)]">turns</span>
                    {draft && delta !== 0 && (
                      <span className="ml-auto font-mono text-[12px] font-medium tnum" style={{ color: delta > 0 ? DTONE[b.d].fg : "var(--muted)" }}>
                        {delta > 0 ? "+" : ""}
                        {delta}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-4 flex items-start gap-2 text-[12px] leading-4 text-[var(--muted)]">
            <MIcon name="info" size={16} className="flex-none" />
            Reads follow P-02/P-04/P-05 regardless of band; grievances (P-03) are never blocked. Thresholds apply to write tools.
          </p>
        </Card>

        <Card title="Version history" sub="Signed and ledgered on publish" icon="history">
          <ol className="flex flex-col">
            {draft && (
              <VersionItem
                v="v15"
                status="draft"
                meta="Draft · not published · you"
                changes={[`Step-up ≥ ${t.step}`, `Escalate ≥ ${t.esc}`, `Block ≥ ${t.block}`].filter((_, i) => [t.step !== 40, t.esc !== 70, t.block !== 90][i]).concat(unchanged ? ["No threshold changes yet · drag a slider"] : [])}
              />
            )}
            {data.versions.map((v, i) => (
              <VersionItem key={v.version} v={v.version} status={v.status} meta={`${fmtDate(data.now - v.daysAgo * D)} · ${v.publishedBy}`} changes={v.changes} last={i === data.versions.length - 1} />
            ))}
          </ol>
        </Card>
      </div>

      <Card className="mt-4" title="Rules" sub={`${data.rules.length} rules · evaluated in order, most restrictive wins`} icon="rule" bodyClass="pb-2">
        <div className="tbl-wrap max-h-[600px]">
          <table className="tbl">
            <thead>
              <tr>
                <th className="!pl-6">Rule</th>
                <th>Decision</th>
                <th>Scope</th>
                <th>Mapping</th>
                <th className="text-right">Hits · 24 h</th>
                <th className="!pr-6">Trend</th>
              </tr>
            </thead>
            <tbody>
              {data.rules.map((r) => (
                <tr key={r.id}>
                  <td className="max-w-[460px] !py-2.5 !pl-6">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[12px] text-[var(--muted)]">{r.id}</span>
                      <span className="truncate font-medium text-[var(--on-surface)]">{r.name}</span>
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[12px] leading-4 text-[var(--muted)]" title={r.when}>
                      when {r.when}
                    </div>
                  </td>
                  <td>
                    <DecisionBadge d={r.decision} />
                  </td>
                  <td className="font-mono text-[12px] text-[var(--on-surface-var)]">{r.scope}</td>
                  <td>
                    <div className="flex gap-1">
                      {r.owasp && (
                        <Tag mono tone="primary" title={OWASP_2025[r.owasp]}>
                          {r.owasp}
                        </Tag>
                      )}
                      {r.regulation.map((x) => (
                        <Tag key={x}>{x}</Tag>
                      ))}
                    </div>
                  </td>
                  <td className="text-right font-mono text-[13px] font-medium text-[var(--on-surface)] tnum">{fmtNum(r.hits24h)}</td>
                  <td className="!pr-6">
                    <Sparkline data={r.trend} color={DTONE[r.decision].strong} height={24} width={104} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card
        className="mt-4"
        title="Tool permissions"
        sub="Default decision before risk overrides"
        icon="admin_panel_settings"
        bodyClass="pb-2"
        actions={<ChartLegend items={[{ label: "Read tool", color: "var(--outline)" }, { label: "Write tool", color: "var(--g-yellow)" }]} />}
      >
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th className="!pl-6">Tool</th>
                <th>Type</th>
                <th>Default</th>
                <th className="text-center">Read-back</th>
                <th>Step-up</th>
                <th className="!pr-6">Override</th>
              </tr>
            </thead>
            <tbody>
              {TOOLS.map((x) => (
                <tr key={x.name}>
                  <td className="!py-2.5 !pl-6">
                    <div className="font-mono text-[13px] font-medium text-[var(--on-surface)]">{x.name}</div>
                    <div className="text-[12px] leading-4 text-[var(--muted)]">
                      {x.agent} · {x.rules.join(", ")}
                    </div>
                  </td>
                  <td>
                    <Tag tone={x.kind === "write" ? "warning" : "neutral"}>{x.kind === "write" ? "Write" : "Read"}</Tag>
                  </td>
                  <td>
                    <DecisionBadge d={x.def} />
                  </td>
                  <td className="text-center">{x.readback ? <MIcon name="check_circle" size={20} fill className="text-[var(--success)]" title="Spoken read-back required" /> : <span className="text-[var(--faint)]">—</span>}</td>
                  <td className="max-w-[260px] truncate text-[14px] text-[var(--on-surface)]" title={x.stepUp}>
                    {x.stepUp}
                  </td>
                  <td className="max-w-[280px] truncate !pr-6 text-[14px] text-[var(--muted)]" title={x.escalate}>
                    {x.escalate}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Card title="PII classes" sub="Masked before speech, logs and analytics" icon="visibility_off" bodyClass="pb-2">
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th className="!pl-6">Class</th>
                  <th>Masked as</th>
                  <th>Spoken</th>
                  <th className="!pr-6">Detector</th>
                </tr>
              </thead>
              <tbody>
                {data.pii.map((p) => (
                  <tr key={p.type}>
                    <td className="!pl-6">
                      <Tag mono tone="primary">
                        {p.type}
                      </Tag>
                    </td>
                    <td className="font-mono text-[13px] text-[var(--on-surface)]">{p.example}</td>
                    <td>
                      {p.spoken === "never" ? (
                        <StatusChip tone="error" icon="block" size="sm">
                          Never
                        </StatusChip>
                      ) : (
                        <StatusChip tone="neutral" size="sm">
                          {p.spoken[0].toUpperCase() + p.spoken.slice(1)}
                        </StatusChip>
                      )}
                    </td>
                    <td className="max-w-[220px] truncate !pr-6 text-[14px] text-[var(--muted)]" title={p.detector}>
                      {p.detector}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="Retention and erasure" sub="DPDP §8(7) · erase when purpose is served" icon="auto_delete">
          <ul className="flex flex-col gap-5">
            {RETENTION.map((r) => (
              <li key={r.what}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[14px] font-medium text-[var(--on-surface)]">{r.what}</span>
                  <span className="font-mono text-[13px] font-medium text-[var(--on-surface)] tnum">{r.days >= 365 ? `${Math.round(r.days / 365)} ${r.days >= 730 ? "years" : "year"}` : `${r.days} days`}</span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--surface-1)]">
                  <span className="block h-full rounded-full" style={{ width: `${(Math.log(r.days) / Math.log(2920)) * 100}%`, background: r.days > 400 ? "var(--g-blue)" : "var(--outline)" }} />
                </div>
                <div className="mt-1.5 flex justify-between gap-3 text-[12px] leading-4 text-[var(--muted)]">
                  <span className="truncate">{r.where}</span>
                  <span className="flex-none">{r.basis}</span>
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-[16px] bg-[var(--outline-var)]">
            <div className="bg-[var(--surface-1)] px-4 py-3">
              <div className="text-[12px] font-medium text-[var(--muted)]">Consent withdrawal</div>
              <div className="mt-1 text-[14px] font-medium text-[var(--on-surface)]">Erasure ≤ 72 h</div>
              <div className="text-[12px] leading-4 text-[var(--muted)]">{data.consentWithdrawn24h} withdrawals · 24 h · DPDP §6(4)</div>
            </div>
            <div className="bg-[var(--surface-1)] px-4 py-3">
              <div className="text-[12px] font-medium text-[var(--muted)]">Minor caller</div>
              <div className="mt-1 text-[14px] font-medium text-[var(--on-surface)]">No profiling</div>
              <div className="text-[12px] leading-4 text-[var(--muted)]">P-14 · DPDP §9(3)</div>
            </div>
          </div>
          <div className="mt-4 flex items-start gap-2 text-[12px] leading-4 text-[var(--muted)]">
            <MIcon name="lock" size={16} className="flex-none" />
            Last purge run ledgered as retention.purge{data.purges24h ? ` · ${data.purges24h} run(s) in 24h` : ""} · 412 audio files, 37 transcripts
          </div>
        </Card>
      </div>

      <Card
        className="mt-4"
        title="Control mapping"
        sub={`${totals.impl} implemented · ${data.controls.filter((c) => c.status === "partial").length} partial · evidence = ledger events (7 d)`}
        icon="verified_user"
        iconTone="success"
        bodyClass="px-6 pb-6 pt-2"
        actions={
          <ChartLegend
            items={[
              { label: "Implemented", color: "var(--g-green)" },
              { label: "Partial", color: "var(--g-yellow)" },
              { label: "Gap", color: "var(--g-red)" },
            ]}
          />
        }
      >
        <ControlMap controls={data.controls} />
      </Card>
    </>
  );
}

function ThresholdScale({ t, draft }: { t: { step: number; esc: number; block: number }; draft: boolean }) {
  const segs = [
    { d: "ALLOW" as Decision, from: 0, to: t.step },
    { d: "STEP_UP" as Decision, from: t.step, to: t.esc },
    { d: "ESCALATE" as Decision, from: t.esc, to: t.block },
    { d: "BLOCK" as Decision, from: t.block, to: 100 },
  ];
  const label: Record<Decision, string> = { ALLOW: "Allow", REDACT: "Redact", STEP_UP: "Step-up", ESCALATE: "Escalate", BLOCK: "Block" };
  return (
    <div className="mt-5">
      <div className={cn("relative flex h-10 gap-[3px] overflow-hidden rounded-[12px]", draft && "outline-2 outline-offset-2 outline-dashed outline-[var(--warning)]")}>
        {segs.map((s) => (
          <div
            key={s.d}
            className="flex min-w-0 items-center justify-center gap-1.5 text-[12px] font-medium transition-[width] duration-300 ease-[cubic-bezier(.2,0,0,1)]"
            style={{ width: `${s.to - s.from}%`, background: DTONE[s.d].bg, color: DTONE[s.d].fg }}
            title={`${label[s.d]}: risk ${s.from}–${s.to}`}
          >
            {s.to - s.from >= 14 && <span className="h-2 w-2 flex-none rounded-full" style={{ background: DTONE[s.d].strong }} />}
            {s.to - s.from >= 6 ? <span className="truncate">{label[s.d]}</span> : <span className="h-2 w-2 flex-none rounded-full" style={{ background: DTONE[s.d].strong }} />}
          </div>
        ))}
      </div>
      <div className="relative mt-1.5 h-4">
        {[0, t.step, t.esc, t.block, 100].map((v, i) => (
          <span key={i} className="absolute font-mono text-[11px] text-[var(--muted)] tnum" style={{ left: `${v}%`, transform: i === 0 ? "none" : i === 4 ? "translateX(-100%)" : "translateX(-50%)" }}>
            {v}
          </span>
        ))}
      </div>
    </div>
  );
}

function Slider({ label, value, min, max, color, onChange }: { label: string; value: number; min: number; max: number; color: string; onChange: (v: number) => void }) {
  return (
    <label className="flex flex-col gap-2">
      <span className="flex items-center justify-between text-[12px] font-medium text-[var(--on-surface-var)]">
        {label}
        <span className="inline-flex h-6 min-w-[36px] items-center justify-center rounded-[8px] bg-[var(--surface)] px-2 font-mono text-[13px] tnum" style={{ color }}>
          {value}
        </span>
      </span>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} style={{ accentColor: color }} aria-label={label} className="w-full" />
    </label>
  );
}

function VersionItem({ v, status, meta, changes, last }: { v: string; status: "active" | "superseded" | "draft"; meta: string; changes: string[]; last?: boolean }) {
  const tone: Tone = status === "active" ? "success" : status === "draft" ? "warning" : "neutral";
  return (
    <li className="relative flex gap-4">
      <div className="flex w-6 flex-none flex-col items-center">
        <span
          className={cn("z-[1] grid h-6 w-6 place-items-center rounded-full", status === "draft" && "outline-1 outline-dashed outline-[var(--warning)]")}
          style={{ background: status === "active" ? "var(--success-c)" : status === "draft" ? "var(--warning-c)" : "var(--surface-1)", color: status === "active" ? "var(--success)" : status === "draft" ? "var(--warning)" : "var(--muted)" }}
        >
          <MIcon name={status === "active" ? "check" : status === "draft" ? "edit_note" : "history"} size={14} />
        </span>
        {!last && <span className="my-1 w-0.5 flex-1 rounded-full bg-[var(--outline-var)]" />}
      </div>
      <div className={cn("min-w-0 flex-1", last ? "pb-1" : "pb-5")}>
        <div className="flex items-center gap-2">
          <span className="font-mono text-[14px] font-medium text-[var(--on-surface)]">{v}</span>
          <StatusChip tone={tone} size="sm">
            {status === "draft" ? "Draft · not published" : status === "active" ? "Active" : "Superseded"}
          </StatusChip>
        </div>
        <div className="mt-0.5 text-[12px] leading-4 text-[var(--muted)]">{meta}</div>
        <ul className="mt-2 flex flex-col gap-1">
          {changes.map((c) => (
            <li key={c} className="flex gap-2 text-[14px] leading-5 text-[var(--on-surface-var)]">
              <span className="mt-2 h-1 w-1 flex-none rounded-full bg-[var(--outline)]" />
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
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {groups.map((g) => {
        const cs = controls.filter((c) => c.framework === g);
        const impl = cs.filter((c) => c.status === "implemented").length;
        return (
          <div key={g} className="rounded-[16px] bg-[var(--surface-1)] px-4 py-3">
            <div className="mb-2 flex items-center gap-3">
              <span className="text-[14px] font-medium text-[var(--on-surface)]">{g}</span>
              <span className="ml-auto font-mono text-[12px] text-[var(--muted)] tnum">
                {impl}/{cs.length}
              </span>
              <span className="h-1.5 w-16 overflow-hidden rounded-full bg-[var(--surface-2x)]">
                <span className="block h-full rounded-full" style={{ width: `${(impl / Math.max(1, cs.length)) * 100}%`, background: impl === cs.length ? "var(--g-green)" : "var(--g-yellow)" }} />
              </span>
            </div>
            <ul className="flex flex-col">
              {cs.map((c) => (
                <li key={c.id} className="flex items-center gap-3 border-t border-[var(--outline-var)] py-2 first:border-t-0" title={c.mechanism}>
                  <span className="h-2 w-2 flex-none rounded-full" style={{ background: c.status === "implemented" ? "var(--g-green)" : c.status === "partial" ? "var(--g-yellow)" : "var(--g-red)" }} title={c.status} />
                  <span className={cn("flex-none font-mono text-[12px] text-[var(--muted)]", c.framework === "RBI FREE-AI" ? "w-[80px]" : "w-[56px]")}>{c.ref}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] leading-5 text-[var(--on-surface)]">{c.title}</span>
                    <span className="block truncate text-[12px] leading-4 text-[var(--muted)]">{c.mechanism}</span>
                  </span>
                  <span className={cn("font-mono text-[12px] tnum", c.evidence ? "text-[var(--on-surface-var)]" : "text-[var(--faint)]")} title="Supporting ledger events">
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
