import { test } from "node:test";
import assert from "node:assert/strict";
import { computeStockRows } from "../../src/services/tanyaQueries.js";

test("computesStockAcrossBundleUnitConversionsAndBaseSales", () => {
  const rows = computeStockRows({
    name: "teh pucuk harum",
    lines: [
      { itemName: "Teh Pucuk Harum", normalisedName: "teh pucuk harum", direction: "OUT", quantity: 1, unit: "dus" },
      { itemName: "Teh Pucuk Harum", normalisedName: "teh pucuk harum", direction: "IN", quantity: 3, unit: "botol" },
    ],
    conversions: [
      { normalisedItemName: "teh pucuk harum", unitName: "dus", multiplier: 6, baseUnit: "botol" },
    ],
  });

  assert.deepEqual(rows, [
    {
      name: "Teh Pucuk Harum",
      bought: 6,
      sold: 3,
      remaining: 3,
      baseUnit: "botol",
      unconvertedUnits: [],
    },
  ]);
});

test("flagsUnconvertedBundleUnitsWhenNoConversionExists", () => {
  const rows = computeStockRows({
    name: "teh pucuk",
    lines: [
      { itemName: "Teh Pucuk Harum", normalisedName: "teh pucuk harum", direction: "OUT", quantity: 1, unit: "dus" },
      { itemName: "Teh Pucuk Harum", normalisedName: "teh pucuk harum", direction: "IN", quantity: 3, unit: "botol" },
    ],
    conversions: [],
  });

  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0]?.unconvertedUnits, ["dus"]);
});

test("neverCountsADusAsOnePieceWhenOnlyItsPriceIsSaved", () => {
  const rows = computeStockRows({
    name: "teh pucuk",
    lines: [
      { itemName: "Teh Pucuk", normalisedName: "teh pucuk", direction: "OUT", quantity: 2, unit: "dus" },
      { itemName: "Teh Pucuk", normalisedName: "teh pucuk", direction: "IN", quantity: 3, unit: "botol" },
    ],
    conversions: [{ normalisedItemName: "teh pucuk", unitName: "dus", multiplier: 1, baseUnit: "dus" }],
  });

  assert.deepEqual([rows[0]?.baseUnit, rows[0]?.unconvertedUnits], ["botol", ["dus"]]);
});

test("flagsDosAndOtherDraftBuilderBundleUnitsWhenUnconverted", () => {
  const rows = computeStockRows({
    name: "aqua",
    lines: [
      { itemName: "Aqua", normalisedName: "aqua", direction: "OUT", quantity: 2, unit: "dos" },
      { itemName: "Aqua", normalisedName: "aqua", direction: "OUT", quantity: 1, unit: "peti" },
      { itemName: "Aqua", normalisedName: "aqua", direction: "IN", quantity: 3, unit: "botol" },
    ],
    conversions: [],
  });

  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.baseUnit, "botol");
  assert.deepEqual(rows[0]?.unconvertedUnits, ["dos", "peti"]);
});
