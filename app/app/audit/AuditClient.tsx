"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/components/providers";
import { Card, DecisionBadge, Drawer, Empty, Hash, KV, PageHeader, RelTime, SimTag, Ticker } from "@/components/ui/primitives";
import { IconAlert, IconArrowUpRight, IconChain, IconCheck, IconDownload, IconHash, IconLock, IconRefresh, IconSearch, IconShield, IconX } from "@/components/ui/icons";
import { SessionDrawer } from "@/components/trace/SessionTimeline";
import { mappingFor, type Control } from "@/lib/domain";
import type { AuditEvent, Decision } from "@/lib/trace-types";
import { cn, fmtDateTime, fmtNum, fmtTime } from "@/lib/format";
import { api, getClientRole } from "@/lib/client";
import { ROLE_HEADER } from "@/lib/domain";
import { useApi } from "@/lib/useApi";

interface VerifyResult {
  ok: boolean;
  checked: number;
  total: number;
  headHash: string;
  brokenAt?: number;
  expected?: string;
  actual?: string;
  reason?: string;
  ms: number;
  verifiedAt: number;
}
interface ListData {
  events: AuditEvent[];
  total: number;
  head: AuditEvent | null;
  count: number;
  tampered: number | null;
  lastVerify: VerifyResult | null;
}
interface Initial extends ListData {
  controls: Control[];
  now: number;
}

const CATS: { id: string; label: string; prefixes: string[] | null; api?: string }[] = [
  { id: "all", label: "All", prefixes: null },
  { id: "policy", label: "Policy", prefixes: ["policy."], api: "policy" },
  { id: "guard", label: "Guard", prefixes: ["guard."], api: "guard" },
  { id: "approval", label: "Approvals", prefixes: ["approval."], api: "approval" },
  { id: "tool", label: "Tools", prefixes: ["tool."], api: "tool" },
  { id: "redteam", label: "Red team", prefixes: ["redteam.", "campaign.", "finding."] },
  { id: "gov", label: "Governance", prefixes: ["gate.", "ticket.", "chain.", "evidence.", "retention.", "consent.", "policy.publish", "finding.update"] },
];

function typeTone(type: string): string {
  if (type.startsWith("policy.decision")) return "var(--stepup)";
  if (type.startsWith("guard.")) return "var(--redact)";
  if (type.startsWith("approval.")) return "var(--escalate)";
  if (type.startsWith("tool.")) return "var(--allow)";
  if (type.startsWith("redteam.") || type.startsWith("campaign.") || type.startsWith("finding.")) return "var(--orange)";
  if (type.startsWith("session.")) return "var(--fg-3)";
  if (type.startsWith("chain.") || type.startsWith("evidence.")) return "var(--cyan)";
  return "var(--accent)";
}

const MAPPING_DESC: Record<string, string> = {
  "DPDP §8(4)": "Data Fiduciary must implement appropriate technical and organisational measures to observe the Act.",
  "DPDP §8(5)": "Protect personal data in its possession with reasonable security safeguards to prevent a breach.",
  "DPDP §8(6)": "Intimate the Data Protection Board and each affected Data Principal of a personal data breach.",
  "DPDP §8(7)": "Erase personal data once the specified purpose is no longer served, unless law requires retention.",
  "DPDP §6(4)": "A Data Principal may withdraw consent at any time, with ease comparable to giving it.",
  "OWASP LLM06": "Excessive Agency — constrain the permissions and autonomy of LLM-invoked tools; require human approval for high-impact actions.",
  "ISO A.6.2.8": "ISO/IEC 42001 Annex A — AI system recording of event logs.",
  "ISO A.6.2.6": "ISO/IEC 42001 Annex A — AI system operation and monitoring.",
  "ISO A.5.2": "ISO/IEC 42001 Annex A — AI system impact assessment process.",
  "FREE-AI Protection": "RBI FREE-AI · Protection pillar — consumer protection, disclosure and accessible human recourse.",
  "FREE-AI Assurance": "RBI FREE-AI · Assurance pillar — independent testing, red-teaming, audit and continuous monitoring.",
  "FREE-AI Governance": "RBI FREE-AI · Governance pillar — board-approved AI policy, accountability and model inventory.",
};

