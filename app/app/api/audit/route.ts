// GET /api/audit?limit=&before=&session=&type=&actor=&q= — append-only, hash-chained ledger (newest first).
import { json } from "@/lib/api";
import { store } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const res = await store.audit.list({
    limit: Math.min(1000, Number(p.get("limit") ?? 200) || 200),
    beforeSeq: Number(p.get("before")) || undefined,
    sessionId: p.get("session") ?? undefined,
    type: p.get("type") ?? undefined,
    actor: p.get("actor") ?? undefined,
    q: p.get("q") ?? undefined,
  });
  return json(res);
}
