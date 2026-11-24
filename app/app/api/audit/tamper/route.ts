// POST /api/audit/tamper { seq? } — DEMO ONLY (Auditor role): flips one stored payload in memory
// without re-hashing, so the next verification fails at that seq. { restore: true } undoes it.
import { body, guardRole, json } from "@/lib/api";
import { store } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const denied = guardRole(req, "tamper");
  if (denied) return denied;
  const b = await body<{ seq: number; restore: boolean }>(req);
  if (b.restore) return json(await store.audit.restore());
  return json(await store.audit.tamper(b.seq));
}
