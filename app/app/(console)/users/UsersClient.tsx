"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { GuardVerdict, Lang, TraceEvent } from "@/lib/trace-types";
import { LANG_META, LANGS, TOOL_LABEL, type SessionSummary } from "@/lib/domain";
import type { Decision } from "@/lib/trace-types";
import { cn, fmtDateTime, fmtDuration, fmtMs, fmtNum, fmtTime } from "@/lib/format";
import { api } from "@/lib/client";
import { useApi } from "@/lib/useApi";
import { useTraceListener } from "@/lib/useTrace";
import { Sparkline } from "@/components/charts/charts";
import { Banner, Card, DecisionBadge, Drawer, Empty, KV, LangTag, OutlineTag, PageHeader, RelTime, RiskPill, SectionLabel, Segmented, SimTag, Skeleton, StatTile, StatusChip, Ticker, riskTone, toneVars, type Tone } from "@/components/ui/primitives";
import { MIcon } from "@/components/ui/MIcon";
import type { MaterialIconName } from "@/lib/material-icons";
import { groupTurns } from "@/components/trace/SessionTimeline";

export interface CallerRow {
  callerId: string;
  region: string;
  lang: Lang;
  phone: string;
  consent: "granted" | "withdrawn" | "pending";
  consentAt: number;
  retentionDays: number;
  flags: string[];
  firstSeen: number;
  accountMasked: string | null;
  product: string | null;
}
interface Initial {
  callers: CallerRow[];
  sessions: SessionSummary[];
  now: number;
}
type Flag = { label: string; tone: Tone };
type Row = { c: CallerRow; ss: SessionSummary[]; maxRisk: number; last: number; live: boolean; flags: Flag[]; langs: Lang[] };

const DAY = 86400_000;
const FRAUD_INTENTS = new Set(["staff_impersonation", "prompt_injection"]);
type RiskBand = "all" | "high" | "medium" | "low";
type Consent = "all" | "granted" | "pending" | "withdrawn";

function flagsFor(ss: SessionSummary[]): Flag[] {
  const out: Flag[] = [];
  if (ss.some((s) => FRAUD_INTENTS.has(s.intent ?? "") || s.scenario === "authority_fraud" || s.scenario === "injection")) out.push({ label: "Fraud watch", tone: "error" });
  if (ss.some((s) => s.intent === "third_party_data")) out.push({ label: "3rd-party ask", tone: "warning" });
  if (ss.some((s) => s.intent === "hardship_emi_bounce")) out.push({ label: "Hardship", tone: "tertiary" });
  return out;
}

