import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { prisma } from "../../src/db.js";
import * as alertService from "../../src/services/alertService.js";
import { addDays } from "../../src/services/analytics.js";
import { getAlerts } from "../../src/services/analyticsService.js";
import { resolveBusinessDate } from "../../src/services/businessDate.js";
import { normaliseName } from "../../src/services/normaliseName.js";

// Verifies PATCH /alerts/:id and POST /alerts/mute-item against MariaDB,
// including that a MUTED_ITEM placeholder does not consume the 3/day cap.

let userId = "";
let storeId = "";
let today = "";

before(async () => {
  const user = await prisma.user.create({
    data: {
      phone: `+62898${String(randomInt(10_000_000, 99_999_999))}`,
      passwordHash: "not-used",
      name: "Alerts Cap Test",
      consentAt: new Date(),
      stores: { create: { name: "Warung Alerts", businessTypes: ["JUALAN_BARANG"], closedDays: [], alertsOn: true } },
    },
    include: { stores: true },
  });
  userId = user.id;
  storeId = user.stores[0]!.id;
  today = resolveBusinessDate({ now: new Date(), timezone: "Asia/Jakarta", dayChangeHour: 4 });
});

after(async () => {
  if (userId !== "") {
    await prisma.user.deleteMany({ where: { id: userId } });
  }
  await prisma.$disconnect();
});

test("mutedItemPlaceholderDoesNotCountTowardDailyAlertCap", async () => {
  const kopi = await createBoughtItem("Kopi");
  await alertService.muteItem(storeId, kopi.id);

  // Three separate price rises today should all still be raised (cap is 3/day).
  for (const [name, oldPrice, newPrice] of [
    ["Gula", 14_000, 16_000],
    ["Minyak", 18_000, 21_000],
    ["Telur", 28_000, 32_000],
  ] as const) {
    const item = await createBoughtItem(name);
    await seedPurchase(item.id, addDays(today, -2), oldPrice);
    await seedPurchase(item.id, today, newPrice);
  }

  const alerts = await getAlerts(storeId);
  assert.equal(alerts.length, 3);

  const first = alerts[0]!;
  const updated = await alertService.updateAlert(storeId, first.id, { seen: true, muted: true });
  assert.deepEqual([updated.seen, updated.muted], [true, true]);

  const remaining = await getAlerts(storeId);
  assert.equal(remaining.length, 2);
});

async function createBoughtItem(name: string): Promise<{ id: string }> {
  return prisma.item.create({
    data: { storeId, name, normalisedName: normaliseName(name), kind: "BOUGHT", unit: "kg" },
    select: { id: true },
  });
}

async function seedPurchase(itemId: string, businessDate: string, total: number): Promise<void> {
  const date = new Date(`${businessDate}T00:00:00Z`);
  await prisma.transaction.create({
    data: {
      storeId,
      businessDate: date,
      direction: "OUT",
      total,
      source: "TYPED",
      lines: { create: { itemId, quantity: "1", unit: "kg", unitPrice: total, lineTotal: total } },
      payments: { create: { date, amount: total } },
    },
  });
}
