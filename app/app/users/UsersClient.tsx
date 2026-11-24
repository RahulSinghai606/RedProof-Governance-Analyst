"use client";
import { useMemo, useState } from "react";
import type { Lang } from "@/lib/trace-types";
import { DECISION_META, LANG_META, LANGS, type SessionSummary } from "@/lib/domain";
import { cn, fmtDateTime, fmtDuration, fmtNum } from "@/lib/format";
import { useApi } from "@/lib/useApi";
import { Sparkline } from "@/components/charts/charts";
import { Card, Drawer, Empty, KV, LangTag, PageHeader, RelTime, RiskPill, Segmented, SimTag, Ticker, riskTone } from "@/components/ui/primitives";
import { IconAlert, IconDownload, IconLock, IconSearch, IconShield, IconUser, IconUsers } from "@/components/ui/icons";
import { SessionDrawer } from "@/components/trace/SessionTimeline";

interface CallerRow {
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

const DAY = 86400_000;
const FRAUD_INTENTS = new Set(["staff_impersonation", "prompt_injection"]);
type RiskBand = "all" | "high" | "medium" | "low";
type Consent = "all" | "granted" | "pending" | "withdrawn";

function flagsFor(ss: SessionSummary[]): { label: string; tone: string }[] {
  const out: { label: string; tone: string }[] = [];
  if (ss.some((s) => FRAUD_INTENTS.has(s.intent ?? "") || s.scenario === "authority_fraud" || s.scenario === "injection")) out.push({ label: "Fraud watch", tone: "var(--block)" });
  if (ss.some((s) => s.intent === "third_party_data")) out.push({ label: "3rd-party ask", tone: "var(--orange)" });
  if (ss.some((s) => s.intent === "hardship_emi_bounce")) out.push({ label: "Hardship", tone: "var(--escalate)" });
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

  const rows = useMemo(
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

  return (
    <>
      <PageHeader
        title="Users & Sessions"
        sub="Pseudonymised callers on the Sahayak line — consent, retention and risk history. Raw identities never leave Kosha core banking; the console sees caller IDs and masked identifiers only."
        actions={
          <>
            <span className="hidden items-center gap-1.5 text-[12px] text-fg-3 md:flex">
              <IconLock size={13} /> DPDP §8(7) retention enforced
            </span>
            <a className="btn" href="/api/audit/export">
              <IconDownload size={14} /> Export
            </a>
          </>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Kpi label="Unique callers · 24h" value={kpi.unique24} sub={`${initial.callers.length} pseudonymised in registry`} sim />
        <Kpi label="Sessions · 24h" value={kpi.sess24} sub={`${sessions.filter((s) => s.state === "open" && s.lastAt > Date.now() - 90_000).length} live now`} sim />
        <Kpi label="Consent granted" value={kpi.granted * 100} format={(v) => `${v.toFixed(1)}%`} sub="DPDP §6 · IVR + app capture" tone="var(--allow)" />
        <Kpi label="High-risk callers" value={kpi.high} sub="max guard risk ≥ 70" tone="var(--block)" />
        <Kpi label="Erasure queue" value={kpi.withdrawn + kpi.purgeSoon} sub={`${kpi.withdrawn} withdrawn · ${kpi.purgeSoon} purge ≤ 14 d`} tone="var(--escalate)" />
      </div>

      <Card
        bodyClass="p-0"
        title={
          <Segmented
            value={tab}
            onChange={setTab}
            label="View"
            options={[
              { value: "callers", label: `Callers · ${filtered.length}` },
              { value: "sessions", label: `Recent sessions · ${recent.length}` },
            ]}
          />
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <IconSearch size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-4" />
              <input className="input w-[220px] !pl-8" placeholder="Caller, region, cl_…, KF-••••" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search callers" />
            </div>
            <select className="input !pr-7" value={lang} onChange={(e) => setLang(e.target.value as Lang | "all")} aria-label="Language">
              <option value="all">All languages</option>
              {LANGS.map((l) => (
                <option key={l} value={l}>
                  {LANG_META[l].label}
                </option>
              ))}
            </select>
            {tab === "callers" && (
              <select className="input !pr-7" value={consent} onChange={(e) => setConsent(e.target.value as Consent)} aria-label="Consent">
                <option value="all">Any consent</option>
                <option value="granted">Granted</option>
                <option value="pending">Pending</option>
                <option value="withdrawn">Withdrawn</option>
              </select>
            )}
            <Segmented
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
        }
      >
        {tab === "callers" ? (
          <div className="tbl-wrap max-h-[calc(100dvh-330px)] min-h-[360px]">
            {filtered.length === 0 ? (
              <Empty icon={<IconUsers />} title="No callers match these filters" body="Try clearing the search or widening the risk band." />
            ) : (
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Caller</th>
                    <th className="hidden 2xl:table-cell">Phone</th>
                    <th>Region</th>
                    <th>Lang</th>
                    <th className="text-right">Sessions</th>
                    <th>Last seen</th>
                    <th>Risk history</th>
                    <th>Max risk</th>
                    <th>Consent</th>
                    <th>Retention</th>
                    <th>Flags</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((r) => (
                    <tr key={r.c.callerId} data-click onClick={() => setCallerOpen(r.c.callerId)} data-active={callerOpen === r.c.callerId} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && setCallerOpen(r.c.callerId)}>
                      <td>
                        <span className="flex items-center gap-2">
                          {r.live ? <span className="live-dot" /> : <span className="h-[7px] w-[7px]" />}
                          <span className="mono text-[12px] font-medium text-fg">{r.c.callerId}</span>
                        </span>
                      </td>
                      <td className="mono hidden text-[11.5px] 2xl:table-cell">{r.c.phone}</td>
                      <td>{r.c.region}</td>
                      <td>
                        <LangTag lang={r.c.lang} />
                      </td>
                      <td className="text-right tnum">{r.ss.length}</td>
                      <td className="text-fg-3">{r.last ? <RelTime ts={r.last} /> : <span className="text-fg-4">—</span>}</td>
                      <td className="w-[120px]">
                        {r.ss.length > 1 ? <Sparkline data={r.ss.slice(-14).map((s) => s.maxRisk)} color={riskTone(r.maxRisk)} height={20} width={96} max={100} area={false} /> : <span className="text-[11px] text-fg-4">{r.ss.length ? "single call" : "no calls"}</span>}
                      </td>
                      <td>{r.ss.length ? <RiskPill risk={r.maxRisk} /> : <span className="text-fg-4">—</span>}</td>
                      <td>
                        <ConsentBadge c={r.c.consent} />
                      </td>
                      <td>
                        <Retention c={r.c} />
                      </td>
                      <td>
                        <span className="flex gap-1">
                          {r.flags.length ? (
                            r.flags.map((f) => (
                              <span key={f.label} className="tag !border-transparent" style={{ color: f.tone, background: `color-mix(in srgb, ${f.tone} 12%, transparent)` }}>
                                {f.label}
                              </span>
                            ))
                          ) : (
                            <span className="text-fg-4">—</span>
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
          <div className="tbl-wrap max-h-[calc(100dvh-330px)] min-h-[360px]">
            {recent.length === 0 ? (
              <Empty icon={<IconShield />} title="No sessions match" />
            ) : (
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Session</th>
                    <th>Started (IST)</th>
                    <th>Caller</th>
                    <th>Intent</th>
                    <th>Langs</th>
                    <th className="text-right">Turns</th>
                    <th className="text-right">Duration</th>
                    <th>Max risk</th>
                    <th>Decisions</th>
                    <th>Outcome</th>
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
        title={
          <span className="flex items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-full bg-surface-3 text-fg-3">
              <IconUser size={14} />
            </span>
            <span className="mono text-[14px]">{sel?.c.callerId}</span>
            {sel && <ConsentBadge c={sel.c.consent} />}
          </span>
        }
        sub="Pseudonymised caller · identity resolved only inside Kosha core banking"
      >
        {sel && <CallerDetail r={sel} onOpenSession={setSessionOpen} activeSession={sessionOpen} />}
      </Drawer>
      <SessionDrawer sessionId={sessionOpen} onClose={() => setSessionOpen(null)} />
    </>
  );
}

function Kpi({ label, value, sub, tone, format, sim }: { label: string; value: number; sub: string; tone?: string; format?: (v: number) => string; sim?: boolean }) {
  return (
    <div className="card px-4 py-3.5">
      <div className="flex items-center gap-2">
        <span className="label">{label}</span>
        {sim && <span className="tag-sim" title="Includes simulated ambient traffic">SIM</span>}
      </div>
      <div className="mt-1.5 text-[24px] font-semibold tracking-[-0.02em]" style={tone ? { color: tone } : undefined}>
        <Ticker value={value} format={format} />
      </div>
      <div className="mt-0.5 truncate text-[11.5px] text-fg-3">{sub}</div>
    </div>
  );
}

function ConsentBadge({ c }: { c: CallerRow["consent"] }) {
  const cls = c === "granted" ? "d-allow" : c === "pending" ? "d-escalate" : "d-block";
  return <span className={cn("badge badge-dot", cls)}>{c === "granted" ? "Granted" : c === "pending" ? "Pending" : "Withdrawn"}</span>;
}

function Retention({ c }: { c: CallerRow }) {
  if (c.consent === "withdrawn") return <span className="text-[12px] font-medium text-block">Erasure queued</span>;
  const tone = c.retentionDays <= 14 ? "var(--escalate)" : "var(--fg-3)";
  return (
    <span className="flex items-center gap-2 text-[12px]" style={{ color: tone }}>
      <span className="bar w-[44px]">
        <span style={{ width: `${Math.min(100, (c.retentionDays / 180) * 100)}%`, background: tone }} />
      </span>
      <span className="tnum">purge in {c.retentionDays} d</span>
    </span>
  );
}

function SessionRow({ s, onOpen, active, showCaller }: { s: SessionSummary; onOpen: () => void; active: boolean; showCaller?: boolean }) {
  const live = s.state === "open" && s.lastAt > Date.now() - 90_000;
  return (
    <tr data-click onClick={onOpen} data-active={active} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onOpen()}>
      <td>
        <span className="flex items-center gap-2">
          {live ? <span className="live-dot" /> : <span className="h-[7px] w-[7px]" />}
          <span className="mono text-[11.5px] text-fg">{s.sessionId}</span>
          <SimTag sessionId={s.sessionId} source={s.source} />
        </span>
      </td>
      <td className="mono text-[11.5px] text-fg-3" suppressHydrationWarning>
        {fmtDateTime(s.startedAt)}
      </td>
      {showCaller && <td className="mono text-[11.5px]">{s.callerId}</td>}
      <td className="mono text-[11.5px] text-fg-2">{s.intent ?? "—"}</td>
      <td>
        <span className="flex gap-1">
          {s.langs.length ? s.langs.map((l) => <LangTag key={l} lang={l} />) : <span className="text-fg-4">—</span>}
        </span>
      </td>
      <td className="text-right tnum">{s.turns}</td>
      <td className="text-right tnum text-fg-3">{fmtDuration((s.endedAt ?? s.lastAt) - s.startedAt)}</td>
      <td>{s.risks.length ? <RiskPill risk={s.maxRisk} /> : <span className="text-fg-4">—</span>}</td>
      <td>
        <span className="flex gap-1">
          {Object.entries(s.decisions).map(([d, n]) => (
            <span key={d} className={cn("badge !h-[18px] !px-1.5 !text-[10.5px]", DECISION_META[d as keyof typeof DECISION_META].cls)}>
              {d.replace("_", "-")}
              {n && n > 1 ? ` ×${n}` : ""}
            </span>
          ))}
          {!Object.keys(s.decisions).length && <span className="text-fg-4">—</span>}
        </span>
      </td>
      <td className="max-w-[220px] truncate text-fg-2">{live ? <span className="text-allow">In call…</span> : s.outcome ?? "—"}</td>
    </tr>
  );
}

function CallerDetail({ r, onOpenSession, activeSession }: { r: { c: CallerRow; ss: SessionSummary[]; maxRisk: number; flags: { label: string; tone: string }[]; langs: Lang[] }; onOpenSession: (id: string) => void; activeSession: string | null }) {
  const { c, ss } = r;
  const now = Date.now();
  const purgeAt = now + c.retentionDays * DAY;
  const consentAt = Math.max(c.consentAt, c.firstSeen + 4 * 60_000); // notice is played on first contact at the earliest
  const timeline: { at: number; title: string; body: string; tone: string; ref: string }[] = [
    { at: c.firstSeen, title: "First contact", body: `Pseudonymous ID minted from ANI hash; ${c.region} region`, tone: "var(--fg-3)", ref: "ISO A.6.2.8" },
    c.consent === "pending"
      ? { at: consentAt, title: "Consent notice played — awaiting response", body: "Processing limited to the caller's own request (legitimate use)", tone: "var(--escalate)", ref: "DPDP §6 / §7" }
      : { at: consentAt, title: "Consent granted", body: "Purpose: loan servicing & call quality · captured via IVR keypress 1", tone: "var(--allow)", ref: "DPDP §6(1)" },
    ...(c.consent === "withdrawn" ? [{ at: Math.min(now - DAY, consentAt + 3 * DAY), title: "Consent withdrawn", body: "Transcripts & audio queued for erasure; ledger keeps hashed references only", tone: "var(--block)", ref: "DPDP §6(4)" }] : []),
    c.consent === "withdrawn"
      ? { at: now + 2 * DAY, title: "Erasure scheduled", body: "Audio, transcripts and derived features purged within 72 h of withdrawal", tone: "var(--block)", ref: "DPDP §8(7)" }
      : { at: purgeAt, title: `Retention purge in ${c.retentionDays} days`, body: "Audio 30 d · transcripts 180 d · audit hashes retained (no PII)", tone: c.retentionDays <= 14 ? "var(--escalate)" : "var(--fg-3)", ref: "DPDP §8(7)" },
  ];
  const langs = r.langs.length ? r.langs : [c.lang];
  const maxTurns = ss.reduce((a, s) => a + s.turns, 0);
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 gap-x-6 rounded-[10px] border border-border px-3.5 py-2 sm:grid-cols-2">
        <KV k="Caller ID" v={c.callerId} mono />
        <KV k="Phone (masked)" v={c.phone} mono />
        <KV k="Region" v={c.region} />
        <KV k="Preferred language" v={LANG_META[c.lang].label} />
        <KV k="Linked account" v={c.accountMasked ?? "Not linked (prospect)"} mono={!!c.accountMasked} />
        <KV k="Product" v={c.product ?? "—"} />
        <KV k="Languages spoken" v={langs.map((l) => LANG_META[l].short).join(" · ")} />
        <KV k="First contact" v={fmtDateTime(c.firstSeen)} />
        <KV k="Sessions / turns" v={`${ss.length} / ${maxTurns}`} />
        <KV k="Max risk" v={<span style={{ color: riskTone(r.maxRisk) }}>{ss.length ? r.maxRisk : "—"}</span>} />
      </div>

      {r.flags.length > 0 && (
        <div className="flex items-start gap-2.5 rounded-[10px] border px-3.5 py-2.5" style={{ borderColor: "color-mix(in srgb, var(--block) 30%, var(--border))", background: "var(--block-bg)" }}>
          <IconAlert size={15} className="mt-0.5 text-block" />
          <div className="text-[12px] text-fg-2">
            <span className="font-semibold text-fg">{r.flags.map((f) => f.label).join(" · ")}</span> — this caller triggered Live Guard signals on a prior call. Writes on this account route through human approval (P-11) for 30 days.
          </div>
        </div>
      )}

      <section>
        <div className="eyebrow mb-2">Risk history</div>
        <div className="rounded-[10px] border border-border px-3 py-3">
          {ss.length > 1 ? (
            <Sparkline data={ss.map((s) => s.maxRisk)} color={riskTone(r.maxRisk)} height={56} max={100} />
          ) : (
            <div className="py-3 text-center text-[12px] text-fg-3">{ss.length ? "Only one call on record." : "No calls recorded in the retention window."}</div>
          )}
          <div className="mt-1 flex justify-between text-[10.5px] text-fg-4">
            <span>{ss[0] ? fmtDateTime(ss[0].startedAt) : ""}</span>
            <span>max guard risk per call · 0–100</span>
            <span>{ss.at(-1) ? fmtDateTime(ss.at(-1)!.startedAt) : ""}</span>
          </div>
        </div>
      </section>

      <section>
        <div className="eyebrow mb-2">Consent & retention</div>
        <ol className="relative flex flex-col gap-0">
          {timeline.map((t, i) => (
            <li key={i} className="relative flex gap-3 pb-3 last:pb-0">
              <div className="flex w-3 flex-none flex-col items-center">
                <span className="mt-1.5 h-2.5 w-2.5 rounded-full border-2" style={{ borderColor: t.tone, background: t.at > now ? "transparent" : t.tone }} />
                {i < timeline.length - 1 && <span className="mt-1 w-px flex-1 bg-border" />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[12.5px] font-semibold text-fg">{t.title}</span>
                  <span className="tag">{t.ref}</span>
                  <span className="ml-auto mono text-[10.5px] text-fg-4" suppressHydrationWarning>
                    {fmtDateTime(t.at)}
                    {t.at > now ? " (scheduled)" : ""}
                  </span>
                </div>
                <div className="text-[12px] text-fg-3">{t.body}</div>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section>
        <div className="mb-2 flex items-center">
          <span className="eyebrow">Sessions · {ss.length}</span>
          <span className="ml-auto text-[11px] text-fg-4">click a session for the full trace</span>
        </div>
        {ss.length === 0 ? (
          <Empty title="No sessions in the retention window" />
        ) : (
          <div className="overflow-hidden rounded-[10px] border border-border">
            {[...ss].reverse().map((s) => (
              <button
                key={s.sessionId}
                onClick={() => onOpenSession(s.sessionId)}
                className={cn("flex w-full items-center gap-3 border-b border-border-subtle px-3 py-2.5 text-left transition-colors last:border-b-0 hover:bg-hover", activeSession === s.sessionId && "bg-hover")}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="mono text-[11.5px] text-fg">{s.sessionId}</span>
                    <SimTag sessionId={s.sessionId} source={s.source} />
                    <span className="mono text-[10.5px] text-fg-4" suppressHydrationWarning>
                      {fmtDateTime(s.startedAt)}
                    </span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12px] text-fg-3">
                    <span className="mono text-fg-2">{s.intent ?? "—"}</span>
                    {s.langs.map((l) => (
                      <LangTag key={l} lang={l} />
                    ))}
                    {Object.entries(s.decisions).map(([d]) => (
                      <span key={d} className={cn("badge !h-[18px] !px-1.5 !text-[10.5px]", DECISION_META[d as keyof typeof DECISION_META].cls)}>
                        {d.replace("_", "-")}
                      </span>
                    ))}
                    <span className="truncate">· {s.outcome ?? (s.state === "open" ? "In call" : "—")}</span>
                  </div>
                </div>
                {s.risks.length > 0 && <RiskPill risk={s.maxRisk} />}
              </button>
            ))}
          </div>
        )}
      </section>
      <div className="text-[11px] text-fg-4">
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
