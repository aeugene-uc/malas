import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { prisma } from "../../src/db.js";
import * as catalogService from "../../src/services/catalogService.js";

// Verifies catalogService.updateItem keeps ItemUnitConversion rows synced when
// an item is renamed or its base unit / Harga dasar is edited in Barang & Jasa.

let userId = "";
let storeId = "";

before(async () => {
  const user = await prisma.user.create({
    data: {
      phone: `+62898${String(randomInt(10_000_000, 99_999_999))}`,
      passwordHash: "not-used",
      name: "Catalog Sync Test",
      consentAt: new Date(),
      stores: { create: { name: "Warung Catalog", businessTypes: ["JUALAN_BARANG"], closedDays: [] } },
    },
    include: { stores: true },
  });
  userId = user.id;
  storeId = user.stores[0]!.id;
});

after(async () => {
  if (userId !== "") {
    await prisma.user.deleteMany({ where: { id: userId } });
  }
  await prisma.$disconnect();
});

test("renamingItemAndEditingBasePriceSyncsUnitConversions", async () => {
  const sold = await catalogService.createItem(storeId, {
    name: "Aqua",
    kind: "SOLD",
    unit: "botol",
    savedPrice: 4_000,
    categoryId: null,
  });
  const bought = await catalogService.createItem(storeId, {
    name: "Aqua",
    kind: "BOUGHT",
    unit: "botol",
    savedPrice: 3_000,
    categoryId: null,
  });

  // Base-unit paired price row (multiplier = 1) + bundle row (1 dos = 6 botol).
  await catalogService.upsertUnitConversion(storeId, {
    itemName: "Aqua",
    unitName: "botol",
    multiplier: 1,
    baseUnit: "botol",
    savedPrice: 4_000,
    buyPrice: 3_000,
  });
  await catalogService.upsertUnitConversion(storeId, {
    itemName: "Aqua",
    unitName: "dos",
    multiplier: 6,
    baseUnit: "botol",
    savedPrice: 22_000,
    buyPrice: 18_000,
  });

  // Rename "Aqua" -> "Aqua 600ml" and raise Harga dasar from Rp 4.000 -> Rp 5.000.
  await catalogService.updateItem(storeId, sold.id, {
    name: "Aqua 600ml",
    savedPrice: 5_000,
    trackStock: false,
  });

  const conversions = await catalogService.listUnitConversions(storeId);
  assert.equal(conversions.length, 2);
  assert.ok(conversions.every((c) => c.normalisedItemName === "aqua 600ml"));

  const baseRow = conversions.find((c) => c.unitName === "botol");
  const dosRow = conversions.find((c) => c.unitName === "dos");
  assert.equal(baseRow?.sellPrice, 5_000);
  assert.equal(baseRow?.buyPrice, 3_000);
  // Bundle price stays untouched when editing base Harga dasar.
  assert.equal(dosRow?.sellPrice, 22_000);
  assert.equal(dosRow?.buyPrice, 18_000);

  // Sibling BOUGHT item follows rename and trackStock so unified Barang & Jasa + stock stay aligned.
  const refreshedBought = await prisma.item.findUniqueOrThrow({ where: { id: bought.id } });
  assert.equal(refreshedBought.normalisedName, "aqua 600ml");
  assert.equal(refreshedBought.trackStock, false);

  // Editing Satuan dasar from "botol" -> "btl" updates conversion baseUnit references too.
  await catalogService.updateItem(storeId, sold.id, { unit: "btl" });
  const afterUnitChange = await catalogService.listUnitConversions(storeId);
  const updatedDos = afterUnitChange.find((c) => c.unitName === "dos");
  const updatedBase = afterUnitChange.find((c) => c.unitName === "btl");
  assert.equal(updatedDos?.baseUnit, "btl");
  assert.equal(updatedBase?.baseUnit, "btl");
  assert.equal(updatedBase?.sellPrice, 5_000);
});

test("changingBaseUnitToAnExistingUnitDoesNotTurnOldBaseRowIntoBogusConversion", async () => {
  const item = await catalogService.createItem(storeId, {
    name: "Teh Tarik",
    kind: "SOLD",
    unit: "pcs",
    savedPrice: 8_000,
    categoryId: null,
  });
  await catalogService.upsertUnitConversion(storeId, {
    itemName: "Teh Tarik",
    unitName: "pcs",
    multiplier: 1,
    baseUnit: "pcs",
    savedPrice: 8_000,
    buyPrice: 5_000,
  });
  await catalogService.upsertUnitConversion(storeId, {
    itemName: "Teh Tarik",
    unitName: "botol",
    multiplier: 1,
    baseUnit: "botol",
    savedPrice: 9_000,
    buyPrice: 6_000,
  });

  await catalogService.updateItem(storeId, item.id, { unit: "botol" });

  const conversions = (await catalogService.listUnitConversions(storeId)).filter(
    (row) => row.normalisedItemName === "teh tarik",
  );
  assert.deepEqual(
    conversions.map((row) => [row.unitName, row.multiplier, row.baseUnit, row.sellPrice, row.buyPrice]),
    [["botol", 1, "botol", 9_000, 6_000]],
  );
});
