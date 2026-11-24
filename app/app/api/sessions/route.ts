// GET /api/sessions?agent=&caller=&limit= — session summaries.  GET /api/sessions?id=<sessionId> — one session with full trace.
import { json } from "@/lib/api";
import type { AgentKind } from "@/lib/trace-types";
import { store } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const id = p.get("id");
  if (id) {
    const s = await store.sessions.get(id);
    return s ? json({ session: s }) : json({ error: "not_found" }, { status: 404 });
  }
  const sessions = await store.sessions.list({ agent: (p.get("agent") as AgentKind) ?? undefined, callerId: p.get("caller") ?? undefined, limit: Number(p.get("limit") ?? 200) || 200 });
  return json({ sessions });
}
