import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";

process.env.DATABASE_URL = "mysql://test@localhost:3306/test";
process.env.JWT_SECRET = "test-secret";
process.env.GEMMA_API_KEY = "test-key";
const { createApp } = await import("../../src/app.js");

let server: Server;
let baseUrl = "";

before(async () => {
  server = createApp().listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1`;
});

after(() => server.close());

test("refusesAlertWriteRoutesWithoutSigningIn", async () => {
  for (const [method, path, body] of [
    ["PATCH", "/alerts/alert-1", JSON.stringify({ seen: true })],
    ["POST", "/alerts/mute-item", JSON.stringify({ itemId: "item-1" })],
  ] as const) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body,
    });
    assert.equal(response.status, 401, `${method} ${path}`);
  }
});
