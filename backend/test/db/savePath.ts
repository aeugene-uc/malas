import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import type { Server } from "node:http";
import { createApp } from "../../src/app.js";
import { config } from "../../src/config.js";
import { prisma } from "../../src/db.js";
import { resolveBusinessDate } from "../../src/services/businessDate.js";
import { fixedCategoryRows } from "../../src/services/categories.js";
import { signToken } from "../../src/services/token.js";

// S5 Simpan end to end, through the route, on real rows: name resolution, §10
// recompute, discount, the soft warnings and idempotency. Needs a database, so
// it runs with `npm run test:db`. It seeds its own two owners and deletes them.

type Owner = { userId: string; storeId: string; token: string; categoryIdByKey: Map<string, string> };
type SaveReply = {
  status: number;
  body: {
    transaction: {
      id: string;
      businessDate: string;
      total: number;
      paid: number;
      remaining: number;
      person: { id: string; name: string } | null;
      lines: { id: string; item: { id: string; name: string } | null; category: { id: string; name: string } | null; quantity: string | null; unitPrice: number | null; lineTotal: number; discount: number; isNew: boolean }[];
    };
    warnings: { code: string; lineId?: string; transactionId?: string }[];
    error?: { code: string; fields: Record<string, string> };
  };
};

let server: Server;
let baseUrl = "";
let owner: Owner;
let otherOwner: Owner;
let today = "";

