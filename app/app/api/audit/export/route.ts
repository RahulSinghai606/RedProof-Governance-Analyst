// GET /api/audit/export?session= — evidence pack (JSON download): chain proof, controls, findings, approvals, events.
import { actorOf } from "@/lib/api";
import { buildEvidencePack } from "@/lib/governance";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const sessionId = new URL(req.url).searchParams.get("session") ?? undefined;
  const pack = await buildEvidencePack(getStore(), { sessionId, by: actorOf(req) });
  return new Response(JSON.stringify(pack, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${pack.id.toLowerCase()}-kosha-sahayak.json"`,
      "Cache-Control": "no-store",
    },
  });
}
