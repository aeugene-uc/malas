import assert from "node:assert/strict";
import { test } from "node:test";
import { buildDrafts, savedItemKey, type SavedRecords } from "../../src/services/draftBuilder.js";
import { resolveItemName } from "../../src/services/spokenItemName.js";

const savedNames = ["Nasi Goreng", "Aqua", "Kopi", "Kopi Susu", "Gula", "Pensil", "Cuci Motor", "Indomie Goreng"];

function resolve(options: { name: string; spokenName: string; unit?: string; transcript?: string }): string | null {
  const { name, spokenName, unit, transcript } = options;
  return resolveItemName({ name, spokenName, unit: unit ?? null, transcript: transcript ?? `jual ${spokenName} 2`, savedNames });
}

test("keepsTheOwnersWordsWhenTheModelPicksASavedItemThatOnlyLooksLikeThem", () => {
  assert.equal(resolve({ name: "Nasi Goreng", spokenName: "nasi uduk" }), "nasi uduk");
  assert.equal(resolve({ name: "Pensil", spokenName: "penghapus" }), "penghapus");
  assert.equal(resolve({ name: "Gula", spokenName: "gula merah" }), "gula merah");
  assert.equal(resolve({ name: "Cuci Motor", spokenName: "cuci mobil" }), "cuci mobil");
});

test("keepsTheSavedNameForAMisheardOrShortenedItem", () => {
  assert.equal(resolve({ name: "Aqua", spokenName: "akua" }), "Aqua");
  assert.equal(resolve({ name: "Aqua", spokenName: "aqua botol", unit: "botol" }), "Aqua");
  assert.equal(resolve({ name: "Kopi Susu", spokenName: "kopisusu" }), "Kopi Susu");
  assert.equal(resolve({ name: "Nasi Goreng", spokenName: "nasi" }), "Nasi Goreng");
  assert.equal(resolve({ name: "Indomie Goreng", spokenName: "indomi gorengnya" }), "Indomie Goreng");
});

test("prefersTheSavedItemWithExactlyTheWordsSaid", () => {
  assert.equal(resolve({ name: "Kopi Susu", spokenName: "kopi" }), "Kopi");
});

test("ignoresSpokenWordsThatAreNotInTheTranscript", () => {
  assert.equal(resolve({ name: "Gula", spokenName: "gula merah", transcript: "harganya jadi 20 ribu" }), "Gula");
});

test("asksThePriceOfAnUnlistedItemInsteadOfUsingTheOneItLooksLike", () => {
  const saved: SavedRecords = {
    itemsByKey: new Map([[savedItemKey("IN", "Nasi Goreng"), { id: "item-nasi", name: "Nasi Goreng", categoryId: null, unit: "pcs", savedPrice: 30_000 }]]),
    personIdsByName: new Map(),
  };
  const sell = (spokenName: string) => {
    const built = buildDrafts({
      heardLines: [
        {
          direction: "IN",
          name: "Nasi Goreng",
          spokenName,
          quantityText: "2",
          unit: "pcs",
          unitPriceText: null,
          amountText: null,
          priceKind: null,
          proposedUnitConversion: null,
          paidText: null,
          person: null,
          dueInDays: null,
          category: null,
          paymentLabel: null,
          dateOffset: 0,
          confidence: 0.9,
        },
      ],
      source: "VOICE",
      inputId: "input-1",
      todayBusinessDate: "2026-12-12",
      transcript: `jual ${spokenName} 2 pcs`,
      saved,
    });
    const line = built.drafts[0]?.lines[0];
    return [line?.itemId, line?.itemName, line?.lineTotal, ...built.clarifications.map((card) => card.question)];
  };
  assert.deepEqual(sell("nasi uduk"), [null, "nasi uduk", null, "Berapa harga per pcs nasi uduk?"]);
  assert.deepEqual(sell("nasi goreng"), ["item-nasi", "Nasi Goreng", 60_000]);
});
