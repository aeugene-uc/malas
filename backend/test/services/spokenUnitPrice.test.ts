import { test } from "node:test";
import assert from "node:assert/strict";
import { readBareCorrectionPrice, resolveAmbiguousSpokenAmount } from "../../src/services/spokenUnitPrice.js";

test("readsACorrectionThatIsOnlyAPriceAndHowToReadIt", () => {
  assert.deepEqual(readBareCorrectionPrice("harganya Rp20.000"), { amount: 20_000, reading: "ambiguous", pricedUnit: null });
  assert.deepEqual(readBareCorrectionPrice("harganya jadi 20 ribu"), { amount: 20_000, reading: "ambiguous", pricedUnit: null });
  assert.deepEqual(readBareCorrectionPrice("harganya 6 ribu per gelas"), { amount: 6_000, reading: "unit", pricedUnit: "gelas" });
  assert.deepEqual(readBareCorrectionPrice("3 ribu sebiji"), { amount: 3_000, reading: "unit", pricedUnit: "biji" });
  assert.deepEqual(readBareCorrectionPrice("2 ribu satunya"), { amount: 2_000, reading: "each", pricedUnit: null });
  assert.deepEqual(readBareCorrectionPrice("20 ribu aja"), { amount: 20_000, reading: "total", pricedUnit: null });
  assert.deepEqual(readBareCorrectionPrice("harga 20 ribu"), { amount: 20_000, reading: "unit", pricedUnit: null });
});

test("ignoresACorrectionThatNamesAnItemOrHasNoPrice", () => {
  assert.equal(readBareCorrectionPrice("es tehnya jadi 12 gelas"), null);
  assert.equal(readBareCorrectionPrice("harga gula 20 ribu"), null);
  assert.equal(readBareCorrectionPrice("hapus yang gas"), null);
});

// "5 gelas harga 5 ribu" once asked "Rp 1.000 itu harga per gelas atau total?",
// because "ribu" alone reads as 1.000 and 5 x 1.000 equals the price.
test("neverReadsTheTailOfAMarkedPriceAsAnotherPrice", () => {
  const readAmbiguous = (transcript: string, quantity: string, amount: number): number | null =>
    resolveAmbiguousSpokenAmount({ transcript, itemName: "es teh", quantity, unit: "gelas", amount, lineCount: 1, isRevision: false });
  assert.equal(readAmbiguous("jual es teh 5 gelas harga 5 ribu", "5", 5_000), null);
  assert.equal(readAmbiguous("jual es teh 3 gelas masing-masing 3 ribu", "3", 3_000), null);
  assert.equal(readAmbiguous("jual es teh 5 gelas total 5 ribu", "5", 5_000), null);
  assert.equal(readAmbiguous("jual es teh 5 gelas harga dua puluh lima ribu", "5", 25_000), null);
  assert.equal(readAmbiguous("jual es teh 5 gelas 5 ribu", "5", 5_000), 5_000);
});
