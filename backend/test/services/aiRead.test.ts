import { afterEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { savedItemKey } from "../../src/services/draftBuilder.js";

// config reads the environment at import, so it is set before the import.
process.env.DATABASE_URL = "mysql://test@localhost:3306/test";
process.env.JWT_SECRET = "test";
process.env.GEMMA_API_KEY = "test-key";
const { readPhoto, readPriceList, readVoiceTranscript } = await import("../../src/services/aiRead.js");

const options = {
  transcript: "jual nasi goreng 12, es teh selawe, beli gas 25 ribu, bon Pak Budi 30 ribu",
  inputId: "input-1",
  todayBusinessDate: "2026-11-12",
};

// The model's reply as text, wrapped the way the API returns it.
function mockModelReplies(texts: string[]): void {
  let calls = 0;
  mock.method(globalThis, "fetch", async () => {
    const text = texts[calls++] ?? "";
    const body = { candidates: [{ content: { parts: [{ text }] } }], usageMetadata: { totalTokenCount: 100 } };
    return new Response(JSON.stringify(body), { status: 200 });
  });
  mock.method(console, "warn", () => undefined);
}

afterEach(() => mock.restoreAll());

const specExampleReply = JSON.stringify({
  lines: [
    { direction: "IN", name: "nasi goreng", quantityText: "12", dateOffset: 0, confidence: 0.95 },
    { direction: "IN", name: "es teh", quantityText: "selawe", dateOffset: 0, confidence: 0.9 },
    { direction: "OUT", name: "gas", amountText: "25 ribu", dateOffset: 0, confidence: 0.95 },
    { direction: "IN", person: "Pak Budi", amountText: "30 ribu", paidText: "0", dateOffset: 0, confidence: 0.9 },
  ],
});

test("readsTheSpecExampleFromATranscriptIntoThreeDrafts", async () => {
  mockModelReplies(["```json\n" + specExampleReply + "\n```"]);
  const result = await readVoiceTranscript(options);
  assert.equal(result.isRead, true);
  if (!result.isRead) return;
  assert.deepEqual(result.drafts.map((draft) => [draft.direction, draft.source, draft.inputId, draft.total]), [
    ["IN", "VOICE", "input-1", 0],
    ["OUT", "VOICE", "input-1", 25_000],
    ["IN", "VOICE", "input-1", 30_000],
  ]);
  assert.equal(result.drafts[0]?.lines[1]?.quantity, "25");
});

test("retriesOnceWhenTheReplyIsNotTheExpectedShape", async () => {
  mockModelReplies(['{"lines":[{"direction":"MASUK"}]}', specExampleReply]);
  const result = await readVoiceTranscript(options);
  assert.equal(result.isRead && result.drafts.length, 3);
});

test("returnsNoDraftsWhenBothTriesFailSoTheReadIsNotCounted", async () => {
  mockModelReplies(["maaf", "maaf lagi"]);
  const result = await readVoiceTranscript(options);
  assert.equal(result.isRead, false);
});

const image = { mimeType: "image/jpeg" as const, base64: "AAAA" };
const photoOptions = { image, inputId: "input-2", todayBusinessDate: "2026-11-12" };

test("readsAReceiptPhotoIntoOneDraftWithTheSellerAndPrintedTotal", async () => {
  mockModelReplies([
    JSON.stringify({
      seller: "Toko Sumber Rejeki",
      date: "2026-11-10",
      totalText: "48000",
      lines: [
        { direction: "OUT", name: "Gula", quantityText: "2", unit: "kg", amountText: "30000", confidence: 0.95 },
        { direction: "OUT", name: "Minyak", quantityText: "1", unit: "liter", amountText: "18000", confidence: 0.95 },
      ],
    }),
  ]);
  const result = await readPhoto({ ...photoOptions, source: "PHOTO" });
  assert.equal(result.isRead, true);
  if (!result.isRead) return;
  const [draft] = result.drafts;
  assert.deepEqual(
    [result.drafts.length, draft?.source, draft?.personName, draft?.businessDate, draft?.total, draft?.lines.length],
    [1, "PHOTO", "Toko Sumber Rejeki", "2026-11-10", 48_000, 2],
  );
  assert.deepEqual(result.warnings, []);
});

test("datesANotebookPageByItsPageDate", async () => {
  mockModelReplies([
    JSON.stringify({ date: "2026-11-09", lines: [{ direction: "IN", name: "kopi", quantityText: "3", amountText: "45rb", confidence: 0.8 }] }),
  ]);
  const result = await readPhoto({ ...photoOptions, source: "NOTEBOOK" });
  assert.equal(result.isRead && result.drafts[0]?.businessDate, "2026-11-09");
});

test("returnsNoDraftsWhenAPhotoReadFailsTwice", async () => {
  mockModelReplies(["bukan json", '{"seller":"A"}']);
  const result = await readPhoto({ ...photoOptions, source: "PHOTO" });
  assert.equal(result.isRead, false);
});

test("revisesCurrentDraftsByVoiceAndRecomputesTotalsInCode", async () => {
  let sentBody = "";
  mock.method(globalThis, "fetch", async (_url: unknown, init?: RequestInit) => {
    sentBody = typeof init?.body === "string" ? init.body : "";
    const text = JSON.stringify({
      lines: [
        {
          direction: "IN",
          name: "Es Teh",
          spokenName: "es teh",
          quantityText: "12",
          unit: "gelas",
          unitPriceText: "5000",
          amountText: null,
          priceKind: "SELL",
          sellPriceText: null,
          proposedUnitConversion: null,
          priceAmbiguous: false,
          paidText: null,
          person: "Pak Budi",
          dueInDays: null,
          category: "Penjualan",
          paymentLabel: "cash",
          dateOffset: 0,
          confidence: 0.95,
        },
      ],
      clarifications: [],
    });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }], usageMetadata: { totalTokenCount: 120 } }), { status: 200 });
  });
  mock.method(console, "warn", () => undefined);

  const result = await readVoiceTranscript({
    transcript: "es tehnya jadi 12 gelas",
    // These fit "es teh" too, but the correction is about the Es Teh in the draft.
    saved: {
      itemsByKey: new Map([
        [savedItemKey("IN", "Es Teh Manis"), { id: "item-manis", name: "Es Teh Manis", categoryId: null, unit: "gelas", savedPrice: 7_000 }],
        [savedItemKey("IN", "Es Teh Tawar"), { id: "item-tawar", name: "Es Teh Tawar", categoryId: null, unit: "gelas", savedPrice: 4_000 }],
      ]),
      personIdsByName: new Map(),
    },
    inputId: "input-rev-1",
    todayBusinessDate: "2026-12-07",
    currentDrafts: [
      {
        businessDate: "2026-12-07",
        direction: "IN",
        total: 15_000,
        personName: "Pak Budi",
        dueDate: null,
        note: null,
        paymentLabel: "cash",
        lines: [
          {
            itemId: null,
            itemName: "Es Teh",
            categoryId: null,
            categoryName: "Penjualan",
            quantity: "3",
            unit: "gelas",
            unitPrice: 5_000,
            lineTotal: 15_000,
            priceKind: "SELL",
            sellPrice: null,
            unitMultiplier: null,
            unitBaseUnit: null,
          },
        ],
        payments: [{ date: "2026-12-07", amount: 15_000, label: "cash" }],
      },
    ],
  });
  assert.equal(result.isRead, true);
  if (!result.isRead) return;
  assert.match(sentBody, /Draf saat ini/);
  assert.match(sentBody, /Koreksi pemilik: es tehnya jadi 12 gelas/);
  assert.equal(result.drafts.length, 1);
  assert.deepEqual(
    [result.drafts[0]?.total, result.drafts[0]?.personName, result.drafts[0]?.lines[0]?.quantity, result.drafts[0]?.lines[0]?.unit, result.drafts[0]?.lines[0]?.lineTotal],
    [60_000, "Pak Budi", "12", "gelas", 60_000],
  );
  assert.equal(result.drafts[0]?.lines[0]?.itemName, "Es Teh");
  assert.equal(result.drafts[0]?.payments[0]?.amount, 60_000);
});

