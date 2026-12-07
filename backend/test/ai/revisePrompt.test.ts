import { test } from "node:test";
import assert from "node:assert/strict";
import { formatCurrentDraftsContext, type CurrentDraftInput } from "../../src/ai/revisePrompt.js";

function draft(overrides: Partial<CurrentDraftInput> = {}): CurrentDraftInput {
  return {
    businessDate: null,
    direction: "IN",
    total: 15_000,
    personName: null,
    dueDate: null,
    note: null,
    paymentLabel: null,
    lines: [
      {
        itemId: "item-1",
        itemName: "Es Teh",
        categoryId: "cat-in",
        categoryName: null,
        quantity: "3",
        unit: "gelas",
        unitPrice: 5_000,
        lineTotal: 15_000,
        priceKind: null,
        sellPrice: null,
        unitMultiplier: null,
        unitBaseUnit: null,
      },
    ],
    payments: [{ date: "2026-12-07", amount: 15_000, label: "cash" }],
    ...overrides,
  };
}

test("formatsCurrentDraftsWithResolvedCategoryDateOffsetAndPayments", () => {
  const text = formatCurrentDraftsContext(
    [
      draft({
        businessDate: "2026-12-06",
        personName: "Pak Budi",
        dueDate: "2026-12-13",
        payments: [],
      }),
      draft({
        direction: "OUT",
        total: 100_000,
        lines: [
          {
            itemId: null,
            itemName: "Kopi",
            categoryId: "cat-out",
            categoryName: null,
            quantity: "10",
            unit: "bungkus",
            unitPrice: 10_000,
            lineTotal: 100_000,
            priceKind: "BUY",
            sellPrice: 15_000,
            unitMultiplier: null,
            unitBaseUnit: null,
          },
        ],
        payments: [{ date: "2026-12-07", amount: 40_000, label: "QRIS" }],
      }),
    ],
    {
      todayBusinessDate: "2026-12-07",
      categories: [
        { id: "cat-in", name: "Penjualan" },
        { id: "cat-out", name: "Barang dagangan" },
      ],
    },
  );

  assert.match(text, /dateOffset: -1, tanggal: 2026-12-06/);
  assert.match(text, /Belum dibayar \/ bon \(paidText: "0"\)/);
  assert.match(text, /orang: Pak Budi/);
  assert.match(text, /dueInDays: 7/);
  assert.match(text, /Es Teh \| qty: 3 \| unit: gelas \| unitPrice: 5000 \| lineTotal: 15000 \| priceKind: SELL \| kategori: Penjualan/);
  assert.match(text, /Sebagian \/ DP 40000 \(QRIS, paidText: "40000"\)/);
  assert.match(text, /sellPrice: 15000/);
  assert.match(text, /kategori: Barang dagangan/);
});

test("marksCustomDiscountsSoUnchangedDiscountedLinesStayIntact", () => {
  const text = formatCurrentDraftsContext(
    [
      draft({
        total: 25_000,
        lines: [
          {
            itemId: null,
            itemName: "Nasi Goreng",
            categoryId: null,
            categoryName: "Penjualan",
            quantity: "2",
            unit: "porsi",
            unitPrice: 15_000,
            lineTotal: 25_000,
            priceKind: "SELL",
            sellPrice: null,
            unitMultiplier: null,
            unitBaseUnit: null,
          },
        ],
      }),
    ],
    { todayBusinessDate: "2026-12-07" },
  );
  assert.match(text, /diskon: ya/);
});