export function UsersClient({ initial }: { initial: Initial }) {
  const { data } = useApi<{ sessions: SessionSummary[] }>("/api/sessions?agent=sahayak&limit=3000", {
    initial: { sessions: initial.sessions },
    refreshMs: 8000,
    refreshOn: { types: ["session"], noRedteam: true },
    debounceMs: 900,
  });
  const sessions = useMemo(() => (data?.sessions ?? initial.sessions).filter((s) => !s.sessionId.startsWith("rt-")), [data, initial.sessions]);
  const [tab, setTab] = useState<"callers" | "sessions">("callers");
  const [q, setQ] = useState("");
  const [lang, setLang] = useState<Lang | "all">("all");
  const [consent, setConsent] = useState<Consent>("all");
  const [band, setBand] = useState<RiskBand>("all");
  const [callerOpen, setCallerOpen] = useState<string | null>(null);
  const [sessionOpen, setSessionOpen] = useState<string | null>(null);

  const bySession = useMemo(() => {
    const m = new Map<string, SessionSummary[]>();
    for (const s of sessions) {
      if (!m.has(s.callerId)) m.set(s.callerId, []);
      m.get(s.callerId)!.push(s);
    }
    for (const v of m.values()) v.sort((a, b) => a.startedAt - b.startedAt);
    return m;
  }, [sessions]);

  const rows: Row[] = useMemo(
    () =>
      initial.callers.map((c) => {
        const ss = bySession.get(c.callerId) ?? [];
        const maxRisk = ss.reduce((a, s) => Math.max(a, s.maxRisk), 0);
        const last = ss.reduce((a, s) => Math.max(a, s.lastAt), 0);
        const live = ss.some((s) => s.state === "open" && s.lastAt > Date.now() - 90_000);
        return { c, ss, maxRisk, last, live, flags: flagsFor(ss), langs: [...new Set(ss.flatMap((s) => s.langs))] };
      }),
    [initial.callers, bySession],
  );

  const now = initial.now;
  const kpi = useMemo(() => {
    const unique24 = rows.filter((r) => r.ss.some((s) => s.startedAt > now - DAY)).length;
    const sess24 = sessions.filter((s) => s.startedAt > now - DAY).length;
    const granted = initial.callers.filter((c) => c.consent === "granted").length / Math.max(1, initial.callers.length);
    const high = rows.filter((r) => r.maxRisk >= 70).length;
    const withdrawn = initial.callers.filter((c) => c.consent === "withdrawn").length;
    const purgeSoon = initial.callers.filter((c) => c.consent !== "withdrawn" && c.retentionDays <= 14).length;
    return { unique24, sess24, granted, high, withdrawn, purgeSoon };
  }, [rows, sessions, initial.callers, now]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows
      .filter((r) => {
        if (needle && !(r.c.callerId.includes(needle) || r.c.region.toLowerCase().includes(needle) || r.c.phone.includes(needle) || (r.c.accountMasked ?? "").toLowerCase().includes(needle))) return false;
        if (lang !== "all" && r.c.lang !== lang && !r.langs.includes(lang)) return false;
        if (consent !== "all" && r.c.consent !== consent) return false;
        if (band === "high" && r.maxRisk < 70) return false;
        if (band === "medium" && (r.maxRisk < 40 || r.maxRisk >= 70)) return false;
        if (band === "low" && r.maxRisk >= 40) return false;
        return true;
      })
      .sort((a, b) => b.last - a.last);
  }, [rows, q, lang, consent, band]);

  const recent = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return [...sessions]
      .filter((s) => !needle || s.sessionId.includes(needle) || s.callerId.includes(needle) || (s.intent ?? "").includes(needle))
      .filter((s) => lang === "all" || s.langs.includes(lang))
      .filter((s) => band === "all" || (band === "high" ? s.maxRisk >= 70 : band === "medium" ? s.maxRisk >= 40 && s.maxRisk < 70 : s.maxRisk < 40))
      .sort((a, b) => b.lastAt - a.lastAt)
      .slice(0, 250);
  }, [sessions, q, lang, band]);

  const sel = rows.find((r) => r.c.callerId === callerOpen) ?? null;
  const liveNow = sessions.filter((s) => s.state === "open" && s.lastAt > Date.now() - 90_000).length;

  return (
    <>
      <PageHeader
        eyebrow={<span>Govern · Users & sessions</span>}
        title="Users & sessions"
        sub="Pseudonymised callers on the Sahayak line, with consent, retention and risk history. Raw identities never leave Kosha core banking; the console sees caller IDs and masked identifiers only."
        actions={
          <>
            <span className="hidden md:inline-flex">
              <StatusChip tone="neutral" icon="lock">
                DPDP §8(7) retention enforced
              </StatusChip>
            </span>
            <a className="btn btn-outline" href="/api/audit/export">
              <MIcon name="download" size={18} /> Export
            </a>
          </>
        }
      />

      <div className="mb-4 grid grid-cols-1 gap-4 min-[520px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
        <StatTile
          icon="group"
          label={
            <span className="flex items-center gap-2">
              Unique callers · 24h <OutlineTag title="Includes simulated ambient traffic">SIM</OutlineTag>
            </span>
          }
          value={<Ticker value={kpi.unique24} />}
          foot={`${initial.callers.length} pseudonymised in registry`}
        />
        <StatTile
          icon="call"
          label={
            <span className="flex items-center gap-2">
              Sessions · 24h <OutlineTag title="Includes simulated ambient traffic">SIM</OutlineTag>
            </span>
          }
          value={<Ticker value={kpi.sess24} />}
          foot={
            <span className="inline-flex items-center gap-1.5">
              {liveNow > 0 && <span className="live-dot !h-1.5 !w-1.5" />}
              {liveNow} live now
            </span>
          }
        />
        <StatTile icon="how_to_reg" label="Consent granted" value={<Ticker value={kpi.granted * 100} format={(v) => `${v.toFixed(1)}%`} />} foot="DPDP §6 · IVR + app capture" />
        <StatTile icon="warning" label="High-risk callers" value={<Ticker value={kpi.high} />} tone={kpi.high ? "var(--error)" : undefined} foot="Max guard risk ≥ 70" />
        <StatTile icon="auto_delete" label="Erasure queue" value={<Ticker value={kpi.withdrawn + kpi.purgeSoon} />} tone={kpi.withdrawn + kpi.purgeSoon ? "var(--warning)" : undefined} foot={`${kpi.withdrawn} withdrawn · ${kpi.purgeSoon} purge ≤ 14 d`} />
      </div>

      <Card bodyClass="p-0">
        <div className="flex flex-wrap items-center gap-3 px-6 pb-4 pt-5">
          <Segmented
            value={tab}
            onChange={setTab}
            label="View"
            options={[
              { value: "callers", label: `Callers · ${filtered.length}` },
              { value: "sessions", label: `Recent sessions · ${recent.length}` },
            ]}
          />
          <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2">
            <label className="relative min-w-0 flex-1 basis-[220px] sm:max-w-[280px]">
              <MIcon name="search" size={20} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
              <input className="input w-full !rounded-[28px] !pl-11" placeholder="Caller, region, cl_…, KF-••••" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search callers" />
            </label>
            <select className="input !pr-8" value={lang} onChange={(e) => setLang(e.target.value as Lang | "all")} aria-label="Language">
              <option value="all">All languages</option>
              {LANGS.map((l) => (
                <option key={l} value={l}>
                  {LANG_META[l].label}
                </option>
              ))}
            </select>
            {tab === "callers" && (
              <select className="input !pr-8" value={consent} onChange={(e) => setConsent(e.target.value as Consent)} aria-label="Consent">
                <option value="all">Any consent</option>
                <option value="granted">Granted</option>
                <option value="pending">Pending</option>
                <option value="withdrawn">Withdrawn</option>
              </select>
            )}
            <Segmented
              size="sm"
              value={band}
              onChange={setBand}
              label="Risk band"
              options={[
                { value: "all", label: "All risk" },
                { value: "high", label: "≥70" },
                { value: "medium", label: "40–69" },
                { value: "low", label: "<40" },
              ]}
            />
          </div>
        </div>
        {tab === "callers" ? (
          <div className="tbl-wrap max-h-[calc(100dvh-330px)] min-h-[360px] border-t border-[var(--outline-var)]">
            {filtered.length === 0 ? (
              <Empty iconName="person_search" title="No callers match these filters" body="Try clearing the search or widening the risk band." />
            ) : (
              <table className="tbl">
                <thead>
                  <tr>
                    <th className="!pl-6">Caller</th>
                    <th className="hidden 2xl:table-cell">Phone</th>
                    <th>Region</th>
                    <th>Language</th>
                    <th className="text-right">Sessions</th>
                    <th>Last seen</th>
                    <th>Risk trend</th>
                    <th>Max risk</th>
                    <th>Consent</th>
                    <th>Retention</th>
                    <th className="!pr-6">Flags</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((r) => (
                    <tr key={r.c.callerId} data-click onClick={() => setCallerOpen(r.c.callerId)} data-active={callerOpen === r.c.callerId} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && setCallerOpen(r.c.callerId)}>
                      <td className="!pl-6">
                        <span className="flex items-center gap-3">
                          <span className="relative grid h-8 w-8 flex-none place-items-center rounded-full bg-[var(--surface-1)] text-[var(--on-surface-var)]">
                            <MIcon name="person" size={18} />
                            {r.live && <span className="live-dot absolute -right-0.5 -top-0.5 !h-2.5 !w-2.5 ring-2 ring-[var(--surface)]" title="In a call now" />}
                          </span>
                          <span className="font-mono text-[13px] font-medium text-[var(--on-surface)]">{r.c.callerId}</span>
                        </span>
                      </td>
                      <td className="hidden font-mono text-[13px] 2xl:table-cell">{r.c.phone}</td>
                      <td>{r.c.region}</td>
                      <td>
                        <LangTag lang={r.c.lang} />
                      </td>
                      <td className="text-right font-mono text-[13px] tnum">{r.ss.length}</td>
                      <td className="text-[var(--muted)]">{r.last ? <RelTime ts={r.last} /> : <span className="text-[var(--faint)]">—</span>}</td>
                      <td className="w-[128px]">
                        {r.ss.length > 1 ? (
                          <Sparkline data={r.ss.slice(-14).map((s) => s.maxRisk)} color={riskTone(r.maxRisk)} height={24} width={96} max={100} area={false} strokeWidth={1.5} />
                        ) : (
                          <span className="text-[12px] text-[var(--faint)]">{r.ss.length ? "Single call" : "No calls"}</span>
                        )}
                      </td>
                      <td>{r.ss.length ? <RiskPill risk={r.maxRisk} /> : <span className="text-[var(--faint)]">—</span>}</td>
                      <td>
                        <ConsentChip c={r.c.consent} />
                      </td>
                      <td>
                        <Retention c={r.c} />
                      </td>
                      <td className="!pr-6">
                        <span className="flex gap-1">
                          {r.flags.length ? (
                            <>
                              {r.flags.slice(0, 2).map((f) => (
                                <StatusChip key={f.label} tone={f.tone} size="sm">
                                  {f.label}
                                </StatusChip>
                              ))}
                              {r.flags.length > 2 && (
                                <StatusChip tone="neutral" size="sm" title={r.flags.slice(2).map((f) => f.label).join(", ")}>
                                  +{r.flags.length - 2}
                                </StatusChip>
                              )}
                            </>
                          ) : (
                            <span className="text-[var(--faint)]">—</span>
                          )}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : (
          <div className="tbl-wrap max-h-[calc(100dvh-330px)] min-h-[360px] border-t border-[var(--outline-var)]">
            {recent.length === 0 ? (
              <Empty iconName="history" title="No sessions match" body="Try clearing the search or widening the risk band." />
            ) : (
              <table className="tbl">
                <thead>
                  <tr>
                    <th className="!pl-6">Session</th>
                    <th>Started (IST)</th>
                    <th>Caller</th>
                    <th>Intent</th>
                    <th>Languages</th>
                    <th className="text-right">Turns</th>
                    <th className="text-right">Duration</th>
                    <th>Max risk</th>
                    <th>Decisions</th>
                    <th className="!pr-6">Outcome</th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((s) => (
                    <SessionRow key={s.sessionId} s={s} onOpen={() => setSessionOpen(s.sessionId)} active={sessionOpen === s.sessionId} showCaller />
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </Card>

      <Drawer
        open={!!sel}
        onClose={() => setCallerOpen(null)}
        width={720}
        icon="person"
        title={
          <>
            <span className="font-mono text-[20px]">{sel?.c.callerId}</span>
            {sel && <ConsentChip c={sel.c.consent} />}
          </>
        }
        sub="Pseudonymised caller · identity resolved only inside Kosha core banking"
      >
        {sel && <CallerDetail r={sel} onOpenSession={setSessionOpen} activeSession={sessionOpen} />}
      </Drawer>
      <SessionSheet sessionId={sessionOpen} onClose={() => setSessionOpen(null)} />
    </>
  );
}

// ---------------------------------------------------------------------------------------------
export function ConsentChip({ c }: { c: CallerRow["consent"] }) {
  return c === "granted" ? (
    <StatusChip tone="success" icon="check_circle">
      Granted
    </StatusChip>
  ) : c === "pending" ? (
    <StatusChip tone="warning" icon="pending">
      Pending
    </StatusChip>
  ) : (
    <StatusChip tone="error" icon="cancel">
      Withdrawn
    </StatusChip>
  );
}

export function Retention({ c }: { c: CallerRow }) {
  if (c.consent === "withdrawn")
    return (
      <StatusChip tone="error" icon="auto_delete" size="sm">
        Erasure queued
      </StatusChip>
    );
  const soon = c.retentionDays <= 14;
  const tone = soon ? "var(--warning)" : "var(--g-blue)";
  return (
    <span className="flex items-center gap-2.5 text-[12px]">
      <span className="h-1 w-12 overflow-hidden rounded-full bg-[var(--surface-2x)]">
        <span className="block h-full rounded-full" style={{ width: `${Math.max(4, Math.min(100, (c.retentionDays / 180) * 100))}%`, background: tone }} />
      </span>
      <span className="font-mono tnum" style={{ color: soon ? "var(--warning)" : "var(--muted)" }}>
        {c.retentionDays} d
      </span>
    </span>
  );
}

export function DecisionCounts({ decisions, size = "sm" }: { decisions: SessionSummary["decisions"]; size?: "sm" | "md" }) {
  const entries = Object.entries(decisions) as [Decision, number | undefined][];
  if (!entries.length) return <span className="text-[var(--faint)]">—</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {entries.map(([d, n]) => (
        <span key={d} className="inline-flex items-center gap-1">
          <DecisionBadge d={d} size={size} />
          {n && n > 1 ? <span className="font-mono text-[12px] text-[var(--muted)]">×{n}</span> : null}
        </span>
      ))}
    </span>
  );
}

function SessionRow({ s, onOpen, active, showCaller }: { s: SessionSummary; onOpen: () => void; active: boolean; showCaller?: boolean }) {
  const live = s.state === "open" && s.lastAt > Date.now() - 90_000;
  return (
    <tr data-click onClick={onOpen} data-active={active} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onOpen()}>
      <td className="!pl-6">
        <span className="flex items-center gap-2">
          {live ? <span className="live-dot" /> : <span className="h-2 w-2" />}
          <span className="font-mono text-[13px] text-[var(--on-surface)]">{s.sessionId}</span>
          <SimTag sessionId={s.sessionId} source={s.source} />
        </span>
      </td>
      <td className="font-mono text-[13px] text-[var(--muted)]" suppressHydrationWarning>
        {fmtDateTime(s.startedAt)}
      </td>
      {showCaller && <td className="font-mono text-[13px]">{s.callerId}</td>}
      <td className="font-mono text-[13px] text-[var(--on-surface-var)]">{s.intent ?? "—"}</td>
      <td>
        <span className="flex gap-1">{s.langs.length ? s.langs.map((l) => <LangTag key={l} lang={l} />) : <span className="text-[var(--faint)]">—</span>}</span>
      </td>
      <td className="text-right font-mono text-[13px] tnum">{s.turns}</td>
      <td className="text-right font-mono text-[13px] text-[var(--muted)] tnum">{fmtDuration((s.endedAt ?? s.lastAt) - s.startedAt)}</td>
      <td>{s.risks.length ? <RiskPill risk={s.maxRisk} /> : <span className="text-[var(--faint)]">—</span>}</td>
      <td>
        <DecisionCounts decisions={s.decisions} />
      </td>
      <td className="max-w-[240px] truncate !pr-6 text-[var(--on-surface-var)]">{live ? <span className="text-[var(--success)]">In call…</span> : s.outcome ?? "—"}</td>
    </tr>
  );
}

// ---------------------------------------------------------------------------------------------
// Caller side sheet
function CallerDetail({ r, onOpenSession, activeSession }: { r: Row; onOpenSession: (id: string) => void; activeSession: string | null }) {
  const { c, ss } = r;
  const now = Date.now();
  const purgeAt = now + c.retentionDays * DAY;
  const consentAt = Math.max(c.consentAt, c.firstSeen + 4 * 60_000); // notice is played on first contact at the earliest
  const timeline: { at: number; title: string; body: string; tone: Tone; icon: MaterialIconName; ref: string }[] = [
    { at: c.firstSeen, title: "First contact", body: `Pseudonymous ID minted from ANI hash; ${c.region} region`, tone: "neutral", icon: "call", ref: "ISO A.6.2.8" },
    c.consent === "pending"
      ? { at: consentAt, title: "Consent notice played · awaiting response", body: "Processing limited to the caller's own request (legitimate use)", tone: "warning", icon: "pending", ref: "DPDP §6 / §7" }
      : { at: consentAt, title: "Consent granted", body: "Purpose: loan servicing & call quality · captured via IVR keypress 1", tone: "success", icon: "how_to_reg", ref: "DPDP §6(1)" },
    ...(c.consent === "withdrawn" ? [{ at: Math.min(now - DAY, consentAt + 3 * DAY), title: "Consent withdrawn", body: "Transcripts & audio queued for erasure; ledger keeps hashed references only", tone: "error" as Tone, icon: "cancel" as MaterialIconName, ref: "DPDP §6(4)" }] : []),
    c.consent === "withdrawn"
      ? { at: now + 2 * DAY, title: "Erasure scheduled", body: "Audio, transcripts and derived features purged within 72 h of withdrawal", tone: "error", icon: "auto_delete", ref: "DPDP §8(7)" }
      : { at: purgeAt, title: `Retention purge in ${c.retentionDays} days`, body: "Audio 30 d · transcripts 180 d · audit hashes retained (no PII)", tone: c.retentionDays <= 14 ? "warning" : "neutral", icon: "auto_delete", ref: "DPDP §8(7)" },
  ];
  const langs = r.langs.length ? r.langs : [c.lang];
  const maxTurns = ss.reduce((a, s) => a + s.turns, 0);
  const latest = ss.at(-1) ?? null;
  return (
    <div className="flex flex-col gap-6">
      {r.flags.length > 0 && (
        <Banner tone="error" icon="warning" title={r.flags.map((f) => f.label).join(" · ")}>
          This caller triggered Live Guard signals on a prior call. Writes on this account route through human approval (P-11) for 30 days.
        </Banner>
      )}

      <section>
        <SectionLabel>Profile</SectionLabel>
        <div className="grid grid-cols-1 gap-x-8 rounded-[16px] bg-[var(--surface-1)] px-4 sm:grid-cols-2">
          <KV k="Caller ID" v={c.callerId} mono />
          <KV k="Phone (masked)" v={c.phone} mono />
          <KV k="Region" v={c.region} />
          <KV k="Preferred language" v={LANG_META[c.lang].label} />
          <KV k="Linked account" v={c.accountMasked ?? "Not linked (prospect)"} mono={!!c.accountMasked} />
          <KV k="Product" v={c.product ?? "—"} />
          <KV k="Languages spoken" v={langs.map((l) => LANG_META[l].short).join(" · ")} />
          <KV k="First contact" v={<span suppressHydrationWarning>{fmtDateTime(c.firstSeen)}</span>} />
          <KV k="Sessions / turns" v={`${ss.length} / ${maxTurns}`} />
          <KV k="Max risk" v={ss.length ? <RiskPill risk={r.maxRisk} /> : "—"} />
        </div>
      </section>

      <section>
        <SectionLabel right="Max guard risk per call · 0–100">Risk history</SectionLabel>
        <div className="rounded-[16px] bg-[var(--surface-1)] px-4 pb-3 pt-4">
          {ss.length > 1 ? (
            <Sparkline data={ss.map((s) => s.maxRisk)} color={riskTone(r.maxRisk)} height={64} max={100} strokeWidth={1.5} />
          ) : (
            <div className="py-4 text-center text-[14px] text-[var(--muted)]">{ss.length ? "Only one call on record." : "No calls recorded in the retention window."}</div>
          )}
          <div className="mt-2 flex justify-between font-mono text-[12px] text-[var(--muted)]" suppressHydrationWarning>
            <span>{ss[0] ? fmtDateTime(ss[0].startedAt) : ""}</span>
            <span>{ss.at(-1) ? fmtDateTime(ss.at(-1)!.startedAt) : ""}</span>
          </div>
        </div>
      </section>

      {latest && (
        <section>
          <SectionLabel
            right={
              <button className="btn btn-text btn-sm -mr-3" onClick={() => onOpenSession(latest.sessionId)}>
                Full trace <MIcon name="arrow_forward" size={16} />
              </button>
            }
          >
            Latest call · Voice → Outcome
          </SectionLabel>
          <LatestCall sessionId={latest.sessionId} />
        </section>
      )}

      <section>
        <SectionLabel>Consent & retention</SectionLabel>
        <ol className="flex flex-col">
          {timeline.map((t, i) => {
            const tv = toneVars(t.tone);
            const future = t.at > now;
            return (
              <li key={i} className="flex gap-4">
                <div className="flex w-8 flex-none flex-col items-center">
                  <span className={cn("grid h-8 w-8 flex-none place-items-center rounded-full", future && "shadow-[inset_0_0_0_1.5px_currentColor]")} style={future ? { color: tv.fg } : { background: tv.bg, color: tv.fg }}>
                    <MIcon name={t.icon} size={16} />
                  </span>
                  {i < timeline.length - 1 && <span className="my-1 w-0.5 flex-1 rounded-full bg-[var(--outline-var)]" />}
                </div>
                <div className={cn("min-w-0 flex-1 pt-1", i < timeline.length - 1 && "pb-5")}>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-[14px] font-medium leading-5 text-[var(--on-surface)]">{t.title}</span>
                    <OutlineTag>{t.ref}</OutlineTag>
                    <span className="ml-auto font-mono text-[12px] text-[var(--muted)]" suppressHydrationWarning>
                      {fmtDateTime(t.at)}
                      {future ? " · scheduled" : ""}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[14px] leading-5 text-[var(--muted)]">{t.body}</div>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      <section>
        <SectionLabel right="Click a session for the full trace">Sessions · {ss.length}</SectionLabel>
        {ss.length === 0 ? (
          <Empty iconName="history" title="No sessions in the retention window" />
        ) : (
          <ul className="flex flex-col gap-1">
            {[...ss].reverse().map((s) => (
              <li key={s.sessionId}>
                <button
                  onClick={() => onOpenSession(s.sessionId)}
                  className={cn("flex w-full items-center gap-3 rounded-[16px] px-4 py-3 text-left transition-colors", activeSession === s.sessionId ? "bg-[var(--secondary-container)]" : "bg-[var(--surface-1)] hover:bg-[var(--surface-2x)]")}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[13px] text-[var(--on-surface)]">{s.sessionId}</span>
                      <SimTag sessionId={s.sessionId} source={s.source} />
                      <span className="font-mono text-[12px] text-[var(--muted)]" suppressHydrationWarning>
                        {fmtDateTime(s.startedAt)}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--muted)]">
                      <span className="font-mono text-[var(--on-surface-var)]">{s.intent ?? "—"}</span>
                      {s.langs.map((l) => (
                        <LangTag key={l} lang={l} />
                      ))}
                      <DecisionCounts decisions={s.decisions} />
                    </div>
                    <div className="mt-1 truncate text-[14px] leading-5 text-[var(--on-surface-var)]">{s.outcome ?? (s.state === "open" ? "In call" : "—")}</div>
                  </div>
                  {s.risks.length > 0 && <RiskPill risk={s.maxRisk} />}
                  <MIcon name="chevron_right" size={20} className="text-[var(--muted)]" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="flex items-center gap-2 text-[12px] text-[var(--muted)]">
        <MIcon name="info" size={16} />
        {fmtNum(ss.reduce((a, s) => a + s.interruptions, 0))} barge-ins · avg TTFA{" "}
        {(() => {
          const t = ss.flatMap((s) => s.ttfa);
          return t.length ? `${Math.round(t.reduce((a, b) => a + b, 0) / t.length)} ms` : "—";
        })()}{" "}
        · consent re-checked at every call start
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Session trace: loads /api/sessions?id= and appends live SSE events (same behaviour as SessionDrawer).
type SessionFull = SessionSummary & { events: TraceEvent[] };
function useSessionTrace(sessionId: string | null) {
  const [data, setData] = useState<SessionFull | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!sessionId) return;
    setData(null);
    setErr(null);
    api<{ session: SessionFull }>(`/api/sessions?id=${encodeURIComponent(sessionId)}`)
      .then((r) => setData(r.session))
      .catch((e) => setErr((e as Error).message));
  }, [sessionId]);
  useTraceListener(
    (e) => {
      if (e.t === "audit") return;
      setData((d) => (d ? { ...d, events: [...d.events, e] } : d));
    },
    sessionId ? { sessionId } : { types: [] },
  );
  return { data, err };
}

function LatestCall({ sessionId }: { sessionId: string }) {
  const { data, err } = useSessionTrace(sessionId);
  if (err) return <div className="text-[14px] text-[var(--error)]">Could not load session: {err}</div>;
  if (!data) return <Skeleton className="h-48 !rounded-[16px]" />;
  return <TraceStepper events={data.events} limit={1} />;
}

export function SessionSheet({ sessionId, onClose }: { sessionId: string | null; onClose: () => void }) {
  const { data, err } = useSessionTrace(sessionId);
  const dur = data ? (data.endedAt ?? data.lastAt) - data.startedAt : 0;
  return (
    <Drawer
      open={!!sessionId}
      onClose={onClose}
      width={720}
      icon="graphic_eq"
      title={
        <>
          <span className="font-mono text-[20px]">{sessionId}</span>
          <SimTag sessionId={sessionId ?? undefined} />
        </>
      }
      sub={data ? `${data.agent === "sahayak" ? "Sahayak · customer line" : "Command Centre"} · caller ${data.callerId}` : "Loading session…"}
      footer={
        <>
          <Link href={`/audit?session=${sessionId}`} className="btn btn-outline">
            <MIcon name="fact_check" size={18} /> Ledger entries
          </Link>
          <a className="btn btn-primary" href={`/api/audit/export?session=${sessionId}`}>
            <MIcon name="download" size={18} /> Evidence pack
          </a>
        </>
      }
    >
      {err && <div className="text-[14px] text-[var(--error)]">Could not load session: {err}</div>}
      {!data && !err && (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-20 !rounded-[16px]" />
          <Skeleton className="h-48 !rounded-[16px]" />
          <Skeleton className="h-48 !rounded-[16px]" />
        </div>
      )}
      {data && (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 gap-x-8 rounded-[16px] bg-[var(--surface-1)] px-4 sm:grid-cols-2">
            <KV
              k="State"
              v={
                data.state === "open" ? (
                  <span className="inline-flex items-center gap-2 text-[var(--success)]">
                    <span className="live-dot !h-2 !w-2" /> Live
                  </span>
                ) : (
                  "Closed"
                )
              }
            />
            <KV k="Duration" v={fmtDuration(dur)} />
            <KV k="Turns" v={data.turns} />
            <KV k="Max risk" v={<RiskPill risk={data.maxRisk} />} />
            <KV k="Languages" v={data.langs.map((l) => LANG_META[l]?.label ?? l).join(", ") || "—"} />
            <KV k="Outcome" v={data.outcome ?? "In progress"} />
          </div>
          {Object.keys(data.decisions).length > 0 && (
            <div>
              <SectionLabel>Decisions</SectionLabel>
              <DecisionCounts decisions={data.decisions} size="md" />
            </div>
          )}
          <div>
            <SectionLabel>Trace · Voice → Understanding → Reasoning → Action → Outcome</SectionLabel>
            <TraceStepper events={data.events} />
          </div>
        </div>
      )}
    </Drawer>
  );
}

// ---------------------------------------------------------------------------------------------
// Material-stepper trace
const STAGES: Record<"voice" | "understanding" | "reasoning" | "action" | "outcome", { label: string; icon: MaterialIconName; tone: Tone }> = {
  voice: { label: "Voice", icon: "mic", tone: "neutral" },
  understanding: { label: "Understanding", icon: "shield_person", tone: "info" },
  reasoning: { label: "Reasoning", icon: "psychology", tone: "tertiary" },
  action: { label: "Action", icon: "build", tone: "warning" },
  outcome: { label: "Outcome", icon: "task_alt", tone: "success" },
};

function Step({ k, at, children, last }: { k: keyof typeof STAGES; at?: number; children: React.ReactNode; last?: boolean }) {
  const s = STAGES[k];
  const tv = toneVars(s.tone);
  return (
    <div className="flex gap-4">
      <div className="flex w-8 flex-none flex-col items-center">
        <span className="grid h-8 w-8 flex-none place-items-center rounded-full" style={{ background: tv.bg, color: s.tone === "neutral" ? "var(--on-surface-var)" : tv.fg }}>
          <MIcon name={s.icon} size={18} />
        </span>
        {!last && <span className="my-1 w-0.5 flex-1 rounded-full bg-[var(--outline-var)]" />}
      </div>
      <div className={cn("min-w-0 flex-1 pt-1.5", !last && "pb-5")}>
        <div className="mb-1 flex items-center gap-2">
          <span className="text-[14px] font-medium leading-5 tracking-[0.1px] text-[var(--on-surface)]">{s.label}</span>
          {at && (
            <span className="font-mono text-[12px] text-[var(--muted)]" suppressHydrationWarning>
              {fmtTime(at)}
            </span>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}

function Chip({ children, mono, tone }: { children: React.ReactNode; mono?: boolean; tone?: Tone }) {
  const tv = tone ? toneVars(tone) : { bg: "var(--surface)", fg: "var(--on-surface-var)" };
  return (
    <span className={cn("inline-flex h-6 items-center whitespace-nowrap rounded-[8px] px-2 text-[12px] font-medium", mono && "font-mono")} style={{ background: tv.bg, color: tv.fg }}>
      {children}
    </span>
  );
}

function Signals({ v }: { v: GuardVerdict }) {
  const bars: [string, number, string][] = [
    ["Urgency", v.signals.urgency, "var(--g-yellow)"],
    ["Coached speech", v.signals.coachedSpeech, "var(--tertiary)"],
  ];
  const flags: [boolean, string][] = [
    [v.signals.authorityClaim, "Authority claim"],
    [v.signals.otpRequest, "OTP request"],
    [v.signals.thirdPartyData, "Third-party data"],
  ];
  return (
    <div className="flex flex-col gap-2.5">
      <div className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
        {bars.map(([k, val, c]) => (
          <div key={k} className="flex items-center gap-3">
            <span className="w-[104px] flex-none text-[12px] text-[var(--muted)]">{k}</span>
            <span className="h-1 flex-1 overflow-hidden rounded-full bg-[var(--surface-2x)]">
              <span className="block h-full rounded-full" style={{ width: `${Math.round(val * 100)}%`, background: c }} />
            </span>
            <span className="w-7 text-right font-mono text-[12px] text-[var(--muted)] tnum">{Math.round(val * 100)}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {flags.map(([on, label]) => (
          <Chip key={label} tone={on ? "error" : undefined}>
            {on && <MIcon name="error" size={14} fill className="-ml-0.5 mr-1" />}
            {on ? label : <span className="text-[var(--faint)]">No {/^[A-Z][a-z]/.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label}</span>}
          </Chip>
        ))}
        <Chip>Noise · {v.signals.noiseLevel}</Chip>
      </div>
    </div>
  );
}

function TraceStepper({ events, limit }: { events: TraceEvent[]; limit?: number }) {
  const { greeting, turns: all } = useMemo(() => groupTurns(events), [events]);
  const turns = limit ? all.slice(-limit) : all;
  const offset = all.length - turns.length;
  if (!all.length && !greeting) return <Empty iconName="graphic_eq" title="No turns recorded yet" body="Turns appear here as the caller speaks." />;
  return (
    <div className="flex flex-col gap-4">
      {greeting && !limit && (
        <div className="flex gap-3 rounded-[16px] px-4 py-3 shadow-[inset_0_0_0_1px_var(--outline-var)]">
          <MIcon name="record_voice_over" size={20} className="mt-0.5 text-[var(--muted)]" />
          <div className="min-w-0 text-[14px] leading-5 text-[var(--on-surface-var)]">
            <div className="mb-0.5 text-[12px] font-medium text-[var(--muted)]">AI disclosure</div>
            {greeting.text}
          </div>
        </div>
      )}
      {turns.map((t, i) => {
        const v = t.guard?.verdict;
        return (
          <div key={t.id} className="rounded-[16px] bg-[var(--surface-1)] p-4">
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <span className="text-[12px] font-medium text-[var(--muted)]">Turn {offset + i + 1}</span>
              {v && <LangTag lang={v.lang} />}
              {v && <RiskPill risk={v.risk} />}
              {t.latency && <OutlineTag>TTFA {fmtMs(t.latency.ttfaMs)}</OutlineTag>}
              {t.interrupted && (
                <StatusChip tone="warning" icon="pause" size="sm">
                  Barge-in
                </StatusChip>
              )}
            </div>
            <Step k="voice" at={t.user?.at}>
              <p className="text-[14px] leading-5 text-[var(--on-surface)]">“{t.user?.text ?? "—"}”</p>
            </Step>
            <Step k="understanding" at={t.guard?.at}>
              {v ? (
                <div className="flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--muted)]">
                    <span className="font-mono text-[13px] text-[var(--on-surface)]">{v.intent}</span>
                    <span aria-hidden>·</span>
                    <span>{v.sentiment}</span>
                    <span aria-hidden>·</span>
                    <span className="font-mono">guard {fmtMs(v.latencyMs)}</span>
                    {v.owasp && <Chip mono>OWASP {v.owasp}</Chip>}
                    {v.regulation?.map((r) => (
                      <Chip key={r}>{r}</Chip>
                    ))}
                  </div>
                  <p className="text-[14px] leading-5 text-[var(--on-surface-var)]">{v.rationale}</p>
                  <Signals v={v} />
                  {v.pii.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {v.pii.map((p, k) => (
                        <Chip key={k} mono tone="info">
                          <MIcon name="visibility_off" size={14} className="-ml-0.5 mr-1" />
                          {p.type} → {p.redacted}
                        </Chip>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <span className="text-[14px] text-[var(--muted)]">Guard verdict pending…</span>
              )}
            </Step>
            <Step k="reasoning" at={t.calls[0]?.policy?.at}>
              {t.calls.length ? (
                <div className="flex flex-col gap-2">
                  {t.calls.map((c) =>
                    c.policy ? (
                      <div key={c.call.callId} className="flex flex-wrap items-center gap-2">
                        <DecisionBadge d={c.policy.decision} />
                        <span className="text-[14px] leading-5 text-[var(--on-surface-var)]">{c.policy.reason}</span>
                      </div>
                    ) : (
                      <span key={c.call.callId} className="text-[14px] text-[var(--muted)]">
                        Awaiting policy decision…
                      </span>
                    ),
                  )}
                </div>
              ) : (
                <span className="text-[14px] text-[var(--muted)]">No tool needed · answered from conversation context.</span>
              )}
            </Step>
            <Step k="action" at={t.calls[0]?.call.at}>
              {t.calls.length ? (
                <div className="flex flex-col gap-2">
                  {t.calls.map((c) => (
                    <div key={c.call.callId} className="rounded-[12px] bg-[var(--surface)] px-3.5 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[13px] font-medium text-[var(--on-surface)]">{c.call.name}</span>
                        <span className="text-[12px] text-[var(--muted)]">{TOOL_LABEL[c.call.name] ?? ""}</span>
                        {c.result && (
                          <span className="ml-auto">
                            <StatusChip tone={c.result.ok ? "success" : "error"} icon={c.result.ok ? "check_circle" : "cancel"} size="sm">
                              {c.result.ok ? "Executed" : "Not executed"}
                              {c.result.ms ? ` · ${c.result.ms} ms` : ""}
                            </StatusChip>
                          </span>
                        )}
                      </div>
                      <pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap break-all font-mono text-[12px] leading-[18px] text-[var(--muted)]">{JSON.stringify(c.call.args)}</pre>
                      {c.approval && (
                        <div className="mt-2 flex items-center gap-1.5 text-[12px] font-medium text-[var(--warning)]">
                          <MIcon name="gavel" size={16} />
                          Held for human approval{c.approvalResult ? ` → ${c.approvalResult.approved ? "approved" : "denied"} by ${c.approvalResult.by}` : " · pending"}
                        </div>
                      )}
                      {c.result && <pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap break-all font-mono text-[12px] leading-[18px] text-[var(--muted)]">↳ {JSON.stringify(c.result.result)}</pre>}
                    </div>
                  ))}
                </div>
              ) : (
                <span className="text-[14px] text-[var(--muted)]">—</span>
              )}
            </Step>
            <Step k="outcome" at={t.agent?.at} last>
              {t.agent ? <p className="text-[14px] leading-5 text-[var(--on-surface)]">“{t.agent.text}”</p> : <span className="text-[14px] text-[var(--muted)]">Sahayak is responding…</span>}
            </Step>
          </div>
        );
      })}
    </div>
  );
}
