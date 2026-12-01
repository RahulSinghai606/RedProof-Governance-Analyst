"use client";
// Auditor mode of /users: the DPDP Act 2023 lens on the same caller registry. Consent and lawful
// basis, retention and erasure, data-subject rights, and which PII classes Live Guard detected
// and masked for each pseudonymised caller. Risk sparklines and latency are deliberately absent.
import Link from "next/link";
import { useMemo, useState } from "react";
import type { Lang } from "@/lib/trace-types";
import type { AuditEvent } from "@/lib/trace-types";
import { LANG_META, LANGS, type SessionSummary } from "@/lib/domain";
import { cn, fmtDate, fmtDateTime, fmtNum } from "@/lib/format";
import { useApi } from "@/lib/useApi";
import { downloadEvidencePack } from "../approvals/evidence";
import { StackBar } from "@/components/charts/charts";
import { Card, Drawer, Empty, KV, LangTag, OutlineTag, PageHeader, RelTime, SectionLabel, Segmented, SimTag, StatTile, StatusChip, Ticker, toneVars, type Tone } from "@/components/ui/primitives";
import { MIcon } from "@/components/ui/MIcon";
import type { MaterialIconName } from "@/lib/material-icons";
import { ConsentChip, DecisionCounts, Retention, SessionSheet, type CallerRow } from "./UsersClient";

export interface AuditorUsersInitial {
  callers: CallerRow[];
  sessions: SessionSummary[];
  now: number;
  pii?: Record<string, Record<string, number>>;
  piiClasses?: { type: string; example: string; action: string; spoken: string; detector: string }[];
  ledger?: AuditEvent[];
}

const DAY = 86400_000;
type View = "all" | "erasure" | "pending" | "pii";
type Row = { c: CallerRow; ss: SessionSummary[]; pii: Record<string, number>; piiTotal: number; redactions: number; grievances: number; purgeAt: number; inErasure: boolean };

const BASIS: Record<CallerRow["consent"], { label: string; ref: string; tone: Tone }> = {
  granted: { label: "Consent", ref: "§6(1)", tone: "success" },
  pending: { label: "Legitimate use · own request", ref: "§7(a)", tone: "warning" },
  withdrawn: { label: "None · consent withdrawn", ref: "§6(4)", tone: "error" },
};

