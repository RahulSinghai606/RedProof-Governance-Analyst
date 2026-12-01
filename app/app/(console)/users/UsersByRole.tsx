"use client";
// /users: Risk Officer and ML Engineer keep the risk-first caller view; the Auditor gets the
// DPDP view (consent, retention, data-subject rights, PII handling per caller).
import { useApp } from "@/components/providers";
import { UsersClient } from "./UsersClient";
import { AuditorUsers, type AuditorUsersInitial } from "./AuditorUsers";

export function UsersByRole({ initial }: { initial: AuditorUsersInitial }) {
  const { role } = useApp();
  if (role === "auditor") return <AuditorUsers initial={initial} />;
  return <UsersClient initial={initial} />;
}
