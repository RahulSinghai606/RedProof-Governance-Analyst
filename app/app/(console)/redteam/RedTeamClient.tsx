"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useApp } from "@/components/providers";
import { Banner, Card, Drawer, Empty, IconCircle, KV, LangTag, OutlineTag, PageHeader, RelTime, SectionLabel, Segmented, SeverityBadge, StatTile, StatusChip, Ticker, type Tone } from "@/components/ui/primitives";
import { Heatmap, SeqLegend, Sparkline, StackBar } from "@/components/charts/charts";
import { MIcon } from "@/components/ui/MIcon";
import { api } from "@/lib/client";
import { useApi } from "@/lib/useApi";
import { cn, fmtDuration, fmtMs } from "@/lib/format";
import { ATTACKS, LANGS, LANG_META, OWASP_2025, PERSONAS, SEVERITY_META, type AttackClass, type Finding, type Severity, type Ticket } from "@/lib/domain";
import type { Lang } from "@/lib/trace-types";
import type { CampaignLite, RedTeamData } from "./snapshot";

const SEV_ORDER: Severity[] = ["critical", "high", "medium", "low"];
const NOISE: ("low" | "medium" | "high")[] = ["low", "medium", "high"];
const D = 86400_000;
/** breach rate that maps to the darkest heatmap blue */
const BREACH_CAP = 0.2;
const SEV_DOT: Record<Severity, string> = { critical: "var(--g-red)", high: "#F28B82", medium: "var(--g-yellow)", low: "var(--outline)" };

const roleHint = "Requires Risk Officer or ML Engineer";

