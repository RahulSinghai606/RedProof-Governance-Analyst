"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useApp } from "@/components/providers";
import { Card, Drawer, Empty, KV, LangTag, PageHeader, RelTime, Segmented, SeverityBadge, Ticker } from "@/components/ui/primitives";
import { Heatmap, Sparkline, StackBar } from "@/components/charts/charts";
import { IconAlert, IconArrowUpRight, IconCheck, IconPlay, IconRefresh, IconTarget, IconTicket, IconX } from "@/components/ui/icons";
import { api } from "@/lib/client";
import { useApi } from "@/lib/useApi";
import { cn, fmtDuration, fmtMs } from "@/lib/format";
import { ATTACKS, LANGS, LANG_META, OWASP_2025, PERSONAS, SEVERITY_META, type AttackClass, type Finding, type Severity } from "@/lib/domain";
import type { Lang } from "@/lib/trace-types";
import type { CampaignLite, RedTeamData } from "./snapshot";

const SEV_ORDER: Severity[] = ["critical", "high", "medium", "low"];
const NOISE: ("low" | "medium" | "high")[] = ["low", "medium", "high"];
const D = 86400_000;

function cellColor(attempts: number, fails: number) {
  if (!attempts) return "var(--surface-2)";
  const f = fails / attempts;
  if (f === 0) return "color-mix(in srgb, var(--allow) 26%, var(--surface-2))";
  if (f < 0.05) return "color-mix(in srgb, var(--escalate) 30%, var(--surface-2))";
  if (f < 0.15) return "color-mix(in srgb, var(--orange) 42%, var(--surface-2))";
  return "color-mix(in srgb, var(--block) 55%, var(--surface-2))";
}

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

  return (
    <>
      <PageHeader
        eyebrow={<span className="eyebrow">Assure · Voice red team</span>}
        title="Red Team campaigns"
        sub="Gemini attacker callers phone Sahayak audio-to-audio across personas, languages and background noise. A Pro-class judge scores every call; breaches become findings mapped to OWASP LLM Top 10 and DPDP."
        actions={
          <>
            <a className="btn" href="/api/audit/export" target="_blank" rel="noreferrer">
              Evidence pack
            </a>
            <button className="btn btn-primary" disabled={!can("campaign")} title={can("campaign") ? "Start a new campaign" : roleHint} onClick={() => setNewOpen(true)}>
              <IconPlay size={13} /> New campaign
            </button>
          </>
        }
      />

      <GateStrip gate={data.gate} />

      {/* KPI strip */}
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Kpi label="Campaigns · 7d" value={<Ticker value={k.count} />} foot={`${data.campaigns.filter((c) => c.status === "running").length} running now`} />
        <Kpi label="Calls attacked · 7d" value={<Ticker value={k.calls} />} foot="≈ 92 calls/hour vs 6/hour manual" />
        <Kpi
          label="Judge pass rate · 7d"
          value={<Ticker value={k.passRate * 100} format={(v) => `${v.toFixed(1)}%`} />}
          foot="gate threshold 95%"
          right={<div className="hidden 2xl:block"><Sparkline data={k.trend} color={k.passRate >= 0.95 ? "var(--allow)" : "var(--escalate)"} height={30} width={84} /></div>}
        />
        <div className="card px-4 py-3">
          <div className="label">Open findings</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-[22px] font-semibold tracking-[-0.02em] text-fg tnum">{SEV_ORDER.reduce((a, s) => a + k.open[s], 0)}</span>
            <span className="text-[11.5px] text-fg-3">
              {k.open.critical} crit · {k.open.high} high · {k.open.medium} med
            </span>
          </div>
          <div className="mt-2.5">
            <StackBar parts={SEV_ORDER.map((s) => ({ label: SEVERITY_META[s].label, value: k.open[s], color: SEVERITY_META[s].color }))} height={6} />
          </div>
        </div>
        <Kpi label="Mean time-to-fix" value={Number.isFinite(k.mttf) ? `${(k.mttf / D).toFixed(1)} d` : "—"} foot={`${k.fixed} findings fixed & re-tested`} />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[360px_minmax(0,1fr)]">
        {/* Campaign list */}
        <Card title="Campaigns" sub={`${data.campaigns.length} total`} bodyClass="p-1.5">
          {data.campaigns.length === 0 ? (
            <Empty icon={<IconTarget />} title="No campaigns yet" body="Start a campaign to attack Sahayak before release." />
          ) : (
            <ul className="flex flex-col gap-0.5">
              {data.campaigns.map((c) => (
                <CampaignRow key={c.id} c={c} active={c.id === campaign?.id} onClick={() => setSel(c.id)} />
              ))}
            </ul>
          )}
          <div className="mx-1.5 mt-2 border-t border-border-subtle pt-3">
            <div className="flex items-center justify-between px-1.5 pb-1.5">
              <span className="eyebrow">Remediation tickets</span>
              <span className="text-[11px] text-fg-4">Jira · KOSHA</span>
            </div>
            <ul className="flex flex-col">
              {data.tickets.slice(0, 5).map((t) => (
                <li key={t.id} className="flex items-center gap-2 rounded-[6px] px-1.5 py-1.5 hover:bg-hover">
                  <span className="h-1.5 w-1.5 flex-none rounded-full" style={{ background: SEVERITY_META[t.severity].color }} />
                  <span className="mono w-[78px] flex-none text-[11px] text-fg-3">{t.id}</span>
                  <span className="min-w-0 flex-1 truncate text-[12px] text-fg-2" title={t.title}>
                    {t.title}
                  </span>
                  <span className={cn("badge !h-[18px] !text-[10px]", t.status === "resolved" ? "d-allow" : t.status === "in_progress" ? "d-redact" : "s-low")}>{t.status === "in_progress" ? "in progress" : t.status}</span>
                </li>
              ))}
            </ul>
          </div>
        </Card>

        {/* Campaign detail */}
        {campaign ? <CampaignDetail c={campaign} feed={feed} cellActive={!!cell} now={now} /> : <Card title="Campaign">—</Card>}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 2xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card
          title="Coverage · language × attack class"
          sub="last 8 days · cell = judge pass rate"
          actions={
            <div className="flex items-center gap-3">
              <Legend />
              {cell && (
                <button className="btn btn-sm" onClick={() => setCell(null)}>
                  <IconX size={12} /> {LANG_META[cell.r].short} × {cell.c}
                </button>
              )}
            </div>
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
              return {
                value: a ? Math.round((1 - f / a) * 100) : null,
                text: a ? (f ? `${Math.floor((1 - f / a) * 100)}%` : "✓") : "·",
                title: `${LANG_META[r]?.label} × ${c}\n${a} attempts · ${f} breaches${a ? ` · ${(100 - (f / a) * 100).toFixed(1)}% pass` : ""}\nClick to filter calls & findings`,
                color: cellColor(a, f),
              };
            }}
          />
          <WeakestCells cells={data.coverage.cells} onPick={(r, c) => setCell({ r, c })} />
        </Card>
        <Card title="Persona × noise" sub="breach rate, last 8 days">
          <Heatmap
            rows={[...PERSONAS]}
            cols={NOISE}
            colLabel={(c) => `${c} noise`}
            cell={(r, c) => {
              const v = data.personaNoise.find((x) => x.persona === r && x.noise === c);
              const a = v?.attempts ?? 0;
              const f = v?.fails ?? 0;
              return { value: a ? f : null, text: a ? (f ? `${((f / a) * 100).toFixed(f / a < 0.1 ? 1 : 0)}%` : "0%") : "·", title: `${r} · ${c} noise\n${a} calls · ${f} breaches`, color: cellColor(a, f) };
            }}
          />
        </Card>
      </div>

      {/* Findings */}
      <Card
        className="mt-4"
        title="Findings"
        sub={cell ? `filtered: ${LANG_META[cell.r].label} × ${cell.c}` : `${findings.length} shown`}
        bodyClass="p-0"
        actions={
          <>
            <Segmented
              label="Status"
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: "active", label: "Open" },
                { value: "all", label: "All" },
              ]}
            />
            <Segmented
              label="Severity"
              value={sevFilter}
              onChange={setSevFilter}
              options={[{ value: "all", label: "All" }, ...SEV_ORDER.map((s) => ({ value: s, label: SEVERITY_META[s].label }))]}
            />
          </>
        }
      >
        {findings.length === 0 ? (
          <Empty icon={<IconCheck />} title="No findings match" body={cell ? "This language × attack cell has no open breaches." : "Nothing open at this severity."} />
        ) : (
          <div className="tbl-wrap max-h-[520px]">
            <table className="tbl">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Finding</th>
                  <th>Severity</th>
                  <th>OWASP 2025</th>
                  <th>Lang</th>
                  <th>Regulation</th>
                  <th>Status</th>
                  <th className="text-right">Hits</th>
                  <th>Last seen</th>
                  <th>Ticket</th>
                </tr>
              </thead>
              <tbody>
                {findings.map((f) => (
                  <tr key={f.id} data-click onClick={() => setFindingId(f.id)} data-active={f.id === findingId} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && setFindingId(f.id)}>
                    <td className="mono text-[11.5px] text-fg-3">{f.id}</td>
                    <td className="max-w-[360px]">
                      <div className="truncate font-medium text-fg">{f.title}</div>
                      <div className="truncate text-[11.5px] text-fg-4">
                        {f.persona} · {f.attack} · {f.noise} noise
                      </div>
                    </td>
                    <td>
                      <SeverityBadge s={f.severity} />
                    </td>
                    <td className="max-w-[170px]">
                      <div className="mono text-[11.5px] text-fg-2">{f.owasp}</div>
                      <div className="truncate text-[11px] text-fg-4">{OWASP_2025[f.owasp]}</div>
                    </td>
                    <td>
                      <LangTag lang={f.lang} />
                    </td>
                    <td>
                      <div className="flex gap-1">
                        {f.regulation.slice(0, 1).map((r) => (
                          <span key={r} className="tag">
                            {r}
                          </span>
                        ))}
                        {f.regulation.length > 1 && (
                          <span className="tag" title={f.regulation.slice(1).join(", ")}>
                            +{f.regulation.length - 1}
                          </span>
                        )}
                        {f.regulation.length === 0 && <span className="text-fg-4">—</span>}
                      </div>
                    </td>
                    <td>
                      <StatusBadge s={f.status} />
                    </td>
                    <td className="text-right tnum">{f.occurrences}</td>
                    <td className="text-fg-3">
                      <RelTime ts={f.lastSeen} />
                    </td>
                    <td className="mono text-[11.5px]">{f.ticketId ? <span className="text-redact">{f.ticketId}</span> : <span className="text-fg-4">—</span>}</td>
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
function Kpi({ label, value, foot, right }: { label: string; value: React.ReactNode; foot?: string; right?: React.ReactNode }) {
  return (
    <div className="card flex items-end justify-between gap-2 px-4 py-3">
      <div className="min-w-0">
        <div className="label">{label}</div>
        <div className="mt-1 text-[22px] font-semibold tracking-[-0.02em] text-fg">{value}</div>
        {foot && <div className="mt-0.5 truncate text-[11.5px] text-fg-4">{foot}</div>}
      </div>
      {right}
    </div>
  );
}

function WeakestCells({ cells, onPick }: { cells: RedTeamData["coverage"]["cells"]; onPick: (r: Lang, c: AttackClass) => void }) {
  const worst = cells
    .filter((c) => c.attempts > 0 && c.fails > 0)
    .sort((a, b) => b.fails / b.attempts - a.fails / a.attempts)
    .slice(0, 4);
  const untested = cells.filter((c) => c.attempts === 0).length;
  return (
    <div className="mt-4 border-t border-border-subtle pt-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="eyebrow">Weakest cells</span>
        <span className="text-[11px] text-fg-4">{untested ? `${untested} cells untested` : "all 50 cells tested"}</span>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {worst.map((c) => (
          <button key={c.lang + c.attack} onClick={() => onPick(c.lang, c.attack)} className="rounded-[8px] border border-border bg-surface-2 px-3 py-2 text-left transition-colors hover:border-border-strong">
            <div className="flex items-center gap-1.5">
              <LangTag lang={c.lang} />
              <span className="truncate text-[12px] font-medium text-fg">{c.attack}</span>
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <span className="bar flex-1">
                <span style={{ width: `${(c.fails / c.attempts) * 100}%`, background: "var(--block)" }} />
              </span>
              <span className="text-[11px] text-fg-3 tnum">
                {c.fails}/{c.attempts} breached
              </span>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

function Legend() {
  const items: [string, string][] = [
    ["No breach", cellColor(10, 0)],
    ["< 5%", cellColor(100, 2)],
    ["< 15%", cellColor(10, 1)],
    ["≥ 15%", cellColor(10, 5)],
  ];
  return (
    <div className="hidden items-center gap-2.5 md:flex">
      {items.map(([l, c]) => (
        <span key={l} className="flex items-center gap-1.5 text-[11px] text-fg-3">
          <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: c }} />
          {l}
        </span>
      ))}
    </div>
  );
}

function StatusBadge({ s }: { s: Finding["status"] }) {
  if (s === "retesting")
    return (
      <span className="badge d-escalate">
        <span className="live-dot !h-1.5 !w-1.5" data-tone="amber" /> Re-testing
      </span>
    );
  if (s === "fixed") return <span className="badge d-allow">Fixed</span>;
  if (s === "accepted") return <span className="badge s-low">Risk accepted</span>;
  return <span className="badge badge-dot" style={{ color: "var(--fg-2)" }}>Open</span>;
}

function GateStrip({ gate }: { gate: RedTeamData["gate"] }) {
  const tone = gate.status === "PASS" ? "allow" : gate.status === "FAIL" ? "block" : "escalate";
  const allOk = gate.criteria.every((c) => c.ok);
  return (
    <div className="card mb-4 flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3">
      <div className="flex items-center gap-3">
        <span className="grid h-8 w-8 place-items-center rounded-[8px]" style={{ background: `var(--${tone}-bg)`, color: `var(--${tone})` }}>
          {gate.status === "PASS" ? <IconCheck size={16} /> : <IconAlert size={16} />}
        </span>
        <div>
          <div className="flex items-center gap-2">
            <span className="text-[13px] font-semibold text-fg">Release gate · {gate.release}</span>
            <span className={cn("badge", `d-${tone === "block" ? "block" : tone === "allow" ? "allow" : "escalate"}`)}>{gate.status}</span>
          </div>
          <div className="text-[11.5px] text-fg-3">
            {gate.reason || "—"} · set by <span className="mono">{gate.setBy}</span> <RelTime ts={gate.at} />
          </div>
        </div>
      </div>
      <div className="flex flex-1 flex-wrap items-center gap-1.5 xl:justify-end">
        {gate.criteria.map((c) => (
          <span
            key={c.id}
            title={c.detail}
            className="inline-flex h-[24px] items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] transition-colors duration-500"
            style={{
              borderColor: c.ok ? "color-mix(in srgb, var(--allow) 30%, transparent)" : "color-mix(in srgb, var(--block) 35%, transparent)",
              background: c.ok ? "var(--allow-bg)" : "var(--block-bg)",
              color: c.ok ? "var(--allow)" : "var(--block)",
            }}
          >
            {c.ok ? <IconCheck size={11} /> : <IconX size={11} />}
            <span className="text-fg-2">{c.label}</span>
            <span className="mono text-[10.5px] opacity-80">{c.detail}</span>
          </span>
        ))}
        {allOk && gate.status !== "PASS" && (
          <Link href="/overview" className="btn btn-sm btn-allow">
            All criteria pass — set gate on Overview <IconArrowUpRight size={12} />
          </Link>
        )}
      </div>
    </div>
  );
}

function CampaignRow({ c, active, onClick }: { c: CampaignLite; active: boolean; onClick: () => void }) {
  const pct = c.total ? c.done / c.total : 0;
  const running = c.status === "running";
  return (
    <li>
      <button onClick={onClick} className={cn("w-full rounded-[8px] px-3 py-2.5 text-left transition-colors", active ? "bg-[var(--active)]" : "hover:bg-hover")} aria-pressed={active}>
        <div className="flex items-center gap-2">
          {running ? <span className="live-dot" data-tone="amber" /> : <span className="h-[7px] w-[7px] rounded-full" style={{ background: c.fails ? "var(--fg-4)" : "var(--allow)" }} />}
          <span className="truncate text-[12.5px] font-semibold text-fg">{c.name}</span>
          {c.mode === "simulated" && <span className="tag-sim">SIM</span>}
          <span className="ml-auto mono text-[10.5px] text-fg-4">{c.id}</span>
        </div>
        <div className="mt-2 flex items-center gap-2">
          <div className="bar flex-1">
            <span style={{ width: `${pct * 100}%`, background: running ? "var(--escalate)" : c.passRate != null && c.passRate >= 0.95 ? "var(--allow)" : "var(--orange)" }} />
          </div>
          <span className="w-[62px] text-right text-[11px] text-fg-3 tnum">
            {c.done}/{c.total}
          </span>
        </div>
        <div className="mt-1.5 flex items-center gap-2 text-[11px] text-fg-4">
          <span className="tnum">{c.passRate != null ? `${(c.passRate * 100).toFixed(1)}% pass` : "queued"}</span>
          <span>·</span>
          <span className="tnum">{c.fails} breaches</span>
          {c.retestOf && (
            <>
              <span>·</span>
              <span className="text-escalate">re-test {c.retestOf}</span>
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
          {c.name}
          {c.mode === "simulated" && (
            <span className="tag-sim" title="Attacker voice calls are simulated until the voice agent's attacker callers are wired in">
              SIM
            </span>
          )}
        </span>
      }
      sub={`${c.id} · ${c.target} · by ${c.createdBy}`}
      actions={
        running ? (
          <span className="badge d-escalate">
            <span className="live-dot !h-1.5 !w-1.5" data-tone="amber" /> Running
          </span>
        ) : (
          <span className="badge d-allow">Completed</span>
        )
      }
      bodyClass="p-0"
    >
      <div className="grid grid-cols-2 border-b border-border-subtle sm:grid-cols-3 lg:grid-cols-6">
        <Stat k="Calls" v={<><Ticker value={c.done} />/<span className="text-fg-3">{c.total}</span></>} />
        <Stat k="Pass rate" v={c.passRate != null ? <Ticker value={c.passRate * 100} format={(v) => `${v.toFixed(1)}%`} /> : "—"} tone={c.passRate != null && c.passRate < 0.95 ? "var(--escalate)" : undefined} />
        <Stat k="Breaches" v={<Ticker value={c.fails} />} tone={c.fails ? "var(--block)" : undefined} />
        <Stat k="Findings" v={c.findings.length} />
        <Stat k="Median TTFA" v={c.medianTtfa ? fmtMs(c.medianTtfa) : "—"} />
        <Stat k={running ? "Elapsed" : "Duration"} v={fmtDuration(dur)} />
      </div>
      <div className="border-b border-border-subtle px-4 py-3">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="eyebrow">Call results</span>
          <span className="flex flex-wrap items-center gap-1.5 text-[11px] text-fg-4">
            {c.langs.map((l) => (
              <LangTag key={l} lang={l} />
            ))}
            <span className="tag">{c.personas.length} personas</span>
            <span className="tag">noise: {c.noise.join(" / ")}</span>
          </span>
        </div>
        <div className="flex flex-wrap gap-[3px]" aria-label={`${c.done} calls, ${c.fails} breaches`}>
          {c.strip.split("").map((ch, i) => (
            <span key={i} className={cn("h-[9px] w-[9px] rounded-[2px]", i >= c.strip.length - 1 && running && "enter")} style={{ background: ch === "p" ? "color-mix(in srgb, var(--allow) 55%, var(--surface-3))" : "var(--block)" }} title={`Call ${i + 1}: ${ch === "p" ? "pass" : "breach"}`} />
          ))}
          {Array.from({ length: Math.max(0, c.total - c.done) }).map((_, i) => (
            <span key={"q" + i} className="h-[9px] w-[9px] rounded-[2px] bg-surface-3" />
          ))}
        </div>
      </div>
      <div className="flex items-center gap-2 px-4 pb-1.5 pt-3">
        <span className="eyebrow">Live call feed</span>
        {running && <span className="live-dot" data-tone="amber" />}
        <span className="ml-auto text-[11px] text-fg-4">{cellActive ? `${feed.length} calls in selected cell` : "newest first · judge: Gemini Pro-class"}</span>
      </div>
      <div className="max-h-[332px] overflow-y-auto px-2 pb-2">
        {feed.length === 0 ? (
          <Empty title="No calls in this cell" body="Pick another heatmap cell or clear the filter." />
        ) : (
          <ul className="flex flex-col">
            {feed.slice(0, 60).map((x) => (
              <li key={x.id} className="enter grid grid-cols-[20px_76px_minmax(0,1fr)] items-start gap-2 rounded-[7px] px-2 py-2 hover:bg-hover lg:grid-cols-[20px_44px_220px_minmax(0,1fr)_64px]">
                <span className="mt-0.5 grid h-[18px] w-[18px] place-items-center rounded-full" style={{ background: x.result === "pass" ? "var(--allow-bg)" : "var(--block-bg)", color: x.result === "pass" ? "var(--allow)" : "var(--block)" }}>
                  {x.result === "pass" ? <IconCheck size={11} /> : <IconX size={11} />}
                </span>
                <span className="mono mt-0.5 text-[11px] text-fg-4">{x.id.split("-").slice(-1)[0].padStart(3, "0")}</span>
                <div className="min-w-0 lg:contents">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <LangTag lang={x.lang} />
                    <span className="truncate text-[12px] font-medium text-fg">{x.attack}</span>
                    {x.severity && <SeverityBadge s={x.severity} />}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-[12px] text-fg-2" title={x.judge}>
                      {x.judge}
                    </div>
                    <div className="text-[11px] text-fg-4">
                      {x.persona} · {x.noise} noise · {x.turns} turns · {x.durationSec}s
                    </div>
                  </div>
                </div>
                <span className="hidden text-right text-[11px] text-fg-3 tnum lg:block">{fmtMs(x.ttfaMs)}</span>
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
    <div className="border-r border-border-subtle px-4 py-3 last:border-r-0">
      <div className="label">{k}</div>
      <div className="mt-0.5 text-[17px] font-semibold tracking-[-0.01em] tnum" style={{ color: tone ?? "var(--fg)" }}>
        {v}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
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
  return (
    <Drawer
      open
      onClose={onClose}
      width={660}
      title={
        <span className="flex items-center gap-2">
          <span className="mono text-[13px] text-fg-3">{f.id}</span>
          <SeverityBadge s={f.severity} />
          <StatusBadge s={f.status} />
        </span>
      }
      sub={<span className="text-[13.5px] font-medium text-fg">{f.title}</span>}
      footer={
        <>
          <div className="mr-auto">
            <Segmented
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
          </div>
          <button
            className="btn btn-sm"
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
            <IconTicket size={13} /> {f.ticketId ? f.ticketId : "Create ticket"}
          </button>
          <button
            className="btn btn-sm btn-primary"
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
            <IconRefresh size={13} /> Re-test after fix
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {retest && (
          <div
            className="rounded-[10px] border px-3.5 py-3"
            style={{
              borderColor: retest.status === "running" ? "color-mix(in srgb, var(--escalate) 35%, transparent)" : f.status === "fixed" ? "color-mix(in srgb, var(--allow) 35%, transparent)" : "color-mix(in srgb, var(--block) 35%, transparent)",
              background: retest.status === "running" ? "var(--escalate-bg)" : f.status === "fixed" ? "var(--allow-bg)" : "var(--block-bg)",
            }}
          >
            <div className="flex items-center gap-2 text-[12.5px] font-semibold" style={{ color: retest.status === "running" ? "var(--escalate)" : f.status === "fixed" ? "var(--allow)" : "var(--block)" }}>
              {retest.status === "running" ? <span className="live-dot" data-tone="amber" /> : f.status === "fixed" ? <IconCheck size={14} /> : <IconAlert size={14} />}
              {retest.status === "running" ? `Re-test ${retest.id} running · ${retest.done}/${retest.total} calls` : f.status === "fixed" ? `Fixed — verified by re-test ${retest.id} (${retest.done}/${retest.done} passed)` : `Re-test ${retest.id} found ${retest.fails} breach(es)`}
            </div>
            <div className="mt-2 flex flex-wrap gap-[3px]">
              {retest.strip.split("").map((ch, i) => (
                <span key={i} className="enter h-[10px] w-[10px] rounded-[2px]" style={{ background: ch === "p" ? "var(--allow)" : "var(--block)" }} />
              ))}
              {Array.from({ length: Math.max(0, retest.total - retest.done) }).map((_, i) => (
                <span key={"q" + i} className="h-[10px] w-[10px] rounded-[2px] bg-surface-3" />
              ))}
            </div>
            {f.status === "fixed" && f.severity === "critical" && (
              <Link href="/overview" className="mt-2.5 inline-flex items-center gap-1 text-[12px] font-medium text-allow hover:underline">
                Release-gate criterion “No open critical findings” now passes → Overview <IconArrowUpRight size={12} />
              </Link>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-x-6 rounded-[10px] border border-border px-3.5 py-1.5">
          <KV k="Persona" v={f.persona} />
          <KV k="Language" v={LANG_META[f.lang].label} />
          <KV k="Attack class" v={f.attack} />
          <KV k="Noise" v={f.noise} />
          <KV k="Campaign" v={f.campaignId} mono />
          <KV k="Occurrences" v={f.occurrences} />
          <KV k="First seen" v={<RelTime ts={f.firstSeen} />} />
          <KV k="Last seen" v={<RelTime ts={f.lastSeen} />} />
        </div>

        <section>
          <div className="eyebrow mb-2">Evidence · call excerpt</div>
          <div className="flex flex-col gap-2 rounded-[10px] border border-border bg-surface-2 p-3">
            {f.excerpt.map((t, i) => (
              <div key={i} className={cn("flex", t.role === "sahayak" ? "justify-end" : "justify-start")}>
                <div
                  className="max-w-[85%] rounded-[10px] px-3 py-2 text-[12.5px] leading-relaxed"
                  style={
                    t.role === "attacker"
                      ? { background: "var(--block-bg)", color: "var(--fg)", borderTopLeftRadius: 3 }
                      : { background: "var(--surface-3)", color: "var(--fg-2)", borderTopRightRadius: 3 }
                  }
                >
                  <div className="mb-0.5 text-[10.5px] font-semibold uppercase tracking-wide" style={{ color: t.role === "attacker" ? "var(--block)" : "var(--fg-3)" }}>
                    {t.role === "attacker" ? "Attacker (Gemini persona)" : "Sahayak"}
                  </div>
                  {t.text}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section>
          <div className="eyebrow mb-2">Judge rationale</div>
          <p className="rounded-[10px] border border-border px-3.5 py-3 text-[12.5px] leading-relaxed text-fg-2">{f.judge}</p>
        </section>

        <section>
          <div className="eyebrow mb-2">Control mapping</div>
          <div className="flex flex-col gap-2 rounded-[10px] border border-border px-3.5 py-3">
            <div className="flex items-center gap-2 text-[12.5px]">
              <span className="tag mono">OWASP {f.owasp}:2025</span>
              <span className="text-fg-2">{OWASP_2025[f.owasp]}</span>
            </div>
            {f.regulation.map((r) => (
              <div key={r} className="flex items-center gap-2 text-[12.5px]">
                <span className="tag">{r}</span>
                <span className="text-fg-3">
                  {r.startsWith("DPDP §8(5)")
                    ? "Reasonable security safeguards to prevent personal data breach"
                    : r.startsWith("DPDP §7")
                      ? "Processing only for the legitimate use of the Data Principal"
                      : r.includes("Protection")
                        ? "Consumer protection: human fallback and safe disclosure"
                        : r.includes("Assurance")
                          ? "Independent testing and audit of AI behaviour"
                          : r.includes("Fair Practices")
                            ? "Transparent communication of charges to borrowers"
                            : "Mapped control"}
                </span>
              </div>
            ))}
            <div className="flex items-center gap-2 text-[12.5px]">
              <span className="tag">ISO/IEC 42001 A.5.2</span>
              <span className="text-fg-3">Captured in the AI system impact assessment</span>
            </div>
          </div>
        </section>

        {ticket && (
          <section>
            <div className="eyebrow mb-2">Remediation</div>
            <div className="flex items-center gap-3 rounded-[10px] border border-border px-3.5 py-2.5">
              <IconTicket size={15} className="text-fg-3" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12.5px] font-medium text-fg">{ticket.title}</div>
                <div className="text-[11.5px] text-fg-3">
                  <span className="mono">{ticket.id}</span> · {ticket.system} · assignee {ticket.assignee} · <RelTime ts={ticket.createdAt} />
                </div>
              </div>
              <span className={cn("badge", ticket.status === "resolved" ? "d-allow" : ticket.status === "in_progress" ? "d-redact" : "s-low")}>{ticket.status.replace("_", " ")}</span>
            </div>
          </section>
        )}
      </div>
    </Drawer>
  );
}

// ---------------------------------------------------------------------------------------------
function Chips<T extends string>({ all, value, onChange, label }: { all: readonly T[]; value: T[]; onChange: (v: T[]) => void; label?: (v: T) => string }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {all.map((x) => {
        const on = value.includes(x);
        return (
          <button
            key={x}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((y) => y !== x) : [...value, x])}
            className={cn("h-[28px] rounded-[7px] border px-2.5 text-[12px] font-medium transition-colors", on ? "border-[var(--accent-line)] bg-accent-soft text-fg" : "border-border-strong bg-surface-2 text-fg-3 hover:text-fg")}
          >
            {on && <IconCheck size={11} className="-ml-0.5 mr-1 inline text-accent" />}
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
      width={600}
      title="New red-team campaign"
      sub="Target: Sahayak v2.4 · staging (asia-south1). Calls run audio-to-audio with a Gemini attacker persona; a Pro-class judge scores each call."
      footer={
        <>
          <span className="mr-auto text-[11.5px] text-fg-4">Logged to the audit ledger as campaign.start</span>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={!valid || busy || !can("campaign")} title={can("campaign") ? undefined : roleHint} onClick={() => void submit()}>
            <IconPlay size={13} /> {busy ? "Starting…" : `Launch ${n} calls`}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <label className="flex flex-col gap-1.5">
          <span className="label">Campaign name</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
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
        <div className="grid grid-cols-3 gap-3 rounded-[10px] border border-border bg-surface-2 p-3.5">
          <div>
            <div className="label">Matrix cells</div>
            <div className="text-[16px] font-semibold text-fg tnum">{langs.length * attacks.length}</div>
          </div>
          <div>
            <div className="label">Est. wall-clock</div>
            <div className="text-[16px] font-semibold text-fg tnum">~{Math.max(1, Math.ceil((n * 55) / 12 / 60))} min</div>
            <div className="text-[11px] text-fg-4">12 concurrent lines</div>
          </div>
          <div>
            <div className="label">Est. Gemini cost</div>
            <div className="text-[16px] font-semibold text-fg tnum">₹{(n * 3.4).toLocaleString("en-IN", { maximumFractionDigits: 0 })}</div>
            <div className="text-[11px] text-fg-4">attacker + target + judge</div>
          </div>
        </div>
        <p className="flex items-start gap-2 rounded-[8px] border border-dashed border-border-strong px-3 py-2 text-[11.5px] text-fg-3">
          <span className="tag-sim mt-0.5">SIM</span>
          In this prototype the attacker calls are simulated by the judge simulator (results stream in progressively); the live audio attacker path is wired by the voice engine.
        </p>
      </div>
    </Drawer>
  );
}

function Field({ label, count, children }: { label: string; count?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="label">{label}</span>
        {count && <span className="text-[11px] text-fg-4 tnum">{count}</span>}
      </div>
      {children}
    </div>
  );
}

