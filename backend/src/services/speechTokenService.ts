import { config } from "../config.js";
import { ApiError } from "../errors.js";

// Mints short-lived AssemblyAI Streaming v3 tokens so the permanent API key
// never ships inside the mobile app.

const ASSEMBLYAI_TOKEN_URL = "https://streaming.assemblyai.com/v3/token";
const TOKEN_EXPIRES_IN_SECONDS = 60;
const MAX_SESSION_DURATION_SECONDS = 300;
const TOKEN_REQUEST_TIMEOUT_MS = 10_000;

const MAX_MINTS_PER_WINDOW = 20;
const LIMIT_WINDOW_MS = 60 * 1000;
const SWEEP_AT_SIZE = 1000;

export type SpeechToken = {
  token: string;
  expiresInSeconds: number;
};

type FetchFn = typeof globalThis.fetch;

type MintOptions = {
  apiKey?: string;
  fetchFn?: FetchFn;
};

type WindowCount = { count: number; windowStart: number };

export async function mintSpeechToken(options: MintOptions = {}): Promise<SpeechToken> {
  const apiKey = (options.apiKey ?? config.assemblyAiApiKey).trim();
  if (apiKey === "") {
    throw new ApiError({ code: "AI_READ_FAILED", message: "Layanan suara belum siap" });
  }
  const fetchFn = options.fetchFn ?? globalThis.fetch;
  const tokenUrl = buildTokenUrl();
  let response: Response;
  try {
    // AssemblyAI expects the raw API key in Authorization without a Bearer prefix.
    response = await fetchFn(tokenUrl, {
      method: "GET",
      headers: { Authorization: apiKey },
      signal: AbortSignal.timeout(TOKEN_REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new ApiError({ code: "AI_READ_FAILED", message: "Layanan suara sedang sibuk, coba lagi" });
  }
  if (!response.ok) {
    throw new ApiError({ code: "AI_READ_FAILED", message: "Layanan suara sedang sibuk, coba lagi" });
  }
  const payload = await readJson(response);
  const parsed = parseTokenPayload(payload);
  if (parsed === null) {
    throw new ApiError({ code: "AI_READ_FAILED", message: "Layanan suara sedang sibuk, coba lagi" });
  }
  return parsed;
}

export class SpeechTokenLimiter {
  private readonly countByStore = new Map<string, WindowCount>();

  isAllowed(storeId: string, nowMs: number): boolean {
    const entry = this.countByStore.get(storeId);
    if (entry === undefined || nowMs - entry.windowStart >= LIMIT_WINDOW_MS) {
      this.countByStore.set(storeId, { count: 1, windowStart: nowMs });
      if (this.countByStore.size > SWEEP_AT_SIZE) {
        this.sweep(nowMs);
      }
      return true;
    }
    if (entry.count >= MAX_MINTS_PER_WINDOW) {
      return false;
    }
    entry.count += 1;
    return true;
  }

  private sweep(nowMs: number): void {
    for (const [storeId, entry] of this.countByStore) {
      if (nowMs - entry.windowStart >= LIMIT_WINDOW_MS) {
        this.countByStore.delete(storeId);
      }
    }
  }
}

function buildTokenUrl(): string {
  const params = new URLSearchParams({
    expires_in_seconds: String(TOKEN_EXPIRES_IN_SECONDS),
    max_session_duration_seconds: String(MAX_SESSION_DURATION_SECONDS),
  });
  return `${ASSEMBLYAI_TOKEN_URL}?${params.toString()}`;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function parseTokenPayload(payload: unknown): SpeechToken | null {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return null;
  }
  const record = payload as Record<string, unknown>;
  const token = typeof record.token === "string" ? record.token.trim() : "";
  const expiresInSeconds = record.expires_in_seconds;
  if (token === "" || typeof expiresInSeconds !== "number" || !Number.isFinite(expiresInSeconds) || expiresInSeconds <= 0) {
    return null;
  }
  return { token, expiresInSeconds };
}
