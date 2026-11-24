/**
 * Vertex AI auth for @google/genai.
 *
 * Order:
 *   1. Application Default Credentials (Cloud Run / `gcloud auth application-default login`).
 *   2. Dev fallback: `gcloud auth print-access-token` via child_process, wrapped in a
 *      duck-typed auth client passed as `googleAuthOptions.authClient`. Token is cached
 *      and refreshed ~5 min before expiry.
 */
import { execFile } from "node:child_process";
import { GoogleGenAI } from "@google/genai";

export const PROJECT = process.env.GOOGLE_CLOUD_PROJECT || "ai-proposal-464206";

type AuthMode = "adc" | "gcloud";
let mode: AuthMode | null = null;
let modePromise: Promise<AuthMode> | null = null;

let cachedToken: { token: string; exp: number } | null = null;
let inflight: Promise<string> | null = null;

function gcloudToken(): Promise<string> {
  if (cachedToken && cachedToken.exp - Date.now() > 5 * 60_000) return Promise.resolve(cachedToken.token);
  if (inflight) return inflight;
  inflight = new Promise<string>((resolve, reject) => {
    const bin = process.env.GCLOUD_BIN || "gcloud";
    execFile(bin, ["auth", "print-access-token"], { timeout: 20_000 }, (err, stdout) => {
      inflight = null;
      if (err) return reject(new Error("gcloud auth print-access-token failed: " + err.message));
      const token = stdout.trim();
      cachedToken = { token, exp: Date.now() + 55 * 60_000 };
      resolve(token);
    });
  });
  return inflight;
}

/** Minimal AuthClient shape that google-auth-library's GoogleAuth calls into. */
const gcloudAuthClient = {
  async getRequestHeaders() {
    const token = await gcloudToken();
    return new Headers({ Authorization: `Bearer ${token}` });
  },
  async getAccessToken() {
    return { token: await gcloudToken() };
  },
};

async function adcWorks(): Promise<boolean> {
  if (process.env.REDPROOF_FORCE_GCLOUD === "1") return false;
  try {
    const { GoogleAuth } = await import("google-auth-library");
    const auth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] });
    const client = await Promise.race([
      auth.getClient(),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error("adc timeout")), 4000)),
    ]);
    const t = await (client as { getAccessToken(): Promise<{ token?: string | null }> }).getAccessToken();
    return !!t?.token;
  } catch {
    return false;
  }
}

export function authMode(): Promise<AuthMode> {
  if (mode) return Promise.resolve(mode);
  if (!modePromise) {
    modePromise = (async () => {
      const m: AuthMode = (await adcWorks()) ? "adc" : "gcloud";
      if (m === "gcloud") await gcloudToken(); // fail fast if gcloud is not logged in either
      mode = m;
      console.log(`[voice/auth] using ${m === "adc" ? "Application Default Credentials" : "gcloud access token (dev fallback)"}`);
      return m;
    })().catch((e) => {
      modePromise = null;
      throw e;
    });
  }
  return modePromise;
}

const clients = new Map<string, GoogleGenAI>();

/** Get a GoogleGenAI Vertex client for a location (cached per location). */
export async function getAI(location: string): Promise<GoogleGenAI> {
  const m = await authMode();
  const key = `${m}:${location}`;
  let ai = clients.get(key);
  if (!ai) {
    ai = new GoogleGenAI({
      vertexai: true,
      project: PROJECT,
      location,
      ...(m === "gcloud"
        ? // eslint-disable-next-line @typescript-eslint/no-explicit-any
          { googleAuthOptions: { authClient: gcloudAuthClient as any } }
        : {}),
    });
    clients.set(key, ai);
  }
  return ai;
}

/** True when some credential is available (used for DEMO_MODE fallbacks). */
export async function hasCredentials(): Promise<boolean> {
  try {
    await authMode();
    return true;
  } catch {
    return false;
  }
}
