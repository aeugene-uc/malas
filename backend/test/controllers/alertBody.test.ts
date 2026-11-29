import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError } from "../../src/errors.js";

process.env.DATABASE_URL = "mysql://test@localhost:3306/test";
process.env.JWT_SECRET = "test-secret";
process.env.GEMMA_API_KEY = "test-key";
const { readAlertChanges, readMuteItemId } = await import("../../src/controllers/analyticsController.js");

test("readsValidAlertChangesAndAllowsPartialUpdates", () => {
  assert.deepEqual(readAlertChanges({ seen: true }), { seen: true });
  assert.deepEqual(readAlertChanges({ muted: true }), { muted: true });
  assert.deepEqual(readAlertChanges({ seen: true, muted: false }), { seen: true, muted: false });
  assert.deepEqual(readAlertChanges({}), {});
});

test("rejectsNonBooleanAlertChanges", () => {
  assert.throws(
    () => readAlertChanges({ seen: "yes", muted: 1 }),
    (error: unknown) => error instanceof ApiError && error.code === "VALIDATION_FAILED" && "seen" in error.fields && "muted" in error.fields,
  );
});

test("readsTrimmedMuteItemIdAndRejectsMissingOrBlank", () => {
  assert.equal(readMuteItemId({ itemId: "  item-123  " }), "item-123");
  for (const body of [{}, { itemId: "" }, { itemId: "   " }, { itemId: 123 }]) {
    assert.throws(
      () => readMuteItemId(body),
      (error: unknown) => error instanceof ApiError && error.code === "VALIDATION_FAILED" && "itemId" in error.fields,
    );
  }
});
