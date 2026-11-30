"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/components/providers";
import { Banner, Card, CopyButton, DecisionBadge, Drawer, Empty, Hash, IconCircle, KV, OutlineTag, PageHeader, RelTime, SectionLabel, Segmented, SimTag, StatusChip, Ticker, type Tone } from "@/components/ui/primitives";
import { MIcon } from "@/components/ui/MIcon";
import { SessionDrawer } from "@/components/trace/SessionTimeline";
import { mappingFor, type Control } from "@/lib/domain";
import type { AuditEvent, Decision } from "@/lib/trace-types";
import type { MaterialIconName } from "@/lib/material-icons";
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
  if (type.startsWith("policy.decision")) return "var(--tertiary)";
  if (type.startsWith("guard.")) return "var(--g-blue)";
  if (type.startsWith("approval.")) return "var(--g-yellow)";
  if (type.startsWith("tool.")) return "var(--g-green)";
  if (type.startsWith("redteam.") || type.startsWith("campaign.") || type.startsWith("finding.")) return "var(--g-red)";
  if (type.startsWith("session.")) return "var(--outline)";
  if (type.startsWith("chain.") || type.startsWith("evidence.")) return "var(--cyan)";
  return "var(--primary)";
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

const fwIcon = (fw: string): MaterialIconName => (fw.startsWith("RBI") ? "gavel" : fw.startsWith("DPDP") ? "admin_panel_settings" : fw.startsWith("OWASP") ? "security" : fw.startsWith("ISO") ? "verified" : "policy");

const C2 = "text-[var(--on-surface-var)]";
const C4 = "text-[var(--faint)]";

