// Small helpers for route handlers. Server-only.
import { ACTOR_BY_ROLE, ROLE_HEADER, roleCan, type Role } from "./domain";

export function json(data: unknown, init: ResponseInit = {}) {
  return Response.json(data, { ...init, headers: { "Cache-Control": "no-store", ...(init.headers ?? {}) } });
}

export function roleOf(req: Request): Role {
  const r = req.headers.get(ROLE_HEADER);
  return r === "ml_engineer" || r === "auditor" || r === "risk_officer" ? r : "risk_officer";
}

export function actorOf(req: Request): string {
  return req.headers.get("x-redproof-actor") ?? ACTOR_BY_ROLE[roleOf(req)];
}

/** Returns a 403 Response if the caller's role may not perform `action`, else null. */
export function guardRole(req: Request, action: string): Response | null {
  const role = roleOf(req);
  if (roleCan(role, action)) return null;
  return json({ error: "forbidden", detail: `Role '${role}' cannot perform '${action}'.` }, { status: 403 });
}

export async function body<T>(req: Request): Promise<Partial<T>> {
  try {
    return (await req.json()) as Partial<T>;
  } catch {
    return {};
  }
}