test("putsABarePriceCorrectionOnTheUnpricedBuyLineEvenWhenTheModelPutsItOnTheSellLine", async () => {
  const modelLine = (overrides: Record<string, unknown>) => ({
    direction: "OUT",
    name: "Aqua",
    quantityText: "1",
    unit: "dus",
    unitPriceText: null,
    amountText: null,
    priceKind: null,
    sellPriceText: null,
    proposedUnitConversion: null,
    priceAmbiguous: false,
    paidText: null,
    person: null,
    dueInDays: null,
    category: null,
    paymentLabel: null,
    dateOffset: 0,
    confidence: 0.9,
    ...overrides,
  });
  mockModelReplies([
    JSON.stringify({
      lines: [modelLine({}), modelLine({ direction: "IN", quantityText: "2", unit: "botol", amountText: "20 ribu", priceKind: "SELL" })],
      clarifications: [],
    }),
  ]);
  const currentLine = (overrides: Record<string, unknown>) => ({
    itemId: null,
    itemName: "Aqua",
    categoryId: null,
    categoryName: null,
    quantity: "1",
    unit: "dus",
    unitPrice: null,
    lineTotal: null,
    priceKind: null,
    sellPrice: null,
    unitMultiplier: null,
    unitBaseUnit: null,
    ...overrides,
  });
  const draft = (direction: "IN" | "OUT", line: ReturnType<typeof currentLine>, total: number) => ({
    businessDate: "2026-12-12",
    direction,
    total,
    personName: null,
    dueDate: null,
    note: null,
    paymentLabel: "cash",
    lines: [line],
    payments: total > 0 ? [{ date: "2026-12-12", amount: total, label: "cash" }] : [],
  });

  const result = await readVoiceTranscript({
    transcript: "harganya 20 ribu",
    inputId: "input-rev-price",
    todayBusinessDate: "2026-12-12",
    currentDrafts: [
      draft("OUT", currentLine({}), 0),
      draft("IN", currentLine({ quantity: "2", unit: "botol", unitPrice: 3_000, lineTotal: 6_000, priceKind: "SELL" }), 6_000),
    ],
  });
  assert.equal(result.isRead, true);
  if (!result.isRead) return;
  const outDraft = result.drafts.find((d) => d.direction === "OUT");
  const inDraft = result.drafts.find((d) => d.direction === "IN");
  assert.deepEqual([outDraft?.lines[0]?.unitPrice, outDraft?.lines[0]?.lineTotal, outDraft?.total], [20_000, 20_000, 20_000]);
  assert.deepEqual([inDraft?.lines[0]?.unitPrice, inDraft?.lines[0]?.lineTotal, inDraft?.total], [3_000, 6_000, 6_000]);
});

test("readsAPriceListIntoItemsWithoutDuplicatesOrImpossiblePrices", async () => {
  mockModelReplies([
    JSON.stringify({
      items: [
        { name: "Kopi susu", priceText: "15rb", unit: "porsi" },
        { name: "kopi susu", priceText: "16rb", unit: "porsi" },
        { name: "Mesin kopi", priceText: "12000000", unit: null },
        { name: "Es teh", priceText: "5.000", unit: null },
      ],
    }),
  ]);
  const result = await readPriceList({ image });
  assert.equal(result.isRead, true);
  if (!result.isRead) return;
  assert.deepEqual(result.items.map((item) => [item.name, item.price]), [["Kopi susu", 15_000], ["Es teh", 5_000]]);
  assert.deepEqual(result.skipped.map((entry) => entry.reason), ["DUPLICATE", "PRICE_OUT_OF_RANGE"]);
});
