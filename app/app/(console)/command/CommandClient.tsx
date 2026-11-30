"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { GovernanceSummary } from "@/lib/governance";
import type { Decision, TraceEvent } from "@/lib/trace-types";
import { TOOL_LABEL } from "@/lib/domain";
import type { MaterialIconName } from "@/lib/material-icons";
import { cn, fmtMs, fmtTime } from "@/lib/format";
import { useApi } from "@/lib/useApi";
import { useTraceListener } from "@/lib/useTrace";
import { useApp } from "@/components/providers";
import { Ticker } from "@/components/ui/primitives";
import { MIcon } from "@/components/ui/MIcon";
import { VoiceSlot } from "@/components/console/VoiceSlot";
import { ApprovalBanner, useSessionApprovals } from "@/components/trace/LiveRail";
import { useSessionEvents } from "@/components/trace/useSession";
import { DecisionChip, EmptyState, IconTile, PageHead, Panel, SourceChip, ToneChip, type Tone } from "@/components/console/kit";

const TOOLS: { name: string; kind: "read" | "write"; gate: string }[] = [
  { name: "get_governance_summary", kind: "read", gate: "Allow" },
  { name: "get_findings", kind: "read", gate: "Allow" },
  { name: "start_redteam_campaign", kind: "write", gate: "Read-back" },
  { name: "raise_ticket", kind: "write", gate: "Read-back" },
  { name: "set_release_gate", kind: "write", gate: "Risk Officer + read-back" },
  { name: "list_pending_approvals", kind: "read", gate: "Allow" },
  { name: "resolve_approval", kind: "write", gate: "Risk Officer + read-back" },
  { name: "export_evidence_pack", kind: "read", gate: "Allow · logged" },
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
  const roleLabel = role === "risk_officer" ? "Risk Officer" : role === "ml_engineer" ? "ML Engineer" : "Auditor";

  return (
    <>
      <PageHead
        dot="blue"
        eyebrow="Voice Command Centre · Head of AI Risk console"
        title="Command Centre"
        description="Run governance by voice, in Hinglish or English. RedProof answers from live data and acts through audited tools. Every write is read back to you first and passes the same policy decision point as Sahayak."
        actions={
          <>
            <span className="inline-flex h-10 items-center gap-2 rounded-full px-4 text-[14px] text-[var(--on-surface-var)]" style={{ boxShadow: "inset 0 0 0 1px var(--outline)" }}>
              <MIcon name="lock" size={18} /> Acting as <b className="font-medium text-[var(--on-surface)]">{roleLabel}</b>
            </span>
            <Link href="/audit" className="btn">
              <MIcon name="fact_check" size={18} /> Audit ledger
            </Link>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_440px]">
        <div className="flex min-w-0 flex-col gap-4">
          <VoiceSlot agent="command" />
          <Panel icon="build" tone="neutral" title="Agent tools" sub="What Command Centre can do, and the guardrail on each" bodyClass="px-3 pb-3" delay={0.1} id="tools">
            <ul className="grid grid-cols-1 md:grid-cols-2 md:gap-x-2">
              {TOOLS.map((t) => (
                <li key={t.name} className="flex min-h-[52px] items-center gap-3 rounded-[16px] px-3 py-2 transition-colors hover:bg-[var(--rp-nest,var(--surface-1))]">
                  <MIcon name={t.kind === "write" ? "front_hand" : "visibility"} size={20} className={t.kind === "write" ? "text-[var(--warning)]" : "text-[var(--muted)]"} />
                  <span className="mono min-w-0 flex-1 truncate text-[13px] text-[var(--on-surface)]">{t.name}</span>
                  <ToneChip tone={t.kind === "write" ? "warning" : "success"}>{t.gate}</ToneChip>
                </li>
              ))}
            </ul>
          </Panel>
        </div>

        <aside className="flex min-w-0 flex-col gap-4 xl:sticky xl:top-[88px] xl:self-start">
          <Panel icon="insights" title="What RedProof knows now" sub="Live from the governance summary" bodyClass="px-6 pb-6 pt-2" delay={0.06}>
            <div className="grid grid-cols-2 gap-3">
              <Fact icon="rocket_launch" label="Release gate" href="/redteam" tone={s.releaseGate.status === "PASS" ? "success" : "error"} value={s.releaseGate.status} />
              <Fact icon="verified_user" label="Score" href="/overview" tone={s.governanceScore >= 70 ? "primary" : "error"} value={<Ticker value={s.governanceScore} />} />
              <Fact icon="report" label="Critical findings" href="/redteam" tone={s.findings.open.critical ? "error" : "neutral"} value={<Ticker value={s.findings.open.critical} />} />
              <Fact icon="gavel" label="Pending approvals" href="/approvals" tone={s.approvals.pending ? "warning" : "neutral"} value={<Ticker value={s.approvals.pending} />} />
            </div>
          </Panel>
          <Panel
            className="xl:max-h-[calc(100dvh-376px)] xl:min-h-[420px]"
            icon="forum"
            title="Conversation & actions"
            sub={sessionId ? <span className="mono">{sessionId}</span> : "No session yet"}
            actions={sessionId ? <SourceChip sessionId={sessionId} /> : undefined}
            bodyClass="flex min-h-0 flex-col gap-3 overflow-y-auto px-4 pb-4 pt-2"
            delay={0.1}
          >
            {approvals.map((a) => (
              <ApprovalBanner key={a.id} approval={a} compact />
            ))}
            <CommandFeed events={events} />
          </Panel>
        </aside>
      </div>
    </>
  );
}

