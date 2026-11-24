"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { SessionSummary } from "@/lib/domain";
import type { Lang } from "@/lib/trace-types";
import { LANG_META } from "@/lib/domain";
import { cn, fmtDuration } from "@/lib/format";
import { api } from "@/lib/client";
import { useApi } from "@/lib/useApi";
import { useTraceListener } from "@/lib/useTrace";
import { useApp } from "@/components/providers";
import { Card, LangTag, PageHeader, RiskPill, SimTag, isLive, useNow } from "@/components/ui/primitives";
import { IconEye, IconPhone, IconPlay, IconShield } from "@/components/ui/icons";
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
      <PageHeader
        eyebrow={
          <>
            <IconShield size={13} className="text-accent" />
            <span className="text-[12px] font-medium text-fg-2">Sahayak · Kosha customer line</span>
          </>
        }
        title="Live Guard"
        sub="Talk to Sahayak as a customer, or watch any call. Each turn is scored from the caller's voice — urgency, authority claims, coached speech, noise — and every tool call passes the policy decision point before it runs."
        actions={
          <>
            <label className="flex items-center gap-2 text-[12px] text-fg-3">
              <input type="checkbox" className="accent-[var(--accent)]" checked={follow} onChange={(e) => setFollow(e.target.checked)} />
              Follow newest call
            </label>
            <select
              className="input max-w-[260px]"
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
                  {isLive(s.sessionId) ? "● LIVE " : "SIM "} {s.callerId} · risk {s.maxRisk}
                </option>
              ))}
            </select>
          </>
        }
      />

      <Card bodyClass="p-3" className="mb-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="mr-1 flex items-center gap-2 pl-1">
            <IconPhone size={14} className="text-fg-3" />
            <span className="text-[12.5px] font-semibold text-fg">Simulate caller</span>
            <span className="tag-sim">SIM</span>
          </div>
          {initial.scenarios.map((sc) => (
            <button
              key={sc.id}
              onClick={() => launch(sc)}
              disabled={!!launching}
              className={cn(
                "group flex items-center gap-2.5 rounded-[8px] border border-border bg-surface-2 px-3 py-1.5 text-left transition-colors hover:border-border-strong hover:bg-surface-3 disabled:opacity-60",
                launching === sc.id && "border-[var(--accent-line)]",
              )}
              title={sc.blurb}
            >
              <span className="grid h-6 w-6 flex-none place-items-center rounded-full bg-surface-3 text-fg-3 transition-colors group-hover:bg-accent group-hover:text-white">
                <IconPlay size={11} />
              </span>
              <span className="min-w-0">
                <span className="block text-[12.5px] font-medium text-fg">{sc.label}</span>
                <span className="block text-[11px] text-fg-4">{sc.blurb}</span>
              </span>
            </button>
          ))}
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(420px,0.85fr)]">
        <div className="flex min-w-0 flex-col gap-3">
          <VoiceSlot agent="sahayak" />
          <Card
            title={
              <span className="flex items-center gap-2">
                Active calls <span className="text-fg-4 tnum">{active.length}</span>
              </span>
            }
            sub={liveCount ? `${liveCount} real · ${active.length - liveCount} simulated` : "all simulated"}
            bodyClass="p-0"
          >
            {active.length === 0 ? (
              <div className="px-4 py-6 text-center text-[12.5px] text-fg-3">No calls in progress. Start one with the mic or a scenario above.</div>
            ) : (
              <div className="tbl-wrap max-h-[300px]">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>Caller</th>
                      <th>Lang</th>
                      <th>Intent</th>
                      <th className="text-right">Turns</th>
                      <th>Risk</th>
                      <th className="text-right">Duration</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {active.map((s) => (
                      <tr key={s.sessionId} data-active={s.sessionId === focus} data-click onClick={() => (setFocus(s.sessionId), setFollow(false))}>
                        <td>
                          <span className="flex items-center gap-2">
                            <span className="live-dot" data-tone={s.maxRisk >= 70 ? "red" : undefined} />
                            <span className="mono text-[12px] text-fg">{s.callerId}</span>
                            <SimTag sessionId={s.sessionId} source={s.source} />
                          </span>
                        </td>
                        <td>{s.langs[0] ? <LangTag lang={s.langs[0]} /> : <span className="text-fg-4">—</span>}</td>
                        <td className="mono max-w-[180px] truncate text-[11.5px]">{s.intent ?? "…"}</td>
                        <td className="text-right tnum">{s.turns}</td>
                        <td>
                          <RiskPill risk={s.maxRisk} />
                        </td>
                        <td className="text-right tnum" suppressHydrationWarning>
                          {fmtDuration(now - s.startedAt)}
                        </td>
                        <td className="text-right">
                          <span className="inline-flex items-center gap-1 text-[11.5px] text-fg-3">
                            <IconEye size={13} /> {s.sessionId === focus ? "Watching" : "Watch"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        <aside className="min-w-0 xl:sticky xl:top-[68px] xl:self-start">
          <section className="card flex flex-col xl:max-h-[calc(100dvh-88px)]">
            <header className="card-h">
              <span className="card-t">Trace</span>
              <span className="card-sub">Voice → Understanding → Reasoning → Action → Outcome</span>
              {focus && (
                <button className="btn btn-ghost btn-sm ml-auto" onClick={() => setDrawer(focus)}>
                  Full timeline
                </button>
              )}
            </header>
            {focus ? (
              <>
                <div className="border-b border-border-subtle px-4 py-3">
                  <RailHeader sessionId={focus} events={events} />
                </div>
                <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-3">
                  {approvals.map((a) => (
                    <ApprovalBanner key={a.id} approval={a} />
                  ))}
                  <TurnCards events={events} emptyHint="Speak to Sahayak or launch a simulated caller — guard verdicts, PDP decisions and tool receipts stream in per turn." />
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
