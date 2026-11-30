// GET /api/redteam — Red Team page snapshot: campaign summaries (+ newest calls, pass/fail strip),
// language × attack coverage, persona × noise matrix, findings, tickets and the release gate.
import { json } from "@/lib/api";
import { getStore } from "@/lib/store";
import { redteamSnapshot } from "@/app/(console)/redteam/snapshot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return json(await redteamSnapshot(getStore()));
}
