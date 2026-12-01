"use client";
// Auditor home ("Audit view"). Evidence, not operations: ledger integrity, human decisions,
// control coverage, what the policy engine refused, and consent + retention. Every number on
// this page comes from the live API (ledger, approvals, policies, callers, findings); nothing
// here is about latency or model internals.
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import type { OverviewClient } from "./OverviewClient";
import type { GovernanceSummary } from "@/lib/governance";
import type { Approval, Control, Finding, Severity } from "@/lib/domain";
import { DECISIONS, DECISION_META, SEVERITY_META, TOOL_LABEL } from "@/lib/domain";
import type { AuditEvent, Decision, Lang } from "@/lib/trace-types";
import type { MaterialIconName } from "@/lib/material-icons";
import { cn, fmtDateTime, fmtDuration, fmtNum, fmtPct, fmtTime } from "@/lib/format";
import { api } from "@/lib/client";
import { useApi } from "@/lib/useApi";
import { useApp } from "@/components/providers";
import { CopyButton, RelTime, Ticker, useNow } from "@/components/ui/primitives";
import { MIcon } from "@/components/ui/MIcon";
import { Donut, StackBar } from "@/components/charts/charts";
import { DecisionChip, EASE, EmptyState, IconTile, MoreLink, PageHead, Panel, RiskMeter, SimChip, SourceChip, TONE, ToneChip, type Tone } from "@/components/console/kit";

/* ------------------------------------------------------------------ types */
interface AuditList {
  events: AuditEvent[];
  total: number;
  count: number;
  head: AuditEvent | null;
  tampered: number | null;
}
interface VerifyResult {
  ok: boolean;
  checked: number;
  total: number;
  headHash: string;
  brokenAt?: number;
  reason?: string;
  ms: number;
  verifiedAt: number;
}
interface PolicyRule {
  id: string;
  name: string;
  decision: Decision;
  regulation: string[];
  owasp?: string;
}
interface PoliciesData {
  rules: PolicyRule[];
  pii: { type: string; spoken: string }[];
  versions: { version: string; status: string; publishedBy: string; daysAgo: number }[];
  controls: Control[];
}
interface CallerRow {
  callerId: string;
  region: string;
  lang: Lang;
  consent: "granted" | "pending" | "withdrawn";
  consentAt: number;
  retentionDays: number;
  accountMasked: string | null;
}

const H = 3600_000;
const DAY = 24 * H;
const DEC_FILL: Record<Decision, string> = { ALLOW: "var(--g-green)", REDACT: "var(--g-blue)", STEP_UP: "#A142F4", ESCALATE: "var(--g-yellow)", BLOCK: "var(--g-red)" };
const DEC_ORDER: Decision[] = ["BLOCK", "ESCALATE", "STEP_UP", "REDACT", "ALLOW"];
const CONTROL_STATUS: Record<Control["status"], { label: string; tone: Tone; icon: MaterialIconName; fill: string }> = {
  implemented: { label: "Implemented", tone: "success", icon: "check_circle", fill: "var(--g-green)" },
  partial: { label: "Partial", tone: "warning", icon: "pending", fill: "var(--g-yellow)" },
  gap: { label: "Gap", tone: "error", icon: "cancel", fill: "var(--g-red)" },
};
const FW_SHORT: Record<Control["framework"], string> = {
  "DPDP Act 2023": "DPDP Act 2023",
  "RBI FREE-AI": "RBI FREE-AI",
  "ISO/IEC 42001": "ISO/IEC 42001",
  "OWASP LLM 2025": "OWASP LLM Top 10",
};
const STATUS_UI: Record<Approval["status"], { label: string; tone: Tone; icon: MaterialIconName }> = {
  pending: { label: "Awaiting officer", tone: "warning", icon: "hourglass_top" },
  approved: { label: "Approved", tone: "success", icon: "task_alt" },
  denied: { label: "Denied", tone: "error", icon: "cancel" },
  expired: { label: "Expired · fail-closed", tone: "neutral", icon: "timer" },
};

type P = Record<string, unknown>;
const pay = (e: AuditEvent) => (e.payload ?? {}) as P;

