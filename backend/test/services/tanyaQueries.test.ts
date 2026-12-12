import { test } from "node:test";
import assert from "node:assert/strict";
import { countDaysRecorded, groupPaymentsByMethod, isCountedInProfit, rankItemLines, rankRows, sumOpenBalances } from "../../src/services/tanyaQueries.js";
import { defaultTrackStock } from "../../src/services/catalogService.js";

test("leavesOutMoneyInCategoriesNotCountedInProfit", () => {
  assert.equal(isCountedInProfit([true, true]), true);
  assert.equal(isCountedInProfit([null]), true);
  assert.equal(isCountedInProfit([]), true);
  assert.equal(isCountedInProfit([false]), false);
  assert.equal(isCountedInProfit([false, true]), true);
});

test("countsEachRecordedDayOnceAndSkipsClosedDays", () => {
  const dates = ["2026-11-09", "2026-11-09", "2026-11-10", "2026-11-15"].map((date) => new Date(`${date}T00:00:00Z`));
  // 15 November 2026 is a Sunday, ISO weekday 7.
  assert.equal(countDaysRecorded(dates, []), 3);
  assert.equal(countDaysRecorded(dates, [7]), 2);
});

test("addsUpLinesPerNameAndRanksByAmount", () => {
  const rows = rankRows(
    [
      { label: "Es teh", amount: 15_000, quantity: "5", unit: null },
      { label: "Kopi susu", amount: 36_000, quantity: "2", unit: "porsi" },
      { label: "Es teh", amount: 9_000, quantity: "3", unit: null },
      { label: "Gula", amount: 8_000, quantity: "0.5", unit: "kg" },
      { label: "Gula", amount: 4_000, quantity: "0.25", unit: "kg" },
    ],
    2,
  );
  assert.deepEqual(rows, [
    { name: "Kopi susu", amount: 36_000, quantity: "2", unit: "porsi" },
    { name: "Es teh", amount: 24_000, quantity: "8", unit: null },
  ]);
  assert.equal(rankRows([{ label: "Gula", amount: 8_000, quantity: "0.5", unit: "kg" }, { label: "Gula", amount: 4_000, quantity: "0.25", unit: "kg" }], 3)[0]?.quantity, "0.75");
});

test("subtractsReturnedQuantities", () => {
  const [row] = rankRows([{ label: "Teh", amount: 30_000, quantity: "10", unit: null }, { label: "Teh", amount: -6_000, quantity: "-2", unit: null }], 3);
  assert.deepEqual([row?.amount, row?.quantity], [24_000, "8"]);
});

test("convertsMixedBundleAndBaseUnitsInItemRankingAndOmitsQuantityWhenUnconverted", () => {
  const converted = rankItemLines({
    lines: [
      { itemName: "Aqua", normalisedName: "aqua", amount: 44_000, quantity: "2", unit: "dos", itemUnit: "botol" },
      { itemName: "Aqua", normalisedName: "aqua", amount: 12_000, quantity: "3", unit: "botol", itemUnit: "botol" },
    ],
    conversions: [
      { normalisedItemName: "aqua", unitName: "dos", multiplier: 6, baseUnit: "botol" },
    ],
    limit: 3,
  });
  assert.deepEqual(converted, [
    { name: "Aqua", amount: 56_000, quantity: "15", unit: "botol" },
  ]);

  // Without a saved conversion, 2 dus + 3 pcs must not be summed into "5 pcs".
  const unconverted = rankItemLines({
    lines: [
      { itemName: "Mie", normalisedName: "mie", amount: 120_000, quantity: "2", unit: "dus", itemUnit: "pcs" },
      { itemName: "Mie", normalisedName: "mie", amount: 10_500, quantity: "3", unit: "pcs", itemUnit: "pcs" },
    ],
    conversions: [],
    limit: 3,
  });
  assert.deepEqual(unconverted, [
    { name: "Mie", amount: 130_500, quantity: null, unit: null },
  ]);
});

test("sumsPiutangPerPersonFromWhatIsStillUnpaid", () => {
  const balances = sumOpenBalances(
    [
      { direction: "IN", total: 30_000, paid: 0, personName: "Pak Budi" },
      { direction: "IN", total: 20_000, paid: 5_000, personName: "Pak Budi" },
      { direction: "IN", total: 50_000, paid: 50_000, personName: "Bu Ani" },
      { direction: "IN", total: 10_000, paid: 0, personName: null },
      { direction: "OUT", total: 99_000, paid: 0, personName: "Toko A" },
    ],
    "PIUTANG",
  );
  assert.deepEqual(balances, { rows: [{ personName: "Pak Budi", remaining: 45_000 }, { personName: null, remaining: 10_000 }], total: 55_000 });
});

test("countsUnpaidPurchasesAndOverpaymentsOwedBackAsUtang", () => {
  const balances = sumOpenBalances(
    [
      { direction: "OUT", total: 250_000, paid: 100_000, personName: "Toko Sumber Rejeki" },
      { direction: "IN", total: 640_000, paid: 660_000, personName: "Bu Rina" },
      { direction: "IN", total: 30_000, paid: 0, personName: "Pak Budi" },
    ],
    "UTANG",
  );
  assert.deepEqual(balances, { rows: [{ personName: "Toko Sumber Rejeki", remaining: 150_000 }, { personName: "Bu Rina", remaining: 20_000 }], total: 170_000 });
});

test("groupsCashInAndOutByPaymentMethodAndNormalisesAliases", () => {
  const rows = groupPaymentsByMethod([
    { amount: 100_000, label: "cash", direction: "IN", lines: [] },
    { amount: 40_000, label: "Tunai", direction: "OUT", lines: [] },
    { amount: 25_000, label: null, direction: "IN", lines: [] },
    { amount: 80_000, label: "GoPay", direction: "IN", lines: [] },
    { amount: 30_000, label: "gopay", direction: "OUT", lines: [] },
  ]);
  assert.deepEqual(rows, [
    { label: "Tunai", masuk: 125_000, keluar: 40_000, net: 85_000 },
    { label: "GoPay", masuk: 80_000, keluar: 30_000, net: 50_000 },
  ]);
});

test("defaultsTrackStockFalseForServiceStoresAndServiceUnits", () => {
  assert.equal(defaultTrackStock(["JASA"], "pcs"), false);
  assert.equal(defaultTrackStock(["MAKANAN_MINUMAN"], "sesi"), false);
  assert.equal(defaultTrackStock(["MAKANAN_MINUMAN", "JASA"], "pcs"), true);
  assert.equal(defaultTrackStock(["AGEN"], "dus"), true);
});
