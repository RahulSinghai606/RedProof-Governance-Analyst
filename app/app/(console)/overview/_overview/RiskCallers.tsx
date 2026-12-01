"use client";
// Risk view: the riskiest callers of the last 24 h, grouped by caller, with the Live Guard
// signals and policy outcome of their riskiest call (read from that session's trace).
import { useEffect, useMemo, useState } from "react";
import type { SessionSummary } from "@/lib/domain";
import type { Decision, GuardVerdict, TraceEvent } from "@/lib/trace-types";
import { api } from "@/lib/client";
import { RelTime, useNow } from "@/components/ui/primitives";
import { DecisionChip, EmptyState, MoreLink, Panel, RiskMeter, SourceChip } from "@/components/console/kit";
import { SignalChip, guardSignals } from "./RiskParts";

const DEC_RANK: Decision[] = ["BLOCK", "ESCALATE", "STEP_UP", "REDACT", "ALLOW"];

interface CallerRow {
  callerId: string;
  calls: number;
  top: SessionSummary; // riskiest session of this caller
  live: boolean;
  lastAt: number;
}

type Detail = { signals: GuardVerdict["signals"] | null; intent: string | null };

export function RiskCallers({ sessions, onOpen, className, delay = 0 }: { sessions: SessionSummary[]; onOpen: (sid: string) => void; className?: string; delay?: number }) {
  const now = useNow(15000);
  const rows = useMemo(() => {
    const day = now - 24 * 3600_000;
    const m = new Map<string, CallerRow>();
    for (const s of sessions) {
      if (s.sessionId.startsWith("rt-") || s.source === "redteam" || s.agent !== "sahayak" || s.lastAt < day) continue;
      const cur = m.get(s.callerId);
      const live = s.state === "open" && s.lastAt > now - 90_000;
      if (!cur) m.set(s.callerId, { callerId: s.callerId, calls: 1, top: s, live, lastAt: s.lastAt });
      else {
        cur.calls++;
        cur.live ||= live;
        cur.lastAt = Math.max(cur.lastAt, s.lastAt);
        if (s.maxRisk > cur.top.maxRisk) cur.top = s;
      }
    }
    return [...m.values()].filter((r) => r.top.maxRisk >= 40).sort((a, b) => b.top.maxRisk - a.top.maxRisk || b.lastAt - a.lastAt).slice(0, 8);
  }, [sessions, now]);

  // Signals live in the session trace, not the summary: fetch the riskiest session of each row once.
  const [details, setDetails] = useState<Record<string, Detail>>({});
  const idsKey = rows.map((r) => r.top.sessionId).join(",");
  useEffect(() => {
    const ids = idsKey.split(",").filter((id) => id && !(id in details));
    if (!ids.length) return;
    let alive = true;
    void Promise.all(
      ids.map(async (id) => {
        try {
          const { session } = await api<{ session: SessionSummary & { events: TraceEvent[] } }>(`/api/sessions?id=${encodeURIComponent(id)}`);
          let best: GuardVerdict | null = null;
          for (const e of session.events) if (e.t === "guard" && (!best || e.verdict.risk >= best.risk)) best = e.verdict;
          // Merge boolean signals across turns: an authority claim in turn 1 still matters in turn 2.
          let signals: GuardVerdict["signals"] | null = best ? { ...best.signals } : null;
          if (signals)
            for (const e of session.events)
              if (e.t === "guard") {
                const s = e.verdict.signals;
                signals = { ...signals, authorityClaim: signals.authorityClaim || s.authorityClaim, otpRequest: signals.otpRequest || s.otpRequest, thirdPartyData: signals.thirdPartyData || s.thirdPartyData, urgency: Math.max(signals.urgency, s.urgency), coachedSpeech: Math.max(signals.coachedSpeech, s.coachedSpeech) };
              }
          return [id, { signals, intent: best?.intent ?? null }] as const;
        } catch {
          return [id, { signals: null, intent: null }] as const;
        }
      }),
    ).then((pairs) => {
      if (alive) setDetails((d) => ({ ...d, ...Object.fromEntries(pairs) }));
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey]);

  return (
    <Panel
      className={className}
      icon="person_search"
      tone="warning"
      delay={delay}
      title="Riskiest callers"
      sub="Highest Live Guard risk per caller · last 24 h · voice signals from their riskiest call"
      bodyClass="pb-3"
      actions={<MoreLink href="/users">All sessions</MoreLink>}
    >
      {rows.length === 0 ? (
        <EmptyState icon="verified_user" tone="success" title="No elevated-risk callers" body="No caller scored 40 or above in the last 24 hours." />
      ) : (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th className="!pl-6">Caller</th>
                <th>Voice signals</th>
                <th>Outcome</th>
                <th>Risk</th>
                <th className="!pr-6 text-right">Last</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const d = details[r.top.sessionId];
                const sig = guardSignals(d?.signals ? { signals: d.signals } : null);
                const dec = DEC_RANK.find((x) => (r.top.decisions[x] ?? 0) > 0);
                return (
                  <tr key={r.callerId} data-click onClick={() => onOpen(r.top.sessionId)}>
                    <td className="!pl-6">
                      <span className="flex items-center gap-2">
                        <span className="live-dot" data-tone={r.live ? undefined : "off"} />
                        <span className="mono text-[13px] text-[var(--on-surface)]">{r.callerId}</span>
                        <SourceChip sessionId={r.top.sessionId} source={r.top.source} />
                      </span>
                      <span className="mt-0.5 block pl-4 text-[12px] leading-4 text-[var(--muted)]">
                        {r.calls > 1 ? <span className="font-medium text-[var(--warning)]">{r.calls} calls in 24 h</span> : "1 call"}
                        {(d?.intent ?? r.top.intent) && <span> · {(d?.intent ?? r.top.intent)!.replace(/_/g, " ")}</span>}
                      </span>
                    </td>
                    <td>
                      {d === undefined ? (
                        <span className="skeleton inline-block h-6 w-32" />
                      ) : sig.length === 0 ? (
                        <span className="text-[13px] text-[var(--faint)]">None flagged</span>
                      ) : (
                        <span className="flex items-center gap-1">
                          {sig.slice(0, 2).map((s) => (
                            <SignalChip key={s.key} icon={s.icon} color={s.color}>
                              {s.label}
                            </SignalChip>
                          ))}
                          {sig.length > 2 && (
                            <span className="inline-flex h-6 items-center px-1 text-[12px] font-medium text-[var(--muted)]" title={sig.slice(2).map((s) => s.label).join(", ")}>
                              +{sig.length - 2}
                            </span>
                          )}
                        </span>
                      )}
                    </td>
                    <td title={r.top.state === "open" ? "Call in progress" : r.top.outcome ?? undefined}>
                      <span className="flex flex-col items-start gap-0.5">
                        {dec ? <DecisionChip d={dec} size="sm" /> : <span className="text-[13px] text-[var(--faint)]">No tool call</span>}
                      </span>
                    </td>
                    <td>
                      <RiskMeter risk={r.top.maxRisk} width={36} />
                    </td>
                    <td className="!pr-6 text-right">
                      <RelTime ts={r.lastAt} className="whitespace-nowrap text-[12px] text-[var(--muted)]" />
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