function Fact({ icon, label, value, href, tone }: { icon: MaterialIconName; label: string; value: React.ReactNode; href: string; tone: Tone }) {
  return (
    <Link href={href} className="group flex flex-col gap-3 rounded-[16px] bg-[var(--rp-nest,var(--surface-1))] p-4 transition-colors hover:bg-[var(--surface-2x)]">
      <div className="flex items-center gap-2">
        <IconTile icon={icon} tone={tone} size={32} />
        <MIcon name="arrow_outward" size={16} className="ml-auto text-[var(--muted)] opacity-0 transition-opacity group-hover:opacity-100" />
      </div>
      <div>
        <div className="text-[28px] leading-9 text-[var(--on-surface)] tnum">{value}</div>
        <div className="truncate text-[12px] leading-4 text-[var(--muted)]">{label}</div>
      </div>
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
      <div className="rounded-[16px] bg-[var(--rp-nest,var(--surface-1))]">
        <EmptyState icon="graphic_eq" tone="primary" title="Press the mic and ask RedProof anything" body="Captions from both sides, per-turn latency, and tool calls with their policy decisions and receipts appear here, newest at the bottom." />
      </div>
    );
  return (
    <div className="flex flex-col gap-4">
      {items.map((it, i) =>
        it.k === "say" ? (
          it.role === "user" ? (
            <div key={i} className="enter flex flex-col items-end gap-1">
              <p className="max-w-[88%] rounded-[20px] rounded-tr-[6px] bg-[var(--surface-2x)] px-4 py-2.5 text-[14px] leading-5 text-[var(--on-surface)]">{it.text}</p>
              <span className="px-1 text-[12px] text-[var(--muted)]">
                You · <span className="mono">{fmtTime(it.at)}</span>
              </span>
            </div>
          ) : (
            <div key={i} className="enter flex items-start gap-2.5">
              <span className="mt-0.5 grid h-7 w-7 flex-none place-items-center rounded-full text-white" style={{ background: "var(--gemini)" }}>
                <MIcon name="auto_awesome" size={14} fill />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[14px] leading-5 text-[var(--on-surface)]">{it.text}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[12px] text-[var(--muted)]">
                  <span>
                    RedProof · <span className="mono">{fmtTime(it.at)}</span>
                  </span>
                  {it.ttfa != null && (
                    <span className="inline-flex h-6 items-center gap-1 rounded-[8px] px-2 font-medium text-[var(--on-surface-var)] tnum" style={{ boxShadow: "inset 0 0 0 1px var(--outline-var)" }}>
                      <MIcon name="bolt" size={14} style={{ color: it.ttfa < 800 ? "var(--success)" : it.ttfa < 1500 ? "var(--warning)" : "var(--error)" }} />
                      {fmtMs(it.ttfa)}
                    </span>
                  )}
                  {it.interrupted && (
                    <ToneChip tone="warning" icon="pause_circle">
                      Interrupted
                    </ToneChip>
                  )}
                </div>
              </div>
            </div>
          )
        ) : (
          <div key={i} className="enter ml-9 rounded-[16px] bg-[var(--rp-nest,var(--surface-1))] p-3">
            <div className="flex items-center gap-2.5">
              <span className="grid h-8 w-8 flex-none place-items-center rounded-full bg-[var(--surface)] text-[var(--on-surface-var)]">
                <MIcon name="build" size={16} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="mono block truncate text-[13px] font-medium text-[var(--on-surface)]">{it.name}</span>
                <span className="block truncate text-[12px] text-[var(--muted)]">{TOOL_LABEL[it.name] ?? "Tool call"}</span>
              </span>
              {it.decision ? <DecisionChip d={it.decision as Decision} size="sm" /> : <span className="text-[12px] text-[var(--muted)]">Checking policy…</span>}
            </div>
            <pre className="mono mt-2.5 whitespace-pre-wrap break-all rounded-[12px] bg-[var(--surface)] px-3 py-2 text-[12px] leading-5 text-[var(--on-surface-var)]">{JSON.stringify(it.args, null, 0)}</pre>
            {it.reason && <p className="mt-2 text-[13px] leading-5 text-[var(--on-surface-var)]">{it.reason}</p>}
            {it.approval && (
              <div className="mt-2">
                <ToneChip tone={it.approval === "approved" ? "success" : it.approval === "denied" ? "error" : "warning"} icon={it.approval === "approved" ? "task_alt" : it.approval === "denied" ? "cancel" : "hourglass_top"}>
                  {it.approval === "pending" ? "Read-back or approval pending" : it.approval === "approved" ? "Confirmed" : "Declined"}
                </ToneChip>
              </div>
            )}
            {it.ok != null && (
              <div className={cn("mt-2 flex items-start gap-2 rounded-[12px] px-3 py-2 text-[12px]")} style={{ background: it.ok ? "var(--success-c)" : "var(--error-c)" }}>
                <MIcon name={it.ok ? "receipt_long" : "block"} size={16} className="mt-px" style={{ color: it.ok ? "var(--success)" : "var(--error)" }} />
                <span className="mono min-w-0 flex-1 break-all text-[var(--on-surface-var)]">{JSON.stringify(it.result)}</span>
                {it.ms ? <span className="mono text-[var(--muted)]">{it.ms} ms</span> : null}
              </div>
            )}
          </div>
        ),
      )}
      <div ref={end} />
      <div className="flex items-center justify-center gap-1.5 pt-1 text-[12px] text-[var(--muted)]">
        <MIcon name="verified_user" size={16} /> Every action above is in the{" "}
        <Link href="/audit" className="font-medium text-[var(--primary)] hover:underline">
          audit ledger
        </Link>
      </div>
    </div>
  );
}
