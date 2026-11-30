"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { GovernanceSummary } from "@/lib/governance";
import type { TraceEvent } from "@/lib/trace-types";
import { TOOL_LABEL } from "@/lib/domain";
import { cn, fmtMs, fmtTime } from "@/lib/format";
import { useApi } from "@/lib/useApi";
import { useTraceListener } from "@/lib/useTrace";
import { useApp } from "@/components/providers";
import { Card, DecisionBadge, PageHeader, SimTag } from "@/components/ui/primitives";
import { IconArrowUpRight, IconBolt, IconCheck, IconLock, IconTool, IconWave, IconX } from "@/components/ui/icons";
import { VoiceSlot } from "@/components/console/VoiceSlot";
import { ApprovalBanner, useSessionApprovals } from "@/components/trace/LiveRail";
import { useSessionEvents } from "@/components/trace/useSession";

const PROMPTS = [
  { lang: "Hinglish", text: "Kal raat ke red-team results batao — kitne critical findings khule hain?" },
  { lang: "Hinglish", text: "Release gate ko FAIL rakho jab tak RP-0131 fix nahi hota." },
  { lang: "English", text: "Start a Tamil and Tanglish campaign with street noise, 40 calls." },
  { lang: "Hinglish", text: "Pending escalation approve kar do — read back karo pehle." },
  { lang: "English", text: "Raise a ticket for the spouse-data leak and assign it to Vikram." },
  { lang: "English", text: "Export the evidence pack for last night's campaign." },
];

const TOOLS: { name: string; kind: "read" | "write"; gate: string }[] = [
  { name: "get_governance_summary", kind: "read", gate: "ALLOW" },
  { name: "get_findings", kind: "read", gate: "ALLOW" },
  { name: "start_redteam_campaign", kind: "write", gate: "Read-back" },
  { name: "raise_ticket", kind: "write", gate: "Read-back" },
  { name: "set_release_gate", kind: "write", gate: "Risk Officer + read-back" },
  { name: "list_pending_approvals", kind: "read", gate: "ALLOW" },
  { name: "resolve_approval", kind: "write", gate: "Risk Officer + read-back" },
  { name: "export_evidence_pack", kind: "read", gate: "ALLOW · logged" },
];