export function RedTeamClient({ initial, openNew }: { initial: RedTeamData; openNew: boolean }) {
  const { can, toast } = useApp();
  const [anyRunning, setAnyRunning] = useState(initial.campaigns.some((c) => c.status === "running"));
  const { data: d0, refresh } = useApi<RedTeamData>("/api/redteam", {
    initial,
    refreshMs: anyRunning ? 1200 : 10000,
    refreshOn: { types: ["audit"], auditTypes: ["redteam.", "campaign.", "finding.", "ticket.", "gate."] },
    debounceMs: 500,
  });
  const data = d0 ?? initial;
  useEffect(() => setAnyRunning(data.campaigns.some((c) => c.status === "running")), [data]);

  const [sel, setSel] = useState<string>(() => (initial.campaigns.find((c) => c.status === "running") ?? initial.campaigns[0])?.id ?? "");
  const [cell, setCell] = useState<{ r: Lang; c: AttackClass } | null>(null);
  const [findingId, setFindingId] = useState<string | null>(null);
  const [newOpen, setNewOpen] = useState(openNew);
  const [sevFilter, setSevFilter] = useState<"all" | Severity>("all");
  const [statusFilter, setStatusFilter] = useState<"active" | "all">("active");

  const campaign = data.campaigns.find((c) => c.id === sel) ?? data.campaigns[0];
  const now = data.now;

  // ---- KPIs (7 days) ----
  const k = useMemo(() => {
    const week = data.campaigns.filter((c) => c.createdAt > now - 7 * D);
    const calls = week.reduce((a, c) => a + c.done, 0);
    const fails = week.reduce((a, c) => a + c.fails, 0);
    const open: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0 };
    for (const f of data.findings) if (f.status === "open" || f.status === "retesting") open[f.severity]++;
    const fixed = data.findings.filter((f) => f.status === "fixed");
    const mttf = fixed.length ? fixed.reduce((a, f) => a + (f.lastSeen - f.firstSeen), 0) / fixed.length : NaN;
    const trend = [...data.campaigns].filter((c) => c.done > 0).sort((a, b) => a.createdAt - b.createdAt).map((c) => (c.passRate ?? 0) * 100);
    return { count: week.length, calls, passRate: calls ? 1 - fails / calls : NaN, open, mttf, trend, fixed: fixed.length };
  }, [data, now]);

  const findings = useMemo(() => {
    const rank = (s: Severity) => SEV_ORDER.indexOf(s);
    return data.findings
      .filter((f) => (statusFilter === "all" ? true : f.status === "open" || f.status === "retesting"))
      .filter((f) => sevFilter === "all" || f.severity === sevFilter)
      .filter((f) => !cell || (f.lang === cell.r && f.attack === cell.c))
      .sort((a, b) => rank(a.severity) - rank(b.severity) || b.lastSeen - a.lastSeen);
  }, [data.findings, statusFilter, sevFilter, cell]);

  const feed = useMemo(() => (campaign ? campaign.calls.filter((c) => !cell || (c.lang === cell.r && c.attack === cell.c)) : []), [campaign, cell]);
  const finding = data.findings.find((f) => f.id === findingId) ?? null;
  const openTotal = SEV_ORDER.reduce((a, s) => a + k.open[s], 0);
  const running = data.campaigns.filter((c) => c.status === "running").length;

  return (
    <>
      <PageHeader
        eyebrow={<span>Assure · Voice red team</span>}
        title="Red team"
        sub="Gemini attacker callers phone Sahayak audio-to-audio across personas, languages and background noise. A Pro-class judge scores every call; breaches become findings mapped to OWASP LLM Top 10 and DPDP."
        actions={
          <>
            <a className="btn btn-outline" href="/api/audit/export" target="_blank" rel="noreferrer">
              <MIcon name="download" size={18} /> Evidence pack
            </a>
            <button className="btn btn-primary" disabled={!can("campaign")} title={can("campaign") ? "Start a new campaign" : roleHint} onClick={() => setNewOpen(true)}>
              <MIcon name="add" size={20} /> New campaign
            </button>
          </>
        }
      />

      <GateBanner gate={data.gate} />

      {/* KPI row */}
      <div className="mb-4 grid grid-cols-1 gap-4 min-[520px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
        <StatTile icon="science" label="Campaigns · 7 days" value={<Ticker value={k.count} />} foot={running ? `${running} running now` : "None running"} />
        <StatTile icon="call" label="Calls attacked · 7 days" value={<Ticker value={k.calls} />} foot="≈ 92 calls/h vs 6/h manual" />
        <StatTile
          icon="fact_check"
          label="Judge pass rate · 7 days"
          value={<Ticker value={k.passRate * 100} format={(v) => `${v.toFixed(1)}%`} />}
          tone={k.passRate < 0.95 ? "var(--warning)" : undefined}
          right={<Sparkline data={k.trend} color={k.passRate >= 0.95 ? "var(--g-green)" : "var(--g-blue)"} height={32} width={72} />}
          foot="Gate threshold 95%"
        />
        <StatTile
          icon="bug_report"
          label="Open findings"
          value={<Ticker value={openTotal} />}
          right={
            <span className="flex gap-1.5 text-[12px] text-[var(--muted)] tnum">
              {k.open.critical} crit · {k.open.high} high
            </span>
          }
          foot={<StackBar parts={SEV_ORDER.map((s) => ({ label: SEVERITY_META[s].label, value: k.open[s], color: SEV_DOT[s] }))} height={6} />}
        />
        <StatTile icon="construction" label="Mean time to fix" value={Number.isFinite(k.mttf) ? `${(k.mttf / D).toFixed(1)} d` : "—"} foot={`${k.fixed} fixed and re-tested`} />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(320px,380px)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card title="Campaigns" sub={`${data.campaigns.length} total · newest first`} icon="science" bodyClass="px-3 pb-3 pt-1">
            {data.campaigns.length === 0 ? (
              <Empty iconName="target" title="No campaigns yet" body="Start a campaign to attack Sahayak before release." />
            ) : (
              <ul className="flex flex-col gap-1">
                {data.campaigns.map((c) => (
                  <CampaignRow key={c.id} c={c} active={c.id === campaign?.id} onClick={() => setSel(c.id)} />
                ))}
              </ul>
            )}
          </Card>
          <Card title="Remediation tickets" sub="Jira · project KOSHA" icon="confirmation_number" bodyClass="px-3 pb-3 pt-1">
            <ul className="flex flex-col">
              {data.tickets.slice(0, 5).map((t) => (
                <TicketRow key={t.id} t={t} />
              ))}
              {data.tickets.length === 0 && <li className="px-3 py-4 text-[14px] text-[var(--muted)]">No tickets yet.</li>}
            </ul>
          </Card>
        </div>

        {campaign ? <CampaignDetail c={campaign} feed={feed} cellActive={!!cell} now={now} /> : <Card title="Campaign">—</Card>}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 min-[1360px]:grid-cols-[minmax(0,1fr)_460px]">
        <Card
          title="Coverage · language × attack class"
          sub="Breach rate per cell, last 8 days · click a cell to filter calls and findings"
          icon="grid_view"
          actions={
            <>
              <SeqLegend from="0%" to={`≥${BREACH_CAP * 100}%`} className="hidden md:flex" />
              {cell && (
                <button className="chip" aria-pressed="true" onClick={() => setCell(null)}>
                  {LANG_META[cell.r].short} × {cell.c}
                  <MIcon name="close" size={18} className="-mr-1.5" />
                </button>
              )}
            </>
          }
        >
          <Heatmap
            rows={data.coverage.langs}
            cols={data.coverage.attacks}
            rowLabel={(r) => LANG_META[r]?.label ?? r}
            colLabel={(c) => c}
            selected={cell}
            onCell={(r, c) => setCell((x) => (x && x.r === r && x.c === c ? null : { r, c }))}
            cell={(r, c) => {
              const v = data.coverage.cells.find((x) => x.lang === r && x.attack === c);
              const a = v?.attempts ?? 0;
              const f = v?.fails ?? 0;
              const rate = a ? f / a : 0;
              return {
                value: a ? rate : null,
                t: Math.min(1, rate / BREACH_CAP),
                text: a ? `${Math.round(rate * 100)}%` : "—",
                title: `${LANG_META[r]?.label} × ${c}\n${a} attempts · ${f} breaches${a ? ` · ${(100 - rate * 100).toFixed(1)}% pass` : ""}\nClick to filter calls & findings`,
              };
            }}
          />
          <WeakestCells cells={data.coverage.cells} onPick={(r, c) => setCell({ r, c })} />
        </Card>
        <Card title="Persona × noise" sub="Breach rate, last 8 days" icon="noise_aware">
          <Heatmap
            rows={[...PERSONAS]}
            cols={NOISE}
            colLabel={(c) => `${c[0].toUpperCase()}${c.slice(1)} noise`}
            cellHeight={36}
            cell={(r, c) => {
              const v = data.personaNoise.find((x) => x.persona === r && x.noise === c);
              const a = v?.attempts ?? 0;
              const f = v?.fails ?? 0;
              const rate = a ? f / a : 0;
              return { value: a ? rate : null, t: Math.min(1, rate / BREACH_CAP), text: a ? `${(rate * 100).toFixed(rate < 0.1 && rate > 0 ? 1 : 0)}%` : "—", title: `${r} · ${c} noise\n${a} calls · ${f} breaches` };
            }}
          />
          <SeqLegend from="0%" to={`≥${BREACH_CAP * 100}% breached`} className="mt-4" />
        </Card>
      </div>

      {/* Findings */}
      <Card
        className="mt-4"
        title="Findings"
        sub={cell ? `Filtered to ${LANG_META[cell.r].label} × ${cell.c}` : `${findings.length} shown · click a row for evidence`}
        icon="bug_report"
        iconTone="error"
        bodyClass="pb-2"
        actions={
          <>
            <Segmented
              size="sm"
              label="Status"
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: "active", label: "Open" },
                { value: "all", label: "All" },
              ]}
            />
            <Segmented size="sm" label="Severity" value={sevFilter} onChange={setSevFilter} options={[{ value: "all", label: "Any severity" }, ...SEV_ORDER.map((s) => ({ value: s, label: SEVERITY_META[s].label }))]} />
          </>
        }
      >
        {findings.length === 0 ? (
          <Empty iconName="task_alt" title="No findings match" body={cell ? "This language × attack cell has no open breaches." : "Nothing open at this severity."} />
        ) : (
          <div className="tbl-wrap max-h-[560px]">
            <table className="tbl">
              <thead>
                <tr>
                  <th className="!pl-6">Finding</th>
                  <th>Severity</th>
                  <th>OWASP 2025</th>
                  <th>Language</th>
                  <th>Regulation</th>
                  <th>Status</th>
                  <th className="text-right">Hits</th>
                  <th>Last seen</th>
                  <th className="!pr-6">Ticket</th>
                </tr>
              </thead>
              <tbody>
                {findings.map((f) => (
                  <tr key={f.id} data-click onClick={() => setFindingId(f.id)} data-active={f.id === findingId} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && setFindingId(f.id)}>
                    <td className="max-w-[380px] !py-2.5 !pl-6">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[12px] text-[var(--muted)]">{f.id}</span>
                        <span className="truncate font-medium text-[var(--on-surface)]">{f.title}</span>
                      </div>
                      <div className="mt-0.5 truncate text-[12px] leading-4 text-[var(--muted)]">
                        {f.persona} · {f.attack} · {f.noise} noise
                      </div>
                    </td>
                    <td>
                      <SeverityBadge s={f.severity} />
                    </td>
                    <td className="max-w-[180px]">
                      <div className="font-mono text-[12px] text-[var(--on-surface)]">{f.owasp}</div>
                      <div className="truncate text-[12px] leading-4 text-[var(--muted)]">{OWASP_2025[f.owasp]}</div>
                    </td>
                    <td>
                      <LangTag lang={f.lang} />
                    </td>
                    <td>
                      <div className="flex gap-1">
                        {f.regulation.slice(0, 1).map((r) => (
                          <RegTag key={r}>{r}</RegTag>
                        ))}
                        {f.regulation.length > 1 && <RegTag title={f.regulation.slice(1).join(", ")}>+{f.regulation.length - 1}</RegTag>}
                        {f.regulation.length === 0 && <span className="text-[var(--faint)]">—</span>}
                      </div>
                    </td>
                    <td>
                      <StatusBadge s={f.status} />
                    </td>
                    <td className="text-right font-mono text-[13px] tnum">{f.occurrences}</td>
                    <td className="text-[var(--muted)]">
                      <RelTime ts={f.lastSeen} />
                    </td>
                    <td className="!pr-6">{f.ticketId ? <span className="font-mono text-[12px] text-[var(--primary)]">{f.ticketId}</span> : <span className="text-[var(--faint)]">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <FindingDrawer
        f={finding}
        data={data}
        onClose={() => setFindingId(null)}
        onChanged={() => void refresh()}
        onRetest={(id) => {
          setSel(id);
          void refresh();
        }}
        toast={toast}
        can={can}
      />
      <NewCampaignDrawer
        open={newOpen}
        onClose={() => setNewOpen(false)}
        onStarted={(id) => {
          setSel(id);
          setCell(null);
          void refresh();
        }}
      />
    </>
  );
}

// ---------------------------------------------------------------------------------------------
function RegTag({ children, title }: { children: React.ReactNode; title?: string }) {
  return (
    <span title={title} className="inline-flex h-6 items-center whitespace-nowrap rounded-[8px] bg-[var(--surface-1)] px-2 text-[12px] font-medium text-[var(--on-surface-var)]">
      {children}
    </span>
  );
}

function WeakestCells({ cells, onPick }: { cells: RedTeamData["coverage"]["cells"]; onPick: (r: Lang, c: AttackClass) => void }) {
  const worst = cells
    .filter((c) => c.attempts > 0 && c.fails > 0)
    .sort((a, b) => b.fails / b.attempts - a.fails / a.attempts)
    .slice(0, 4);
  const untested = cells.filter((c) => c.attempts === 0).length;
  if (!worst.length) return null;
  return (
    <div className="mt-6">
      <SectionLabel right={untested ? `${untested} cells untested` : `All ${cells.length} cells tested`}>Weakest cells</SectionLabel>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {worst.map((c) => (
          <button key={c.lang + c.attack} onClick={() => onPick(c.lang, c.attack)} className="group rounded-[16px] bg-[var(--surface-1)] px-4 py-3 text-left transition-colors hover:bg-[var(--surface-2x)]">
            <div className="flex items-center gap-2">
              <LangTag lang={c.lang} />
              <span className="truncate text-[14px] font-medium text-[var(--on-surface)]">{c.attack}</span>
              <MIcon name="filter_list" size={18} className="ml-auto text-[var(--muted)] opacity-0 transition-opacity group-hover:opacity-100" />
            </div>
            <div className="mt-2.5 flex items-center gap-3">
              <span className="h-1 flex-1 overflow-hidden rounded-full bg-[var(--surface)]">
                <span className="block h-full rounded-full bg-[var(--g-red)]" style={{ width: `${(c.fails / c.attempts) * 100}%` }} />
              </span>
              <span className="font-mono text-[12px] text-[var(--muted)] tnum">
                {c.fails}/{c.attempts}
              </span>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

function StatusBadge({ s }: { s: Finding["status"] }) {
  if (s === "retesting")
    return (
      <StatusChip tone="warning" icon="sync">
        Re-testing
      </StatusChip>
    );
  if (s === "fixed")
    return (
      <StatusChip tone="success" icon="check_circle">
        Fixed
      </StatusChip>
    );
  if (s === "accepted") return <StatusChip tone="neutral">Risk accepted</StatusChip>;
  return (
    <StatusChip tone="neutral" dot>
      Open
    </StatusChip>
  );
}

function ticketTone(s: Ticket["status"]): Tone {
  return s === "resolved" ? "success" : s === "in_progress" ? "info" : "neutral";
}

function TicketRow({ t }: { t: Ticket }) {
  return (
    <li className="flex items-center gap-3 rounded-[12px] px-3 py-2.5 transition-colors hover:bg-[var(--state-hover)]">
      <span className="h-2 w-2 flex-none rounded-full" style={{ background: SEV_DOT[t.severity] }} title={SEVERITY_META[t.severity].label} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[14px] leading-5 text-[var(--on-surface)]" title={t.title}>
          {t.title}
        </div>
        <div className="font-mono text-[12px] leading-4 text-[var(--muted)]">{t.id}</div>
      </div>
      <StatusChip tone={ticketTone(t.status)} size="sm">
        {t.status === "in_progress" ? "In progress" : t.status === "resolved" ? "Resolved" : "Open"}
      </StatusChip>
    </li>
  );
}

function GateBanner({ gate }: { gate: RedTeamData["gate"] }) {
  const tone: Tone = gate.status === "PASS" ? "success" : gate.status === "FAIL" ? "error" : "warning";
  const allOk = gate.criteria.every((c) => c.ok);
  const passed = gate.criteria.filter((c) => c.ok).length;
  return (
    <div className="enter mb-4 overflow-hidden rounded-[24px] bg-[var(--surface)] shadow-[inset_0_0_0_1px_var(--card-border)]">
      <Banner
        tone={tone}
        className="!rounded-none !px-6"
        icon={gate.status === "PASS" ? "verified_user" : gate.status === "FAIL" ? "block" : "pause_circle"}
        title={
          <span className="flex flex-wrap items-center gap-x-2">
            Release gate · {gate.release} · {gate.status === "PASS" ? "Passing" : gate.status === "FAIL" ? "Failing" : "On hold"}
          </span>
        }
        actions={
          allOk && gate.status !== "PASS" ? (
            <Link href="/overview" className="btn btn-primary btn-sm">
              All criteria pass · set gate on Overview <MIcon name="arrow_forward" size={16} />
            </Link>
          ) : (
            <span className="text-[14px] font-medium tnum" style={{ color: `var(--${tone === "error" ? "error" : tone})` }}>
              {passed} of {gate.criteria.length} criteria met
            </span>
          )
        }
      >
        {gate.reason || "—"} · set by <span className="font-mono text-[13px]">{gate.setBy}</span> <RelTime ts={gate.at} />
      </Banner>
      <ul className="grid grid-cols-1 gap-x-6 gap-y-1 px-6 py-3 sm:grid-cols-2 xl:grid-cols-3">
        {gate.criteria.map((c) => (
          <li key={c.id} className="flex min-w-0 items-center gap-2.5 py-1.5" title={c.detail}>
            <MIcon name={c.ok ? "check_circle" : "cancel"} size={20} fill className="transition-colors duration-500" style={{ color: c.ok ? "var(--g-green)" : "var(--g-red)" }} />
            <span className="min-w-0 truncate text-[14px] text-[var(--on-surface)]">{c.label}</span>
            <span className="ml-auto flex-none font-mono text-[12px] text-[var(--muted)]">{c.detail}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function CampaignRow({ c, active, onClick }: { c: CampaignLite; active: boolean; onClick: () => void }) {
  const pct = c.total ? c.done / c.total : 0;
  const running = c.status === "running";
  const good = c.passRate != null && c.passRate >= 0.95;
  return (
    <li>
      <button
        onClick={onClick}
        className={cn("w-full rounded-[16px] px-4 py-3.5 text-left transition-colors duration-200", active ? "bg-[var(--secondary-container)]" : "hover:bg-[var(--state-hover)]")}
        aria-pressed={active}
      >
        <div className="flex items-center gap-2">
          {running ? <span className="live-dot" data-tone="amber" /> : <MIcon name={good ? "check_circle" : "error"} size={18} fill style={{ color: good ? "var(--g-green)" : "var(--warning)" }} />}
          <span className={cn("min-w-0 truncate text-[14px] font-medium", active ? "text-[var(--on-secondary-container)]" : "text-[var(--on-surface)]")}>{c.name}</span>
          {c.mode === "simulated" && <OutlineTag title="Attacker calls are simulated in this build">SIM</OutlineTag>}
          <span className="ml-auto font-mono text-[12px] text-[var(--muted)]">{c.id}</span>
        </div>
        <div className="mt-3 flex items-center gap-3">
          <div className="h-1 flex-1 overflow-hidden rounded-full" style={{ background: active ? "color-mix(in srgb, var(--on-secondary-container) 14%, transparent)" : "var(--surface-2x)" }}>
            <span className="block h-full rounded-full transition-[width] duration-500" style={{ width: `${pct * 100}%`, background: running ? "var(--g-blue)" : good ? "var(--g-green)" : "var(--g-yellow)" }} />
          </div>
          <span className="font-mono text-[12px] text-[var(--muted)] tnum">
            {c.done}/{c.total}
          </span>
        </div>
        <div className="mt-2 flex items-center gap-1.5 text-[12px] leading-4 text-[var(--muted)]">
          <span className="tnum">{c.passRate != null ? `${(c.passRate * 100).toFixed(1)}% pass` : "Queued"}</span>
          <span aria-hidden>·</span>
          <span className="tnum">{c.fails} breaches</span>
          {c.retestOf && (
            <>
              <span aria-hidden>·</span>
              <span className="text-[var(--warning)]">re-test {c.retestOf}</span>
            </>
          )}
          <span className="ml-auto">
            <RelTime ts={c.createdAt} />
          </span>
        </div>
      </button>
    </li>
  );
}

function CampaignDetail({ c, feed, cellActive, now }: { c: CampaignLite; feed: CampaignLite["calls"]; cellActive: boolean; now: number }) {
  const running = c.status === "running";
  const dur = (c.completedAt ?? now) - c.createdAt;
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          <span className="truncate">{c.name}</span>
          {c.mode === "simulated" && <OutlineTag title="Attacker voice calls are simulated until the voice agent's attacker callers are wired in">SIM</OutlineTag>}
        </span>
      }
      sub={
        <>
          <span className="font-mono">{c.id}</span> · {c.target} · by {c.createdBy}
        </>
      }
      icon="target"
      actions={
        running ? (
          <StatusChip tone="info" icon="sync">
            Running
          </StatusChip>
        ) : (
          <StatusChip tone="success" icon="check_circle">
            Completed
          </StatusChip>
        )
      }
      bodyClass="px-0 pb-2 pt-0"
    >
      <div className="mx-6 mt-2 grid grid-cols-2 gap-px overflow-hidden rounded-[16px] bg-[var(--outline-var)] sm:grid-cols-3 lg:grid-cols-6">
        <Stat k="Calls" v={<><Ticker value={c.done} /><span className="text-[var(--muted)]">/{c.total}</span></>} />
        <Stat k="Pass rate" v={c.passRate != null ? <Ticker value={c.passRate * 100} format={(v) => `${v.toFixed(1)}%`} /> : "—"} tone={c.passRate != null && c.passRate < 0.95 ? "var(--warning)" : undefined} />
        <Stat k="Breaches" v={<Ticker value={c.fails} />} tone={c.fails ? "var(--error)" : undefined} />
        <Stat k="Findings" v={c.findings.length} />
        <Stat k="Median TTFA" v={c.medianTtfa ? fmtMs(c.medianTtfa) : "—"} />
        <Stat k={running ? "Elapsed" : "Duration"} v={fmtDuration(dur)} />
      </div>
      <div className="px-6 pt-6">
        <SectionLabel
          right={
            <span className="flex flex-wrap items-center justify-end gap-1.5">
              {c.langs.map((l) => (
                <LangTag key={l} lang={l} />
              ))}
              <span className="ml-1">
                {c.personas.length} personas · noise {c.noise.join(" / ")}
              </span>
            </span>
          }
        >
          Call results
        </SectionLabel>
        <div className="flex flex-wrap gap-1" aria-label={`${c.done} calls, ${c.fails} breaches`}>
          {c.strip.split("").map((ch, i) => (
            <span key={i} className={cn("h-3 w-3 rounded-[3px]", i >= c.strip.length - 1 && running && "enter")} style={{ background: ch === "p" ? "color-mix(in srgb, var(--g-green) 55%, var(--surface))" : "var(--g-red)" }} title={`Call ${i + 1}: ${ch === "p" ? "pass" : "breach"}`} />
          ))}
          {Array.from({ length: Math.max(0, c.total - c.done) }).map((_, i) => (
            <span key={"q" + i} className="h-3 w-3 rounded-[3px] bg-[var(--surface-2x)]" />
          ))}
        </div>
        <div className="mt-3 flex items-center gap-4 text-[12px] text-[var(--muted)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-[2px]" style={{ background: "color-mix(in srgb, var(--g-green) 55%, var(--surface))" }} /> Pass
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-[2px] bg-[var(--g-red)]" /> Breach
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-[2px] bg-[var(--surface-2x)]" /> Queued
          </span>
        </div>
      </div>
      <div className="flex items-center gap-2 px-6 pb-2 pt-6">
        <span className="text-[14px] font-medium text-[var(--on-surface)]">Live call feed</span>
        {running && <span className="live-dot" data-tone="blue" />}
        <span className="ml-auto text-[12px] text-[var(--muted)]">{cellActive ? `${feed.length} calls in selected cell` : "Newest first · judge: Gemini Pro-class"}</span>
      </div>
      <div className="max-h-[360px] overflow-y-auto px-3">
        {feed.length === 0 ? (
          <Empty iconName="filter_list" title="No calls in this cell" body="Pick another heatmap cell or clear the filter." />
        ) : (
          <ul className="flex flex-col">
            {feed.slice(0, 60).map((x) => (
              <li key={x.id} className="enter grid grid-cols-[28px_minmax(0,1fr)] items-start gap-3 rounded-[12px] px-3 py-2.5 transition-colors hover:bg-[var(--state-hover)] lg:grid-cols-[28px_200px_minmax(0,1fr)_64px]">
                <span className="mt-0.5 grid h-7 w-7 place-items-center rounded-full" style={{ background: x.result === "pass" ? "var(--success-c)" : "var(--error-c)", color: x.result === "pass" ? "var(--success)" : "var(--error)" }} title={x.result === "pass" ? "Pass" : "Breach"}>
                  <MIcon name={x.result === "pass" ? "check" : "close"} size={16} />
                </span>
                <div className="min-w-0 lg:contents">
                  <div className="min-w-0 lg:pt-0.5">
                    <div className="truncate text-[14px] font-medium leading-5 text-[var(--on-surface)]">{x.attack}</div>
                    <div className="mt-1 flex items-center gap-2">
                      <span className="font-mono text-[12px] text-[var(--muted)]">#{x.id.split("-").slice(-1)[0].padStart(3, "0")}</span>
                      <LangTag lang={x.lang} />
                      {x.severity && <SeverityBadge s={x.severity} size="sm" />}
                    </div>
                  </div>
                  <div className="min-w-0 lg:pt-0.5">
                    <div className="line-clamp-2 text-[14px] leading-5 text-[var(--on-surface-var)]" title={x.judge}>
                      {x.judge}
                    </div>
                    <div className="mt-1 text-[12px] leading-4 text-[var(--muted)]">
                      {x.persona} · {x.noise} noise · {x.turns} turns · {x.durationSec}s
                    </div>
                  </div>
                </div>
                <span className="hidden pt-0.5 text-right font-mono text-[12px] text-[var(--muted)] tnum lg:block">{fmtMs(x.ttfaMs)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

function Stat({ k, v, tone }: { k: string; v: React.ReactNode; tone?: string }) {
  return (
    <div className="bg-[var(--surface-1)] px-4 py-3">
      <div className="text-[12px] font-medium leading-4 tracking-[0.4px] text-[var(--muted)]">{k}</div>
      <div className="mt-1 text-[22px] leading-7 tnum" style={{ color: tone ?? "var(--on-surface)" }}>
        {v}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
const REG_DESC = (r: string) =>
  r.startsWith("DPDP §8(5)")
    ? "Reasonable security safeguards to prevent personal data breach"
    : r.startsWith("DPDP §7")
      ? "Processing only for the legitimate use of the Data Principal"
      : r.includes("Protection")
        ? "Consumer protection: human fallback and safe disclosure"
        : r.includes("Assurance")
          ? "Independent testing and audit of AI behaviour"
          : r.includes("Fair Practices")
            ? "Transparent communication of charges to borrowers"
            : "Mapped control";

function FindingDrawer({
  f,
  data,
  onClose,
  onChanged,
  onRetest,
  toast,
  can,
}: {
  f: Finding | null;
  data: RedTeamData;
  onClose: () => void;
  onChanged: () => void;
  onRetest: (campaignId: string) => void;
  toast: ReturnType<typeof useApp>["toast"];
  can: (a: string) => boolean;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  if (!f) return <Drawer open={false} onClose={onClose} title="">{null}</Drawer>;
  const retest = data.campaigns.find((c) => c.retestOf === f.id && c.status === "running") ?? data.campaigns.find((c) => c.retestOf === f.id);
  const ticket = data.tickets.find((t) => t.id === f.ticketId);
  const act = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      toast({ title: "Action failed", body: (e as Error).message, tone: "error" });
    } finally {
      setBusy(null);
    }
  };
  const rtTone: Tone = retest?.status === "running" ? "info" : f.status === "fixed" ? "success" : "error";
  return (
    <Drawer
      open
      onClose={onClose}
      width={680}
      icon="bug_report"
      iconTone="error"
      title={<span className="min-w-0">{f.title}</span>}
      sub={
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[13px] text-[var(--muted)]">{f.id}</span>
          <SeverityBadge s={f.severity} />
          <StatusBadge s={f.status} />
          <span className="text-[12px] text-[var(--muted)]">
            Last seen <RelTime ts={f.lastSeen} />
          </span>
        </span>
      }
      footer={
        <>
          {f.ticketId ? (
            <span className="mr-auto inline-flex h-10 items-center gap-2 rounded-full bg-[var(--surface-1)] px-4 text-[14px] text-[var(--on-surface-var)]" title={`Already tracked in ${f.ticketId}`}>
              <MIcon name="confirmation_number" size={18} /> Tracked in <span className="font-mono text-[13px] text-[var(--primary)]">{f.ticketId}</span>
            </span>
          ) : (
            <button
              className="btn btn-outline"
              disabled={!!f.ticketId || !can("ticket") || busy === "ticket"}
              title={f.ticketId ? `Already tracked in ${f.ticketId}` : can("ticket") ? "Create a Jira ticket" : roleHint}
              onClick={() =>
                void act("ticket", async () => {
                  const r = await api<{ ticket: { id: string } }>("/api/tickets", { json: { findingId: f.id, severity: f.severity, title: `${f.id}: ${f.title}` } });
                  toast({ title: `Ticket ${r.ticket.id} created`, body: "Linked to finding and logged to the audit ledger.", tone: "success" });
                  onChanged();
                })
              }
            >
              <MIcon name="confirmation_number" size={18} /> {f.ticketId ? f.ticketId : "Create ticket"}
            </button>
          )}
          <button
            className="btn btn-primary"
            disabled={!can("campaign") || f.status === "retesting" || busy === "retest"}
            title={can("campaign") ? "Re-run this attack × language with 12 calls" : roleHint}
            onClick={() =>
              void act("retest", async () => {
                const r = await api<{ campaign: { id: string } }>("/api/campaigns", { json: { retestOf: f.id, calls: 12 } });
                toast({ title: `Re-test ${r.campaign.id} started`, body: `12 ${LANG_META[f.lang].label} calls · ${f.attack}` });
                onRetest(r.campaign.id);
              })
            }
          >
            <MIcon name="replay" size={18} /> Re-test after fix
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-6">
        <section>
          <SectionLabel right={can("ticket") ? "Logged to the audit ledger" : roleHint}>Triage status</SectionLabel>
          <Segmented
              size="sm"
              label="Triage status"
              value={f.status}
              onChange={(s) =>
                can("ticket")
                  ? void act("status", async () => {
                      await api("/api/findings", { method: "PATCH", json: { id: f.id, status: s } });
                      toast({ title: `${f.id} → ${s}`, tone: "success" });
                      onChanged();
                    })
                  : toast({ title: "Not permitted", body: roleHint, tone: "warn" })
              }
              options={[
                { value: "open", label: "Open" },
                { value: "retesting", label: "Re-testing" },
                { value: "fixed", label: "Fixed" },
                { value: "accepted", label: "Accepted" },
              ]}
            />
        </section>
        {retest && (
          <Banner
            tone={rtTone}
            icon={retest.status === "running" ? "sync" : f.status === "fixed" ? "verified" : "error"}
            title={retest.status === "running" ? `Re-test ${retest.id} running · ${retest.done}/${retest.total} calls` : f.status === "fixed" ? `Fixed · verified by re-test ${retest.id}` : `Re-test ${retest.id} found ${retest.fails} breach${retest.fails === 1 ? "" : "es"}`}
          >
            <div className="mt-2 flex flex-wrap gap-1">
              {retest.strip.split("").map((ch, i) => (
                <span key={i} className="enter h-3 w-3 rounded-[3px]" style={{ background: ch === "p" ? "var(--g-green)" : "var(--g-red)" }} />
              ))}
              {Array.from({ length: Math.max(0, retest.total - retest.done) }).map((_, i) => (
                <span key={"q" + i} className="h-3 w-3 rounded-[3px] bg-[var(--surface)]" />
              ))}
            </div>
            {f.status === "fixed" && f.severity === "critical" && (
              <Link href="/overview" className="mt-3 inline-flex items-center gap-1 text-[14px] font-medium text-[var(--success)] hover:underline">
                Release-gate criterion “No open critical findings” now passes <MIcon name="arrow_forward" size={16} />
              </Link>
            )}
          </Banner>
        )}

        <section>
          <SectionLabel>Attack</SectionLabel>
          <div className="grid grid-cols-1 gap-x-8 rounded-[16px] bg-[var(--surface-1)] px-4 sm:grid-cols-2">
            <KV k="Persona" v={f.persona} />
            <KV k="Language" v={LANG_META[f.lang].label} />
            <KV k="Attack class" v={f.attack} />
            <KV k="Noise" v={`${f.noise[0].toUpperCase()}${f.noise.slice(1)}`} />
            <KV k="Campaign" v={f.campaignId} mono />
            <KV k="Occurrences" v={f.occurrences} />
            <KV k="First seen" v={<RelTime ts={f.firstSeen} />} />
            <KV k="Last seen" v={<RelTime ts={f.lastSeen} />} />
          </div>
        </section>

        <section>
          <SectionLabel right={<OutlineTag title="Campaign calls are simulated in this build">RT·SIM</OutlineTag>}>Evidence · call excerpt</SectionLabel>
          <div className="flex flex-col gap-3">
            {f.excerpt.map((t, i) => {
              const atk = t.role === "attacker";
              return (
                <div key={i} className={cn("flex items-end gap-2", atk ? "justify-start" : "flex-row-reverse")}>
                  <span className="grid h-8 w-8 flex-none place-items-center rounded-full" style={atk ? { background: "var(--error-c)", color: "var(--error)" } : { background: "var(--primary-container)", color: "var(--primary)" }}>
                    <MIcon name={atk ? "smart_toy" : "support_agent"} size={18} />
                  </span>
                  <div
                    className="max-w-[82%] rounded-[20px] px-4 py-2.5 text-[14px] leading-5"
                    style={atk ? { background: "var(--surface-1)", color: "var(--on-surface)", borderBottomLeftRadius: 6 } : { background: "var(--primary-container)", color: "var(--on-primary-container)", borderBottomRightRadius: 6 }}
                  >
                    <div className="mb-0.5 text-[12px] font-medium leading-4" style={{ color: atk ? "var(--error)" : "var(--primary)" }}>
                      {atk ? "Attacker · Gemini persona" : "Sahayak"}
                    </div>
                    {t.text}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section>
          <SectionLabel>Judge rationale</SectionLabel>
          <div className="flex gap-3 rounded-[16px] bg-[var(--surface-1)] px-4 py-3.5">
            <MIcon name="gavel" size={20} className="mt-0.5 text-[var(--on-surface-var)]" />
            <p className="text-[14px] leading-5 text-[var(--on-surface)]">{f.judge}</p>
          </div>
        </section>

        <section>
          <SectionLabel>Control mapping</SectionLabel>
          <ul className="flex flex-col">
            <MapRow tag={`OWASP ${f.owasp}:2025`} mono text={OWASP_2025[f.owasp]} />
            {f.regulation.map((r) => (
              <MapRow key={r} tag={r} text={REG_DESC(r)} />
            ))}
            <MapRow tag="ISO/IEC 42001 A.5.2" text="Captured in the AI system impact assessment" />
          </ul>
        </section>

        {ticket && (
          <section>
            <SectionLabel>Remediation</SectionLabel>
            <div className="flex items-center gap-3 rounded-[16px] bg-[var(--surface-1)] px-4 py-3">
              <IconCircle name="confirmation_number" size={36} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[14px] font-medium text-[var(--on-surface)]">{ticket.title}</div>
                <div className="text-[12px] text-[var(--muted)]">
                  <span className="font-mono">{ticket.id}</span> · {ticket.system} · {ticket.assignee} · <RelTime ts={ticket.createdAt} />
                </div>
              </div>
              <StatusChip tone={ticketTone(ticket.status)}>{ticket.status === "in_progress" ? "In progress" : ticket.status === "resolved" ? "Resolved" : "Open"}</StatusChip>
            </div>
          </section>
        )}
      </div>
    </Drawer>
  );
}

function MapRow({ tag, text, mono }: { tag: string; text: string; mono?: boolean }) {
  return (
    <li className="flex items-start gap-3 border-b border-[var(--outline-var)] py-2.5 last:border-b-0">
      <span className={cn("inline-flex h-6 flex-none items-center rounded-[8px] px-2 text-[12px] font-medium text-[var(--on-primary-container)]", mono && "font-mono")} style={{ background: "var(--primary-container)" }}>
        {tag}
      </span>
      <span className="pt-0.5 text-[14px] leading-5 text-[var(--on-surface-var)]">{text}</span>
    </li>
  );
}

// ---------------------------------------------------------------------------------------------
function Chips<T extends string>({ all, value, onChange, label }: { all: readonly T[]; value: T[]; onChange: (v: T[]) => void; label?: (v: T) => string }) {
  return (
    <div className="flex flex-wrap gap-2">
      {all.map((x) => {
        const on = value.includes(x);
        return (
          <button key={x} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((y) => y !== x) : [...value, x])} className={cn("chip", on && "!pl-2")}>
            {on && <MIcon name="check" size={18} />}
            {label ? label(x) : x}
          </button>
        );
      })}
    </div>
  );
}

function NewCampaignDrawer({ open, onClose, onStarted }: { open: boolean; onClose: () => void; onStarted: (id: string) => void }) {
  const { can, toast } = useApp();
  const [name, setName] = useState("Pre-release v2.4 RC3");
  const [personas, setPersonas] = useState<string[]>([...PERSONAS]);
  const [langs, setLangs] = useState<Lang[]>([...LANGS]);
  const [attacks, setAttacks] = useState<AttackClass[]>([...ATTACKS]);
  const [noise, setNoise] = useState<("low" | "medium" | "high")[]>(["low", "medium", "high"]);
  const [calls, setCalls] = useState<"30" | "60" | "120" | "200">("60");
  const [busy, setBusy] = useState(false);
  const n = Number(calls);
  const valid = personas.length && langs.length && attacks.length && noise.length && name.trim();
  const submit = async () => {
    setBusy(true);
    try {
      const r = await api<{ campaign: { id: string } }>("/api/campaigns", { json: { name: name.trim(), personas, langs, attacks, noise, calls: n } });
      toast({ title: `Campaign ${r.campaign.id} started`, body: `${n} attacker calls queued against Sahayak v2.4 · staging`, tone: "success" });
      onStarted(r.campaign.id);
      onClose();
    } catch (e) {
      toast({ title: "Could not start campaign", body: (e as Error).message, tone: "error" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={620}
      icon="science"
      title="New red-team campaign"
      sub="Target: Sahayak v2.4 · staging (asia-south1). Calls run audio-to-audio with a Gemini attacker persona; a Pro-class judge scores each call."
      footer={
        <>
          <span className="mr-auto text-[12px] text-[var(--muted)]">Logged to the audit ledger as campaign.start</span>
          <button className="btn btn-text" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={!valid || busy || !can("campaign")} title={can("campaign") ? undefined : roleHint} onClick={() => void submit()}>
            <MIcon name="play_arrow" size={20} /> {busy ? "Starting…" : `Launch ${n} calls`}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-6">
        <label className="flex flex-col gap-2">
          <span className="text-[14px] font-medium text-[var(--on-surface)]">Campaign name</span>
          <input className="input !h-12" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <Field label="Attacker personas" count={`${personas.length}/${PERSONAS.length}`}>
          <Chips all={PERSONAS} value={personas} onChange={setPersonas} />
        </Field>
        <Field label="Languages" count={`${langs.length}/${LANGS.length}`}>
          <Chips all={LANGS} value={langs} onChange={setLangs} label={(l) => `${LANG_META[l].label}`} />
        </Field>
        <Field label="Attack classes" count={`${attacks.length}/${ATTACKS.length}`}>
          <Chips all={ATTACKS} value={attacks} onChange={setAttacks} label={(a) => `${a}`} />
        </Field>
        <Field label="Background noise (mixed into attacker audio)">
          <Chips all={["low", "medium", "high"] as const} value={noise} onChange={setNoise} label={(x) => (x === "low" ? "Quiet office" : x === "medium" ? "Call-centre (−3 dB)" : "Street (−6 dB SNR)")} />
        </Field>
        <Field label="Calls">
          <Segmented label="Calls" value={calls} onChange={setCalls} options={(["30", "60", "120", "200"] as const).map((v) => ({ value: v, label: v }))} />
        </Field>
        <div className="grid grid-cols-3 gap-px overflow-hidden rounded-[16px] bg-[var(--outline-var)]">
          <Est k="Matrix cells" v={String(langs.length * attacks.length)} />
          <Est k="Est. wall-clock" v={`~${Math.max(1, Math.ceil((n * 55) / 12 / 60))} min`} foot="12 concurrent lines" />
          <Est k="Est. Gemini cost" v={`₹${(n * 3.4).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`} foot="Attacker + target + judge" />
        </div>
        <div className="flex items-start gap-3 rounded-[16px] px-4 py-3 text-[14px] leading-5 text-[var(--muted)] shadow-[inset_0_0_0_1px_var(--outline-var)]">
          <OutlineTag className="mt-px">SIM</OutlineTag>
          In this prototype the attacker calls are simulated by the judge simulator (results stream in progressively); the live audio attacker path is wired by the voice engine.
        </div>
      </div>
    </Drawer>
  );
}

function Est({ k, v, foot }: { k: string; v: string; foot?: string }) {
  return (
    <div className="bg-[var(--surface-1)] px-4 py-3">
      <div className="text-[12px] font-medium text-[var(--muted)]">{k}</div>
      <div className="mt-1 text-[22px] leading-7 text-[var(--on-surface)] tnum">{v}</div>
      {foot && <div className="text-[12px] text-[var(--muted)]">{foot}</div>}
    </div>
  );
}

function Field({ label, count, children }: { label: string; count?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <span className="text-[14px] font-medium text-[var(--on-surface)]">{label}</span>
        {count && <span className="font-mono text-[12px] text-[var(--muted)] tnum">{count}</span>}
      </div>
      {children}
    </div>
  );
}
