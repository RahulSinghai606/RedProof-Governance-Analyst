"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { SessionSummary } from "@/lib/domain";
import type { Lang } from "@/lib/trace-types";
import { LANG_META } from "@/lib/domain";
import { cn, fmtDuration } from "@/lib/format";
import { MIcon } from "@/components/ui/MIcon";
import { EmptyState, IconTile, LangChip, PageHead, Panel, RiskMeter, SimChip, SourceChip } from "@/components/console/kit";
import { api } from "@/lib/client";
import { useApi } from "@/lib/useApi";
import { useTraceListener } from "@/lib/useTrace";
import { useApp } from "@/components/providers";
import { isLive, useNow } from "@/components/ui/primitives";
import { VoiceSlot } from "@/components/console/VoiceSlot";
import { ApprovalBanner, RailHeader, TurnCards, useSessionApprovals } from "@/components/trace/LiveRail";
import { useSessionEvents } from "@/components/trace/useSession";
import { SessionDrawer } from "@/components/trace/SessionTimeline";

interface Scenario {
  id: string;
  label: string;
  lang: Lang;
  noise: string;
  blurb: string;
}

export function LiveClient({ initial }: { initial: { scenarios: Scenario[]; sessions: SessionSummary[]; focus: string | null } }) {
  const router = useRouter();
  const { toast } = useApp();
  const { data } = useApi<{ sessions: SessionSummary[] }>("/api/sessions?agent=sahayak&limit=80", { initial: { sessions: initial.sessions }, refreshMs: 2500 });
  const now = useNow(2500);
  const active = useMemo(
    () => (data?.sessions ?? []).filter((s) => !s.sessionId.startsWith("rt-") && s.state === "open" && now - s.lastAt < 90_000).sort((a, b) => b.startedAt - a.startedAt),
    [data, now],
  );
  const [focus, setFocus] = useState<string | null>(initial.focus ?? initial.sessions.find((s) => s.state === "open")?.sessionId ?? initial.sessions[0]?.sessionId ?? null);
  const [follow, setFollow] = useState(!initial.focus);
  const [launching, setLaunching] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<string | null>(null);
  const focusClosed = useRef(false);

  // Focus rules: a real (unprefixed) caller always takes focus; in follow mode, move to the newest
  // call once the watched one has ended.
  useTraceListener(
    (e) => {
      if (e.t !== "session" || e.agent !== "sahayak" || e.sessionId.startsWith("rt-")) return;
      if (e.state === "closed" && e.sessionId === focus) focusClosed.current = true;
      if (e.state !== "open") return;
      if (isLive(e.sessionId)) {
        setFocus(e.sessionId);
        setFollow(false);
        focusClosed.current = false;
      } else if (follow && (focusClosed.current || !focus)) {
        setFocus(e.sessionId);
        focusClosed.current = false;
      }
    },
    { types: ["session"] },
  );
  useEffect(() => {
    focusClosed.current = !active.some((s) => s.sessionId === focus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);

  const launch = async (sc: Scenario) => {
    setLaunching(sc.id);
    try {
      const r = await api<{ sessionId: string }>("/api/simulate", { json: { scenario: sc.id } });
      setFocus(r.sessionId);
      setFollow(false);
      focusClosed.current = false;
      router.replace(`/live?session=${r.sessionId}`, { scroll: false });
      toast({ title: "Simulated caller dialling Sahayak", body: `${sc.label} · ${LANG_META[sc.lang].label}` });
    } catch (e) {
      toast({ title: "Could not start scenario", body: (e as Error).message, tone: "error" });
    } finally {
      setTimeout(() => setLaunching(null), 600);
    }
  };

  const { events } = useSessionEvents(focus);
  const approvals = useSessionApprovals(focus);
  const liveCount = active.filter((s) => isLive(s.sessionId)).length;

  return (
    <>
      <PageHead
        eyebrow={<span>Sahayak · Kosha customer line · {active.length} call{active.length === 1 ? "" : "s"} in progress</span>}
        title="Live Guard"
        description="Talk to Sahayak as a customer, or watch any call. Every turn is scored from the caller's voice, and every tool call passes the policy decision point before it runs."
        actions={
          <>
            <button type="button" className="chip !h-10 !rounded-full" aria-pressed={follow} onClick={() => setFollow((f) => !f)} title="Automatically watch the newest call when the current one ends">
              {follow && <MIcon name="check" size={18} />}
              Follow newest call
            </button>
            <label className="relative">
              <span className="sr-only">Watch call</span>
              <select
                className="input !h-10 max-w-[280px] !rounded-full !pl-4"
                value={focus ?? ""}
                onChange={(e) => {
                  setFocus(e.target.value || null);
                  setFollow(false);
                }}
                aria-label="Watch call"
              >
                {focus && !active.some((s) => s.sessionId === focus) && <option value={focus}>{focus} (ended)</option>}
                {active.map((s) => (
                  <option key={s.sessionId} value={s.sessionId}>
                    {isLive(s.sessionId) ? "● Live " : "Sim "} {s.callerId} · risk {s.maxRisk}
                  </option>
                ))}
              </select>
            </label>
          </>
        }
      />

      <Panel
        className="mb-4"
        icon="call_received"
        title="Simulate a caller"
        sub="Scripted callers dial Sahayak through the same guard and policy path"
        actions={<SimChip title="Simulated callers are tagged SIM everywhere" />}
        bodyClass="px-6 pb-6 pt-2"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {initial.scenarios.map((sc) => (
            <button
              key={sc.id}
              onClick={() => launch(sc)}
              disabled={!!launching}
              className={cn(
                "group flex items-start gap-3 rounded-[16px] bg-[var(--rp-nest,var(--surface-1))] p-4 text-left transition-colors hover:bg-[var(--surface-2x)] disabled:cursor-wait",
                launching && launching !== sc.id && "opacity-60",
              )}
              style={launching === sc.id ? { boxShadow: "inset 0 0 0 2px var(--primary)" } : undefined}
              title={sc.blurb}
            >
              <span className="grid h-10 w-10 flex-none place-items-center rounded-full bg-[var(--surface)] text-[var(--primary)] transition-colors group-hover:bg-[var(--primary)] group-hover:text-[var(--on-primary)]">
                <MIcon name={launching === sc.id ? "phone_in_talk" : "play_arrow"} size={20} fill />
              </span>
              <span className="min-w-0">
                <span className="line-clamp-2 block text-[14px] font-medium leading-5 text-[var(--on-surface)]">{sc.label}</span>
                <span className="mt-1 line-clamp-2 block text-[12px] leading-4 text-[var(--muted)]">{sc.blurb}</span>
              </span>
            </button>
          ))}
        </div>
      </Panel>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_480px]">
        <div className="flex min-w-0 flex-col gap-4">
          <VoiceSlot agent="sahayak" />
          <Panel
            icon="phone_in_talk"
            tone="success"
            title={
              <span className="flex items-center gap-2">
                Active calls <span className="text-[var(--muted)] tnum">{active.length}</span>
              </span>
            }
            sub={liveCount ? `${liveCount} real · ${active.length - liveCount} simulated` : "All simulated"}
            bodyClass="pb-3"
          >
            {active.length === 0 ? (
              <EmptyState icon="headset_mic" title="No calls in progress" body="Start one with the mic or a simulated caller above." />
            ) : (
              <div className="tbl-wrap max-h-[420px]">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th className="!pl-6">Caller</th>
                      <th>Language</th>
                      <th>Intent</th>
                      <th className="text-right">Turns</th>
                      <th>Risk</th>
                      <th className="text-right">Duration</th>
                      <th className="!pr-6" />
                    </tr>
                  </thead>
                  <tbody>
                    {active.map((s) => (
                      <tr key={s.sessionId} data-active={s.sessionId === focus} data-click onClick={() => (setFocus(s.sessionId), setFollow(false))}>
                        <td className="!pl-6">
                          <span className="flex items-center gap-2.5">
                            <span className="live-dot" data-tone={s.maxRisk >= 70 ? "red" : undefined} />
                            <span className="mono text-[13px]">{s.callerId}</span>
                            <SourceChip sessionId={s.sessionId} source={s.source} />
                          </span>
                        </td>
                        <td>{s.langs[0] ? <LangChip lang={s.langs[0]} /> : <span className="text-[var(--faint)]">—</span>}</td>
                        <td className="mono max-w-[200px] truncate text-[12px]">{s.intent ?? "…"}</td>
                        <td className="text-right tnum">{s.turns}</td>
                        <td>
                          <RiskMeter risk={s.maxRisk} />
                        </td>
                        <td className="text-right tnum" suppressHydrationWarning>
                          {fmtDuration(now - s.startedAt)}
                        </td>
                        <td className="!pr-6 text-right">
                          <span className="inline-flex items-center gap-1 text-[13px] font-medium" style={{ color: s.sessionId === focus ? "inherit" : "var(--primary)" }}>
                            <MIcon name="visibility" size={16} fill={s.sessionId === focus} /> {s.sessionId === focus ? "Watching" : "Watch"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>

        <aside className="min-w-0 xl:sticky xl:top-[88px] xl:self-start">
          <section className="card flex flex-col !rounded-[24px] xl:max-h-[calc(100dvh-112px)]">
            <header className="flex items-center gap-4 px-6 pb-2 pt-5">
              <IconTile icon="shield_person" />
              <div className="min-w-0 flex-1">
                <h2 className="text-[16px] font-medium leading-6 text-[var(--on-surface)]">Trace</h2>
                <div className="truncate text-[12px] leading-4 text-[var(--muted)]">Per-turn verdicts, decisions, receipts</div>
              </div>
              {focus && (
                <button className="btn btn-text btn-sm !px-3" onClick={() => setDrawer(focus)}>
                  Full timeline <MIcon name="open_in_new" size={16} />
                </button>
              )}
            </header>
            {focus ? (
              <>
                <div className="px-6 pb-5 pt-3">
                  <RailHeader sessionId={focus} events={events} />
                </div>
                <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto border-t border-[var(--outline-var)] px-4 pb-4 pt-4">
                  {approvals.map((a) => (
                    <ApprovalBanner key={a.id} approval={a} />
                  ))}
                  <TurnCards events={events} emptyHint="Speak to Sahayak or launch a simulated caller. Guard verdicts, policy decisions and tool receipts stream in per turn." />
                </div>
              </>
            ) : (
              <div className="p-4">
                <TurnCards events={[]} />
              </div>
            )}
          </section>
        </aside>
      </div>
      <SessionDrawer sessionId={drawer} onClose={() => setDrawer(null)} />
    </>
  );
}
