// GET /api/campaigns — campaigns (with per-call results) + language × attack coverage.
// POST /api/campaigns { name?, langs?, attacks?, personas?, noise?, calls?, retestOf? } — start a campaign.
// NOTE: until the voice agent's attacker callers are wired in, calls are simulated by timers (mode:"simulated").
import { actorOf, body, guardRole, json } from "@/lib/api";
import { store } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const light = new URL(req.url).searchParams.get("light") === "1";
  const campaigns = await store.campaigns.list();
  return json({
    campaigns: light ? campaigns.map((c) => ({ ...c, calls: c.calls.slice(-30) })) : campaigns,
    coverage: store.coverage(),
  });
}

export async function POST(req: Request) {
  const denied = guardRole(req, "campaign");
  if (denied) return denied;
  const b = await body<Parameters<typeof store.campaigns.start>[0]>(req);
  const campaign = await store.campaigns.start({ ...b, createdBy: actorOf(req) });
  return json({ campaign }, { status: 201 });
}