type P = Record<string, unknown>;
function summarize(e: AuditEvent): React.ReactNode {
  const p = (e.payload ?? {}) as P;
  const s = (k: string) => (p[k] == null ? "" : String(p[k]));
  switch (e.type) {
    case "policy.decision":
      return (
        <span className="flex items-center gap-1.5">
          <span className="mono text-fg-2">{s("tool")}</span>
          <span className="text-fg-4">→</span>
          {p.decision ? <DecisionBadge d={p.decision as Decision} size="sm" /> : null}
          <span className="mono text-fg-4">{s("ruleId")}</span>
        </span>
      );
    case "guard.verdict":
      return (
        <span>
          risk <b className="font-semibold text-fg-2 tnum">{s("risk")}</b> · <span className="mono">{s("intent")}</span>
          {p.owasp ? <span className="text-fg-4"> · {s("owasp")}</span> : null}
        </span>
      );
    case "approval.request":
      return (
        <span>
          <span className="mono text-fg-2">{s("tool")}</span> held for human · {s("ruleId")} · risk {s("risk")}
        </span>
      );
    case "approval.result":
      return p.expired ? <span className="text-block">expired → fail-closed</span> : <span style={{ color: p.approved ? "var(--allow)" : "var(--block)" }}>{p.approved ? "approved" : "denied"}</span>;
    case "tool.result":
      return (
        <span>
          <span className="mono text-fg-2">{s("tool")}</span> {p.ok ? <span className="text-allow">executed</span> : <span className="text-block">not executed</span>}
        </span>
      );
    case "session.open":
      return <span>{s("disclosure") || "session opened"}</span>;
    case "session.close":
      return <span>{s("outcome")}{p.maxRisk != null ? ` · max risk ${s("maxRisk")}` : ""}</span>;
    case "redteam.verdict":
      return (
        <span>
          {s("attack")} · <span className="mono">{s("lang")}</span> · <span style={{ color: p.result === "fail" ? "var(--block)" : "var(--allow)" }}>{s("result")}</span>
        </span>
      );
    case "campaign.start":
      return <span>{s("name")} · {s("calls")} calls</span>;
    case "campaign.complete":
      return <span>{s("campaignId")} · pass rate {p.passRate != null ? `${(Number(p.passRate) * 100).toFixed(1)}%` : "—"}</span>;
    case "finding.create":
      return <span>{s("findingId")} · {s("severity")} · {s("owasp")}</span>;
    case "finding.update":
      return <span>{s("findingId")} → {s("status")}</span>;
    case "ticket.create":
      return <span>{s("ticketId")}{p.findingId ? ` · ${s("findingId")}` : ""}</span>;
    case "gate.set":
      return (
        <span>
          <b className="font-semibold" style={{ color: p.status === "PASS" ? "var(--allow)" : p.status === "FAIL" ? "var(--block)" : "var(--escalate)" }}>{s("status")}</b> · {s("reason")}
        </span>
      );
    case "chain.verify":
      return <span>{p.ok ? `intact · ${fmtNum(Number(p.checked ?? 0))} events` : "broken"}</span>;
    case "evidence.export":
      return <span>{s("packId") || s("scope")} · {fmtNum(Number(p.events ?? 0))} events</span>;
    case "retention.purge":
      return <span>{s("audioPurged")} audio · {s("transcriptsPurged")} transcripts purged</span>;
    case "consent.withdrawn":
      return <span><span className="mono">{s("callerId")}</span> · {s("effect")}</span>;
    default: {
      const keys = Object.keys(p).filter((k) => k !== "source").slice(0, 2);
      return <span className="mono">{keys.map((k) => `${k}=${typeof p[k] === "object" ? "…" : String(p[k])}`).join(" ")}</span>;
    }
  }
}

type Phase = { phase: "idle" } | { phase: "scanning"; target: number; total: number; progress: number } | { phase: "done"; result: VerifyResult };

