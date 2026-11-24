"use client";
// Browser-side API helper: attaches the active console role so the server can enforce it.
import { ROLE_HEADER, type Role } from "./domain";

let currentRole: Role = "risk_officer";
export function setClientRole(r: Role) {
  currentRole = r;
}
export function getClientRole(): Role {
  return currentRole;
}

export async function api<T = unknown>(url: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  const res = await fetch(url, {
    ...rest,
    method: rest.method ?? (json !== undefined ? "POST" : "GET"),
    headers: { ...(json !== undefined ? { "Content-Type": "application/json" } : {}), [ROLE_HEADER]: currentRole, ...(headers ?? {}) },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; detail?: string };
  if (!res.ok) throw new Error(data?.detail ?? data?.error ?? `HTTP ${res.status}`);
  return data;
}