type P = Record<string, unknown>;
function summarize(e: AuditEvent): React.ReactNode {
  const p = (e.payload ?? {}) as P;
  const s = (k: string) => (p[k] == null ? "" : String(p[k]));
  switch (e.type) {
    case "policy.decision":
      return (
        <span className="flex items-center gap-2">
          <span className={cn("font-mono text-[12px]", C2)}>{s("tool")}</span>
          <MIcon name="arrow_forward" size={14} className={C4} />
          {p.decision ? <DecisionBadge d={p.decision as Decision} size="sm" /> : null}
          <span className={cn("font-mono text-[12px]", C4)}>{s("ruleId")}</span>
        </span>
      );
    case "guard.verdict":
      return (
        <span>
          risk <b className="font-medium text-[var(--on-surface)] tnum">{s("risk")}</b> · <span className="font-mono text-[12px]">{s("intent")}</span>
          {p.owasp ? <span className={C4}> · {s("owasp")}</span> : null}
        </span>
      );
    case "approval.request":
      return (
        <span>
          <span className={cn("font-mono text-[12px]", C2)}>{s("tool")}</span> held for human · {s("ruleId")} · risk {s("risk")}
        </span>
      );
    case "approval.result":
      return p.expired ? <span className="text-[var(--error)]">expired → fail-closed</span> : <span style={{ color: p.approved ? "var(--success)" : "var(--error)" }}>{p.approved ? "approved" : "denied"}</span>;
    case "tool.result":
      return (
        <span>
          <span className={cn("font-mono text-[12px]", C2)}>{s("tool")}</span> {p.ok ? <span className="text-[var(--success)]">executed</span> : <span className="text-[var(--error)]">not executed</span>}
        </span>
      );
    case "session.open":
      return <span>{s("disclosure") || "session opened"}</span>;
    case "session.close":
      return <span>{s("outcome")}{p.maxRisk != null ? ` · max risk ${s("maxRisk")}` : ""}</span>;
    case "redteam.verdict":
      return (
        <span>
          {s("attack")} · <span className="font-mono text-[12px]">{s("lang")}</span> · <span style={{ color: p.result === "fail" ? "var(--error)" : "var(--success)" }}>{s("result")}</span>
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
          <b className="font-medium" style={{ color: p.status === "PASS" ? "var(--success)" : p.status === "FAIL" ? "var(--error)" : "var(--warning)" }}>{s("status")}</b> · {s("reason")}
        </span>
      );
    case "chain.verify":
      return <span>{p.ok ? `intact · ${fmtNum(Number(p.checked ?? 0))} events` : "broken"}</span>;
    case "evidence.export":
      return <span>{s("packId") || s("scope")} · {fmtNum(Number(p.events ?? 0))} events</span>;
    case "retention.purge":
      return <span>{s("audioPurged")} audio · {s("transcriptsPurged")} transcripts purged</span>;
    case "consent.withdrawn":
      return <span><span className="font-mono text-[12px]">{s("callerId")}</span> · {s("effect")}</span>;
    default: {
      const keys = Object.keys(p).filter((k) => k !== "source").slice(0, 2);
      return <span className="font-mono text-[12px]">{keys.map((k) => `${k}=${typeof p[k] === "object" ? "…" : String(p[k])}`).join(" ")}</span>;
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
        title="Audit ledger"
        sub="Append-only, SHA-256 hash-chained record of every guard verdict, policy decision, tool call, approval and governance action. Any edit to a past entry breaks the chain from that point on."
        eyebrow={
          <>
            <MIcon name="lock" size={16} /> Assure · Tamper-evident · ISO/IEC 42001 A.6.2.8
          </>
        }
        actions={
          <>
            <button className="btn btn-outline" onClick={exportPack} disabled={busy === "export"}>
              <MIcon name="download" size={18} /> {busy === "export" ? "Exporting…" : session ? "Export session evidence" : "Export evidence pack"}
            </button>
            <button className="btn btn-primary" onClick={() => void runVerify()} disabled={verify.phase === "scanning"}>
              <MIcon name={verify.phase === "scanning" ? "sync" : "verified_user"} size={18} className={verify.phase === "scanning" ? "animate-spin" : undefined} /> {verify.phase === "scanning" ? "Verifying…" : "Verify chain"}
            </button>
          </>
        }
      />

      {tampered != null && (
        <Banner
          tone="warning"
          icon="science"
          className="enter mb-4"
          title={
            <span className="flex flex-wrap items-center gap-2">
              Tamper drill active <OutlineTag>DRILL</OutlineTag>
            </span>
          }
          actions={
            <button className="btn btn-outline" onClick={restore} disabled={!canTamper || busy === "restore"} title={canTamper ? "" : "Auditor role required"}>
              <MIcon name="replay" size={18} /> Restore original
            </button>
          }
        >
          One stored payload was changed in memory without re-hashing. {done && !done.ok ? `Verification caught it at seq #${done.brokenAt}.` : "Run Verify chain to detect where."}
        </Banner>
      )}
      {!canTamper && role !== "auditor" && tampered == null && <div className="sr-only">Tamper drill is restricted to the Auditor role.</div>}

      {/* chain integrity + drill */}
      <div className="mb-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <IntegrityCard status={status} verify={verify} done={done} count={count} head={head} tampered={tampered} onShow={(seq) => (setCat("all"), setQ(String(seq)))} showVisible={highlight != null && events.some((e) => e.seq === highlight)} />
        <Card
          title={
            <span className="flex items-center gap-2">
              Tamper simulation <OutlineTag title="A controlled exercise — not a real incident">DRILL</OutlineTag>
            </span>
          }
          sub="Proves the ledger detects edits"
          icon="science"
          iconTone="warning"
          bodyClass="flex flex-col px-6 pb-6 pt-2"
        >
          <p className="text-[14px] leading-5 text-[var(--on-surface-var)]">Alters one stored payload in memory without re-hashing it. Verify chain must then pinpoint the exact entry. Restore puts the original back.</p>
          <div className="mt-auto flex flex-wrap items-center gap-2 pt-5">
            {tampered == null ? (
              <button className="btn btn-danger" onClick={tamper} disabled={!canTamper || busy === "tamper" || tampered != null} title={canTamper ? "Demo: alter one stored payload without re-hashing" : "Tamper drill is restricted to the Auditor role — switch role in the account menu"}>
                <MIcon name="edit_note" size={18} /> {busy === "tamper" ? "Altering…" : "Run tamper drill"}
              </button>
            ) : (
              <button className="btn btn-outline" onClick={restore} disabled={!canTamper || busy === "restore"} title={canTamper ? "" : "Auditor role required"}>
                <MIcon name="replay" size={18} /> Restore original
              </button>
            )}
            {!canTamper && (
              <StatusChip tone="neutral" icon="lock" title="Switch persona to Meera Nair (Auditor) from the account menu">
                Auditor only
              </StatusChip>
            )}
          </div>
        </Card>
      </div>

      {/* ledger */}
      <Card
        title="Ledger"
        sub={`${fmtNum(data?.total ?? 0)} matching${events.length < (data?.total ?? 0) ? ` · showing latest ${events.length}` : ""}`}
        icon="receipt_long"
        bodyClass="pb-2"
        actions={
          <span className="hidden items-center gap-2 text-[12px] text-[var(--muted)] md:flex">
            <span className="live-dot" /> Streaming
          </span>
        }
      >
        <div className="flex flex-wrap items-center gap-3 px-6 pb-4 pt-1">
          <div className="relative min-w-[220px] flex-1 sm:max-w-[360px]">
            <MIcon name="search" size={20} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
            <input className="input !h-10 w-full !rounded-[28px] !pl-11" placeholder="Search seq, session, actor, hash, payload…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search ledger" />
          </div>
          <Segmented size="sm" label="Event type" value={cat} onChange={setCat} options={CATS.map((c) => ({ value: c.id, label: c.label }))} />
          {session && (
            <span className="chip !pr-1.5" aria-pressed="true">
              Session <span className="font-mono text-[12px]">{session}</span>
              <button className="grid h-6 w-6 place-items-center rounded-full hover:bg-[var(--state-hover)]" onClick={() => router.replace("/audit")} aria-label="Clear session filter">
                <MIcon name="close" size={16} />
              </button>
            </span>
          )}
          {highlight != null && !events.some((e) => e.seq === highlight) && (
            <button className="btn btn-sm btn-danger" onClick={() => (setCat("all"), setQ(String(highlight)))}>
              <MIcon name="search" size={16} /> Show seq #{highlight}
            </button>
          )}
        </div>
        {events.length === 0 ? (
          <Empty iconName="tag" title="No ledger entries match" body="Clear the search or pick another event type." />
        ) : (
          <div className="tbl-wrap max-h-[620px] border-t border-[var(--outline-var)]" ref={tableRef}>
            <table className="tbl">
              <thead>
                <tr>
                  <th className="w-[84px] !pl-6">Seq</th>
                  <th>Time (IST)</th>
                  <th>Session</th>
                  <th className="hidden 2xl:table-cell">Actor</th>
                  <th>Event</th>
                  <th>Detail</th>
                  <th>Mapping</th>
                  <th className="!pr-6 text-right">
                    <span className="hidden 2xl:inline">prev → </span>hash
                  </th>
                </tr>
              </thead>
              <tbody>
                {events.map((e) => {
                  const broken = highlight === e.seq;
                  const maps = mappingFor(e.type);
                  return (
                    <tr key={e.seq} id={`audit-row-${e.seq}`} data-click data-active={selected?.seq === e.seq} className={cn(fresh.has(e.seq) && "flash")} onClick={() => setSelected(e)}>
                      <td className="!pl-6 font-mono text-[12px] tnum" style={broken ? { color: "var(--error)", background: "var(--error-c)", boxShadow: "inset 4px 0 0 var(--g-red)" } : { color: "var(--muted)" }}>
                        <span className="inline-flex items-center gap-1">
                          {broken && <MIcon name="error" size={16} fill />}#{e.seq}
                        </span>
                      </td>
                      <td className="font-mono text-[12px] text-[var(--muted)]" style={broken ? { background: "var(--error-c)" } : undefined}>
                        {fmtTime(e.ts)}
                      </td>
                      <td style={broken ? { background: "var(--error-c)" } : undefined}>
                        {e.sessionId === "gov" ? (
                          <span className="inline-flex items-center gap-1.5 text-[12px] text-[var(--muted)]">
                            <MIcon name="admin_panel_settings" size={16} /> Governance
                          </span>
                        ) : (
                          <span className="flex items-center gap-1.5">
                            <button
                              className="max-w-[110px] truncate font-mono text-[12px] text-[var(--primary)] underline-offset-2 hover:underline xl:max-w-[140px]"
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
                      <td className="hidden max-w-[160px] truncate font-mono text-[12px] 2xl:table-cell" style={broken ? { background: "var(--error-c)" } : undefined}>
                        {e.actor}
                      </td>
                      <td style={broken ? { background: "var(--error-c)" } : undefined}>
                        <span className="inline-flex items-center gap-2 font-mono text-[12px] text-[var(--on-surface)]">
                          <span className="h-2 w-2 flex-none rounded-full" style={{ background: typeTone(e.type) }} />
                          {e.type}
                        </span>
                      </td>
                      <td className="max-w-[220px] truncate text-[13px] text-[var(--on-surface-var)] xl:max-w-[260px] 2xl:max-w-[340px]" style={broken ? { background: "var(--error-c)" } : undefined}>
                        {summarize(e)}
                      </td>
                      <td style={broken ? { background: "var(--error-c)" } : undefined}>
                        <span className="flex items-center gap-1">
                          {maps.slice(0, 2).map((m, i) => (
                            <MapTag key={m} className={i > 0 ? "hidden 2xl:inline-flex" : undefined}>
                              {m}
                            </MapTag>
                          ))}
                          {maps.length > 1 && <span className="text-[12px] text-[var(--muted)] 2xl:hidden">+{maps.length - 1}</span>}
                          {maps.length > 2 && <span className="hidden text-[12px] text-[var(--muted)] 2xl:inline">+{maps.length - 2}</span>}
                        </span>
                      </td>
                      <td className="!pr-6 text-right" style={broken ? { background: "var(--error-c)" } : undefined}>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="hidden font-mono text-[12px] text-[var(--faint)] 2xl:inline">{e.prevHash.slice(0, 6)}</span>
                          <span className="hidden text-[var(--faint)] 2xl:inline-flex"><MIcon name="arrow_forward" size={14} /></span>
                          <Hash h={e.hash} n={8} chip copy className={broken ? "!bg-[var(--surface)] !text-[var(--error)]" : undefined} />
                        </span>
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
      <div className="mb-4 mt-8 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-[22px] font-normal leading-7 text-[var(--on-surface)]">Control coverage</h2>
          <p className="mt-1 text-[14px] text-[var(--muted)]">Ledger evidence per control · last 7 days</p>
        </div>
        <div className="flex items-center gap-4 text-[12px] text-[var(--muted)]">
          <span className="inline-flex items-center gap-1.5">
            <MIcon name="check_circle" size={16} fill className="text-[var(--g-green)]" /> Implemented
          </span>
          <span className="inline-flex items-center gap-1.5">
            <MIcon name="pending" size={16} fill className="text-[var(--g-yellow)]" /> Partial
          </span>
          <span className="inline-flex items-center gap-1.5">
            <MIcon name="cancel" size={16} fill className="text-[var(--g-red)]" /> Gap
          </span>
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-4">
        {groups.map(([fw, cs]) => {
          const impl = cs.filter((c) => c.status === "implemented").length;
          return (
            <Card key={fw} title={fw} sub={`${impl} of ${cs.length} implemented`} icon={fwIcon(fw)} bodyClass="px-3 pb-3 pt-1">
              <ul className="flex flex-col">
                {cs.map((c) => (
                  <li key={c.id} className="flex items-start gap-3 rounded-[12px] px-3 py-2.5 transition-colors hover:bg-[var(--state-hover)]">
                    <MIcon
                      name={c.status === "implemented" ? "check_circle" : c.status === "partial" ? "pending" : "cancel"}
                      size={20}
                      fill
                      className="mt-px"
                      style={{ color: c.status === "implemented" ? "var(--g-green)" : c.status === "partial" ? "var(--g-yellow)" : "var(--g-red)" }}
                      title={c.status}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14px] font-medium leading-5 text-[var(--on-surface)]" title={c.title}>
                        {c.title}
                      </div>
                      <div className="truncate text-[12px] leading-4 text-[var(--muted)]" title={c.mechanism}>
                        <span className="font-mono">{c.ref}</span> · {c.mechanism}
                      </div>
                    </div>
                    <span className="pt-0.5 text-right font-mono text-[13px] text-[var(--on-surface-var)] tnum" title="Supporting ledger events, last 7 days">
                      {fmtNum(c.evidence)}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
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

// ---------------------------------------------------------------------------------------------
function MapTag({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn("inline-flex h-6 items-center whitespace-nowrap rounded-[8px] bg-[var(--surface-1)] px-2 text-[12px] font-medium text-[var(--on-surface-var)]", className)}>{children}</span>;
}

const SEGMENTS = 48;

function IntegrityCard({
  status,
  verify,
  done,
  count,
  head,
  tampered,
  onShow,
  showVisible,
}: {
  status: "intact" | "broken" | "unverified" | "scanning";
  verify: Phase;
  done: VerifyResult | null;
  count: number;
  head: AuditEvent | null;
  tampered: number | null;
  onShow: (seq: number) => void;
  showVisible: boolean;
}) {
  const tone: Tone = status === "intact" ? "success" : status === "broken" ? "error" : status === "scanning" ? "info" : "neutral";
  const icon: MaterialIconName = status === "intact" ? "verified_user" : status === "broken" ? "error" : status === "scanning" ? "sync" : "fact_check";
  const total = verify.phase === "scanning" ? verify.total : done ? done.total : count;
  const reached = verify.phase === "scanning" ? verify.progress : done ? (done.ok ? done.checked : done.checked + 1) : 0;
  const frac = total ? Math.min(1, reached / total) : 0;
  const brokenSeg = done && !done.ok && done.total ? Math.min(SEGMENTS - 1, Math.floor((done.checked / done.total) * SEGMENTS)) : -1;
  const title = status === "scanning" ? "Re-hashing ledger…" : status === "intact" ? "Chain intact" : status === "broken" ? `Chain broken at seq #${done?.brokenAt}` : tampered != null ? "Unverified changes" : "Not verified this session";
  return (
    <Card title="Chain integrity" sub="sha256(prevHash ‖ canonicalJSON(event)), recomputed server-side" icon="fact_check" bodyClass="px-6 pb-6 pt-2">
      <div className="flex flex-wrap items-center gap-4">
        <IconCircle name={icon} tone={tone} size={56} fill={status === "intact" || status === "broken"} className={status === "scanning" ? "[&>span]:animate-spin" : undefined} />
        <div className="min-w-0 flex-1">
          <div className="text-[22px] leading-7" style={{ color: status === "broken" ? "var(--error)" : status === "intact" ? "var(--success)" : "var(--on-surface)" }}>
            {title}
          </div>
          <div className="mt-1 text-[14px] text-[var(--muted)]">
            {verify.phase === "scanning" ? (
              <span className="font-mono tnum">
                block #{fmtNum(verify.progress)} of {fmtNum(verify.total)}
              </span>
            ) : done ? (
              <>
                {done.ok ? `${fmtNum(done.checked)} events checked` : done.reason} · <span className="font-mono">{done.ms} ms</span> · <RelTime ts={done.verifiedAt} />
              </>
            ) : (
              "Run Verify chain to recompute every hash server-side."
            )}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-4">
          <MiniStat label="Events" value={<Ticker value={count} />} />
          <MiniStat label="Head seq" value={head ? <span className="tnum">#{head.seq}</span> : "—"} />
          <MiniStat label="Head hash" value={head ? <Hash h={head.hash} n={10} chip copy /> : "—"} />
          <MiniStat label="Genesis prev" value={<span className="font-mono text-[13px] text-[var(--muted)]">0×64</span>} />
        </div>
      </div>

      {/* chain visual: each block = total/48 events */}
      <div className="mt-6" aria-label={`Verification progress ${Math.round(frac * 100)}%`}>
        <div className="flex gap-[3px]">
          {Array.from({ length: SEGMENTS }).map((_, i) => {
            const filled = i < Math.round(frac * SEGMENTS);
            const isBroken = i === brokenSeg;
            const after = brokenSeg >= 0 && i > brokenSeg;
            const bg = isBroken ? "var(--g-red)" : after ? "var(--surface-2x)" : filled ? (status === "intact" || (done && !done.ok) ? "var(--g-green)" : "var(--g-blue)") : "var(--surface-2x)";
            return <span key={i} className={cn("h-3 flex-1 rounded-[3px]", isBroken && "animate-pulse")} style={{ background: bg, transition: verify.phase === "scanning" ? "none" : "background 300ms" }} />;
          })}
        </div>
        <div className="mt-2 flex items-center justify-between font-mono text-[12px] text-[var(--muted)]">
          <span>#1 genesis</span>
          <span className="tnum">{Math.round(frac * 100)}%</span>
          <span>head #{head?.seq ?? "—"}</span>
        </div>
      </div>

      {done && verify.phase === "done" && (
        <Banner
          className="enter mt-5"
          tone={done.ok ? "success" : "error"}
          icon={done.ok ? "verified" : "error"}
          title={done.ok ? `Verified · ${fmtNum(done.checked)} events re-hashed in ${done.ms} ms` : `Tampered entry found at seq #${done.brokenAt}`}
          actions={
            !done.ok && done.brokenAt != null && !showVisible ? (
              <button className="btn btn-sm btn-danger" onClick={() => onShow(done.brokenAt!)}>
                <MIcon name="search" size={16} /> Show seq #{done.brokenAt}
              </button>
            ) : undefined
          }
        >
          {done.ok ? (
            "Every hash matches its recomputed value from genesis to head. The evidence pack can be exported with this proof."
          ) : (
            <span className="mt-1 grid gap-1">
              <span className="flex min-w-0 items-center gap-2">
                <span className="w-[88px] flex-none text-[12px] text-[var(--muted)]">Stored</span>
                <span className="truncate font-mono text-[12px] text-[var(--on-surface)]" title={done.expected}>
                  {done.expected}
                </span>
              </span>
              <span className="flex min-w-0 items-center gap-2">
                <span className="w-[88px] flex-none text-[12px] text-[var(--muted)]">Recomputed</span>
                <span className="truncate font-mono text-[12px] text-[var(--error)]" title={done.actual}>
                  {done.actual}
                </span>
              </span>
            </span>
          )}
        </Banner>
      )}
    </Card>
  );
}

function MiniStat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[12px] font-medium leading-4 tracking-[0.4px] text-[var(--muted)]">{label}</div>
      <div className="mt-1 flex h-7 items-center text-[16px] text-[var(--on-surface)]">{value}</div>
    </div>
  );
}

/** Pretty JSON with tinted keys / strings / numbers / literals. */
function JsonView({ value }: { value: unknown }) {
  const text = JSON.stringify(value, null, 2) ?? "null";
  const parts: React.ReactNode[] = [];
  const re = /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const tok = m[0];
    let color = "var(--tertiary)";
    if (tok.startsWith('"')) color = m[2] ? "var(--primary)" : "var(--success)";
    else if (/^(true|false|null)$/.test(tok)) color = "var(--warning)";
    parts.push(
      <span key={k++} style={{ color }}>
        {tok}
      </span>,
    );
    last = m.index + tok.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return (
    <div className="relative rounded-[16px] bg-[var(--surface-1)]">
      <div className="absolute right-2 top-2">
        <CopyButton text={text} label="Copy JSON" />
      </div>
      <pre className="max-h-[320px] overflow-auto px-4 py-3.5 pr-10 font-mono text-[12px] leading-5 text-[var(--on-surface-var)]">{parts}</pre>
    </div>
  );
}

function EventDrawer({ e, broken, onClose, onTrace }: { e: AuditEvent | null; broken: boolean; onClose: () => void; onTrace: (sid: string) => void }) {
  const maps = e ? mappingFor(e.type) : [];
  return (
    <Drawer
      open={!!e}
      onClose={onClose}
      width={640}
      icon="receipt_long"
      iconTone={broken ? "error" : "primary"}
      title={
        e ? (
          <>
            <span className="font-mono">#{e.seq}</span>
            <span className="inline-flex h-7 items-center gap-2 rounded-[8px] bg-[var(--surface-1)] px-2.5 font-mono text-[13px] text-[var(--on-surface)]">
              <span className="h-2 w-2 rounded-full" style={{ background: typeTone(e.type) }} />
              {e.type}
            </span>
          </>
        ) : (
          ""
        )
      }
      sub={e ? `${fmtDateTime(e.ts)} IST · ${e.actor}` : undefined}
      footer={
        e && e.sessionId !== "gov" ? (
          <button className="btn btn-outline" onClick={() => onTrace(e.sessionId)}>
            Open session trace <MIcon name="arrow_outward" size={18} />
          </button>
        ) : undefined
      }
    >
      {e && (
        <div className="flex flex-col gap-6">
          {broken && (
            <Banner tone="error" icon="error" title="Hash mismatch · tampered entry">
              This entry no longer matches its stored hash — its payload was modified after it was written. Every later entry chains from it, so the ledger is untrustworthy from <b className="font-medium">#{e.seq}</b> onward.
            </Banner>
          )}
          <section>
            <SectionLabel>Entry</SectionLabel>
            <div className="rounded-[16px] bg-[var(--surface-1)] px-4">
              <KV k="Sequence" v={`#${e.seq}`} mono />
              <KV k="Timestamp" v={`${new Date(e.ts).toISOString()}`} mono />
              <KV k="Session" v={e.sessionId === "gov" ? "governance" : e.sessionId} mono />
              <KV k="Actor" v={e.actor} mono />
            </div>
          </section>
          <section>
            <SectionLabel right="JSON">Payload</SectionLabel>
            <JsonView value={e.payload} />
          </section>
          <section>
            <SectionLabel>Hash chain</SectionLabel>
            <div className="flex flex-col gap-3 rounded-[16px] bg-[var(--surface-1)] px-4 py-4">
              <HashLine label="prevHash" h={e.prevHash} />
              <div className="flex justify-center text-[var(--faint)]">
                <MIcon name="arrow_forward" size={18} className="rotate-90" />
              </div>
              <HashLine label="hash" h={e.hash} broken={broken} />
              <div className="mt-1 border-t border-[var(--outline-var)] pt-3 text-[12px] leading-5 text-[var(--muted)]">
                <span className="font-mono text-[var(--on-surface-var)]">hash = sha256(prevHash + canonicalJSON({"{"}seq, ts, sessionId, actor, type, payload{"}"}))</span>
                <br />
                Keys are sorted recursively before hashing, so any change to any field — or to an earlier entry — changes every hash after it.
              </div>
            </div>
          </section>
          <section>
            <SectionLabel>Regulatory mapping</SectionLabel>
            <ul className="flex flex-col">
              {maps.map((m) => (
                <li key={m} className="flex items-start gap-3 border-b border-[var(--outline-var)] py-2.5 last:border-b-0">
                  <span className="inline-flex h-6 flex-none items-center rounded-[8px] bg-[var(--primary-container)] px-2 text-[12px] font-medium text-[var(--on-primary-container)]">{m}</span>
                  <span className="pt-0.5 text-[14px] leading-5 text-[var(--on-surface-var)]">{MAPPING_DESC[m] ?? "Supporting evidence for this control."}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </Drawer>
  );
}

function HashLine({ label, h, broken }: { label: string; h: string; broken?: boolean }) {
  return (
    <div className="flex items-start gap-3">
      <span className="w-[72px] flex-none pt-0.5 font-mono text-[12px] text-[var(--muted)]">{label}</span>
      <span className={cn("min-w-0 flex-1 break-all font-mono text-[12px] leading-5", broken ? "text-[var(--error)]" : "text-[var(--on-surface)]")}>{h}</span>
      <CopyButton text={h} label={`Copy ${label}`} />
    </div>
  );
}