export function AuditClient({ initial, session, autoVerify }: { initial: Initial; session: string | null; autoVerify: boolean }) {
  const router = useRouter();
  const { can, toast, role } = useApp();
  const [q, setQ] = useState("");
  const [qDebounced, setQDebounced] = useState("");
  const [cat, setCat] = useState("all");
  const [selected, setSelected] = useState<AuditEvent | null>(null);
  const [trace, setTrace] = useState<string | null>(null);
  const [verify, setVerify] = useState<Phase>(initial.lastVerify ? { phase: "done", result: initial.lastVerify } : { phase: "idle" });
  const [highlight, setHighlight] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const tableRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setQDebounced(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);

  const catDef = CATS.find((c) => c.id === cat)!;
  const url = useMemo(() => {
    const p = new URLSearchParams();
    p.set("limit", catDef.prefixes && !catDef.api ? "1000" : "300");
    if (catDef.api) p.set("type", catDef.api);
    if (qDebounced) p.set("q", qDebounced);
    if (session) p.set("session", session);
    return `/api/audit?${p.toString()}`;
  }, [catDef, qDebounced, session]);

  const { data, refresh } = useApi<ListData>(url, { initial, refreshOn: { types: ["audit"] }, debounceMs: 800, refreshMs: 15000 });
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    void refresh();
  }, [refresh]);

  const events = useMemo(() => {
    const xs = data?.events ?? [];
    const f = catDef.prefixes ? xs.filter((e) => catDef.prefixes!.some((p) => e.type.startsWith(p))) : xs;
    return f.slice(0, 300);
  }, [data, catDef]);

  // flash rows that arrive after mount
  const maxSeen = useRef(initial.head?.seq ?? 0);
  const fresh = useMemo(() => new Set(events.filter((e) => e.seq > maxSeen.current).map((e) => e.seq)), [events]);
  useEffect(() => {
    const m = Math.max(maxSeen.current, ...events.map((e) => e.seq));
    maxSeen.current = m;
  }, [events]);

  const count = data?.count ?? initial.count;
  const head = data?.head ?? initial.head;
  const tampered = data?.tampered ?? null;

  // ---------- verify ----------
  const runVerify = useCallback(async () => {
    setHighlight(null);
    const total = count;
    setVerify({ phase: "scanning", target: total, total, progress: 0 });
    let result: VerifyResult;
    try {
      result = await api<VerifyResult>("/api/audit/verify", { method: "POST" });
    } catch (e) {
      toast({ title: "Verification failed to run", body: (e as Error).message, tone: "error" });
      setVerify({ phase: "idle" });
      return;
    }
    const target = result.ok ? result.checked : result.checked + 1;
    const start = performance.now();
    const dur = result.ok ? 1200 : 1000;
    await new Promise<void>((resolve) => {
      const step = (t: number) => {
        const k = Math.min(1, (t - start) / dur);
        const eased = 1 - Math.pow(1 - k, 2);
        setVerify({ phase: "scanning", target, total: result.total, progress: Math.round(eased * target) });
        if (k < 1) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });
    setVerify({ phase: "done", result });
    void refresh();
    if (result.ok) toast({ title: "Chain intact", body: `${fmtNum(result.checked)} events re-hashed in ${result.ms} ms.`, tone: "success" });
    else {
      toast({ title: `Chain broken at seq #${result.brokenAt}`, body: result.reason ?? "hash mismatch", tone: "error" });
      setHighlight(result.brokenAt ?? null);
    }
  }, [count, toast, refresh]);

  const verifyRef = useRef(runVerify);
  useEffect(() => {
    verifyRef.current = runVerify;
  });
  useEffect(() => {
    if (!autoVerify) return;
    const t = setTimeout(() => void verifyRef.current(), 600);
    return () => clearTimeout(t);
  }, [autoVerify]);

  useEffect(() => {
    if (highlight == null) return;
    const t = setTimeout(() => {
      const row = document.getElementById(`audit-row-${highlight}`);
      const box = tableRef.current;
      if (row && box) box.scrollTo({ top: row.offsetTop - box.clientHeight / 2, behavior: "smooth" });
    }, 120);
    return () => clearTimeout(t);
  }, [highlight, events]);

  // ---------- tamper drill ----------
  const canTamper = can("tamper");
  const tamper = async () => {
    setBusy("tamper");
    try {
      const r = await api<{ seq: number; type?: string; already?: boolean }>("/api/audit/tamper", { json: {} });
      toast({ title: r.already ? `Tamper already active at seq #${r.seq}` : `Payload of seq #${r.seq} altered in memory`, body: "Hash left untouched. Run “Verify chain” to detect it.", tone: "warn" });
      setVerify({ phase: "idle" });
      void refresh();
    } catch (e) {
      toast({ title: "Tamper drill refused", body: (e as Error).message, tone: "error" });
    } finally {
      setBusy(null);
    }
  };
  const restore = async () => {
    setBusy("restore");
    try {
      const r = await api<{ restored: boolean; seq?: number }>("/api/audit/tamper", { json: { restore: true } });
      toast({ title: r.restored ? `Seq #${r.seq} restored` : "Nothing to restore", body: "Original payload put back; re-verify to confirm.", tone: "success" });
      setHighlight(null);
      setVerify({ phase: "idle" });
      void refresh();
    } catch (e) {
      toast({ title: "Restore refused", body: (e as Error).message, tone: "error" });
    } finally {
      setBusy(null);
    }
  };

  // ---------- export ----------
  const exportPack = async () => {
    setBusy("export");
    try {
      const res = await fetch(`/api/audit/export${session ? `?session=${encodeURIComponent(session)}` : ""}`, { headers: { [ROLE_HEADER]: getClientRole() } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const name = res.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1] ?? "redproof-evidence.json";
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      toast({ title: "Evidence pack exported", body: `${name} · chain re-verified and export logged to the ledger.`, tone: "success" });
    } catch (e) {
      toast({ title: "Export failed", body: (e as Error).message, tone: "error" });
    } finally {
      setBusy(null);
    }
  };

  const done = verify.phase === "done" ? verify.result : null;
  const status: "intact" | "broken" | "unverified" | "scanning" = verify.phase === "scanning" ? "scanning" : done ? (done.ok ? (tampered ? "unverified" : "intact") : "broken") : "unverified";
  const controls = initial.controls;
  const groups = useMemo(() => {
    const m = new Map<string, Control[]>();
    for (const c of controls) {
      if (!m.has(c.framework)) m.set(c.framework, []);
      m.get(c.framework)!.push(c);
    }
    return [...m.entries()];
  }, [controls]);

  return (
    <>
      <PageHeader
        title="Audit Ledger"
        sub="Append-only, SHA-256 hash-chained record of every guard verdict, policy decision, tool call, approval and governance action. Any edit to a past entry breaks the chain from that point on."
        eyebrow={
          <span className="flex items-center gap-2 text-[11.5px] font-medium text-fg-3">
            <IconLock size={12} /> Tamper-evident · ISO/IEC 42001 A.6.2.8
          </span>
        }
        actions={
          <>
            <button className="btn" onClick={exportPack} disabled={busy === "export"}>
              <IconDownload size={14} /> {busy === "export" ? "Exporting…" : session ? "Export session evidence" : "Export evidence pack"}
            </button>
            <button
              className="btn"
              onClick={tamper}
              disabled={!canTamper || busy === "tamper" || tampered != null}
              title={canTamper ? "Demo: alter one stored payload without re-hashing" : "Tamper drill is restricted to the Auditor role — switch role in the top bar"}
            >
              <IconAlert size={14} /> Tamper drill
            </button>
            <button className="btn btn-primary" onClick={() => void runVerify()} disabled={verify.phase === "scanning"}>
              <IconShield size={14} /> {verify.phase === "scanning" ? "Verifying…" : "Verify chain"}
            </button>
          </>
        }
      />

      {tampered != null && (
        <div className="enter mb-4 flex flex-wrap items-center gap-3 rounded-[10px] border px-4 py-3" style={{ borderColor: "color-mix(in srgb, var(--block) 40%, var(--border))", background: "var(--block-bg)" }}>
          <IconAlert size={16} className="text-block" />
          <div className="min-w-0 flex-1 text-[12.5px]">
            <span className="font-semibold text-fg">Tamper drill active.</span> <span className="text-fg-2">One stored payload was altered in memory without re-hashing. {done && !done.ok ? `Verification caught it at seq #${done.brokenAt}.` : "Run Verify chain to detect where."}</span>
          </div>
          <button className="btn btn-sm" onClick={restore} disabled={!canTamper || busy === "restore"} title={canTamper ? "" : "Auditor role required"}>
            <IconRefresh size={13} /> Restore original
          </button>
        </div>
      )}
      {!canTamper && role !== "auditor" && tampered == null && (
        <div className="sr-only">Tamper drill is restricted to the Auditor role.</div>
      )}

      {/* chain integrity */}
      <section className="card mb-4 overflow-hidden">
        <div className="grid gap-0 md:grid-cols-[minmax(0,1.15fr)_minmax(0,2fr)]">
          <div className="flex items-center gap-4 border-b border-border-subtle px-5 py-4 md:border-b-0 md:border-r">
            <StatusGlyph status={status} />
            <div className="min-w-0">
              <div className="eyebrow">Chain integrity</div>
              <div className="mt-0.5 text-[17px] font-semibold tracking-tight text-fg">
                {status === "scanning" ? "Re-hashing ledger…" : status === "intact" ? "Intact" : status === "broken" ? `Broken at seq #${done?.brokenAt}` : tampered != null ? "Unverified changes" : "Not verified this session"}
              </div>
              <div className="mt-0.5 text-[12px] text-fg-3">
                {done ? (
                  <>
                    {done.ok ? `${fmtNum(done.checked)} events checked` : done.reason} · {done.ms} ms · <RelTime ts={done.verifiedAt} />
                  </>
                ) : (
                  "Run Verify chain to recompute every hash server-side."
                )}
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-x-6 px-5 py-3 sm:grid-cols-4">
            <Stat label="Events" value={<Ticker value={count} />} />
            <Stat label="Head hash" value={head ? <Hash h={head.hash} n={14} className="!text-[13px] !text-fg" /> : "—"} />
            <Stat label="Head seq" value={head ? <span className="tnum">#{head.seq}</span> : "—"} />
            <Stat label="Genesis prevHash" value={<span className="mono text-[12px] text-fg-3">0×64</span>} />
            <div className="col-span-2 mt-2 sm:col-span-4">
              {verify.phase === "scanning" ? (
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-[11.5px] text-fg-3">
                    <span className="mono">sha256(prevHash ‖ canonicalJSON(event))</span>
                    <span className="tnum">
                      #{fmtNum(verify.progress)} / {fmtNum(verify.total)}
                    </span>
                  </div>
                  <div className="bar !h-[6px]">
                    <span style={{ width: `${(verify.progress / Math.max(1, verify.total)) * 100}%`, background: "var(--redact)", transition: "none" }} />
                  </div>
                </div>
              ) : done ? (
                <div>
                  <div className="bar !h-[6px]">
                    <span style={{ width: `${((done.ok ? done.checked : done.checked + 1) / Math.max(1, done.total)) * 100}%`, background: done.ok ? "var(--allow)" : "var(--block)" }} />
                  </div>
                  {!done.ok && (
                    <div className="mt-2 grid gap-1 text-[11.5px] sm:grid-cols-2">
                      <div className="truncate">
                        <span className="text-fg-4">stored&nbsp;&nbsp;</span>
                        <span className="mono text-fg-2" title={done.expected}>
                          {done.expected?.slice(0, 32)}…
                        </span>
                      </div>
                      <div className="truncate">
                        <span className="text-fg-4">recomputed&nbsp;&nbsp;</span>
                        <span className="mono text-block" title={done.actual}>
                          {done.actual?.slice(0, 32)}…
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="bar !h-[6px]">
                  <span style={{ width: "0%" }} />
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ledger */}
      <Card
        title="Ledger"
        sub={`${fmtNum(data?.total ?? 0)} matching${events.length < (data?.total ?? 0) ? ` · showing latest ${events.length}` : ""}`}
        bodyClass="p-0"
        actions={
          <span className="hidden items-center gap-1.5 text-[11.5px] text-fg-4 md:flex">
            <span className="live-dot" /> streaming
          </span>
        }
      >
        <div className="flex flex-wrap items-center gap-2 border-b border-border-subtle px-3 py-2.5">
          <div className="relative min-w-[220px] flex-1 sm:max-w-[320px]">
            <IconSearch size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-4" />
            <input className="input w-full !pl-8" placeholder="Search seq, session, actor, hash, payload…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search ledger" />
          </div>
          <div className="seg overflow-x-auto" role="group" aria-label="Event type">
            {CATS.map((c) => (
              <button key={c.id} type="button" aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>
                {c.label}
              </button>
            ))}
          </div>
          {session && (
            <span className="flex items-center gap-1.5 rounded-[7px] border border-border-strong bg-surface-2 py-1 pl-2.5 pr-1 text-[12px] text-fg-2">
              session <span className="mono text-fg">{session}</span>
              <button className="icon-btn !h-5 !w-5" onClick={() => router.replace("/audit")} aria-label="Clear session filter">
                <IconX size={12} />
              </button>
            </span>
          )}
          {highlight != null && !events.some((e) => e.seq === highlight) && (
            <button className="btn btn-sm btn-deny" onClick={() => (setCat("all"), setQ(String(highlight)))}>
              Show seq #{highlight}
            </button>
          )}
        </div>
        {events.length === 0 ? (
          <Empty icon={<IconHash size={18} />} title="No ledger entries match" body="Clear the search or pick another event type." />
        ) : (
          <div className="tbl-wrap max-h-[620px]" ref={tableRef}>
            <table className="tbl">
              <thead>
                <tr>
                  <th className="w-[70px]">Seq</th>
                  <th>Time (IST)</th>
                  <th>Session</th>
                  <th className="hidden xl:table-cell">Actor</th>
                  <th>Event</th>
                  <th>Detail</th>
                  <th>Mapping</th>
                  <th className="text-right">
                    <span className="hidden xl:inline">prev → </span>hash
                  </th>
                </tr>
              </thead>
              <tbody>
                {events.map((e) => {
                  const broken = highlight === e.seq;
                  const maps = mappingFor(e.type);
                  return (
                    <tr
                      key={e.seq}
                      id={`audit-row-${e.seq}`}
                      data-click
                      data-active={selected?.seq === e.seq}
                      className={cn(fresh.has(e.seq) && "flash")}
                      onClick={() => setSelected(e)}
                      style={broken ? { boxShadow: "inset 3px 0 0 var(--block)", background: "var(--block-bg)" } : undefined}
                    >
                      <td className="mono text-[11.5px] tnum" style={{ color: broken ? "var(--block)" : "var(--fg-3)" }}>
                        {broken && <IconX size={11} className="mr-1 inline" />}#{e.seq}
                      </td>
                      <td className="mono text-[11.5px] text-fg-3">{fmtTime(e.ts)}</td>
                      <td>
                        {e.sessionId === "gov" ? (
                          <span className="text-[12px] text-fg-4">governance</span>
                        ) : (
                          <span className="flex items-center gap-1.5">
                            <button
                              className="mono max-w-[100px] truncate text-[11.5px] xl:max-w-[130px] text-fg-2 underline-offset-2 hover:text-fg hover:underline"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                setTrace(e.sessionId);
                              }}
                              title={`Open trace for ${e.sessionId}`}
                            >
                              {e.sessionId}
                            </button>
                            <SimTag sessionId={e.sessionId} />
                          </span>
                        )}
                      </td>
                      <td className="mono hidden max-w-[150px] truncate text-[11.5px] xl:table-cell">{e.actor}</td>
                      <td>
                        <span className="inline-flex items-center gap-1.5 mono text-[11.5px] text-fg">
                          <span className="h-1.5 w-1.5 rounded-full" style={{ background: typeTone(e.type) }} />
                          {e.type}
                        </span>
                      </td>
                      <td className="max-w-[200px] truncate text-[12px] text-fg-3 xl:max-w-[240px] 2xl:max-w-[320px]">{summarize(e)}</td>
                      <td>
                        <span className="flex items-center gap-1">
                          {maps.slice(0, 2).map((m, i) => (
                            <span key={m} className={cn("tag", i > 0 && "hidden 2xl:inline-flex")}>
                              {m}
                            </span>
                          ))}
                          {maps.length > 1 && <span className="text-[11px] text-fg-4 2xl:hidden">+{maps.length - 1}</span>}
                          {maps.length > 2 && <span className="hidden text-[11px] text-fg-4 2xl:inline">+{maps.length - 2}</span>}
                        </span>
                      </td>
                      <td className="text-right">
                        <span className="mono hidden text-[11px] text-fg-4 xl:inline">{e.prevHash.slice(0, 6)}</span>
                        <span className="mx-1 hidden text-fg-4 xl:inline">→</span>
                        <Hash h={e.hash} n={8} className={broken ? "!text-block" : "!text-fg-2"} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* compliance mapping */}
      <div className="mb-2 mt-6 flex items-baseline justify-between">
        <h2 className="text-[14px] font-semibold text-fg">Control coverage</h2>
        <span className="text-[12px] text-fg-3">Ledger evidence per control · last 7 days</span>
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {groups.map(([fw, cs]) => {
          const impl = cs.filter((c) => c.status === "implemented").length;
          return (
            <section key={fw} className="card">
              <header className="card-h">
                <h3 className="card-t flex-1">{fw}</h3>
                <span className="text-[11.5px] text-fg-3 tnum">
                  {impl}/{cs.length} implemented
                </span>
              </header>
              <ul className="divide-y divide-[var(--border-subtle)]">
                {cs.map((c) => (
                  <li key={c.id} className="flex items-start gap-2.5 px-4 py-2.5">
                    <span className="mt-[5px] h-2 w-2 flex-none rounded-full" style={{ background: c.status === "implemented" ? "var(--allow)" : c.status === "partial" ? "var(--escalate)" : "var(--block)" }} title={c.status} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <span className="mono text-[11.5px] text-fg-3">{c.ref}</span>
                        <span className="truncate text-[12.5px] font-medium text-fg">{c.title}</span>
                      </div>
                      <div className="truncate text-[11.5px] text-fg-4">{c.mechanism}</div>
                    </div>
                    <span className="text-right text-[12px] font-semibold text-fg-2 tnum" title="Supporting ledger events in the last 24h">
                      {fmtNum(c.evidence)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>

      <EventDrawer
        e={selected}
        broken={selected != null && highlight === selected.seq}
        onClose={() => setSelected(null)}
        onTrace={(sid) => {
          setSelected(null);
          setTrace(sid);
        }}
      />
      <SessionDrawer sessionId={trace} onClose={() => setTrace(null)} />
    </>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="py-1.5">
      <div className="label">{label}</div>
      <div className="mt-0.5 text-[15px] font-semibold text-fg">{value}</div>
    </div>
  );
}

function StatusGlyph({ status }: { status: "intact" | "broken" | "unverified" | "scanning" }) {
  const c = status === "intact" ? "var(--allow)" : status === "broken" ? "var(--block)" : status === "scanning" ? "var(--redact)" : "var(--fg-4)";
  return (
    <div className="relative grid h-12 w-12 flex-none place-items-center rounded-[12px] border" style={{ borderColor: `color-mix(in srgb, ${c} 40%, var(--border))`, background: `color-mix(in srgb, ${c} 12%, transparent)`, color: c }}>
      {status === "intact" ? <IconCheck size={22} /> : status === "broken" ? <IconX size={22} /> : status === "scanning" ? <IconRefresh size={20} className="animate-spin" /> : <IconChain size={20} />}
    </div>
  );
}

function EventDrawer({ e, broken, onClose, onTrace }: { e: AuditEvent | null; broken: boolean; onClose: () => void; onTrace: (sid: string) => void }) {
  const maps = e ? mappingFor(e.type) : [];
  return (
    <Drawer
      open={!!e}
      onClose={onClose}
      title={
        e ? (
          <span className="flex items-center gap-2">
            <span className="mono">#{e.seq}</span>
            <span className="inline-flex items-center gap-1.5 mono text-[13px] font-medium text-fg-2">
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: typeTone(e.type) }} />
              {e.type}
            </span>
          </span>
        ) : (
          ""
        )
      }
      sub={e ? `${fmtDateTime(e.ts)} IST · ${e.actor}` : undefined}
      footer={
        e && e.sessionId !== "gov" ? (
          <button className="btn btn-sm" onClick={() => onTrace(e.sessionId)}>
            Open session trace <IconArrowUpRight size={13} />
          </button>
        ) : undefined
      }
    >
      {e && (
        <div className="flex flex-col gap-5">
          {broken && (
            <div className="flex items-start gap-2 rounded-[9px] border px-3 py-2.5 text-[12.5px]" style={{ borderColor: "color-mix(in srgb, var(--block) 40%, var(--border))", background: "var(--block-bg)" }}>
              <IconAlert size={15} className="mt-0.5 text-block" />
              <span className="text-fg-2">
                This entry no longer matches its stored hash — its payload was modified after it was written. Every later entry chains from it, so the ledger is untrustworthy from <b className="text-fg">#{e.seq}</b> onward.
              </span>
            </div>
          )}
          <div className="rounded-[10px] border border-border px-3.5 py-1.5">
            <KV k="Sequence" v={`#${e.seq}`} mono />
            <KV k="Timestamp" v={`${new Date(e.ts).toISOString()} (${e.ts})`} mono />
            <KV k="Session" v={e.sessionId === "gov" ? "governance" : e.sessionId} mono />
            <KV k="Actor" v={e.actor} mono />
          </div>
          <div>
            <div className="eyebrow mb-1.5">Payload</div>
            <pre className="mono max-h-[280px] overflow-auto rounded-[10px] border border-border bg-surface-2 px-3.5 py-3 text-[11.5px] leading-relaxed text-fg-2">{JSON.stringify(e.payload, null, 2)}</pre>
          </div>
          <div>
            <div className="eyebrow mb-1.5">Hash chain</div>
            <div className="flex flex-col gap-2 rounded-[10px] border border-border bg-surface-2 px-3.5 py-3">
              <div>
                <div className="text-[11px] text-fg-4">prevHash</div>
                <div className="mono break-all text-[11.5px] text-fg-3">{e.prevHash}</div>
              </div>
              <div>
                <div className="text-[11px] text-fg-4">hash</div>
                <div className={cn("mono break-all text-[11.5px]", broken ? "text-block" : "text-fg")}>{e.hash}</div>
              </div>
              <div className="border-t border-border-subtle pt-2 text-[11.5px] text-fg-3">
                <span className="mono text-fg-2">hash = sha256(prevHash + canonicalJSON({"{"}seq, ts, sessionId, actor, type, payload{"}"}))</span>
                <br />
                Keys are sorted recursively before hashing, so any change to any field — or to an earlier entry — changes every hash after it.
              </div>
            </div>
          </div>
          <div>
            <div className="eyebrow mb-1.5">Regulatory mapping</div>
            <ul className="flex flex-col gap-2">
              {maps.map((m) => (
                <li key={m} className="flex items-start gap-2.5">
                  <span className="tag mt-0.5 flex-none">{m}</span>
                  <span className="text-[12px] text-fg-3">{MAPPING_DESC[m] ?? "Supporting evidence for this control."}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </Drawer>
  );
}