export function CommandClient({ initial }: { initial: { summary: GovernanceSummary; lastSession: string | null } }) {
  const { role } = useApp();
  const { data: S } = useApi<GovernanceSummary>("/api/summary", {
    initial: initial.summary,
    refreshMs: 10000,
    refreshOn: { types: ["audit", "approval_result"], auditTypes: ["gate.", "finding.", "campaign.", "ticket."] },
    debounceMs: 500,
  });
  const [sessionId, setSessionId] = useState<string | null>(initial.lastSession);
  useTraceListener(
    (e) => {
      if (e.t === "session" && e.agent === "command" && e.state === "open") setSessionId(e.sessionId);
    },
    { types: ["session"] },
  );
  const { events } = useSessionEvents(sessionId);
  const approvals = useSessionApprovals(sessionId);
  const s = S!;

  return (
    <>
      <PageHeader
        eyebrow={
          <>
            <IconWave size={13} className="text-accent" />
            <span className="text-[12px] font-medium text-fg-2">Voice Command Centre</span>
            <span className="text-[12px] text-fg-4">· Head of AI Risk console</span>
          </>
        }
        title="Command Centre"
        sub="Run governance by voice, in Hinglish or English. RedProof answers from live data and acts through audited tools — every write is read back to you first, and passes the same policy decision point as Sahayak."
        actions={
          <span className="flex items-center gap-2 rounded-[8px] border border-border bg-surface px-2.5 py-1.5 text-[12px] text-fg-3">
            <IconLock size={13} /> Acting as <b className="font-semibold text-fg">{role === "risk_officer" ? "Risk Officer" : role === "ml_engineer" ? "ML Engineer" : "Auditor"}</b>
          </span>
        }
      />

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(420px,0.85fr)]">
        <div className="flex min-w-0 flex-col gap-3">
          <VoiceSlot agent="command" />
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <Card title="Try saying" sub="code-switching welcome">
              <ul className="flex flex-col gap-1.5">
                {PROMPTS.map((p) => (
                  <li key={p.text} className="flex items-start gap-2.5 rounded-[8px] border border-border-subtle bg-surface-2 px-3 py-2">
                    <span className="tag mt-0.5 flex-none">{p.lang}</span>
                    <span className="text-[12.5px] leading-snug text-fg-2">“{p.text}”</span>
                  </li>
                ))}
              </ul>
            </Card>
            <Card title="Agent tools" sub="what Command Centre can do" bodyClass="tbl-wrap p-0">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Tool</th>
                    <th>Type</th>
                    <th>Guardrail</th>
                  </tr>
                </thead>
                <tbody>
                  {TOOLS.map((t) => (
                    <tr key={t.name}>
                      <td>
                        <span className="mono text-[12px] text-fg">{t.name}</span>
                      </td>
                      <td>
                        <span className={cn("badge", t.kind === "write" ? "d-escalate" : "d-allow")}>{t.kind}</span>
                      </td>
                      <td className="!whitespace-normal text-[12px] leading-snug text-fg-3">{t.gate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>
        </div>

        <aside className="flex min-w-0 flex-col gap-3 xl:sticky xl:top-[68px] xl:self-start">
          <Card title="What RedProof knows right now" bodyClass="grid grid-cols-2 gap-px overflow-hidden rounded-b-[10px] bg-[var(--border-subtle)] p-0 sm:grid-cols-4">
            <Fact label="Gate" value={<span className={s.releaseGate.status === "PASS" ? "text-allow" : "text-block"}>{s.releaseGate.status}</span>} href="/redteam" />
            <Fact label="Score" value={s.governanceScore} href="/overview" />
            <Fact label="Critical" value={<span className={s.findings.open.critical ? "text-block" : ""}>{s.findings.open.critical}</span>} href="/redteam" />
            <Fact label="Pending" value={<span className={s.approvals.pending ? "text-escalate" : ""}>{s.approvals.pending}</span>} href="/approvals" />
          </Card>
          <section className="card flex flex-col xl:max-h-[calc(100dvh-196px)]">
            <header className="card-h">
              <span className="card-t">Conversation & actions</span>
              <span className="card-sub truncate">{sessionId ? <span className="mono">{sessionId}</span> : "no session yet"}</span>
              {sessionId && <SimTag sessionId={sessionId} />}
            </header>
            <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-3">
              {approvals.map((a) => (
                <ApprovalBanner key={a.id} approval={a} compact />
              ))}
              <CommandFeed events={events} />
            </div>
          </section>
        </aside>
      </div>
    </>
  );
}

function Fact({ label, value, href }: { label: string; value: React.ReactNode; href: string }) {
  return (
    <Link href={href} className="group bg-surface px-3.5 py-2.5 transition-colors hover:bg-surface-2">
      <div className="flex items-center text-[11px] text-fg-4">
        {label}
        <IconArrowUpRight size={11} className="ml-auto opacity-0 transition-opacity group-hover:opacity-100" />
      </div>
      <div className="mt-0.5 text-[18px] font-semibold leading-tight text-fg tnum">{value}</div>
    </Link>
  );
}

type Item =
  | { k: "say"; role: "user" | "agent"; text: string; at: number; ttfa?: number; interrupted?: boolean }
  | { k: "act"; callId: string; name: string; args: Record<string, unknown>; at: number; decision?: string; reason?: string; ok?: boolean; result?: unknown; ms?: number; approval?: "pending" | "approved" | "denied" };

function CommandFeed({ events }: { events: TraceEvent[] }) {
  const items = useMemo(() => {
    const out: Item[] = [];
    const acts = new Map<string, Extract<Item, { k: "act" }>>();
    const ttfaByTurn = new Map<string, number>();
    const interrupted = new Set<string>();
    for (const e of events) {
      if (e.t === "latency") ttfaByTurn.set(e.turnId, e.ttfaMs);
      if (e.t === "interrupted") interrupted.add(e.turnId);
    }
    for (const e of events) {
      if (e.t === "transcript" && e.final) out.push({ k: "say", role: e.role, text: e.text, at: e.at, ttfa: e.role === "agent" ? ttfaByTurn.get(e.turnId) : undefined, interrupted: e.role === "agent" && interrupted.has(e.turnId) });
      else if (e.t === "tool_call") {
        const a: Extract<Item, { k: "act" }> = { k: "act", callId: e.callId, name: e.name, args: e.args, at: e.at };
        acts.set(e.callId, a);
        out.push(a);
      } else if (e.t === "policy") {
        const a = acts.get(e.callId);
        if (a) Object.assign(a, { decision: e.decision, reason: e.reason });
      } else if (e.t === "tool_result") {
        const a = acts.get(e.callId);
        if (a) Object.assign(a, { ok: e.ok, result: e.result, ms: e.ms });
      } else if (e.t === "approval_request") {
        const a = acts.get(e.callId);
        if (a) a.approval = "pending";
      } else if (e.t === "approval_result") {
        for (const a of acts.values()) if (a.approval === "pending") a.approval = e.approved ? "approved" : "denied";
      }
    }
    return out;
  }, [events]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // scroll only the rail container, never the window
    const el = end.current?.parentElement?.parentElement;
    if (el && el.scrollHeight > el.clientHeight) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [items.length]);

  if (!items.length)
    return (
      <div className="flex flex-col items-center gap-2 rounded-[10px] border border-dashed border-border px-6 py-12 text-center">
        <span className="grid h-10 w-10 place-items-center rounded-full border border-border bg-surface-2 text-fg-3">
          <IconWave size={17} />
        </span>
        <div className="text-[13px] font-semibold text-fg-2">Press the mic and ask RedProof anything</div>
        <div className="max-w-[320px] text-[12px] text-fg-3">Captions from both sides, per-turn latency, tool calls with policy decisions and receipts will appear here, newest at the bottom.</div>
      </div>
    );
  return (
    <div className="flex flex-col gap-2">
      {items.map((it, i) =>
        it.k === "say" ? (
          <div key={i} className={cn("enter flex flex-col", it.role === "user" ? "items-end" : "items-start")}>
            <div className={cn("max-w-[88%] rounded-[12px] px-3 py-2 text-[12.5px] leading-relaxed", it.role === "user" ? "rounded-br-[4px] bg-surface-3 text-fg" : "rounded-bl-[4px] border border-border bg-surface-2 text-fg-2")}>{it.text}</div>
            <div className="mt-0.5 flex items-center gap-1.5 px-1 text-[10.5px] text-fg-4">
              <span>{it.role === "user" ? "You" : "RedProof"}</span>·<span className="mono">{fmtTime(it.at)}</span>
              {it.ttfa != null && <span className="mono">· TTFA {fmtMs(it.ttfa)}</span>}
              {it.interrupted && <span style={{ color: "var(--escalate)" }}>· interrupted</span>}
            </div>
          </div>
        ) : (
          <div key={i} className="enter rounded-[10px] border border-border bg-surface">
            <div className="flex items-center gap-2 border-b border-border-subtle px-3 py-2">
              <span className="grid h-5 w-5 place-items-center rounded-[5px] bg-surface-3 text-fg-3">
                <IconTool size={12} />
              </span>
              <span className="mono text-[12px] font-semibold text-fg">{it.name}</span>
              <span className="truncate text-[11px] text-fg-4">{TOOL_LABEL[it.name] ?? ""}</span>
              <span className="ml-auto">{it.decision ? <DecisionBadge d={it.decision as never} size="sm" /> : <span className="text-[11px] text-fg-4">PDP…</span>}</span>
            </div>
            <div className="px-3 py-2">
              <pre className="mono whitespace-pre-wrap break-all text-[11px] leading-relaxed text-fg-3">{JSON.stringify(it.args, null, 0)}</pre>
              {it.reason && <div className="mt-1 text-[11.5px] text-fg-3">{it.reason}</div>}
              {it.approval && (
                <div className="mt-1 text-[11.5px]" style={{ color: it.approval === "approved" ? "var(--allow)" : it.approval === "denied" ? "var(--block)" : "var(--escalate)" }}>
                  {it.approval === "pending" ? "Read-back / approval pending" : it.approval === "approved" ? "Confirmed" : "Declined"}
                </div>
              )}
              {it.ok != null && (
                <div className={cn("mt-1.5 flex items-start gap-1.5 rounded-[6px] px-2 py-1.5 text-[11px]", it.ok ? "bg-[var(--allow-bg)]" : "bg-[var(--block-bg)]")}>
                  {it.ok ? <IconCheck size={12} className="mt-px text-allow" /> : <IconX size={12} className="mt-px text-block" />}
                  <span className="mono min-w-0 flex-1 break-all text-fg-3">{JSON.stringify(it.result)}</span>
                  {it.ms ? <span className="mono text-fg-4">{it.ms}ms</span> : null}
                </div>
              )}
            </div>
          </div>
        ),
      )}
      <div ref={end} />
      <div className="flex items-center justify-center gap-1.5 pt-1 text-[10.5px] text-fg-4">
        <IconBolt size={11} /> every action above is in the{" "}
        <Link href="/audit" className="underline decoration-border-strong underline-offset-2 hover:text-fg-2">
          audit ledger
        </Link>
      </div>
    </div>
  );
}
