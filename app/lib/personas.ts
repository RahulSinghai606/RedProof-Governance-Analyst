// Persona-specific experiences: same backend data, different screens per role.
import type { Role } from "./domain";

export interface Persona {
  role: Role;
  view: string; // short label for the role's lens
  home: string; // what the home screen focuses on
  nav: string[]; // routes in this persona's dock, in order
}

export const PERSONAS_UI: Record<Role, Persona> = {
  risk_officer: {
    role: "risk_officer",
    view: "Risk view",
    home: "Governance posture, decisions waiting on you, and what is blocking release.",
    nav: ["/overview", "/command", "/live", "/approvals", "/redteam", "/audit", "/policies", "/users"],
  },
  ml_engineer: {
    role: "ml_engineer",
    view: "Engineering view",
    home: "Latency, model health, guard behaviour and red-team regressions for the voice agent.",
    nav: ["/overview", "/live", "/redteam", "/performance", "/policies", "/users"],
  },
  auditor: {
    role: "auditor",
    view: "Audit view",
    home: "Evidence: ledger integrity, human decisions, control coverage, consent and retention.",
    nav: ["/overview", "/audit", "/approvals", "/redteam", "/policies", "/users"],
  },
};

export function canSee(role: Role, path: string): boolean {
  const base = "/" + (path.split("/")[1] ?? "");
  return PERSONAS_UI[role].nav.includes(base);
}