before(async () => {
  owner = await createOwner("S5 Warung");
  otherOwner = await createOwner("S5 Tetangga");
  today = resolveBusinessDate({ now: new Date(), timezone: "Asia/Jakarta", dayChangeHour: 4 });
  server = createApp().listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1`;
});

after(async () => {
  server.close();
  await prisma.user.deleteMany({ where: { id: { in: [owner?.userId, otherOwner?.userId].filter((id): id is string => id !== undefined) } } });
  await prisma.$disconnect();
});

test("savesSpokenTotalAndRecordsDiscountThenCreatesTheItemAsBaru", async () => {
  // "nasi 2, 25 ribu aja" (spec §7.3), on a day nothing else is saved.
  const reply = await save(owner, {
    businessDate: "2026-10-01",
    direction: "IN",
    total: 25000,
    lines: [{ itemId: null, itemName: "Nasi Uduk", categoryId: null, quantity: "2", unit: "porsi", unitPrice: 15000, lineTotal: 25000 }],
    payments: [{ date: "2026-10-01", amount: 25000, label: "cash" }],
  });
  const line = reply.body.transaction.lines[0];
  assert.equal(reply.status, 201);
  assert.deepEqual([line?.lineTotal, line?.discount, line?.isNew, line?.item?.name, line?.category?.name], [25000, 5000, true, "Nasi Uduk", "Penjualan"]);
  assert.deepEqual(reply.body.warnings, []);
  const item = await prisma.item.findFirstOrThrow({ where: { storeId: owner.storeId, normalisedName: "nasi uduk" } });
  assert.deepEqual([item.kind, item.savedPrice, item.unit], ["SOLD", 15000, "porsi"]);
});

test("matchesAKnownNameSilentlyFillsItsPriceAndAddsItToTheTotal", async () => {
  await prisma.item.create({ data: { storeId: owner.storeId, name: "Es teh", normalisedName: "es teh", kind: "SOLD", savedPrice: 5000, categoryId: categoryId(owner, "IN:Penjualan") } });
  // The app sends what it knows: no price, so total 0 (#260).
  const reply = await save(owner, {
    businessDate: "2026-10-02",
    direction: "IN",
    total: 0,
    lines: [{ itemId: null, itemName: "  ES  TEH ", categoryId: null, quantity: "3", unit: null, unitPrice: null, lineTotal: null }],
    payments: [],
  });
  const line = reply.body.transaction.lines[0];
  assert.deepEqual([reply.body.transaction.total, line?.unitPrice, line?.lineTotal, line?.discount, line?.isNew, line?.item?.name], [15000, 5000, 15000, 0, false, "Es teh"]);
  assert.deepEqual(reply.body.warnings, []);
  assert.equal(await prisma.item.count({ where: { storeId: owner.storeId, normalisedName: "es teh" } }), 1);
});

test("acceptsATotalThatAlreadyCountsALineTheServerPrices", async () => {
  const reply = await save(owner, {
    businessDate: "2026-10-17",
    direction: "IN",
    total: 15000,
    lines: [{ itemId: null, itemName: "Es teh", categoryId: null, quantity: "3", unit: null, unitPrice: null, lineTotal: null }],
    payments: [],
  });
  assert.deepEqual([reply.body.transaction.total, reply.body.warnings], [15000, []]);
});

test("savesALineWithNoPriceAndFlagsItemNoPrice", async () => {
  const reply = await save(owner, {
    businessDate: "2026-10-03",
    direction: "IN",
    total: 0,
    personName: "Pak Budi",
    lines: [{ itemId: null, itemName: "Kerupuk", categoryId: null, quantity: "25", unit: null, unitPrice: null, lineTotal: null }],
    payments: [],
  });
  const line = reply.body.transaction.lines[0];
  assert.equal(reply.status, 201);
  assert.deepEqual([line?.lineTotal, reply.body.transaction.person?.name], [0, "Pak Budi"]);
  assert.deepEqual(reply.body.warnings, [{ code: "ITEM_NO_PRICE", message: "Harga belum ada", lineId: line?.id }]);
});

test("reusesAPersonByNameAndLeavesAnUnpaidBonAsPiutang", async () => {
  const reply = await save(owner, {
    businessDate: "2026-10-04",
    direction: "IN",
    total: 30000,
    personName: "pak budi",
    lines: [{ itemId: null, itemName: null, categoryId: null, quantity: null, unit: null, unitPrice: null, lineTotal: 30000 }],
    payments: [],
  });
  assert.deepEqual([reply.body.transaction.paid, reply.body.transaction.remaining], [0, 30000]);
  assert.equal(await prisma.person.count({ where: { storeId: owner.storeId } }), 1);
});

test("savesKetiksQuickAmountWithNoDateOnTheStoresToday", async () => {
  const reply = await save(owner, {
    direction: "IN",
    total: 1200000,
    source: "TYPED",
    lines: [{ itemId: null, itemName: null, categoryId: categoryId(owner, "IN:Penjualan"), quantity: null, unit: null, unitPrice: null, lineTotal: 1200000 }],
    payments: [{ date: today, amount: 1200000, label: "cash" }],
  });
  assert.deepEqual([reply.status, reply.body.transaction.businessDate, reply.body.transaction.remaining], [201, today, 0]);
});

test("takesAPrintedTotalBelowTheLinesAsADiscountAndFlagsTheMismatch", async () => {
  const reply = await save(owner, {
    businessDate: "2026-10-05",
    direction: "OUT",
    total: 45000,
    personName: "Toko A",
    lines: [
      { itemId: null, itemName: "Gula", categoryId: categoryId(owner, "OUT:Bahan"), quantity: "2", unit: "kg", unitPrice: 15000, lineTotal: 30000 },
      { itemId: null, itemName: "Minyak", categoryId: categoryId(owner, "OUT:Bahan"), quantity: "1", unit: "liter", unitPrice: 18000, lineTotal: 18000 },
    ],
    payments: [{ date: "2026-10-05", amount: 45000, label: "cash" }],
  });
  const [gula, minyak] = reply.body.transaction.lines;
  assert.deepEqual([reply.body.transaction.total, gula?.lineTotal, minyak?.lineTotal, minyak?.discount], [45000, 30000, 15000, 3000]);
  assert.deepEqual(reply.body.warnings.map((warning) => warning.code), ["TOTAL_MISMATCH"]);
});

test("flagsAPriceTenTimesTheSavedOneAndKeepsTheSavedPrice", async () => {
  const reply = await save(owner, {
    businessDate: "2026-10-06",
    direction: "OUT",
    total: 150000,
    lines: [{ itemId: null, itemName: "gula", categoryId: null, quantity: "1", unit: "kg", unitPrice: 150000, lineTotal: null }],
    payments: [],
  });
  assert.deepEqual(reply.body.warnings.map((warning) => warning.code), ["PRICE_IMPLAUSIBLE"]);
  assert.equal(reply.body.transaction.lines[0]?.category?.name, "Bahan");
  const gula = await prisma.item.findFirstOrThrow({ where: { storeId: owner.storeId, normalisedName: "gula", kind: "BOUGHT" } });
  assert.equal(gula.savedPrice, 15000);
});

test("remembersTheLastPriceUsed", async () => {
  await save(owner, {
    businessDate: "2026-10-07",
    direction: "OUT",
    total: 16000,
    lines: [{ itemId: null, itemName: "Gula", categoryId: null, quantity: "1", unit: "kg", unitPrice: 16000, lineTotal: null }],
    payments: [{ date: "2026-10-07", amount: 16000, label: "cash" }],
  });
  const gula = await prisma.item.findFirstOrThrow({ where: { storeId: owner.storeId, normalisedName: "gula", kind: "BOUGHT" } });
  assert.equal(gula.savedPrice, 16000);
});

test("savesAnOverpaymentAndFlagsKembalikan", async () => {
  const reply = await save(owner, {
    businessDate: "2026-10-08",
    direction: "OUT",
    total: 100000,
    lines: [{ itemId: null, itemName: null, categoryId: categoryId(owner, "OUT:Sewa"), quantity: null, unit: null, unitPrice: null, lineTotal: 100000 }],
    payments: [{ date: "2026-10-08", amount: 120000, label: "transfer" }],
  });
  assert.deepEqual([reply.body.transaction.remaining, reply.body.warnings.map((warning) => warning.code)], [-20000, ["OVERPAID"]]);
});

test("warnsOfADuplicateWithTheSameDateDirectionAndTotal", async () => {
  const entry = { businessDate: "2026-10-09", direction: "OUT", total: 77000, lines: [{ itemId: null, itemName: null, categoryId: null, quantity: null, unit: null, unitPrice: null, lineTotal: 77000 }], payments: [] };
  const first = await save(owner, entry);
  const second = await save(owner, entry);
  assert.deepEqual(second.body.warnings, [{ code: "DUPLICATE_SUSPECTED", message: "Sepertinya catatan ini sudah ada", transactionId: first.body.transaction.id }]);
});

test("warnsWhenALumpSumSaleMeetsAnItemisedSaleOnTheSameDay", async () => {
  await save(owner, {
    businessDate: "2026-10-10",
    direction: "IN",
    total: 10000,
    lines: [{ itemId: null, itemName: "Es teh", categoryId: null, quantity: "2", unit: null, unitPrice: 5000, lineTotal: null }],
    payments: [{ date: "2026-10-10", amount: 10000, label: "cash" }],
  });
  const lumpSum = await save(owner, {
    businessDate: "2026-10-10",
    direction: "IN",
    total: 500000,
    lines: [{ itemId: null, itemName: null, categoryId: null, quantity: null, unit: null, unitPrice: null, lineTotal: 500000 }],
    payments: [{ date: "2026-10-10", amount: 500000, label: "cash" }],
  });
  assert.deepEqual(lumpSum.body.warnings.map((warning) => warning.code), ["LUMP_SUM_WITH_ITEMISED"]);
});

test("replaysARetryWithTheSameKeyInsteadOfSavingTwice", async () => {
  const key = randomUUID();
  const entry = { businessDate: "2026-10-11", direction: "IN", total: 42000, lines: [{ itemId: null, itemName: null, categoryId: null, quantity: null, unit: null, unitPrice: null, lineTotal: 42000 }], payments: [] };
  const first = await save(owner, entry, key);
  const retry = await save(owner, entry, key);
  assert.deepEqual([retry.status, retry.body], [201, first.body]);
  assert.equal(await prisma.transaction.count({ where: { storeId: owner.storeId, total: 42000 } }), 1);
});

test("replaysARetryThatNamesTheDayTheFirstSendLeftOut", async () => {
  const key = randomUUID();
  const entry = { businessDate: null, direction: "IN", total: 42500, lines: [{ itemId: null, itemName: null, categoryId: null, quantity: null, unit: null, unitPrice: null, lineTotal: 42500 }], payments: [] };
  const first = await save(owner, entry, key);
  const reopened = await save(owner, { ...entry, businessDate: today }, key);
  assert.deepEqual([reopened.status, reopened.body], [201, first.body]);
  assert.equal(await prisma.transaction.count({ where: { storeId: owner.storeId, total: 42500 } }), 1);
  const otherDay = await save(owner, { ...entry, businessDate: "2026-10-11" }, key);
  assert.deepEqual([otherDay.status, otherDay.body.error?.code], [409, "IDEMPOTENCY_CONFLICT"]);
});

test("refusesTheSameKeyWithADifferentBody", async () => {
  const key = randomUUID();
  const entry = { businessDate: "2026-10-12", direction: "IN", total: 43000, lines: [{ itemId: null, itemName: null, categoryId: null, quantity: null, unit: null, unitPrice: null, lineTotal: 43000 }], payments: [] };
  await save(owner, entry, key);
  const changed = await save(owner, { ...entry, total: 44000 }, key);
  assert.deepEqual([changed.status, changed.body.error?.code], [409, "IDEMPOTENCY_CONFLICT"]);
});

test("refusesAFutureDateAnotherStoresCategoryAndACategoryPointingTheOtherWay", async () => {
  const future = await save(owner, { businessDate: "2999-01-01", direction: "IN", total: 1000, lines: [], payments: [] });
  const foreign = await save(owner, {
    businessDate: "2026-10-13",
    direction: "IN",
    total: 1000,
    lines: [{ itemId: null, itemName: null, categoryId: categoryId(otherOwner, "IN:Penjualan"), quantity: null, unit: null, unitPrice: null, lineTotal: 1000 }],
    payments: [],
  });
  assert.deepEqual([future.status, Object.keys(future.body.error?.fields ?? {})], [400, ["businessDate"]]);
  const wrongWay = await save(owner, {
    businessDate: "2026-10-13",
    direction: "OUT",
    total: 1000,
    lines: [{ itemId: null, itemName: null, categoryId: categoryId(owner, "IN:Penjualan"), quantity: null, unit: null, unitPrice: null, lineTotal: 1000 }],
    payments: [],
  });
  assert.deepEqual([foreign.status, Object.keys(foreign.body.error?.fields ?? {})], [400, ["lines.0.categoryId"]]);
  assert.deepEqual([wrongWay.status, Object.keys(wrongWay.body.error?.fields ?? {})], [400, ["lines.0.categoryId"]]);
});

test("savesABareAmountWithNoLinesAsOneLine", async () => {
  const reply = await save(owner, { businessDate: "2026-10-14", direction: "OUT", total: 25000, lines: [], payments: [] });
  const line = reply.body.transaction.lines[0];
  assert.deepEqual([reply.body.transaction.lines.length, line?.lineTotal, line?.category?.name, reply.body.warnings], [1, 25000, "Lainnya", []]);
});

test("batalSoftDeletesTheEntryAndItsPaymentsThenRestoreBringsThemBack", async () => {
  const saved = await save(owner, {
    businessDate: "2026-10-15",
    direction: "IN",
    total: 61000,
    lines: [{ itemId: null, itemName: null, categoryId: null, quantity: null, unit: null, unitPrice: null, lineTotal: 61000 }],
    payments: [{ date: "2026-10-15", amount: 61000, label: "cash" }],
  });
  const id = saved.body.transaction.id;
  const deleted = await send(owner, { method: "DELETE", path: `/transactions/${id}` });
  const afterDelete = await prisma.transaction.findUniqueOrThrow({ where: { id } });
  const restored = await send(owner, { method: "POST", path: `/transactions/${id}/restore` });
  const afterRestore = await prisma.transaction.findUniqueOrThrow({ where: { id } });
  assert.deepEqual([deleted, afterDelete.deletedAt !== null, restored, afterRestore.deletedAt], [200, true, 200, null]);
});

test("answersAnotherStoresEntryAsNotFound", async () => {
  const saved = await save(otherOwner, { businessDate: "2026-10-16", direction: "IN", total: 1000, lines: [], payments: [] });
  const status = await send(owner, { method: "DELETE", path: `/transactions/${saved.body.transaction.id}` });
  const untouched = await prisma.transaction.findUniqueOrThrow({ where: { id: saved.body.transaction.id } });
  assert.deepEqual([status, untouched.deletedAt], [404, null]);
});

test("refusesASaveWithNoIdempotencyKey", async () => {
  const response = await fetch(`${baseUrl}/transactions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${owner.token}` },
    body: JSON.stringify({ direction: "IN", total: 1000 }),
  });
  const body = (await response.json()) as { error: { fields: Record<string, string> } };
  assert.deepEqual([response.status, Object.keys(body.error.fields)], [400, ["idempotencyKey"]]);
});

test("persistsProposedUnitConversionWithUnitBaseUnit", async () => {
  const saved = await save(owner, {
    businessDate: today,
    direction: "OUT",
    total: 80_000,
    lines: [
      {
        itemId: null,
        itemName: "Aqua Botol",
        categoryId: categoryId(owner, "OUT:Barang dagangan"),
        quantity: "2",
        unit: "dos",
        unitPrice: 40_000,
        lineTotal: 80_000,
        unitMultiplier: 6,
        unitBaseUnit: "botol",
      },
    ],
    payments: [{ date: today, amount: 80_000, label: "cash" }],
  });
  assert.equal(saved.status, 201);
  const conversion = await prisma.itemUnitConversion.findUnique({
    where: {
      storeId_normalisedItemName_unitName: {
        storeId: owner.storeId,
        normalisedItemName: "aqua botol",
        unitName: "dos",
      },
    },
  });
  assert.ok(conversion !== null, "expected ItemUnitConversion to be persisted");
  assert.equal(Number(conversion.multiplier), 6);
  assert.equal(conversion.baseUnit, "botol");
  assert.equal(conversion.buyPrice, 40_000);
});

test("persistsBuyPriceWithoutOverwritingSoldItemPriceAndSavesPairedSellPrice", async () => {
  // Existing SOLD item Kopi Susu at Rp 15.000/gelas.
  const soldKopi = await prisma.item.create({
    data: {
      storeId: owner.storeId,
      name: "Kopi Susu",
      normalisedName: "kopi susu",
      kind: "SOLD",
      unit: "gelas",
      savedPrice: 15_000,
      categoryId: categoryId(owner, "IN:Penjualan"),
    },
  });

  // Buying Kopi Susu at Rp 10.000/gelas must store buyPrice = 10.000 without overwriting sold savedPrice = 15.000.
  const buyReply = await save(owner, {
    businessDate: today,
    direction: "OUT",
    total: 50_000,
    lines: [
      {
        itemId: null,
        itemName: "Kopi Susu",
        categoryId: categoryId(owner, "OUT:Barang dagangan"),
        quantity: "5",
        unit: "gelas",
        unitPrice: 10_000,
        lineTotal: 50_000,
        priceKind: "BUY",
      },
    ],
    payments: [{ date: today, amount: 50_000, label: "cash" }],
  });
  assert.equal(buyReply.status, 201);

  const refreshedSoldKopi = await prisma.item.findUniqueOrThrow({ where: { id: soldKopi.id } });
  assert.equal(refreshedSoldKopi.savedPrice, 15_000);
  const kopiConv = await prisma.itemUnitConversion.findUnique({
    where: {
      storeId_normalisedItemName_unitName: {
        storeId: owner.storeId,
        normalisedItemName: "kopi susu",
        unitName: "gelas",
      },
    },
  });
  assert.ok(kopiConv !== null);
  assert.equal(kopiConv.savedPrice, 15_000);
  assert.equal(kopiConv.buyPrice, 10_000);

  // Restocking with paired future selling price ("beli kopi sachet 10 bungkus 10 ribu, jualnya 15 ribu") stores both.
  const pairedReply = await save(owner, {
    businessDate: today,
    direction: "OUT",
    total: 100_000,
    lines: [
      {
        itemId: null,
        itemName: "Kopi Sachet",
        categoryId: categoryId(owner, "OUT:Barang dagangan"),
        quantity: "10",
        unit: "bungkus",
        unitPrice: 10_000,
        lineTotal: 100_000,
        priceKind: "BUY",
        sellPrice: 15_000,
      },
    ],
    payments: [{ date: today, amount: 100_000, label: "cash" }],
  });
  assert.equal(pairedReply.status, 201);
  const sachetConv = await prisma.itemUnitConversion.findUnique({
    where: {
      storeId_normalisedItemName_unitName: {
        storeId: owner.storeId,
        normalisedItemName: "kopi sachet",
        unitName: "bungkus",
      },
    },
  });
  assert.ok(sachetConv !== null);
  assert.equal(sachetConv.buyPrice, 10_000);
  assert.equal(sachetConv.savedPrice, 15_000);
});

test("sellingABoughtOnlyItemSavesUnderInPenjualanAndCreatesSoldItem", async () => {
  // Existing BOUGHT item Air Mineral with OUT category Barang dagangan and trackStock: false.
  const boughtAir = await prisma.item.create({
    data: {
      storeId: owner.storeId,
      name: "Air Mineral",
      normalisedName: "air mineral",
      kind: "BOUGHT",
      unit: "botol",
      savedPrice: 2_000,
      trackStock: false,
      categoryId: categoryId(owner, "OUT:Barang dagangan"),
    },
  });

  // Selling Air Mineral while passing the BOUGHT itemId and categoryId: null
  // (old draft / Ulangi path) must save under IN:Penjualan, create a SOLD item
  // inheriting trackStock and unit, and leave the BOUGHT item untouched.
  const saleReply = await save(owner, {
    businessDate: today,
    direction: "IN",
    total: 4_000,
    lines: [
      {
        itemId: boughtAir.id,
        itemName: "Air Mineral",
        categoryId: null,
        quantity: "1",
        unit: null,
        unitPrice: 4_000,
        lineTotal: 4_000,
      },
    ],
    payments: [{ date: today, amount: 4_000, label: "cash" }],
  });
  assert.equal(saleReply.status, 201);

  const savedTx = await prisma.transaction.findUniqueOrThrow({
    where: { id: saleReply.body.transaction.id },
    include: { lines: true },
  });
  assert.equal(savedTx.lines[0]?.categoryId, categoryId(owner, "IN:Penjualan"));
  const soldAir = await prisma.item.findUnique({
    where: { storeId_normalisedName_kind: { storeId: owner.storeId, normalisedName: "air mineral", kind: "SOLD" } },
  });
  assert.ok(soldAir !== null);
  assert.equal(soldAir.savedPrice, 4_000);
  assert.equal(soldAir.trackStock, false);
  assert.equal(soldAir.unit, "botol");
  assert.equal(savedTx.lines[0]?.itemId, soldAir.id);

  const refreshedBought = await prisma.item.findUniqueOrThrow({ where: { id: boughtAir.id } });
  assert.equal(refreshedBought.savedPrice, 2_000);
});

test("buyingASoldOnlyItemTwiceAtHigherPriceTriggersPriceRiseAlert", async () => {
  await prisma.item.create({
    data: {
      storeId: owner.storeId,
      name: "Minyak Goreng",
      normalisedName: "minyak goreng",
      kind: "SOLD",
      unit: "liter",
      savedPrice: 18_000,
      categoryId: categoryId(owner, "IN:Penjualan"),
    },
  });

  const buy1 = await save(owner, {
    businessDate: "2026-12-01",
    direction: "OUT",
    total: 14_000,
    lines: [{ itemId: null, itemName: "Minyak Goreng", categoryId: null, quantity: "1", unit: "liter", unitPrice: 14_000, lineTotal: 14_000 }],
    payments: [{ date: "2026-12-01", amount: 14_000, label: "cash" }],
  });
  assert.equal(buy1.status, 201);

  const buy2 = await save(owner, {
    businessDate: today,
    direction: "OUT",
    total: 17_500,
    lines: [{ itemId: null, itemName: "Minyak Goreng", categoryId: null, quantity: "1", unit: "liter", unitPrice: 17_500, lineTotal: 17_500 }],
    payments: [{ date: today, amount: 17_500, label: "cash" }],
  });
  assert.equal(buy2.status, 201);

  const boughtItem = await prisma.item.findUnique({
    where: { storeId_normalisedName_kind: { storeId: owner.storeId, normalisedName: "minyak goreng", kind: "BOUGHT" } },
  });
  assert.ok(boughtItem !== null);

  const homeResponse = await fetch(`${baseUrl}/home`, {
    headers: { Authorization: `Bearer ${owner.token}` },
  });
  assert.equal(homeResponse.status, 200);
  const homeBody = (await homeResponse.json()) as { cards: { alerts: { rule: string; message: string }[] } };
  assert.equal(
    homeBody.cards.alerts.some((a) => a.rule === "PRICE_RISE" && a.message.includes("Minyak Goreng")),
    true,
  );
});

test("bundleUnitPriceDoesNotTriggerImplausibleWarningAgainstBaseUnitWhileTenXBaseJumpStillWarns", async () => {
  await prisma.item.create({
    data: {
      storeId: owner.storeId,
      name: "Teh Botol",
      normalisedName: "teh botol",
      kind: "BOUGHT",
      unit: "pcs",
      savedPrice: 3_000,
      categoryId: categoryId(owner, "OUT:Barang dagangan"),
    },
  });

  // Buying 1 dus (= 24 pcs) at Rp 64.000 is > 10x the Rp 3.000/pcs base price,
  // but it's a different bundle unit so it must NOT trigger PRICE_IMPLAUSIBLE.
  const bundleReply = await save(owner, {
    businessDate: today,
    direction: "OUT",
    total: 64_000,
    lines: [
      {
        itemId: null,
        itemName: "Teh Botol",
        categoryId: null,
        quantity: "1",
        unit: "dus",
        unitPrice: 64_000,
        lineTotal: 64_000,
        unitMultiplier: 24,
        unitBaseUnit: "pcs",
      },
    ],
    payments: [{ date: today, amount: 64_000, label: "cash" }],
  });
  assert.equal(bundleReply.status, 201);
  assert.equal(
    bundleReply.body.warnings.some((w) => w.code === "PRICE_IMPLAUSIBLE"),
    false,
  );
  const dusConv = await prisma.itemUnitConversion.findUnique({
    where: {
      storeId_normalisedItemName_unitName: {
        storeId: owner.storeId,
        normalisedItemName: "teh botol",
        unitName: "dus",
      },
    },
  });
  assert.equal(dusConv?.buyPrice, 64_000);

  // A real 10x jump on the same base unit (pcs) still emits PRICE_IMPLAUSIBLE.
  const tenXReply = await save(owner, {
    businessDate: today,
    direction: "OUT",
    total: 35_000,
    lines: [
      {
        itemId: null,
        itemName: "Teh Botol",
        categoryId: null,
        quantity: "1",
        unit: "pcs",
        unitPrice: 35_000,
        lineTotal: 35_000,
      },
    ],
    payments: [{ date: today, amount: 35_000, label: "cash" }],
  });
  assert.equal(tenXReply.status, 201);
  assert.equal(
    tenXReply.body.warnings.some((w) => w.code === "PRICE_IMPLAUSIBLE"),
    true,
  );
});

test("singleUnitLineTotalSavesItemPriceAndBundleConversionBuyPriceWhenUnitPriceIsNull", async () => {
  // Reproduces real voice input: "beli 1 pak majalah why 750.000, 1 pak isi 10" +
  // "jual majalah why 80.000" where AI put the price in lineTotal with unitPrice: null.
  const buyReply = await save(owner, {
    businessDate: today,
    direction: "OUT",
    total: 750_000,
    lines: [
      {
        itemId: null,
        itemName: "Majalah Why",
        categoryId: null,
        quantity: "1",
        unit: "pak",
        unitPrice: null,
        lineTotal: 750_000,
        unitMultiplier: 10,
        unitBaseUnit: "pcs",
      },
    ],
    payments: [{ date: today, amount: 750_000, label: "cash" }],
  });
  assert.equal(buyReply.status, 201);

  const sellReply = await save(owner, {
    businessDate: today,
    direction: "IN",
    total: 80_000,
    lines: [
      {
        itemId: null,
        itemName: "Majalah Why",
        categoryId: null,
        quantity: null,
        unit: null,
        unitPrice: null,
        lineTotal: 80_000,
      },
    ],
    payments: [{ date: today, amount: 80_000, label: "cash" }],
  });
  assert.equal(sellReply.status, 201);

  const soldMajalah = await prisma.item.findUniqueOrThrow({
    where: { storeId_normalisedName_kind: { storeId: owner.storeId, normalisedName: "majalah why", kind: "SOLD" } },
  });
  assert.equal(soldMajalah.savedPrice, 80_000);

  const boughtMajalah = await prisma.item.findUniqueOrThrow({
    where: { storeId_normalisedName_kind: { storeId: owner.storeId, normalisedName: "majalah why", kind: "BOUGHT" } },
  });
  assert.equal(boughtMajalah.savedPrice, 750_000);

  const pakConv = await prisma.itemUnitConversion.findUniqueOrThrow({
    where: { storeId_normalisedItemName_unitName: { storeId: owner.storeId, normalisedItemName: "majalah why", unitName: "pak" } },
  });
  assert.equal(pakConv.buyPrice, 750_000);
});

test("neverSavesThePriceOfOneUnitAsThePriceOfAnother", async () => {
  // "beli aqua 1 dus isi 6 harganya 20 ribu, jual 2 botol harganya 3 ribu": the
  // 20.000 is for a dus, so a botol has no buying price yet.
  await saveLine({ direction: "OUT", itemName: "Aqua Gelas", quantity: "1", unit: "dus", unitPrice: 20_000, lineTotal: 20_000, unitMultiplier: 6, unitBaseUnit: "botol" });
  await saveLine({ direction: "IN", itemName: "Aqua Gelas", quantity: "2", unit: "botol", unitPrice: 3_000, lineTotal: 6_000 });

  const botol = await prisma.itemUnitConversion.findUniqueOrThrow({
    where: { storeId_normalisedItemName_unitName: { storeId: owner.storeId, normalisedItemName: "aqua gelas", unitName: "botol" } },
  });
  assert.deepEqual({ sell: botol.savedPrice, buy: botol.buyPrice }, { sell: 3_000, buy: null });
});

test("aPackSizeAnsweredLaterReplacesTheUnknownOneAndKeepsThePrices", async () => {
  const dusRow = () =>
    prisma.itemUnitConversion.findUniqueOrThrow({
      where: { storeId_normalisedItemName_unitName: { storeId: owner.storeId, normalisedItemName: "teh pucuk", unitName: "dus" } },
    });
  await saveLine({ direction: "IN", itemName: "Teh Pucuk", quantity: "3", unit: "botol", unitPrice: 4_000, lineTotal: 12_000 });
  await saveLine({ direction: "OUT", itemName: "Teh Pucuk", quantity: "2", unit: "dus", unitPrice: 40_000, lineTotal: 80_000 });
  const unknownPack = await dusRow();
  assert.deepEqual({ sell: unknownPack.savedPrice, buy: unknownPack.buyPrice }, { sell: null, buy: 40_000 });

  await saveLine({ direction: "OUT", itemName: "Teh Pucuk", quantity: "1", unit: "dus", unitPrice: 41_000, lineTotal: 41_000, unitMultiplier: 12 });
  const knownPack = await dusRow();
  assert.deepEqual([Number(knownPack.multiplier), knownPack.baseUnit, knownPack.buyPrice], [12, "botol", 41_000]);
});

test("countsALusinAsTwelveUnlessTheOwnerSavedAnotherSize", async () => {
  const lusinRow = () =>
    prisma.itemUnitConversion.findUniqueOrThrow({
      where: { storeId_normalisedItemName_unitName: { storeId: owner.storeId, normalisedItemName: "pensil", unitName: "lusin" } },
    });
  await saveLine({ direction: "OUT", itemName: "Pensil", quantity: "10", unit: "lusin", unitPrice: 20_000, lineTotal: 200_000 });
  const firstRow = await lusinRow();
  assert.deepEqual([Number(firstRow.multiplier), firstRow.baseUnit, firstRow.buyPrice], [12, "pcs", 20_000]);

  await prisma.itemUnitConversion.update({ where: { id: firstRow.id }, data: { multiplier: 10 } });
  await saveLine({ direction: "OUT", itemName: "Pensil", quantity: "1", unit: "lusin", unitPrice: 21_000, lineTotal: 21_000 });
  const keptRow = await lusinRow();
  assert.deepEqual([Number(keptRow.multiplier), keptRow.buyPrice], [10, 21_000]);
});

test("savesASellingPricePerBotolWithoutPuttingItOnTheDus", async () => {
  await saveLine({ direction: "OUT", itemName: "Sprite", quantity: "2", unit: "dus", unitPrice: 60_000, lineTotal: 120_000, sellPrice: 4_000, sellUnit: "botol" });
  const rows = await prisma.itemUnitConversion.findMany({ where: { storeId: owner.storeId, normalisedItemName: "sprite" } });
  const pricesByUnit = Object.fromEntries(rows.map((row) => [row.unitName, { sell: row.savedPrice, buy: row.buyPrice }]));
  assert.deepEqual(pricesByUnit.botol, { sell: 4_000, buy: null });
  assert.equal(pricesByUnit.dus?.sell ?? null, null);
});

test("countsALusinInTheUnitTheItemIsSoldInLoose", async () => {
  await saveLine({ direction: "IN", itemName: "Telur Asin", quantity: "3", unit: "butir", unitPrice: 4_000, lineTotal: 12_000 });
  await saveLine({ direction: "OUT", itemName: "Telur Asin", quantity: "2", unit: "lusin", unitPrice: 36_000, lineTotal: 72_000 });
  const row = await prisma.itemUnitConversion.findUniqueOrThrow({
    where: { storeId_normalisedItemName_unitName: { storeId: owner.storeId, normalisedItemName: "telur asin", unitName: "lusin" } },
  });
  assert.deepEqual([Number(row.multiplier), row.baseUnit], [12, "butir"]);
});

test("savesAMotorAndRefusesATotalTheDatabaseCannotHold", async () => {
  await saveLine({ direction: "IN", itemName: "Motor", quantity: "1", unit: "unit", unitPrice: 15_000_000, lineTotal: 15_000_000 });
  const motor = await prisma.item.findFirstOrThrow({ where: { storeId: owner.storeId, name: "Motor" } });
  assert.equal(motor.savedPrice, 15_000_000);
  // The discount is the quantity times the price, less the total.
  const misheard = { itemId: null, categoryId: null, itemName: "Semen", quantity: "900000", unit: "sak", unitPrice: 70_000, lineTotal: 70_000 };
  const refused = await save(owner, { businessDate: today, direction: "IN", total: 70_000, lines: [misheard], payments: [] });
  assert.equal(refused.status, 400);
});

test("countsTodaysMoneyTodayWhenTheAppStayedOpenOvernight", async () => {
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const sale = { direction: "IN", total: 27_000, lines: [{ itemId: null, categoryId: null, itemName: "Risol", quantity: "3", unit: "pcs", unitPrice: 9_000, lineTotal: 27_000 }], payments: [{ date: yesterday, amount: 27_000, label: "cash" }] };
  const paymentDates = async (businessDate: string | null): Promise<string[]> => {
    const { body } = await save(owner, { ...sale, businessDate });
    const payments = await prisma.payment.findMany({ where: { transactionId: body.transaction.id } });
    return payments.map((payment) => payment.date.toISOString().slice(0, 10));
  };
  assert.deepEqual(await paymentDates(null), [today]);
  // An entry the owner gave a date keeps its own payment dates, as for a DP.
  assert.deepEqual(await paymentDates(today), [yesterday]);
});

// ---- Helpers ----------------------------------------------------------------

async function saveLine(entry: { direction: "IN" | "OUT"; lineTotal: number } & Record<string, unknown>): Promise<void> {
  const { direction, ...line } = entry;
  const saved = await save(owner, {
    businessDate: today,
    direction,
    total: line.lineTotal,
    lines: [{ itemId: null, categoryId: null, ...line }],
    payments: [{ date: today, amount: line.lineTotal, label: "cash" }],
  });
  assert.equal(saved.status, 201);
}

async function save(saveOwner: Owner, entry: Record<string, unknown>, key: string = randomUUID()): Promise<SaveReply> {
  const response = await fetch(`${baseUrl}/transactions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${saveOwner.token}`, "Idempotency-Key": key },
    body: JSON.stringify({ personId: null, personName: null, dueDate: null, source: "VOICE", inputId: null, note: null, ...entry }),
  });
  return { status: response.status, body: (await response.json()) as SaveReply["body"] };
}

async function send(sendOwner: Owner, options: { method: string; path: string }): Promise<number> {
  const response = await fetch(`${baseUrl}${options.path}`, { method: options.method, headers: { Authorization: `Bearer ${sendOwner.token}` } });
  return response.status;
}

async function createOwner(name: string): Promise<Owner> {
  const user = await prisma.user.create({
    data: {
      // 0899 is not a real Indonesian prefix, so a test owner can never take a real number.
      phone: `+62899${randomInt(10_000_000, 100_000_000)}`,
      passwordHash: "not-a-password",
      name,
      consentAt: new Date(),
      stores: { create: { name, businessTypes: ["MAKANAN_MINUMAN"], closedDays: [], categories: { create: fixedCategoryRows() } } },
    },
    select: { id: true, stores: { select: { id: true, categories: { select: { id: true, name: true, direction: true } } } } },
  });
  const store = user.stores[0];
  if (store === undefined) {
    throw new Error("the test owner was created without a store");
  }
  const token = signToken({ userId: user.id, storeId: store.id }, { secret: config.jwtSecret, nowSeconds: Math.floor(Date.now() / 1000) });
  return { userId: user.id, storeId: store.id, token, categoryIdByKey: new Map(store.categories.map((category) => [`${category.direction}:${category.name}`, category.id])) };
}

function categoryId(categoryOwner: Owner, key: string): string {
  const id = categoryOwner.categoryIdByKey.get(key);
  if (id === undefined) {
    throw new Error(`no category ${key}`);
  }
  return id;
}
