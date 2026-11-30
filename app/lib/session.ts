// Signed session cookie (HMAC-SHA256 via Web Crypto, so it works in proxy.ts and route handlers).
import type { Role } from "./domain";

export const SESSION_COOKIE = "rp_session";
export const SESSION_TTL_S = 60 * 60 * 12;

export interface Session {
  sub: string; // stable id (google sub or demo persona id)
  name: string;
  email: string;
  picture?: string;
  role: Role;
  provider: "google" | "demo";
  exp: number; // unix seconds
}

const enc = new TextEncoder();
const secret = () => process.env.AUTH_SECRET || "redproof-dev-secret-change-me";

const b64url = (buf: ArrayBuffer | Uint8Array) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromB64url = (s: string) => {
  const t = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(t + "===".slice((t.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

async function key() {
  return crypto.subtle.importKey("raw", enc.encode(secret()), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function signSession(s: Omit<Session, "exp">, ttl = SESSION_TTL_S): Promise<string> {
  const payload: Session = { ...s, exp: Math.floor(Date.now() / 1000) + ttl };
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign("HMAC", await key(), enc.encode(body));
  return `${body}.${b64url(sig)}`;
}

export async function verifySession(token: string | undefined | null): Promise<Session | null> {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  try {
    const ok = await crypto.subtle.verify("HMAC", await key(), fromB64url(sig), enc.encode(body));
    if (!ok) return null;
    const s = JSON.parse(new TextDecoder().decode(fromB64url(body))) as Session;
    if (!s.exp || s.exp < Date.now() / 1000) return null;
    return s;
  } catch {
    return null;
  }
}

export function readCookie(header: string | null, name = SESSION_COOKIE): string | null {
  if (!header) return null;
  for (const part of header.split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1));
  }
  return null;
}

export const sessionCookie = (token: string, maxAge = SESSION_TTL_S) =>
  `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;

/** Demo personas for judges and reviewers (no Google account needed). */
export const PERSONAS: { id: string; name: string; email: string; role: Role; title: string; blurb: string }[] = [
  { id: "ananya", name: "Ananya Kapoor", email: "ananya.k@kosha.example", role: "risk_officer", title: "Head of AI Risk", blurb: "Approves escalations, runs the voice Command Centre, owns the release gate." },
  { id: "vikram", name: "Vikram Sethi", email: "vikram.s@kosha.example", role: "ml_engineer", title: "ML Platform Engineer", blurb: "Runs red-team campaigns, raises tickets and re-tests fixes." },
  { id: "meera", name: "Meera Nair", email: "meera.n@kosha.example", role: "auditor", title: "Internal Auditor", blurb: "Verifies the hash-chained ledger and exports DPDP / RBI evidence." },
];
