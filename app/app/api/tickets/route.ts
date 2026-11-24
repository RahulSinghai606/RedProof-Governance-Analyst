// GET /api/tickets — remediation tickets.  POST /api/tickets { title?, severity?, findingId?, sessionId?, assignee? }.
import { actorOf, body, guardRole, json } from "@/lib/api";
import { store } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return json({ tickets: await store.tickets.list() });
}

export async function POST(req: Request) {
  const denied = guardRole(req, "ticket");
  if (denied) return denied;
  const b = await body<Parameters<typeof store.tickets.create>[0]>(req);
  if (!b.title && !b.findingId) return json({ error: "title or findingId required" }, { status: 400 });
  const ticket = await store.tickets.create({ ...b, by: actorOf(req) });
  return json({ ticket }, { status: 201 });
}