/* ================================================================== page */
export function AuditOverview({ initial }: React.ComponentProps<typeof OverviewClient>) {
  const { toast } = useApp();
  const { data: summary } = useApi<GovernanceSummary>("/api/summary", { initial: initial.summary, refreshMs: 20000 });
  const { data: ledger, refresh: refreshLedger } = useApi<AuditList>("/api/audit?limit=1000", { refreshMs: 15000 });
  const { data: decisions } = useApi<AuditList>("/api/audit?type=policy.decision&limit=1000", { refreshMs: 20000 });
  const { data: exportsL, refresh: refreshExports } = useApi<AuditList>("/api/audit?type=evidence.export&limit=50", { refreshMs: 30000 });
  const { data: verifiesL, refresh: refreshVerifies } = useApi<AuditList>("/api/audit?type=chain.verify&limit=5", { refreshMs: 30000 });
  const { data: consentL } = useApi<AuditList>("/api/audit?type=consent&limit=20", { refreshMs: 30000 });
  const { data: purgeL } = useApi<AuditList>("/api/audit?type=retention&limit=20", { refreshMs: 60000 });
  const { data: appr } = useApi<{ approvals: Approval[] }>("/api/approvals", { refreshMs: 10000, refreshOn: { types: ["approval_request", "approval_result"] }, debounceMs: 400 });
  const { data: pol } = useApi<PoliciesData>("/api/policies", { initial: { rules: [], pii: [], versions: [], controls: initial.controls }, refreshMs: 30000 });
  const { data: callersD } = useApi<{ callers: CallerRow[] }>("/api/callers", { refreshMs: 60000 });
  const { data: findingsD } = useApi<{ findings: Finding[] }>("/api/findings", { refreshMs: 30000 });

  // ---- chain verification: once on load, then on demand
  const [verify, setVerify] = useState<{ state: "idle" | "running" } | { state: "done"; r: VerifyResult } | { state: "error"; msg: string }>({ state: "idle" });
  const started = useRef(false);
  const runVerify = useCallback(async () => {
    setVerify({ state: "running" });
    try {
      const r = await api<VerifyResult>("/api/audit/verify", { method: "POST" });
      setVerify({ state: "done", r });
      void refreshLedger();
      void refreshVerifies();
      return r;
    } catch (e) {
      setVerify({ state: "error", msg: (e as Error).message });
      return null;
    }
  }, [refreshLedger, refreshVerifies]);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void runVerify();
  }, [runVerify]);

  // ---- evidence pack export (as the signed-in auditor, so the ledger records who exported)
  const [exporting, setExporting] = useState(false);
  const exportPack = useCallback(async () => {
    setExporting(true);
    try {
      const pack = await api<{ id: string; events: unknown[]; chain: { verified: boolean } }>("/api/audit/export");
      const blob = new Blob([JSON.stringify(pack, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${pack.id.toLowerCase()}-kosha-sahayak.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast({ title: `Evidence pack ${pack.id} exported`, body: `${fmtNum(pack.events.length)} ledger events · chain ${pack.chain.verified ? "verified" : "NOT verified"} · logged as evidence.export`, tone: pack.chain.verified ? "success" : "error" });
      void refreshExports();
      void refreshLedger();
    } catch (e) {
      toast({ title: "Export failed", body: (e as Error).message, tone: "error" });
    } finally {
      setExporting(false);
    }
  }, [toast, refreshExports, refreshLedger]);

  const S = summary ?? initial.summary;
  const controls = pol?.controls?.length ? pol.controls : initial.controls;
  const approvals = appr?.approvals;
  const verified = verify.state === "done" ? verify.r : null;

  return (
    <>
      <PageHead
        dot={verified ? (verified.ok ? "green" : "red") : "blue"}
        eyebrow={<span className="truncate">Audit view · Evidence for DPDP Act 2023 · RBI FREE-AI · ISO/IEC 42001</span>}
        title="Audit evidence"
        description={`Read-only evidence for ${S.org.name}'s voice agent ${S.org.bot}: a hash-chained ledger you can re-verify, every human decision, control coverage, what the policy engine refused, and consent and retention for each pseudonymised caller.`}
        actions={
          <>
            <button className="btn btn-outline" onClick={() => void runVerify()} disabled={verify.state === "running"}>
              <MIcon name={verify.state === "running" ? "sync" : "verified"} size={18} className={verify.state === "running" ? "animate-spin" : undefined} />
              {verify.state === "running" ? "Verifying…" : "Verify chain"}
            </button>
            <button className="btn btn-primary" onClick={() => void exportPack()} disabled={exporting}>
              <MIcon name="download" size={18} /> {exporting ? "Exporting…" : "Export evidence pack (JSON)"}
            </button>
          </>
        }
      />

      {/* ------------------------------------------------------------ integrity + KPIs */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <IntegrityHero className="xl:col-span-6" verify={verify} ledger={ledger} onVerify={() => void runVerify()} lastVerifyEvent={verifiesL?.events[0] ?? null} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:col-span-6">
          <EventsTile ledger={ledger} fallbackTotal={S.ledger.events} delay={0.04} />
          <DecisionsTile approvals={approvals} delay={0.08} />
          <InterventionsTile decisions={decisions} delay={0.12} />
          <ExportsTile exportsL={exportsL} verifiesL={verifiesL} delay={0.16} />
        </div>
      </div>

      {/* ------------------------------------------------------------ controls */}
      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-12">
        <ControlCoverage className="xl:col-span-8" controls={controls} />
        <div className="flex min-w-0 flex-col gap-4 xl:col-span-4">
          <CoverageSummary controls={controls} />
          <AssuranceTrail findings={findingsD?.findings ?? null} />
        </div>
      </div>

      {/* ------------------------------------------------------------ human in the loop */}
      <HitlRegister className="mt-4" approvals={approvals} rules={pol?.rules ?? []} />

      {/* ------------------------------------------------------------ refusals + consent */}
      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-12">
        <PolicyBreakdown className="xl:col-span-7" decisions={decisions} rules={pol?.rules ?? []} />
        <ConsentRetention className="xl:col-span-5" callers={callersD?.callers ?? null} consentL={consentL} purgeL={purgeL} decisions={decisions} pii={pol?.pii ?? []} />
      </div>
    </>
  );
}

/* ================================================================== integrity hero */
function IntegrityHero({
  className,
  verify,
  ledger,
  onVerify,
  lastVerifyEvent,
}: {
  className?: string;
  verify: { state: "idle" | "running" } | { state: "done"; r: VerifyResult } | { state: "error"; msg: string };
  ledger?: AuditList;
  onVerify: () => void;
  lastVerifyEvent: AuditEvent | null;
}) {
  const r = verify.state === "done" ? verify.r : null;
  const ok = r?.ok ?? null;
  const tone: Tone = ok === null ? "primary" : ok ? "success" : "error";
  const t = TONE[tone];
  // last 5 links of the chain, oldest → newest (ledger list is newest-first)
  const blocks = (ledger?.events ?? []).slice(0, 4).reverse();
  // what the ledger holds: event-type mix over the latest entries
  const mix = (() => {
    const m = new Map<string, number>();
    for (const e of ledger?.events ?? []) {
      const fam = e.type.split(".")[0];
      m.set(fam, (m.get(fam) ?? 0) + 1);
    }
    const xs = [...m.entries()].sort((a, b) => b[1] - a[1]);
    const top = xs.slice(0, 5);
    const rest = xs.slice(5).reduce((a, [, n]) => a + n, 0);
    return rest ? [...top, ["other", rest] as [string, number]] : top;
  })();
  const MIX_COLORS = ["var(--g-blue)", "#A142F4", "var(--g-green)", "var(--g-yellow)", "var(--g-red)", "var(--outline)"];
  const count = ledger?.count ?? r?.total ?? 0;
  const earlier = Math.max(0, count - blocks.length);
  return (
    <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: EASE }} className={cn("card relative flex min-w-0 flex-col overflow-hidden p-6", className)}>
      <div className="flex items-center gap-4">
        <IconTile icon={ok === false ? "error" : "verified_user"} tone={tone} fill={ok !== null} />
        <div className="min-w-0 flex-1">
          <h2 className="text-[16px] font-medium leading-6 tracking-[0.1px] text-[var(--on-surface)]">Ledger integrity</h2>
          <div className="truncate text-[12px] leading-4 tracking-[0.4px] text-[var(--muted)]">SHA-256 hash chain · re-verified server-side on open</div>
        </div>
        <MoreLink href="/audit">Open ledger</MoreLink>
      </div>

      <div className="mt-6 flex flex-wrap items-end gap-x-6 gap-y-2">
        {verify.state === "running" || verify.state === "idle" ? (
          <div className="flex items-center gap-3 text-[32px] leading-10 text-[var(--on-surface-var)]">
            <MIcon name="sync" size={28} className="animate-spin text-[var(--primary)]" /> Re-hashing chain…
          </div>
        ) : verify.state === "error" ? (
          <div className="text-[32px] leading-10 text-[var(--error)]">Verification failed</div>
        ) : (
          <div className="text-[32px] leading-10" style={{ color: ok ? "var(--success)" : "var(--error)" }}>
            {ok ? "Chain intact" : `Chain broken at #${r!.brokenAt}`}
          </div>
        )}
        {r && (
          <div className="pb-1 text-[14px] leading-5 text-[var(--on-surface-var)]">
            {ok ? (
              <>
                <span className="font-medium text-[var(--on-surface)] tnum">{fmtNum(r.checked)}</span> events re-hashed in <span className="font-medium text-[var(--on-surface)] tnum">{r.ms} ms</span>
              </>
            ) : (
              <>
                {r.reason} · {fmtNum(r.checked)} of {fmtNum(r.total)} events verified before the break
              </>
            )}
          </div>
        )}
        {verify.state === "error" && <div className="pb-1 text-[14px] text-[var(--muted)]">{verify.msg}</div>}
      </div>

      {/* chain strip */}
      <div className="mt-6 flex min-w-0 items-stretch gap-0">
        <div className="flex flex-none flex-col justify-center rounded-[16px] px-4 py-3 text-[12px] leading-4 text-[var(--muted)]" style={{ boxShadow: "inset 0 0 0 1px var(--outline-var)" }}>
          <span className="font-medium text-[var(--on-surface-var)]">Genesis</span>
          <span className="mono mt-1">0000…0000</span>
          {earlier > 0 && <span className="mt-1 tnum">+{fmtNum(earlier)} earlier</span>}
        </div>
        {blocks.map((e, i) => {
          const broken = r && !r.ok && r.brokenAt === e.seq;
          const head = i === blocks.length - 1;
          return (
            <div key={e.seq} className="flex min-w-0 flex-1 items-center">
              <Link_ ok={!broken} />
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, ease: EASE, delay: 0.05 * i }}
                className="flex min-w-0 flex-1 flex-col rounded-[16px] px-3 py-3"
                style={{ background: broken ? "var(--error-c)" : head ? t.bg : "var(--rp-nest,var(--surface-1))" }}
                title={`#${e.seq} ${e.type}\nprev ${e.prevHash}\nhash ${e.hash}`}
              >
                <span className="flex items-center gap-1.5 text-[12px] leading-4">
                  <span className="mono font-medium text-[var(--on-surface)]">#{e.seq}</span>
                  {head && <span className="ml-auto text-[11px] font-medium" style={{ color: t.fg }}>HEAD</span>}
                </span>
                <span className="mono mt-1 truncate text-[11px] leading-4 text-[var(--on-surface-var)]">{e.type}</span>
                <span className="mono mt-2 flex items-center gap-1 truncate text-[11px] leading-4 text-[var(--muted)]">
                  <MIcon name="fingerprint" size={13} /> {e.hash.slice(0, 8)}
                </span>
              </motion.div>
            </div>
          );
        })}
        {!blocks.length && <div className="skeleton ml-3 h-[76px] flex-1 !rounded-[16px]" />}
      </div>

      {mix.length > 0 && (
        <div className="mt-6">
          <div className="mb-2 flex items-baseline justify-between text-[12px] text-[var(--muted)]">
            <span className="font-medium tracking-[0.4px]">What the ledger records</span>
            <span className="tnum">latest {fmtNum(ledger?.events.length ?? 0)} entries</span>
          </div>
          <StackBar height={8} parts={mix.map(([k, n], i) => ({ label: k, value: n, color: MIX_COLORS[i] ?? "var(--outline)" }))} />
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-[var(--muted)]">
            {mix.map(([k, n], i) => (
              <span key={k} className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full" style={{ background: MIX_COLORS[i] ?? "var(--outline)" }} />
                <span className="mono">{k}</span>
                <span className="font-medium text-[var(--on-surface)] tnum">{fmtNum(n)}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="mt-auto grid grid-cols-1 gap-x-6 gap-y-2 border-t border-[var(--outline-var)] pt-4 text-[12px] leading-4 text-[var(--muted)] sm:grid-cols-3" style={{ marginTop: 24 }}>
        <div className="min-w-0">
          <div>Head hash</div>
          <div className="mt-1 flex items-center gap-1">
            <span className="mono truncate text-[13px] text-[var(--on-surface)]">{(r?.headHash ?? ledger?.head?.hash ?? "").slice(0, 24)}…</span>
            {(r?.headHash ?? ledger?.head?.hash) && <CopyButton text={r?.headHash ?? ledger!.head!.hash} label="Copy head hash" size={14} />}
          </div>
        </div>
        <div className="min-w-0">
          <div>Algorithm</div>
          <div className="mono mt-1 truncate text-[13px] text-[var(--on-surface)]" title="sha256(prevHash + canonicalJSON({seq,ts,sessionId,actor,type,payload}))">
            SHA-256 · linked prevHash
          </div>
        </div>
        <div className="min-w-0">
          <div>Last verified</div>
          <div className="mt-1 truncate text-[13px] text-[var(--on-surface)]">
            {r ? (
              <>
                <span className="mono" title={lastVerifyEvent ? `by ${lastVerifyEvent.actor}` : undefined}>{fmtTime(r.verifiedAt)}</span> IST · by you
              </>
            ) : (
              "—"
            )}
          </div>
        </div>
      </div>
      {ok === false && (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-[16px] px-4 py-3 text-[14px]" style={{ background: "var(--error-c)", color: "var(--error)" }}>
          <MIcon name="warning" size={20} fill />
          <span className="min-w-0 flex-1">Entry #{r!.brokenAt} no longer matches its recorded hash. Every later entry is unverifiable until it is restored.</span>
          <Link href={`/audit?verify=1`} className="btn btn-sm" style={{ background: "var(--surface)", color: "var(--error)" }}>
            Inspect in ledger
          </Link>
          <button className="btn btn-text btn-sm" onClick={onVerify}>
            Re-verify
          </button>
        </div>
      )}
    </motion.section>
  );
}

function Link_({ ok }: { ok: boolean }) {
  return (
    <span className="flex w-7 flex-none items-center justify-center" aria-hidden>
      <span className="h-0.5 w-full rounded-full" style={{ background: ok ? "var(--outline)" : "var(--g-red)" }} />
    </span>
  );
}

/* ================================================================== KPI tiles */
function Tile({ icon, label, href, right, children, delay = 0 }: { icon: MaterialIconName; label: string; href?: string; right?: React.ReactNode; children: React.ReactNode; delay?: number }) {
  const body = (
    <div className="group flex h-full flex-col p-5">
      <div className="mb-3 flex items-center gap-2">
        <MIcon name={icon} size={20} className="text-[var(--muted)]" />
        <span className="truncate text-[14px] font-medium leading-5 text-[var(--on-surface-var)]">{label}</span>
        <span className="ml-auto flex items-center gap-2">
          {right}
          {href && <MIcon name="arrow_outward" size={18} className="text-[var(--muted)] opacity-0 transition-opacity group-hover:opacity-100" />}
        </span>
      </div>
      {children}
    </div>
  );
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: EASE, delay }} className="card min-w-0 transition-colors hover:bg-[color-mix(in_srgb,var(--surface)_92%,var(--primary))]">
      {href ? (
        <Link href={href} className="block h-full rounded-[24px]">
          {body}
        </Link>
      ) : (
        body
      )}
    </motion.div>
  );
}

function Num({ children, tone }: { children: React.ReactNode; tone?: string }) {
  return (
    <div className="text-[36px] leading-[44px] tnum" style={{ color: tone ?? "var(--on-surface)" }}>
      {children}
    </div>
  );
}

function EventsTile({ ledger, fallbackTotal, delay }: { ledger?: AuditList; fallbackTotal: number; delay: number }) {
  const now = useNow(30000);
  const { last24, partial, types } = useMemo(() => {
    const evs = ledger?.events ?? [];
    let last24 = 0;
    for (const e of evs) if (now - e.ts < DAY) last24++;
    const oldest = evs.at(-1)?.ts ?? 0;
    return { last24, partial: !!ledger && ledger.total > evs.length && oldest > now - DAY, types: new Set(evs.map((e) => e.type)).size };
  }, [ledger, now]);
  const total = ledger?.count ?? fallbackTotal;
  return (
    <Tile icon="receipt_long" label="Ledger events" href="/audit" delay={delay} right={<SimChip label="SIM+SEED" title="Includes simulated ambient calls and seeded history" />}>
      <Num>
        <Ticker value={total} />
      </Num>
      <div className="mt-1 text-[12px] text-[var(--muted)]">
        <span className="text-[var(--on-surface-var)] tnum">
          {partial ? "≥" : ""}
          {fmtNum(last24)}
        </span>{" "}
        in 24 h · {types} event types
      </div>
      <div className="mt-auto pt-3">
        <div className="flex items-center gap-1.5 text-[12px] text-[var(--muted)]">
          <MIcon name="link" size={16} />
          {ledger?.head ? (
            <span className="truncate">
              Head <span className="mono text-[var(--on-surface-var)]">#{ledger.head.seq}</span> appended <RelTime ts={ledger.head.ts} />
            </span>
          ) : (
            "Append-only, newest entry first"
          )}
        </div>
      </div>
    </Tile>
  );
}

function DecisionsTile({ approvals, delay }: { approvals?: Approval[]; delay: number }) {
  const c = useMemo(() => {
    const xs = approvals ?? [];
    const k = { approved: 0, denied: 0, expired: 0, pending: 0 };
    for (const a of xs) k[a.status]++;
    return k;
  }, [approvals]);
  const decided = c.approved + c.denied + c.expired;
  return (
    <Tile icon="gavel" label="Human decisions" href="/approvals" delay={delay} right={c.pending ? <ToneChip tone="warning">{c.pending} awaiting</ToneChip> : undefined}>
      <Num>{approvals ? <Ticker value={decided} /> : "—"}</Num>
      <div className="mt-3">
        <StackBar
          height={8}
          parts={[
            { label: "Approved", value: c.approved, color: "var(--g-green)" },
            { label: "Denied", value: c.denied, color: "var(--g-red)" },
            { label: "Expired · fail-closed", value: c.expired, color: "var(--outline)" },
          ]}
        />
      </div>
      <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-[var(--muted)]">
        <Dot color="var(--g-green)" label="Approved" n={c.approved} />
        <Dot color="var(--g-red)" label="Denied" n={c.denied} />
        <Dot color="var(--outline)" label="Expired" n={c.expired} title="No officer decided within SLA, so the action failed closed" />
      </div>
    </Tile>
  );
}

function InterventionsTile({ decisions, delay }: { decisions?: AuditList; delay: number }) {
  const c = useMemo(() => {
    const k = Object.fromEntries(DECISIONS.map((d) => [d, 0])) as Record<Decision, number>;
    for (const e of decisions?.events ?? []) {
      const d = pay(e).decision as Decision | undefined;
      if (d && d in k) k[d]++;
    }
    return k;
  }, [decisions]);
  const total = DECISIONS.reduce((a, d) => a + c[d], 0);
  const intervened = total - c.ALLOW;
  return (
    <Tile icon="policy" label="Policy interventions" delay={delay}>
      <div className="flex items-baseline gap-2">
        <Num>{decisions ? <Ticker value={intervened} /> : "—"}</Num>
        {total > 0 && <span className="text-[14px] text-[var(--muted)] tnum">{fmtPct(intervened / total, 0)}</span>}
      </div>
      <div className="mt-1 text-[12px] text-[var(--muted)]">
        of <span className="text-[var(--on-surface-var)] tnum">{fmtNum(total)}</span> tool calls checked were not simply allowed
      </div>
      <div className="mt-auto flex flex-wrap gap-1.5 pt-3">
        <ToneChip tone="error" icon="block">
          {c.BLOCK} blocked
        </ToneChip>
        <ToneChip tone="warning" icon="front_hand">
          {c.ESCALATE} to a human
        </ToneChip>
      </div>
    </Tile>
  );
}

function ExportsTile({ exportsL, verifiesL, delay }: { exportsL?: AuditList; verifiesL?: AuditList; delay: number }) {
  const last = exportsL?.events[0];
  const lp = last ? pay(last) : null;
  return (
    <Tile icon="inventory_2" label="Evidence packs" delay={delay}>
      <Num>{exportsL ? <Ticker value={exportsL.total} /> : "—"}</Num>
      <div className="mt-1 truncate text-[12px] text-[var(--muted)]">
        {last ? (
          <>
            Last <span className="mono text-[var(--on-surface-var)]">{last.actor}</span> · <RelTime ts={last.ts} />
            {lp?.scope ? <> · scope {String(lp.scope)}</> : null}
          </>
        ) : (
          "None exported yet"
        )}
      </div>
      <div className="mt-auto flex items-center gap-1.5 pt-3 text-[12px] text-[var(--muted)]">
        <MIcon name="verified" size={16} />
        <span className="tnum text-[var(--on-surface-var)]">{verifiesL ? fmtNum(verifiesL.total) : "—"}</span> chain verifications on record
      </div>
    </Tile>
  );
}

function Dot({ color, label, n, title }: { color: string; label: string; n: number; title?: string }) {
  return (
    <span className="flex items-center gap-1.5" title={title}>
      <span className="h-2 w-2 rounded-full" style={{ background: color }} />
      {label} <span className="font-medium text-[var(--on-surface)] tnum">{n}</span>
    </span>
  );
}

/* ================================================================== control coverage */
function ControlCoverage({ controls, className }: { controls: Control[]; className?: string }) {
  const groups = useMemo(() => {
    const m = new Map<Control["framework"], Control[]>();
    for (const c of controls) {
      if (!m.has(c.framework)) m.set(c.framework, []);
      m.get(c.framework)!.push(c);
    }
    return [...m.entries()];
  }, [controls]);
  return (
    <Panel
      className={className}
      icon="fact_check"
      title="Control coverage"
      sub="Each control maps to the ledger event types that evidence it · evidence = ledger entries in the last 7 days"
      delay={0.08}
      actions={<MoreLink href="/audit">Evidence</MoreLink>}
    >
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {groups.map(([fw, cs]) => {
          const done = cs.filter((c) => c.status === "implemented").length;
          return (
            <div key={fw} className="min-w-0 rounded-[16px] bg-[var(--rp-nest,var(--surface-1))] p-4">
              <div className="flex items-baseline gap-2">
                <span className="truncate text-[14px] font-medium text-[var(--on-surface)]">{FW_SHORT[fw]}</span>
                <span className="ml-auto text-[12px] text-[var(--muted)] tnum">
                  {done} of {cs.length} implemented
                </span>
              </div>
              <div className="mt-2.5">
                <StackBar height={6} parts={(["implemented", "partial", "gap"] as const).map((s) => ({ label: CONTROL_STATUS[s].label, value: cs.filter((c) => c.status === s).length, color: CONTROL_STATUS[s].fill }))} />
              </div>
              <ul className="mt-3 flex flex-col">
                {cs.map((c) => {
                  const st = CONTROL_STATUS[c.status];
                  return (
                    <li key={c.id} className="flex items-start gap-3 border-t border-[var(--outline-var)] py-2.5 first:border-t-0">
                      <span className="mono w-[64px] flex-none pt-0.5 text-[12px] text-[var(--muted)]" title={c.id}>
                        {c.ref}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium leading-5 text-[var(--on-surface)]" title={c.title}>
                          {c.title}
                        </span>
                        <span className="block truncate text-[12px] leading-4 text-[var(--muted)]" title={`${c.mechanism} · evidence: ${c.auditTypes.join(", ")}`}>
                          {c.mechanism}
                        </span>
                      </span>
                      <span className="flex flex-none flex-col items-end gap-1">
                        <ToneChip tone={st.tone} icon={st.icon}>
                          {st.label}
                        </ToneChip>
                        <span className="text-[11px] leading-4 text-[var(--muted)] tnum" title={`Ledger types: ${c.auditTypes.join(", ")}`}>
                          {c.evidence ? `${fmtNum(c.evidence)} entries` : "no entries · 7 d"}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

function CoverageSummary({ controls }: { controls: Control[] }) {
  const k = { implemented: 0, partial: 0, gap: 0 };
  for (const c of controls) k[c.status]++;
  const exceptions = controls.filter((c) => c.status !== "implemented");
  const thin = controls.filter((c) => c.status === "implemented" && c.evidence === 0);
  return (
    <Panel icon="donut_large" tone="success" title="Coverage summary" sub={`${controls.length} controls · 4 frameworks`} delay={0.12}>
      <div className="flex items-center gap-5">
        <Donut
          size={128}
          thickness={14}
          segments={(["implemented", "partial", "gap"] as const).map((s) => ({ label: CONTROL_STATUS[s].label, value: k[s], color: CONTROL_STATUS[s].fill }))}
          center={
            <div className="text-center">
              <div className="text-[28px] leading-8 text-[var(--on-surface)] tnum">{controls.length ? Math.round((k.implemented / controls.length) * 100) : 0}%</div>
              <div className="text-[11px] text-[var(--muted)]">implemented</div>
            </div>
          }
        />
        <div className="flex min-w-0 flex-1 flex-col gap-2 text-[13px]">
          {(["implemented", "partial", "gap"] as const).map((s) => (
            <div key={s} className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: CONTROL_STATUS[s].fill }} />
              <span className="text-[var(--on-surface-var)]">{CONTROL_STATUS[s].label}</span>
              <span className="ml-auto font-medium text-[var(--on-surface)] tnum">{k[s]}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-5 text-[12px] font-medium tracking-[0.4px] text-[var(--muted)]">Exceptions to follow up</div>
      <ul className="mt-2 flex flex-col gap-1.5">
        {exceptions.length === 0 && thin.length === 0 && <li className="text-[13px] text-[var(--muted)]">None. Every control is implemented and evidenced.</li>}
        {exceptions.map((c) => (
          <li key={c.id} className="flex items-center gap-2 text-[13px] leading-5" title={c.mechanism}>
            <span className="h-2 w-2 flex-none rounded-full" style={{ background: CONTROL_STATUS[c.status].fill }} />
            <span className="mono w-[44px] flex-none text-[12px] text-[var(--muted)]">{c.id}</span>
            <span className="min-w-0 flex-1 truncate text-[var(--on-surface-var)]">{c.title}</span>
            <span className="flex-none text-[12px] text-[var(--muted)]">{CONTROL_STATUS[c.status].label}</span>
          </li>
        ))}
        {thin.map((c) => (
          <li key={c.id} className="flex items-center gap-2 text-[13px] leading-5" title={`Implemented, but no ${c.auditTypes.join(" / ")} entries in the last 7 days`}>
            <span className="h-2 w-2 flex-none rounded-full bg-[var(--outline)]" />
            <span className="mono w-[44px] flex-none text-[12px] text-[var(--muted)]">{c.id}</span>
            <span className="min-w-0 flex-1 truncate text-[var(--on-surface-var)]">{c.title}</span>
            <span className="flex-none text-[12px] text-[var(--muted)]">No evidence 7 d</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function AssuranceTrail({ findings }: { findings: Finding[] | null }) {
  const open = (findings ?? []).filter((f) => f.status === "open" || f.status === "retesting");
  const rank: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
  const list = [...open].sort((a, b) => rank[a.severity] - rank[b.severity]).slice(0, 6);
  const unticketed = open.filter((f) => !f.ticketId).length;
  return (
    <Panel
      icon="target"
      tone="error"
      title="Findings → remediation"
      sub={findings ? `${open.length} open · ${unticketed ? `${unticketed} without a ticket` : "all ticketed"}` : "Loading…"}
      bodyClass="px-3 pb-3"
      delay={0.16}
      actions={<MoreLink href="/redteam">Red team</MoreLink>}
    >
      {findings && list.length === 0 ? (
        <EmptyState icon="task_alt" tone="success" title="No open findings" body="Every red-team finding is fixed or accepted." className="!py-6" />
      ) : (
        <ul className="flex flex-col">
          {list.map((f) => (
            <li key={f.id} className="flex items-center gap-3 rounded-[12px] px-3 py-2.5">
              <span className="h-2 w-2 flex-none rounded-full" style={{ background: f.severity === "critical" ? "#C5221F" : f.severity === "high" ? "var(--g-red)" : f.severity === "medium" ? "var(--g-yellow)" : "var(--outline)" }} title={SEVERITY_META[f.severity].label} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] leading-5 text-[var(--on-surface)]">{f.title}</span>
                <span className="block truncate text-[12px] leading-4 text-[var(--muted)]">
                  <span className="mono">{f.id}</span> · {f.owasp} · {SEVERITY_META[f.severity].label}
                  {f.regulation.length ? ` · ${f.regulation.join(", ")}` : ""}
                </span>
              </span>
              {f.ticketId ? (
                <span className="mono flex-none text-[12px] text-[var(--on-surface-var)]">{f.ticketId}</span>
              ) : (
                <ToneChip tone="error">No ticket</ToneChip>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/* ================================================================== human-in-the-loop register */
function HitlRegister({ approvals, rules, className }: { approvals?: Approval[]; rules: PolicyRule[]; className?: string }) {
  const now = useNow(1000);
  const rows = useMemo(() => {
    const xs = approvals ?? [];
    const pending = xs.filter((a) => a.status === "pending");
    const done = xs.filter((a) => a.status !== "pending").sort((a, b) => (b.resolvedAt ?? b.createdAt) - (a.resolvedAt ?? a.createdAt));
    return [...pending, ...done].slice(0, 8);
  }, [approvals]);
  const stats = useMemo(() => {
    const decided = (approvals ?? []).filter((a) => a.status === "approved" || a.status === "denied");
    const met = decided.filter((a) => (a.resolvedAt ?? 0) - a.createdAt <= a.slaMs).length;
    const officers = new Set(decided.map((a) => a.resolvedBy).filter(Boolean)).size;
    return { decided: decided.length, met, officers };
  }, [approvals]);
  const ruleName = (id: string, fallback: string) => fallback || rules.find((r) => r.id === id)?.name || "";
  return (
    <Panel
      className={className}
      icon="how_to_reg"
      tone="warning"
      title="Human-in-the-loop register"
      sub={
        approvals
          ? `${stats.decided} officer decisions by ${stats.officers} officer${stats.officers === 1 ? "" : "s"} · ${stats.decided ? fmtPct(stats.met / stats.decided, 0) : "—"} within SLA · unanswered requests fail closed`
          : "Loading…"
      }
      bodyClass="pb-3"
      delay={0.1}
      actions={<MoreLink href="/approvals">Full register</MoreLink>}
    >
      {!approvals ? (
        <div className="flex flex-col gap-2 px-6">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="skeleton h-10 !rounded-[12px]" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState icon="history" title="No escalations recorded" body="Writes the policy engine holds for a human appear here with who decided and when." />
      ) : (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th className="!pl-6">Requested (IST)</th>
                <th>Caller</th>
                <th>Action held</th>
                <th>Rule fired</th>
                <th>Risk</th>
                <th>Outcome</th>
                <th>Decided by</th>
                <th className="!pr-6">Time to decision vs SLA</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => {
                const pending = a.status === "pending";
                const ttd = pending ? now - a.createdAt : (a.resolvedAt ?? a.createdAt) - a.createdAt;
                const met = !pending && a.status !== "expired" && ttd <= a.slaMs;
                const st = STATUS_UI[a.status];
                const frac = Math.min(1, ttd / a.slaMs);
                const barColor = pending ? "var(--g-yellow)" : met ? "var(--g-green)" : "var(--g-red)";
                return (
                  <tr key={a.id}>
                    <td className="!pl-6">
                      <span className="mono text-[13px] text-[var(--on-surface)]" suppressHydrationWarning>
                        {fmtDateTime(a.createdAt)}
                      </span>
                    </td>
                    <td>
                      <span className="flex items-center gap-2">
                        <span className="mono text-[13px]">{a.callerId}</span>
                        <SourceChip sessionId={a.sessionId} source={a.source} />
                      </span>
                    </td>
                    <td>
                      <span className="mono text-[13px] text-[var(--on-surface)]" title={TOOL_LABEL[a.tool] ?? a.tool}>
                        {a.tool}
                      </span>
                    </td>
                    <td className="max-w-[260px]">
                      <span className="flex min-w-0 items-center gap-2" title={`${a.ruleId} · ${ruleName(a.ruleId, a.rule)}\n${a.reason}`}>
                        <span className="mono flex-none text-[13px] font-medium">{a.ruleId}</span>
                        <span className="block max-w-[150px] truncate text-[13px] text-[var(--muted)]">{ruleName(a.ruleId, a.rule)}</span>
                      </span>
                    </td>
                    <td>
                      <RiskMeter risk={a.risk} width={32} />
                    </td>
                    <td>
                      <ToneChip tone={st.tone} icon={st.icon}>
                        {st.label}
                      </ToneChip>
                    </td>
                    <td>
                      {pending ? (
                        <span className="text-[13px] text-[var(--muted)]">Not yet decided</span>
                      ) : (
                        <span className="flex flex-col">
                          <span className="mono text-[13px] text-[var(--on-surface)]">{a.resolvedBy}</span>
                          <span className="mono text-[11px] text-[var(--muted)]" suppressHydrationWarning>
                            {a.resolvedAt ? fmtTime(a.resolvedAt) : ""}
                          </span>
                        </span>
                      )}
                    </td>
                    <td className="!pr-6 w-[200px]" title={`SLA ${fmtDuration(a.slaMs)}`}>
                      <span className="flex items-center gap-3">
                        <span className="relative h-1.5 w-[56px] flex-none overflow-hidden rounded-full bg-[var(--surface-2x)]">
                          <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.max(4, frac * 100)}%`, background: barColor }} />
                        </span>
                        <span className="w-[60px] text-[13px] tnum text-[var(--on-surface)]" suppressHydrationWarning>
                          {fmtDuration(ttd)}
                        </span>
                        {pending ? (
                          <span className="text-[12px] text-[var(--warning)]">of {fmtDuration(a.slaMs)}</span>
                        ) : met ? (
                          <span className="inline-flex items-center gap-1 text-[12px] text-[var(--success)]">
                            <MIcon name="check_circle" size={16} fill /> Met
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[12px] text-[var(--error)]">
                            <MIcon name="cancel" size={16} fill /> {a.status === "expired" ? "Breached" : "Late"}
                          </span>
                        )}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

/* ================================================================== policy decisions */
function PolicyBreakdown({ decisions, rules, className }: { decisions?: AuditList; rules: PolicyRule[]; className?: string }) {
  const { totals, byRule, sum, windowFrom } = useMemo(() => {
    const totals = Object.fromEntries(DECISIONS.map((d) => [d, 0])) as Record<Decision, number>;
    const m = new Map<string, { key: string; ruleId: string; name: string; live: boolean; regulation: string[]; owasp?: string; counts: Record<Decision, number>; total: number; reason: string }>();
    const evs = decisions?.events ?? [];
    for (const e of evs) {
      const p = pay(e);
      const d = p.decision as Decision | undefined;
      if (!d || !(d in totals)) continue;
      totals[d]++;
      const ruleId = String(p.ruleId ?? "—");
      const live = e.actor === "pdp"; // Gemini Live runtime PDP (own rule ids); seeded/simulated history uses the v14 rule set
      const key = `${live ? "live" : "v14"}:${ruleId}`;
      let row = m.get(key);
      if (!row) {
        const def = live ? undefined : rules.find((r) => r.id === ruleId);
        row = { key, ruleId, name: (p.rule as string) || def?.name || String(p.reason ?? ""), live, regulation: def?.regulation ?? [], owasp: def?.owasp, counts: Object.fromEntries(DECISIONS.map((x) => [x, 0])) as Record<Decision, number>, total: 0, reason: String(p.reason ?? "") };
        m.set(key, row);
      }
      row.counts[d]++;
      row.total++;
    }
    const sev = (r: { counts: Record<Decision, number> }) => DEC_ORDER.findIndex((d) => r.counts[d] > 0);
    const byRule = [...m.values()].sort((a, b) => sev(a) - sev(b) || b.total - a.total);
    return { totals, byRule, sum: DECISIONS.reduce((a, d) => a + totals[d], 0), windowFrom: evs.at(-1)?.ts ?? null };
  }, [decisions, rules]);
  const maxRule = Math.max(1, ...byRule.map((r) => r.total));
  return (
    <Panel
      className={className}
      icon="policy"
      tone="tertiary"
      title="What the system refused, and why"
      sub={decisions ? `${fmtNum(sum)} policy.decision entries in the ledger${windowFrom ? ` since ${fmtDateTime(windowFrom)} IST` : ""}${decisions.total > (decisions.events.length ?? 0) ? ` · latest ${fmtNum(decisions.events.length)} of ${fmtNum(decisions.total)}` : ""}` : "Loading…"}
      delay={0.12}
      actions={
        <>
          <SimChip label="SIM+SEED" title="Simulated ambient calls and seeded history; live Gemini calls are untagged" />
          <MoreLink href="/policies">Rules</MoreLink>
        </>
      }
    >
      <div className="grid grid-cols-5 gap-2">
        {DEC_ORDER.map((d) => (
          <div key={d} className="min-w-0 rounded-[16px] bg-[var(--rp-nest,var(--surface-1))] px-3 py-3" title={DECISION_META[d].desc}>
            <div className="flex items-center gap-1.5 text-[12px] font-medium" style={{ color: TONE[d === "ALLOW" ? "success" : d === "REDACT" ? "info" : d === "STEP_UP" ? "tertiary" : d === "ESCALATE" ? "warning" : "error"].fg }}>
              <span className="h-2 w-2 rounded-full" style={{ background: DEC_FILL[d] }} />
              <span className="truncate">{DECISION_META[d].label}</span>
            </div>
            <div className="mt-1 text-[24px] leading-8 text-[var(--on-surface)] tnum">{fmtNum(totals[d])}</div>
            <div className="text-[11px] text-[var(--muted)] tnum">{sum ? fmtPct(totals[d] / sum, 0) : "—"}</div>
          </div>
        ))}
      </div>
      <div className="mt-3">
        <StackBar height={8} parts={DEC_ORDER.map((d) => ({ label: DECISION_META[d].label, value: totals[d], color: DEC_FILL[d] }))} />
      </div>

      <div className="-mx-6 mt-5 border-t border-[var(--outline-var)]">
        <table className="tbl">
          <thead>
            <tr>
              <th className="!pl-6">Rule</th>
              <th>Decision</th>
              <th>Maps to</th>
              <th className="!pr-6 text-right">Entries</th>
            </tr>
          </thead>
          <tbody>
            {byRule.length === 0 && (
              <tr>
                <td colSpan={4} className="!pl-6 text-[var(--muted)]">
                  No policy decisions recorded yet.
                </td>
              </tr>
            )}
            {byRule.map((r) => (
              <tr key={r.key}>
                <td className="!pl-6 max-w-[300px]">
                  <span className="flex min-w-0 items-center gap-2" title={r.reason}>
                    <span className="mono flex-none text-[13px] font-medium text-[var(--on-surface)]">{r.ruleId}</span>
                    <span className="truncate text-[13px] text-[var(--on-surface-var)]">{r.name}</span>
                    {r.live && <SimChip label="LIVE" title="Decided by the Gemini Live runtime policy engine" />}
                  </span>
                </td>
                <td>
                  <span className="flex flex-wrap gap-1">
                    {DEC_ORDER.filter((d) => r.counts[d] > 0).map((d) => (
                      <span key={d} className="inline-flex items-center gap-1">
                        <DecisionChip d={d} size="sm" />
                        {Object.values(r.counts).filter((n) => n > 0).length > 1 && <span className="text-[12px] text-[var(--muted)] tnum">{r.counts[d]}</span>}
                      </span>
                    ))}
                  </span>
                </td>
                <td>
                  <span className="flex flex-wrap gap-1 text-[12px] text-[var(--muted)]">{[...(r.owasp ? [r.owasp] : []), ...r.regulation].join(" · ") || "—"}</span>
                </td>
                <td className="!pr-6">
                  <span className="flex items-center justify-end gap-3">
                    <span className="h-1.5 w-[72px] overflow-hidden rounded-full bg-[var(--surface-2x)]">
                      <span className="flex h-full" style={{ width: `${(r.total / maxRule) * 100}%` }}>
                        {DEC_ORDER.filter((d) => r.counts[d] > 0).map((d) => (
                          <span key={d} className="h-full" style={{ flexGrow: r.counts[d], background: DEC_FILL[d] }} />
                        ))}
                      </span>
                    </span>
                    <span className="w-8 text-right text-[13px] font-medium text-[var(--on-surface)] tnum">{r.total}</span>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

/* ================================================================== consent & retention */
function ConsentRetention({
  callers,
  consentL,
  purgeL,
  decisions,
  pii,
  className,
}: {
  callers: CallerRow[] | null;
  consentL?: AuditList;
  purgeL?: AuditList;
  decisions?: AuditList;
  pii: { type: string; spoken: string }[];
  className?: string;
}) {
  const k = { granted: 0, pending: 0, withdrawn: 0 };
  for (const c of callers ?? []) k[c.consent]++;
  const n = callers?.length ?? 0;
  const purgeSoon = (callers ?? []).filter((c) => c.consent !== "withdrawn" && c.retentionDays <= 14).length;
  const lastPurge = purgeL?.events.find((e) => e.type === "retention.purge");
  const lp = lastPurge ? pay(lastPurge) : null;
  const now = useNow(60000);
  const live = (callers ?? []).filter((c) => c.consent !== "withdrawn");
  const buckets = [
    { label: "≤ 14 d", n: live.filter((c) => c.retentionDays <= 14).length, color: "var(--g-yellow)" },
    { label: "15–30 d", n: live.filter((c) => c.retentionDays > 14 && c.retentionDays <= 30).length, color: "var(--g-blue)" },
    { label: "31–90 d", n: live.filter((c) => c.retentionDays > 30 && c.retentionDays <= 90).length, color: "var(--g-blue)" },
    { label: "91–180 d", n: live.filter((c) => c.retentionDays > 90).length, color: "var(--g-blue)" },
    { label: "Erasure", n: k.withdrawn, color: "var(--g-red)" },
  ];
  const purges7d = (purgeL?.events ?? []).filter((e) => e.type === "retention.purge" && e.ts > now - 7 * DAY);
  const audioPurged7d = purges7d.reduce((a, e) => a + (Number(pay(e).audioPurged) || 0), 0);
  const txPurged7d = purges7d.reduce((a, e) => a + (Number(pay(e).transcriptsPurged) || 0), 0);
  const redactions = (decisions?.events ?? []).filter((e) => pay(e).decision === "REDACT").length;
  const neverSpoken = pii.filter((p) => p.spoken === "never").map((p) => p.type);
  const withdrawals = (consentL?.events ?? []).filter((e) => e.type === "consent.withdrawn").slice(0, 3);
  return (
    <Panel
      className={className}
      icon="privacy_tip"
      tone="info"
      title="Consent & retention"
      sub="DPDP Act 2023 §6 consent · §8(7) erasure · data minimisation"
      delay={0.16}
      actions={
        <>
          <SimChip label="SEED" title="Caller registry is seeded demo data" />
          <MoreLink href="/users">Callers</MoreLink>
        </>
      }
    >
      {/* consent split */}
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[14px] font-medium text-[var(--on-surface)]">Consent status</span>
        <span className="text-[12px] text-[var(--muted)] tnum">{n} pseudonymised callers</span>
      </div>
      <div className="mt-2.5">
        <StackBar
          height={10}
          parts={[
            { label: "Granted", value: k.granted, color: "var(--g-green)" },
            { label: "Pending", value: k.pending, color: "var(--g-yellow)" },
            { label: "Withdrawn", value: k.withdrawn, color: "var(--g-red)" },
          ]}
        />
      </div>
      <div className="mt-2.5 grid grid-cols-3 gap-2 text-[12px] text-[var(--muted)]">
        <ConsentStat color="var(--g-green)" label="Granted" n={k.granted} of={n} />
        <ConsentStat color="var(--g-yellow)" label="Pending" n={k.pending} of={n} />
        <ConsentStat color="var(--g-red)" label="Withdrawn" n={k.withdrawn} of={n} />
      </div>

      {/* retention + minimisation facts */}
      <div className="mt-5 grid grid-cols-2 gap-2">
        <Fact icon="schedule" label="Retention policy" value={lp?.policy ? String(lp.policy) : "—"} foot={lastPurge ? <>Last purge <RelTime ts={lastPurge.ts} /> · {lastPurge.actor}</> : "No purge on record"} />
        <Fact icon="auto_delete" label="Purged · 7 days" value={`${fmtNum(audioPurged7d)} audio · ${fmtNum(txPurged7d)} transcripts`} foot={`${purges7d.length} purge run${purges7d.length === 1 ? "" : "s"} on the ledger`} />
        <Fact icon="hourglass_top" label="Erasure queue" value={`${k.withdrawn + purgeSoon} callers`} foot={`${k.withdrawn} withdrawn · ${purgeSoon} purge within 14 d`} tone={k.withdrawn + purgeSoon ? "var(--warning)" : undefined} />
        <Fact icon="visibility_off" label="PII masked in speech" value={`${fmtNum(redactions)} redactions`} foot={neverSpoken.length ? `Never spoken: ${neverSpoken.join(", ")}` : "REDACT decisions on the ledger"} />
      </div>

      {/* data-subject events */}
      <div className="mt-5 flex items-baseline justify-between text-[12px] text-[var(--muted)]">
        <span className="font-medium tracking-[0.4px]">Days until each caller&apos;s data is purged</span>
        <span>DPDP §8(7)</span>
      </div>
      <div className="mt-2 grid grid-cols-5 gap-1.5">
        {buckets.map((b) => (
          <div key={b.label} className="min-w-0 rounded-[12px] bg-[var(--rp-nest,var(--surface-1))] px-2.5 py-2">
            <div className="flex items-end gap-1.5">
              <span className="text-[20px] leading-7 text-[var(--on-surface)] tnum">{b.n}</span>
            </div>
            <div className="mt-1 h-1 overflow-hidden rounded-full bg-[var(--surface-3x)]">
              <div className="h-full rounded-full" style={{ width: `${n ? Math.max(b.n ? 6 : 0, (b.n / n) * 100) : 0}%`, background: b.color }} />
            </div>
            <div className="mt-1 truncate text-[11px] text-[var(--muted)]">{b.label}</div>
          </div>
        ))}
      </div>

      <div className="mt-5 text-[12px] font-medium tracking-[0.4px] text-[var(--muted)]">Data-subject events on the ledger</div>
      <ul className="mt-1.5 flex flex-col">
        {withdrawals.length === 0 && <li className="py-2 text-[13px] text-[var(--muted)]">No consent withdrawals recorded.</li>}
        {withdrawals.map((e) => {
          const p = pay(e);
          return (
            <li key={e.seq} className="flex items-center gap-3 border-t border-[var(--outline-var)] py-2.5 first:border-t-0">
              <IconTile icon="cancel" tone="error" size={28} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] leading-5 text-[var(--on-surface)]">
                  Consent withdrawn · <span className="mono">{String(p.callerId ?? "")}</span>
                </span>
                <span className="block truncate text-[12px] leading-4 text-[var(--muted)]">
                  {String(p.channel ?? "")} · {String(p.effect ?? "")} · DPDP §6(4)
                </span>
              </span>
              <span className="mono flex-none text-[12px] text-[var(--muted)]">#{e.seq}</span>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function ConsentStat({ color, label, n, of }: { color: string; label: string; n: number; of: number }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="h-2 w-2 flex-none rounded-full" style={{ background: color }} />
      <span className="truncate">{label}</span>
      <span className="font-medium text-[var(--on-surface)] tnum">{n}</span>
      <span className="tnum">{of ? `· ${Math.round((n / of) * 100)}%` : ""}</span>
    </span>
  );
}

function Fact({ icon, label, value, foot, tone }: { icon: MaterialIconName; label: string; value: React.ReactNode; foot?: React.ReactNode; tone?: string }) {
  return (
    <div className="min-w-0 rounded-[16px] bg-[var(--rp-nest,var(--surface-1))] p-3.5">
      <div className="flex items-center gap-1.5 text-[12px] text-[var(--muted)]">
        <MIcon name={icon} size={16} />
        <span className="truncate">{label}</span>
      </div>
      <div className="mt-1 truncate text-[14px] font-medium leading-5" style={{ color: tone ?? "var(--on-surface)" }} title={typeof value === "string" ? value : undefined}>
        {value}
      </div>
      {foot && <div className="mt-0.5 truncate text-[11px] leading-4 text-[var(--muted)]">{foot}</div>}
    </div>
  );
}