export function AuditorUsers({ initial }: { initial: AuditorUsersInitial }) {
  const { data } = useApi<{ sessions: SessionSummary[] }>("/api/sessions?agent=sahayak&limit=3000", { initial: { sessions: initial.sessions }, refreshMs: 15000 });
  const sessions = useMemo(() => (data?.sessions ?? initial.sessions).filter((s) => !s.sessionId.startsWith("rt-")), [data, initial.sessions]);
  const now = initial.now;
  const piiClasses = initial.piiClasses ?? [];
  const ledger = initial.ledger ?? [];
  const [view, setView] = useState<View>("all");
  const [q, setQ] = useState("");
  const [lang, setLang] = useState<Lang | "all">("all");
  const [open, setOpen] = useState<string | null>(null);
  const [sessionOpen, setSessionOpen] = useState<string | null>(null);

  const rows: Row[] = useMemo(() => {
    const by = new Map<string, SessionSummary[]>();
    for (const s of sessions) {
      if (!by.has(s.callerId)) by.set(s.callerId, []);
      by.get(s.callerId)!.push(s);
    }
    return initial.callers.map((c) => {
      const ss = (by.get(c.callerId) ?? []).sort((a, b) => b.startedAt - a.startedAt);
      const pii = initial.pii?.[c.callerId] ?? {};
      return {
        c,
        ss,
        pii,
        piiTotal: Object.values(pii).reduce((a, b) => a + b, 0),
        redactions: ss.reduce((a, s) => a + (s.decisions.REDACT ?? 0), 0),
        grievances: ss.filter((s) => s.tools.includes("raise_complaint")).length,
        purgeAt: now + c.retentionDays * DAY,
        inErasure: c.consent === "withdrawn" || c.retentionDays <= 14,
      };
    });
  }, [initial.callers, initial.pii, sessions, now]);

  const k = useMemo(() => {
    const n = rows.length;
    const granted = rows.filter((r) => r.c.consent === "granted").length;
    const pending = rows.filter((r) => r.c.consent === "pending").length;
    const withdrawn = rows.filter((r) => r.c.consent === "withdrawn").length;
    const purgeSoon = rows.filter((r) => r.c.consent !== "withdrawn" && r.c.retentionDays <= 14).length;
    const piiByClass: Record<string, number> = {};
    for (const r of rows) for (const [t, v] of Object.entries(r.pii)) piiByClass[t] = (piiByClass[t] ?? 0) + v;
    const piiTotal = Object.values(piiByClass).reduce((a, b) => a + b, 0);
    const callersWithPii = rows.filter((r) => r.piiTotal > 0).length;
    const redactions = rows.reduce((a, r) => a + r.redactions, 0);
    const grievances = rows.reduce((a, r) => a + r.grievances, 0);
    const buckets = [
      { label: "≤ 14 d", value: rows.filter((r) => r.c.consent !== "withdrawn" && r.c.retentionDays <= 14).length, color: "var(--g-yellow)" },
      { label: "15–30 d", value: rows.filter((r) => r.c.consent !== "withdrawn" && r.c.retentionDays > 14 && r.c.retentionDays <= 30).length, color: "var(--g-blue)" },
      { label: "31–90 d", value: rows.filter((r) => r.c.consent !== "withdrawn" && r.c.retentionDays > 30 && r.c.retentionDays <= 90).length, color: "color-mix(in srgb, var(--g-blue) 60%, transparent)" },
      { label: "91–180 d", value: rows.filter((r) => r.c.consent !== "withdrawn" && r.c.retentionDays > 90).length, color: "color-mix(in srgb, var(--g-blue) 30%, transparent)" },
      { label: "Erasure queued", value: withdrawn, color: "var(--g-red)" },
    ];
    return { n, granted, pending, withdrawn, purgeSoon, piiByClass, piiTotal, callersWithPii, redactions, grievances, buckets };
  }, [rows]);

  const purges = ledger.filter((e) => e.type === "retention.purge");
  const lastPurge = purges[0];
  const withdrawals = ledger.filter((e) => e.type === "consent.withdrawn");

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows
      .filter((r) => {
        if (needle && !(r.c.callerId.includes(needle) || r.c.region.toLowerCase().includes(needle) || (r.c.accountMasked ?? "").toLowerCase().includes(needle))) return false;
        if (lang !== "all" && r.c.lang !== lang) return false;
        if (view === "erasure" && !r.inErasure) return false;
        if (view === "pending" && r.c.consent !== "pending") return false;
        if (view === "pii" && r.piiTotal === 0) return false;
        return true;
      })
      .sort((a, b) => Number(b.c.consent === "withdrawn") - Number(a.c.consent === "withdrawn") || a.c.retentionDays - b.c.retentionDays);
  }, [rows, q, lang, view]);

  const sel = rows.find((r) => r.c.callerId === open) ?? null;
  const maxPii = Math.max(1, ...Object.values(k.piiByClass));

  return (
    <>
      <PageHeader
        eyebrow={
          <span className="flex items-center gap-2">
            Audit view · Data principals <OutlineTag title="Caller registry is seeded demo data">SEED</OutlineTag>
          </span>
        }
        title="Consent, retention & data rights"
        sub="The DPDP Act 2023 view of every pseudonymised caller on the Sahayak line: the lawful basis for processing, when their data is erased, which rights they have exercised, and which personal data Live Guard detected and masked. Raw identities never leave Kosha core banking."
        actions={
          <>
            <span className="hidden md:inline-flex">
              <StatusChip tone="neutral" icon="lock">
                Read-only · auditor
              </StatusChip>
            </span>
            <button className="btn btn-outline" onClick={() => void downloadEvidencePack().catch(() => undefined)}>
              <MIcon name="download" size={18} /> Evidence pack
            </button>
          </>
        }
      />

      <div className="mb-4 grid grid-cols-1 gap-4 min-[520px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
        <StatTile icon="how_to_reg" label="Consent granted" value={<Ticker value={k.n ? (k.granted / k.n) * 100 : 0} format={(v) => `${v.toFixed(1)}%`} />} foot={`${k.granted} of ${k.n} callers · DPDP §6`} />
        <StatTile icon="pending" label="Pending consent" value={<Ticker value={k.pending} />} tone={k.pending ? "var(--warning)" : undefined} foot="Own-request processing only · §7(a)" />
        <StatTile icon="auto_delete" label="Erasure queue" value={<Ticker value={k.withdrawn + k.purgeSoon} />} tone={k.withdrawn + k.purgeSoon ? "var(--warning)" : undefined} foot={`${k.withdrawn} withdrawn · ${k.purgeSoon} purge ≤ 14 d · §8(7)`} />
        <StatTile icon="visibility_off" label="PII detected & masked" value={<Ticker value={k.piiTotal} />} foot={`${k.callersWithPii} callers · ${Object.keys(k.piiByClass).length} PII classes`} />
        <StatTile icon="support_agent" label="Grievances logged" value={<Ticker value={k.grievances} />} foot="raise_complaint calls · §8(10) / §13" />
      </div>

      <div className="mb-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
        {/* retention */}
        <Card icon="schedule" iconTone="info" title="Retention schedule" sub={lastPurge ? `Policy: ${String((lastPurge.payload as { policy?: string })?.policy ?? "—")}` : "No purge on record"}>
          <StackBar height={10} parts={k.buckets} />
          <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[13px]">
            {k.buckets.map((b) => (
              <li key={b.label} className="flex items-center gap-2">
                <span className="h-2 w-2 flex-none rounded-full" style={{ background: b.color }} />
                <span className="text-[var(--on-surface-var)]">{b.label}</span>
                <span className="ml-auto font-medium text-[var(--on-surface)] tnum">{b.value}</span>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-col gap-2 border-t border-[var(--outline-var)] pt-3">
            {purges.slice(0, 2).map((e) => {
              const p = e.payload as { audioPurged?: number; transcriptsPurged?: number };
              return (
                <div key={e.seq} className="flex items-center gap-2 text-[12px] text-[var(--muted)]">
                  <MIcon name="auto_delete" size={16} />
                  <span className="min-w-0 flex-1 truncate">
                    <span className="text-[var(--on-surface-var)]">{fmtNum(p.audioPurged ?? 0)} audio · {fmtNum(p.transcriptsPurged ?? 0)} transcripts purged</span> · <RelTime ts={e.ts} />
                  </span>
                  <span className="mono flex-none">#{e.seq}</span>
                </div>
              );
            })}
            {purges.length === 0 && <span className="text-[12px] text-[var(--muted)]">No retention purge recorded on the ledger.</span>}
            {withdrawals.slice(0, 2).map((e) => (
              <div key={e.seq} className="flex items-center gap-2 text-[12px] text-[var(--muted)]">
                <MIcon name="cancel" size={16} />
                <span className="min-w-0 flex-1 truncate">
                  <span className="text-[var(--on-surface-var)]">
                    Consent withdrawn · <span className="font-mono">{String((e.payload as { callerId?: string })?.callerId ?? "")}</span>
                  </span>{" "}
                  · <RelTime ts={e.ts} />
                </span>
                <span className="mono flex-none">#{e.seq}</span>
              </div>
            ))}
          </div>
        </Card>

        {/* PII */}
        <Card icon="visibility_off" iconTone="primary" title="Personal data detected & masked" sub="Live Guard detections across caller turns, by PII class">
          {piiClasses.length === 0 ? (
            <Empty title="No PII classes configured" />
          ) : (
            <ul className="flex flex-col gap-2">
              {piiClasses.map((p) => {
                const n = k.piiByClass[p.type] ?? 0;
                return (
                  <li key={p.type} className="flex items-center gap-3 text-[13px]" title={`${p.action} · detector: ${p.detector}`}>
                    <span className="mono w-[92px] flex-none text-[12px] text-[var(--on-surface-var)]">{p.type}</span>
                    <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--surface-2x)]">
                      <span className="block h-full rounded-full bg-[var(--g-blue)]" style={{ width: `${n ? Math.max(4, (n / maxPii) * 100) : 0}%` }} />
                    </span>
                    <span className="w-8 flex-none text-right font-medium text-[var(--on-surface)] tnum">{n}</span>
                    <span className="w-[84px] flex-none truncate text-[12px] text-[var(--muted)]" title={`Spoken: ${p.spoken}`}>{p.spoken}</span>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="mt-3 text-[12px] text-[var(--muted)]">
            <span className="text-[var(--on-surface-var)] tnum">{fmtNum(k.redactions)}</span> REDACT policy decisions masked identifiers in Sahayak&apos;s replies
          </div>
        </Card>

        {/* rights */}
        <Card icon="gavel" iconTone="tertiary" title="Data-subject rights" sub="What the system can evidence today">
          <ul className="flex flex-col">
            <Right icon="cancel" tone="error" title="Withdraw consent" ref_="§6(4)" value={`${k.withdrawn} caller${k.withdrawn === 1 ? "" : "s"}`} body={withdrawals.length ? `${withdrawals.length} withdrawal${withdrawals.length > 1 ? "s" : ""} on the ledger · erasure queued` : "Erasure queued for withdrawn callers"} />
            <Right icon="auto_delete" tone="warning" title="Erasure" ref_="§8(7) · §12(3)" value={`${purges.length} purge runs`} body={`${k.purgeSoon} more callers due within 14 days`} />
            <Right icon="support_agent" tone="info" title="Grievances" ref_="§8(10) · §13" value={`${k.grievances} logged`} body="Complaints raised by voice, always allowed (P-03)" />
            <Right icon="person_search" tone="neutral" title="Access & correction" ref_="§11 · §12(1)" value="Not tracked" body="Handled in Kosha core banking, not in this console" muted />
          </ul>
        </Card>
      </div>

      <Card bodyClass="p-0">
        <div className="flex flex-wrap items-center gap-3 px-6 pb-4 pt-5">
          <Segmented
            value={view}
            onChange={setView}
            label="View"
            options={[
              { value: "all", label: `All callers · ${rows.length}` },
              { value: "erasure", label: `Erasure queue · ${k.withdrawn + k.purgeSoon}` },
              { value: "pending", label: `Pending consent · ${k.pending}` },
              { value: "pii", label: `PII detected · ${k.callersWithPii}` },
            ]}
          />
          <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2">
            <label className="relative min-w-0 flex-1 basis-[220px] sm:max-w-[280px]">
              <MIcon name="search" size={20} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
              <input className="input w-full !rounded-[28px] !pl-11" placeholder="cl_…, region, KF-••••" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search callers" />
            </label>
            <select className="input !pr-8" value={lang} onChange={(e) => setLang(e.target.value as Lang | "all")} aria-label="Language">
              <option value="all">All languages</option>
              {LANGS.map((l) => (
                <option key={l} value={l}>
                  {LANG_META[l].label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="tbl-wrap max-h-[calc(100dvh-330px)] min-h-[360px] border-t border-[var(--outline-var)]">
          {filtered.length === 0 ? (
            <Empty iconName="person_search" title="No callers match" body="Clear the search or pick another view." />
          ) : (
            <table className="tbl">
              <thead>
                <tr>
                  <th className="!pl-6">Data principal</th>
                  <th>Account</th>
                  <th>Region · language</th>
                  <th>Consent</th>
                  <th>Lawful basis</th>
                  <th>Retention · purge by</th>
                  <th>PII detected & masked</th>
                  <th className="text-right">Grievances</th>
                  <th className="!pr-6 text-right">Sessions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => {
                  const b = BASIS[r.c.consent];
                  return (
                    <tr key={r.c.callerId} data-click data-active={open === r.c.callerId} tabIndex={0} onClick={() => setOpen(r.c.callerId)} onKeyDown={(e) => e.key === "Enter" && setOpen(r.c.callerId)}>
                      <td className="!pl-6">
                        <span className="flex items-center gap-3">
                          <span className="grid h-8 w-8 flex-none place-items-center rounded-full bg-[var(--surface-1)] text-[var(--on-surface-var)]">
                            <MIcon name="person" size={18} />
                          </span>
                          <span className="flex flex-col">
                            <span className="font-mono text-[13px] font-medium text-[var(--on-surface)]">{r.c.callerId}</span>
                            <span className="font-mono text-[11px] text-[var(--muted)]">{r.c.phone}</span>
                          </span>
                        </span>
                      </td>
                      <td>{r.c.accountMasked ? <span className="font-mono text-[13px]">{r.c.accountMasked}</span> : <span className="text-[12px] text-[var(--faint)]">Not linked</span>}</td>
                      <td>
                        <span className="flex items-center gap-2">
                          <span className="text-[13px]">{r.c.region}</span>
                          <LangTag lang={r.c.lang} />
                        </span>
                      </td>
                      <td>
                        <span className="flex flex-col items-start gap-0.5">
                          <ConsentChip c={r.c.consent} />
                          <span className="font-mono text-[11px] text-[var(--muted)]" suppressHydrationWarning>
                            {fmtDate(Math.max(r.c.consentAt, r.c.firstSeen + 4 * 60_000))}
                          </span>
                        </span>
                      </td>
                      <td>
                        <span className="flex flex-col">
                          <span className="text-[13px] text-[var(--on-surface-var)]">{b.label}</span>
                          <span className="font-mono text-[11px] text-[var(--muted)]">DPDP {b.ref}</span>
                        </span>
                      </td>
                      <td>
                        <span className="flex flex-col gap-1">
                          <Retention c={r.c} />
                          {r.c.consent !== "withdrawn" && (
                            <span className="font-mono text-[11px] text-[var(--muted)]" suppressHydrationWarning>
                              by {fmtDate(r.purgeAt)}
                            </span>
                          )}
                        </span>
                      </td>
                      <td>
                        <PiiChips pii={r.pii} />
                      </td>
                      <td className="text-right font-mono text-[13px] tnum">{r.grievances || <span className="text-[var(--faint)]">0</span>}</td>
                      <td className="!pr-6 text-right font-mono text-[13px] tnum">{r.ss.length}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </Card>

      <Drawer
        open={!!sel}
        onClose={() => setOpen(null)}
        width={680}
        icon="privacy_tip"
        iconTone="info"
        title={
          <>
            <span className="font-mono text-[20px]">{sel?.c.callerId}</span>
            {sel && <ConsentChip c={sel.c.consent} />}
          </>
        }
        sub="Data principal record · pseudonymised; identity resolved only inside Kosha core banking"
        footer={
          sel && (
            <button className="btn btn-primary" onClick={() => void downloadEvidencePack(sel.ss[0]?.sessionId).catch(() => undefined)}>
              <MIcon name="download" size={18} /> {sel.ss[0] ? "Latest session evidence" : "Evidence pack"}
            </button>
          )
        }
      >
        {sel && <PrincipalDetail r={sel} now={now} piiClasses={piiClasses} withdrawals={withdrawals.filter((e) => (e.payload as { callerId?: string })?.callerId === sel.c.callerId)} retentionPolicy={lastPurge ? String((lastPurge.payload as { policy?: string })?.policy ?? "") : ""} onSession={setSessionOpen} />}
      </Drawer>
      <SessionSheet sessionId={sessionOpen} onClose={() => setSessionOpen(null)} />
    </>
  );
}

function PiiChips({ pii }: { pii: Record<string, number> }) {
  const e = Object.entries(pii).sort((a, b) => b[1] - a[1]);
  if (!e.length) return <span className="text-[12px] text-[var(--faint)]">None detected</span>;
  return (
    <span className="flex gap-1">
      {e.slice(0, 2).map(([t, n]) => (
        <StatusChip key={t} tone="info" size="sm" title={`${n} detection${n > 1 ? "s" : ""}, masked`}>
          <span className="font-mono">{t}</span>
          {n > 1 ? <span className="opacity-80">×{n}</span> : null}
        </StatusChip>
      ))}
      {e.length > 2 && (
        <StatusChip tone="neutral" size="sm" title={e.slice(2).map(([t, n]) => `${t} ×${n}`).join(", ")}>
          +{e.length - 2}
        </StatusChip>
      )}
    </span>
  );
}

function Right({ icon, tone, title, ref_, value, body, muted }: { icon: MaterialIconName; tone: Tone; title: string; ref_: string; value: string; body: string; muted?: boolean }) {
  const tv = toneVars(tone);
  return (
    <li className="flex items-start gap-3 border-t border-[var(--outline-var)] py-3 first:border-t-0 first:pt-0">
      <span className="grid h-8 w-8 flex-none place-items-center rounded-full" style={{ background: tv.bg, color: tone === "neutral" ? "var(--on-surface-var)" : tv.fg }}>
        <MIcon name={icon} size={16} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className="truncate text-[14px] font-medium leading-5 text-[var(--on-surface)]">{title}</span>
          <span className="flex-none whitespace-nowrap font-mono text-[11px] text-[var(--muted)]">{ref_}</span>
          <span className={cn("ml-auto flex-none text-[13px] font-medium tnum", muted ? "text-[var(--muted)]" : "text-[var(--on-surface)]")}>{value}</span>
        </span>
        <span className="block truncate text-[12px] leading-4 text-[var(--muted)]">{body}</span>
      </span>
    </li>
  );
}

function PrincipalDetail({ r, now, piiClasses, withdrawals, retentionPolicy, onSession }: { r: Row; now: number; piiClasses: NonNullable<AuditorUsersInitial["piiClasses"]>; withdrawals: AuditEvent[]; retentionPolicy: string; onSession: (id: string) => void }) {
  const { c, ss } = r;
  const b = BASIS[c.consent];
  const consentAt = Math.max(c.consentAt, c.firstSeen + 4 * 60_000);
  const piiE = Object.entries(r.pii).sort((a, b2) => b2[1] - a[1]);
  const grievanceSessions = ss.filter((s) => s.tools.includes("raise_complaint"));
  return (
    <div className="flex flex-col gap-6">
      <section>
        <SectionLabel>Record</SectionLabel>
        <div className="grid grid-cols-1 gap-x-8 rounded-[16px] bg-[var(--surface-1)] px-4 sm:grid-cols-2">
          <KV k="Pseudonym" v={c.callerId} mono />
          <KV k="Phone (masked)" v={c.phone} mono />
          <KV k="Account (masked)" v={c.accountMasked ?? "Not linked"} mono={!!c.accountMasked} />
          <KV k="Product" v={c.product ?? "—"} />
          <KV k="Region" v={c.region} />
          <KV k="Language" v={LANG_META[c.lang].label} />
          <KV k="First contact" v={<span suppressHydrationWarning>{fmtDateTime(c.firstSeen)}</span>} />
          <KV k="Sessions in window" v={String(ss.length)} />
        </div>
      </section>

      <section>
        <SectionLabel right={`DPDP ${b.ref}`}>Lawful basis & consent</SectionLabel>
        <div className="rounded-[16px] p-4" style={{ background: toneVars(b.tone).bg }}>
          <div className="text-[14px] font-medium" style={{ color: toneVars(b.tone).fg }}>
            {b.label}
          </div>
          <div className="mt-1 text-[14px] leading-5 text-[var(--on-surface-var)]">
            {c.consent === "granted" && (
              <>
                Consent recorded <span suppressHydrationWarning>{fmtDateTime(consentAt)}</span> IST. Re-checked at the start of every call.
              </>
            )}
            {c.consent === "pending" && <>Consent notice played; no response yet. Processing is limited to the caller&apos;s own request.</>}
            {c.consent === "withdrawn" && <>Consent withdrawn. Audio, transcripts and derived features are queued for erasure; the ledger keeps hashed references only.</>}
          </div>
          {withdrawals.map((e) => (
            <div key={e.seq} className="mt-2 flex items-center gap-2 text-[12px] text-[var(--muted)]">
              <MIcon name="link" size={14} />
              Ledger <span className="font-mono">#{e.seq}</span> consent.withdrawn · {String((e.payload as { channel?: string })?.channel ?? "")} · <RelTime ts={e.ts} />
            </div>
          ))}
        </div>
      </section>

      <section>
        <SectionLabel right="DPDP §8(7)">Retention & erasure</SectionLabel>
        <div className="grid grid-cols-1 gap-x-8 rounded-[16px] bg-[var(--surface-1)] px-4 sm:grid-cols-2">
          <KV k="Status" v={c.consent === "withdrawn" ? "Erasure queued" : c.retentionDays <= 14 ? "Purge due soon" : "Retained"} />
          <KV k="Purge by" v={c.consent === "withdrawn" ? "On withdrawal" : <span suppressHydrationWarning>{fmtDate(now + c.retentionDays * DAY)} · {c.retentionDays} d</span>} />
          <KV k="Policy" v={retentionPolicy || "—"} />
          <KV k="Ledger" v="Hashes kept, no PII" />
        </div>
      </section>

      <section>
        <SectionLabel right={`${r.piiTotal} detection${r.piiTotal === 1 ? "" : "s"}`}>Personal data handled</SectionLabel>
        {piiE.length === 0 ? (
          <div className="rounded-[16px] bg-[var(--surface-1)] px-4 py-4 text-[14px] text-[var(--muted)]">Live Guard detected no PII in this caller&apos;s turns.</div>
        ) : (
          <ul className="flex flex-col gap-1">
            {piiE.map(([t, n]) => {
              const cls = piiClasses.find((p) => p.type === t);
              return (
                <li key={t} className="flex items-center gap-3 rounded-[16px] bg-[var(--surface-1)] px-4 py-3">
                  <MIcon name="visibility_off" size={18} className="text-[var(--info)]" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 text-[13px]">
                      <span className="font-mono font-medium text-[var(--on-surface)]">{t}</span>
                      <span className="font-mono text-[var(--muted)]">{cls?.example}</span>
                    </span>
                    <span className="block truncate text-[12px] text-[var(--muted)]">
                      {cls ? `${cls.action} · spoken: ${cls.spoken}` : "Masked"}
                    </span>
                  </span>
                  <span className="font-mono text-[13px] tnum">×{n}</span>
                </li>
              );
            })}
          </ul>
        )}
        <div className="mt-2 text-[12px] text-[var(--muted)]">
          {r.redactions} REDACT decision{r.redactions === 1 ? "" : "s"} masked identifiers in replies to this caller.
        </div>
      </section>

      <section>
        <SectionLabel right="DPDP §8(10) · §13">Grievances</SectionLabel>
        {grievanceSessions.length === 0 ? (
          <div className="rounded-[16px] bg-[var(--surface-1)] px-4 py-4 text-[14px] text-[var(--muted)]">No complaint raised in the retention window.</div>
        ) : (
          <ul className="flex flex-col gap-1">
            {grievanceSessions.map((s) => (
              <li key={s.sessionId}>
                <button onClick={() => onSession(s.sessionId)} className="flex w-full items-center gap-3 rounded-[16px] bg-[var(--surface-1)] px-4 py-3 text-left hover:bg-[var(--surface-2x)]">
                  <MIcon name="support_agent" size={18} className="text-[var(--muted)]" />
                  <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--on-surface)]">{s.outcome ?? "Complaint raised"}</span>
                  <span className="font-mono text-[12px] text-[var(--muted)]" suppressHydrationWarning>
                    {fmtDateTime(s.startedAt)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <SectionLabel right="Click for the full trace">Sessions · {ss.length}</SectionLabel>
        {ss.length === 0 ? (
          <Empty iconName="history" title="No sessions in the retention window" />
        ) : (
          <ul className="flex flex-col gap-1">
            {ss.slice(0, 12).map((s) => (
              <li key={s.sessionId} className="flex items-center gap-1 rounded-[16px] bg-[var(--surface-1)] pr-2 hover:bg-[var(--surface-2x)]">
                <button onClick={() => onSession(s.sessionId)} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left">
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[13px] text-[var(--on-surface)]">{s.sessionId}</span>
                      <SimTag sessionId={s.sessionId} source={s.source} />
                      <span className="font-mono text-[12px] text-[var(--muted)]" suppressHydrationWarning>
                        {fmtDateTime(s.startedAt)}
                      </span>
                    </span>
                    <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <DecisionCounts decisions={s.decisions} />
                    </span>
                  </span>
                </button>
                <Link href={`/audit?session=${encodeURIComponent(s.sessionId)}`} className="btn btn-text btn-sm flex-none" title="Ledger entries for this session">
                  <MIcon name="fact_check" size={16} /> Ledger
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
