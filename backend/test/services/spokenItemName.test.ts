import assert from "node:assert/strict";
import { test } from "node:test";
import type { HeardLine } from "../../src/ai/readPrompt.js";
import { buildDrafts, savedItemKey, type SavedRecords } from "../../src/services/draftBuilder.js";
import { resolveItemName } from "../../src/services/spokenItemName.js";

const heardNasi: HeardLine = {
  direction: "IN",
  name: "Nasi Goreng",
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
};

const savedNames = ["Nasi Goreng", "Aqua", "Kopi", "Kopi Susu", "Gula", "Pensil", "Cuci Motor", "Indomie Goreng"];

function resolve(options: { name: string | null; spokenName: string; unit?: string; transcript?: string; openNames?: string[] }): string | null {
  const { name, spokenName, unit, transcript, openNames } = options;
  return resolveItemName({
    name,
    spokenName,
    unit: unit ?? null,
    transcript: transcript ?? `jual ${spokenName} 2`,
    savedNames,
    openNames: openNames ?? [],
  }).name;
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

test("keepsTheItemOfTheOpenDraftInACorrection", () => {
  const correction = { name: "Kopi Susu", spokenName: "kopi", transcript: "kopinya jadi 3" };
  assert.equal(resolve({ ...correction, openNames: ["Kopi Susu"] }), "Kopi Susu");
  assert.equal(resolve({ name: "Nasi Goreng", spokenName: "nasi uduk", openNames: ["Nasi Goreng"] }), "nasi uduk");
});

test("asksWhichItemWhenTheWordsFitSeveralSavedOnes", () => {
  const sellNasi = (options: { spokenName: string; price?: string }) => {
    const { spokenName, price } = options;
    const item = (id: string, name: string, savedPrice: number) => ({ id, name, categoryId: null, unit: "pcs", savedPrice });
    const built = buildDrafts({
      heardLines: [{ ...heardNasi, spokenName, unitPriceText: price ?? null }],
      heardClarifications: [{ lineIndex: 0, field: "itemName", question: "Nasi apa?", options: [{ label: "Nasi Goreng", value: "Nasi Goreng" }] }],
      source: "VOICE",
      inputId: "input-1",
      todayBusinessDate: "2026-12-12",
      transcript: `jual ${spokenName} 2 pcs${price === undefined ? "" : ` harga ${price}`}`,
      saved: {
        itemsByKey: new Map([
          [savedItemKey("IN", "Nasi Goreng"), item("item-goreng", "Nasi Goreng", 30_000)],
          [savedItemKey("IN", "Nasi Uduk"), item("item-uduk", "Nasi Uduk", 12_000)],
          [savedItemKey("OUT", "Nasi Uduk"), item("item-uduk-beli", "Nasi Uduk", 9_000)],
        ]),
        personIdsByName: new Map(),
      },
    });
    const line = built.drafts[0]?.lines[0];
    const card = built.clarifications.filter((each) => each.field === "itemName");
    return { item: [line?.itemId, line?.itemName, line?.lineTotal], card };
  };

  const which = sellNasi({ spokenName: "nasi" });
  assert.deepEqual(which.item, [null, "nasi", null]);
  assert.deepEqual(which.card, [
    {
      draftIndex: 0,
      lineIndex: 0,
      field: "itemName",
      question: "Nasi yang mana?",
      options: [
        { label: "Nasi Goreng", value: "Nasi Goreng", categoryId: null, itemId: "item-goreng", unitPrice: 30_000, lineTotal: 60_000 },
        { label: "Nasi Uduk", value: "Nasi Uduk", categoryId: null, itemId: "item-uduk", unitPrice: 12_000, lineTotal: 24_000 },
      ],
    },
  ]);
  assert.deepEqual(sellNasi({ spokenName: "nasi goreng" }).item, ["item-goreng", "Nasi Goreng", 60_000]);
  const priced = sellNasi({ spokenName: "nasi", price: "15 ribu" });
  assert.deepEqual([priced.item, priced.card[0]?.options.map((option) => option.lineTotal)], [[null, "nasi", 30_000], [30_000, 30_000]]);
});

test("takesTheOwnersWordsWhenTheModelGivesNoName", () => {
  assert.equal(resolve({ name: null, spokenName: "sendal", unit: "pasang" }), "sendal");
  assert.equal(resolve({ name: null, spokenName: "aqua" }), "Aqua");
  assert.equal(resolve({ name: null, spokenName: "sendal", transcript: "omzet hari ini 500 ribu" }), null);
  const { drafts } = buildDrafts({
    source: "VOICE",
    inputId: null,
    todayBusinessDate: "2026-12-12",
    heardLines: [{ ...heardNasi, name: null, spokenName: "sendal", quantityText: "3", unit: "pasang", amountText: "60 ribu" }],
    transcript: "jual sendal 3 pasang 60 ribu",
  });
  assert.equal(drafts[0]?.lines[0]?.itemName, "sendal");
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
      heardLines: [{ ...heardNasi, spokenName }],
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
