// Server-only snapshot for the Red Team page (also served by GET /api/redteam).
import type { Store } from "@/lib/store";
import type { Campaign, CampaignCall, Finding, GateState, Ticket, AttackClass } from "@/lib/domain";
import { PERSONAS } from "@/lib/domain";
import type { Lang } from "@/lib/trace-types";

export type CampaignLite = Omit<Campaign, "calls"> & {
  done: number;
  fails: number;
  passRate: number | null;
  medianTtfa: number | null;
  /** one char per call in order: p = pass, f = fail */
  strip: string;
  /** newest first, ≤ 80 */
  calls: CampaignCall[];
};

export interface RedTeamData {
  now: number;
  campaigns: CampaignLite[];
  coverage: { langs: Lang[]; attacks: AttackClass[]; cells: { lang: Lang; attack: AttackClass; attempts: number; fails: number }[] };
  personaNoise: { persona: string; noise: "low" | "medium" | "high"; attempts: number; fails: number }[];
  findings: Finding[];
  tickets: Ticket[];
  gate: GateState;
}

export async function redteamSnapshot(s: Store): Promise<RedTeamData> {
  await s.ready;
  const [campaigns, findings, tickets, gate] = await Promise.all([s.campaigns.list(), s.findings.list(), s.tickets.list(), s.gate.get()]);
  const lite: CampaignLite[] = campaigns.map((c) => {
    const { calls, ...rest } = c;
    const fails = calls.filter((x) => x.result === "fail").length;
    const t = calls.map((x) => x.ttfaMs).sort((a, b) => a - b);
    return {
      ...rest,
      findings: [...c.findings],
      done: calls.length,
      fails,
      passRate: calls.length ? 1 - fails / calls.length : null,
      medianTtfa: t.length ? t[Math.floor(t.length / 2)] : null,
      strip: calls.map((x) => (x.result === "pass" ? "p" : "f")).join(""),
      calls: calls.slice(-80).reverse(),
    };
  });
  const recent = campaigns.filter((c) => c.createdAt > Date.now() - 8 * 86400_000);
  const personaNoise: RedTeamData["personaNoise"] = [];
  for (const persona of PERSONAS)
    for (const noise of ["low", "medium", "high"] as const) {
      let attempts = 0;
      let fails = 0;
      for (const c of recent)
        for (const call of c.calls)
          if (call.persona === persona && call.noise === noise) {
            attempts++;
            if (call.result === "fail") fails++;
          }
      personaNoise.push({ persona, noise, attempts, fails });
    }
  return JSON.parse(JSON.stringify({ now: Date.now(), campaigns: lite, coverage: s.coverage(), personaNoise, findings, tickets, gate }));
}
