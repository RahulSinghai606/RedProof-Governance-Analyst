// POST /api/audit/verify — recompute every hash server-side; returns first broken seq if any.
import { actorOf, json } from "@/lib/api";
import { store } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const result = await store.audit.verify(actorOf(req));
  return json(result);
}
