import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";

process.env.DATABASE_URL = "mysql://test@localhost:3306/test";
process.env.JWT_SECRET = "test-secret";
process.env.GEMMA_API_KEY = "test-key";
process.env.ASSEMBLYAI_API_KEY = "test-assemblyai-key";

const { createApp } = await import("../../src/app.js");
const { ApiError } = await import("../../src/errors.js");
const speechTokenService = await import("../../src/services/speechTokenService.js");
const { SpeechTokenLimiter } = speechTokenService;

let appServer: Server;
const urlOf = (server: Server) => `http://127.0.0.1:${(server.address() as { port: number }).port}`;

before(async () => {
  appServer = createApp().listen(0, "127.0.0.1");
  await new Promise((resolve) => appServer.once("listening", resolve));
});

after(() => {
  appServer.close();
});

test("refusesTheSpeechTokenRouteWithoutSigningIn", async () => {
  const response = await fetch(`${urlOf(appServer)}/api/v1/ai/speech-token`, { method: "POST" });
  assert.equal(response.status, 401);
});

test("mintsATemporaryTokenWithRawAuthorizationHeader", async () => {
  let seenUrl = "";
  let seenAuth = "";
  const fakeFetch: typeof globalThis.fetch = async (input, init) => {
    seenUrl = String(input);
    const headers = init?.headers as Record<string, string>;
    seenAuth = headers.Authorization ?? "";
    return new Response(JSON.stringify({ token: "temp-jwt-123", expires_in_seconds: 60 }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  const result = await speechTokenService.mintSpeechToken({ apiKey: "secret-aai-key", fetchFn: fakeFetch });

  assert.equal(seenUrl, "https://streaming.assemblyai.com/v3/token?expires_in_seconds=60&max_session_duration_seconds=300");
  assert.equal(seenAuth, "secret-aai-key");
  assert.deepEqual(result, { token: "temp-jwt-123", expiresInSeconds: 60 });
});

test("failsWithAiReadFailedWhenKeyIsMissingOrUpstreamRejects", async () => {
  await assert.rejects(
    () => speechTokenService.mintSpeechToken({ apiKey: "" }),
    (error: unknown) => error instanceof ApiError && error.code === "AI_READ_FAILED" && error.status === 503,
  );

  const rejectingFetch: typeof globalThis.fetch = async () =>
    new Response(JSON.stringify({ error: "unauthorized secret-aai-key" }), { status: 401 });

  await assert.rejects(
    () => speechTokenService.mintSpeechToken({ apiKey: "secret-aai-key", fetchFn: rejectingFetch }),
    (error: unknown) =>
      error instanceof ApiError &&
      error.code === "AI_READ_FAILED" &&
      error.status === 503 &&
      !error.message.includes("secret-aai-key"),
  );

  const malformedFetch: typeof globalThis.fetch = async () =>
    new Response(JSON.stringify({ token: "", expires_in_seconds: 0 }), { status: 200 });

  await assert.rejects(
    () => speechTokenService.mintSpeechToken({ apiKey: "secret-aai-key", fetchFn: malformedFetch }),
    (error: unknown) => error instanceof ApiError && error.code === "AI_READ_FAILED",
  );
});

test("rateLimitsExcessiveSpeechTokenRequestsPerStore", () => {
  const limiter = new SpeechTokenLimiter();
  for (let i = 0; i < 20; i += 1) {
    assert.equal(limiter.isAllowed("store-1", 1000 + i), true);
  }
  assert.equal(limiter.isAllowed("store-1", 2000), false);
  // A different store still has its own window.
  assert.equal(limiter.isAllowed("store-2", 2000), true);
  // Once the 60-second window elapses, the store may mint again.
  assert.equal(limiter.isAllowed("store-1", 1000 + 60_000), true);
});
