import { test } from "node:test";
import assert from "node:assert/strict";
import { readBareCorrectionPrice } from "../../src/services/spokenUnitPrice.js";

test("readsACorrectionThatIsOnlyAPriceAndHowToReadIt", () => {
  assert.deepEqual(readBareCorrectionPrice("harganya Rp20.000"), { amount: 20_000, reading: "ambiguous" });
  assert.deepEqual(readBareCorrectionPrice("harganya jadi 20 ribu"), { amount: 20_000, reading: "ambiguous" });
  assert.deepEqual(readBareCorrectionPrice("harganya 6 ribu per gelas"), { amount: 6_000, reading: "unit" });
  assert.deepEqual(readBareCorrectionPrice("20 ribu aja"), { amount: 20_000, reading: "total" });
  assert.deepEqual(readBareCorrectionPrice("harga 20 ribu"), { amount: 20_000, reading: "unit" });
});

test("ignoresACorrectionThatNamesAnItemOrHasNoPrice", () => {
  assert.equal(readBareCorrectionPrice("es tehnya jadi 12 gelas"), null);
  assert.equal(readBareCorrectionPrice("harga gula 20 ribu"), null);
  assert.equal(readBareCorrectionPrice("hapus yang gas"), null);
});
