import { test } from "node:test";
import assert from "node:assert/strict";
import type { HeardLine } from "../../src/ai/readPrompt.js";
import { buildDrafts, formatStoreCatalogContext, savedItemKey, unitConversionKey, type PrintedDocument, type SavedRecords } from "../../src/services/draftBuilder.js";

const today = "2026-11-12";

function heard(overrides: Partial<HeardLine>): HeardLine {
  return {
    direction: "IN",
    name: null,
    quantityText: null,
    unit: null,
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
    ...overrides,
  };
}

function build(heardLines: HeardLine[]) {
  return buildDrafts({ heardLines, source: "VOICE", inputId: "input-1", todayBusinessDate: today });
}

// Spec §7.2: this sentence becomes 4 lines, the last one a Piutang.
test("turnsTheSpecExampleIntoThreeTransactionsWithOneOpenPiutang", () => {
  const { drafts } = build([
    heard({ name: "nasi goreng", quantityText: "12" }),
    heard({ name: "es teh", quantityText: "selawe" }),
    heard({ direction: "OUT", name: "gas", amountText: "25 ribu" }),
    heard({ person: "Pak Budi", amountText: "30 ribu", paidText: "0" }),
  ]);

  assert.equal(drafts.length, 3);
  const [sale, purchase, bon] = drafts;
  assert.deepEqual(sale?.lines.map((line) => [line.itemName, line.quantity]), [["nasi goreng", "12"], ["es teh", "25"]]);
  assert.deepEqual([purchase?.direction, purchase?.total, purchase?.payments.map((p) => p.amount)], ["OUT", 25_000, [25_000]]);
  assert.deepEqual([bon?.personName, bon?.total, bon?.payments], ["Pak Budi", 30_000, []]);
});

test("readsSelaweAfterAnItemAsAQuantityEvenWhenTheModelCallsItAnAmount", () => {
  const { drafts } = build([heard({ name: "es teh", amountText: "selawe" })]);
  const line = drafts[0]?.lines[0];
  assert.equal(line?.quantity, "25");
  assert.equal(line?.lineTotal, null);
});

test("readsASlangAmountAsMoneyEvenWhenTheModelCallsItAQuantity", () => {
  const { drafts } = build([heard({ direction: "OUT", name: "bensin", quantityText: "goban" })]);
  const line = drafts[0]?.lines[0];
  assert.deepEqual([line?.lineTotal, line?.quantity], [50_000, null]);
});

test("keepsAmountsWithRibuJutaSlangOrThousandsDotsAsMoney", () => {
  for (const [amountText, expected] of [["25 ribu", 25_000], ["ceban", 10_000], ["25.000", 25_000], ["500000", 500_000], ["1,2 juta", 1_200_000]] as const) {
    const line = build([heard({ name: "x", amountText })]).drafts[0]?.lines[0];
    assert.deepEqual([line?.lineTotal, line?.quantity], [expected, null], amountText);
  }
});

test("letsASpokenTotalWinOverQuantityTimesPrice", () => {
  const line = build([heard({ name: "nasi", quantityText: "2", amountText: "25 ribu" })]).drafts[0]?.lines[0];
  assert.deepEqual([line?.quantity, line?.lineTotal, line?.unitPrice], ["2", 25_000, null]);
});

test("computesLineTotalFromQuantityTimesUnitPrice", () => {
  const draft = build([
    heard({ name: "gula", quantityText: "setengah kilo", unitPriceText: "30 ribu" }),
    heard({ name: "kopi", quantityText: "2", unit: "porsi", unitPriceText: "15 ribu" }),
  ]).drafts[0];
  assert.deepEqual(draft?.lines.map((line) => [line.quantity, line.unit, line.lineTotal]), [["0.5", "kg", 15_000], ["2", "porsi", 30_000]]);
  assert.equal(draft?.total, 45_000);
});

test("leavesLineTotalNullWhenNoPriceWasSaid", () => {
  const draft = build([heard({ name: "kopi susu", quantityText: "3" })]).drafts[0];
  assert.deepEqual([draft?.lines[0]?.lineTotal, draft?.total, draft?.payments], [null, 0, []]);
});

test("recordsFullPaymentOnTheBusinessDateWhenNothingWasSaidAboutPaying", () => {
  const draft = build([heard({ name: "kopi", amountText: "20 ribu", paymentLabel: "qris" })]).drafts[0];
  assert.deepEqual(draft?.payments, [{ date: today, amount: 20_000, label: "qris" }]);
});

test("recordsAPartPaymentForADpAndLeavesTheRestOpen", () => {
  const draft = build([heard({ person: "Bu Ani", name: "kue pesanan", amountText: "2 juta", paidText: "500 ribu" })]).drafts[0];
  assert.deepEqual([draft?.total, draft?.payments.map((payment) => payment.amount)], [2_000_000, [500_000]]);
});

test("datesTheDraftYesterdayAndOmitsTheDateForToday", () => {
  const [todays, yesterdays] = build([
    heard({ name: "kopi", amountText: "10 ribu" }),
    heard({ name: "teh", amountText: "5 ribu", dateOffset: -1 }),
  ]).drafts;
  assert.equal(todays?.businessDate, undefined);
  assert.equal(yesterdays?.businessDate, "2026-11-11");
  assert.equal(yesterdays?.payments[0]?.date, "2026-11-11");
});

test("movesTheDateAcrossMonthsAndSetsTheDueDate", () => {
  const draft = build([heard({ person: "Pak Budi", amountText: "30 ribu", paidText: "0", dueInDays: 21, dateOffset: -12 })]).drafts[0];
  assert.deepEqual([draft?.businessDate, draft?.dueDate], ["2026-10-31", "2026-11-21"]);
});

test("flagsAnAmountItCouldNotReadInsteadOfGuessing", () => {
  const { drafts, warnings } = build([heard({ name: "kopi", amountText: "banyak banget" })]);
  assert.equal(drafts[0]?.lines[0]?.lineTotal, null);
  assert.deepEqual(warnings.map(({ code, draftIndex, lineIndex }) => [code, draftIndex, lineIndex]), [["UNCLEAR_READ", 0, 0]]);
});

test("flagsALowConfidenceLine", () => {
  const { warnings } = build([heard({ name: "kopi", amountText: "10 ribu", confidence: 0.4 })]);
  assert.deepEqual(warnings.map((warning) => warning.code), ["UNCLEAR_READ"]);
});

test("keepsMoneyInAndMoneyOutInSeparateTransactions", () => {
  const { drafts } = build([
    heard({ name: "kopi", amountText: "10 ribu" }),
    heard({ direction: "OUT", name: "gula", amountText: "20 ribu" }),
    heard({ name: "teh", amountText: "5 ribu" }),
  ]);
  assert.deepEqual(drafts.map((draft) => [draft.direction, draft.total]), [["IN", 15_000], ["OUT", 20_000]]);
});

const receiptDocument: PrintedDocument = { seller: "Toko Sumber Rejeki", date: "2026-11-10", totalText: "50000" };

function buildPrinted(heardLines: HeardLine[], document: PrintedDocument = receiptDocument, source: "PHOTO" | "NOTEBOOK" = "PHOTO") {
  return buildDrafts({ heardLines, source, inputId: "input-2", todayBusinessDate: today, document });
}

test("makesTheSellerThePersonAndTheDocumentDateTheBusinessDate", () => {
  const draft = buildPrinted([
    heard({ direction: "OUT", name: "gula", quantityText: "2", unit: "kg", unitPriceText: "15000", amountText: "30000" }),
  ]).drafts[0];
  assert.deepEqual([draft?.personName, draft?.businessDate, draft?.payments[0]?.date], ["Toko Sumber Rejeki", "2026-11-10", "2026-11-10"]);
});

test("letsThePrintedGrandTotalWinOverTheSumOfTheLines", () => {
  const draft = buildPrinted([
    heard({ direction: "OUT", name: "gula", amountText: "30000" }),
    heard({ direction: "OUT", name: "minyak", amountText: "18000" }),
  ]).drafts[0];
  assert.deepEqual([draft?.total, draft?.payments.map((payment) => payment.amount)], [50_000, [50_000]]);
});

// Obie's Indomaret receipt (#221): comma thousands once made this a Rp 48 draft.
test("readsAMinimarketReceiptWithCommaThousands", () => {
  const { drafts, warnings } = buildPrinted(
    [
      heard({ direction: "OUT", name: "gula", amountText: "30,000" }),
      heard({ direction: "OUT", name: "minyak", amountText: "Rp18,000" }),
    ],
    { seller: "Indomaret", date: "2026-11-10", totalText: "48,000" },
  );
  assert.deepEqual([drafts[0]?.total, drafts[0]?.payments.map((payment) => payment.amount)], [48_000, [48_000]]);
  assert.deepEqual(warnings, []);
});

test("ignoresThePrintedTotalWhenThePageBecameSeveralTransactions", () => {
  const { drafts } = buildPrinted(
    [heard({ name: "kopi", amountText: "10 ribu" }), heard({ direction: "OUT", name: "gula", amountText: "20 ribu" })],
    { seller: null, date: null, totalText: "99999" },
    "NOTEBOOK",
  );
  assert.deepEqual(drafts.map((draft) => draft.total), [10_000, 20_000]);
});

test("flagsAPrintedLineWhereQuantityTimesPriceIsNotTheLineTotal", () => {
  const { drafts, warnings } = buildPrinted([
    heard({ direction: "OUT", name: "gula", quantityText: "2", unitPriceText: "15000", amountText: "31000" }),
  ]);
  assert.equal(drafts[0]?.lines[0]?.lineTotal, 31_000);
  assert.deepEqual(warnings.map((warning) => warning.code), ["UNCLEAR_READ"]);
});

test("doesNotFlagASpokenTotalThatDiffersFromQuantityTimesPrice", () => {
  const { warnings } = build([heard({ name: "kopi", quantityText: "3", unitPriceText: "15 ribu", amountText: "40 ribu" })]);
  assert.deepEqual(warnings, []);
});

test("keepsABareSmallAmountOnAPrintedPageButFlagsIt", () => {
  const { drafts, warnings } = buildPrinted([heard({ name: "kopi", amountText: "15" })], { seller: null, date: null, totalText: null }, "NOTEBOOK");
  assert.deepEqual([drafts[0]?.lines[0]?.lineTotal, drafts[0]?.lines[0]?.quantity], [15, null]);
  assert.deepEqual(warnings.map((warning) => warning.code), ["UNCLEAR_READ"]);
});

test("ignoresAndFlagsADocumentDateInTheFutureOrNotARealDay", () => {
  for (const date of ["2026-12-01", "2026-02-30", "2026-13-01", "12/11/2026"]) {
    const { drafts, warnings } = buildPrinted([heard({ name: "kopi", amountText: "10 ribu" })], { seller: null, date, totalText: null });
    assert.deepEqual([drafts[0]?.businessDate, warnings.length], [undefined, 1], date);
  }
});

test("flagsAPrintedTotalItCouldNotReadAndKeepsTheSumOfTheLines", () => {
  const { drafts, warnings } = buildPrinted([heard({ direction: "OUT", name: "gula", amountText: "30000" })], { seller: null, date: null, totalText: "lunas" });
  assert.deepEqual([drafts[0]?.total, warnings.length], [30_000, 1]);
});

const savedRecords: SavedRecords = {
  itemsByKey: new Map([
    [savedItemKey("IN", "Nasi Goreng"), { id: "item-nasi", categoryId: "cat-jual", unit: "porsi" as const, savedPrice: 15_000 }],
    [savedItemKey("OUT", "gula"), { id: "item-gula", categoryId: "cat-bahan", unit: "kg" as const, savedPrice: 16_000 }],
  ]),
  personIdsByName: new Map([["pak budi", "person-budi"]]),
};

function buildWithSaved(heardLines: HeardLine[]) {
  return buildDrafts({ heardLines, source: "VOICE", inputId: "input-1", todayBusinessDate: today, saved: savedRecords });
}

test("matchesASpokenNameToTheSavedItemAndFillsItsPrice", () => {
  const draft = buildWithSaved([heard({ name: "nasi  goreng", quantityText: "12" })]).drafts[0];
  const line = draft?.lines[0];
  assert.deepEqual([line?.itemId, line?.categoryId, line?.unit, line?.unitPrice, line?.lineTotal], ["item-nasi", "cat-jual", "porsi", 15_000, 180_000]);
  assert.deepEqual([draft?.total, draft?.payments[0]?.amount], [180_000, 180_000]);
});

test("keepsASpokenPriceAndASpokenTotalOverTheSavedPrice", () => {
  const [spokenPrice, spokenTotal] = buildWithSaved([
    heard({ name: "nasi goreng", quantityText: "2", unitPriceText: "14 ribu" }),
    heard({ name: "nasi goreng", quantityText: "2", amountText: "25 ribu", person: "Pak Budi" }),
  ]).drafts;
  assert.deepEqual([spokenPrice?.lines[0]?.unitPrice, spokenPrice?.lines[0]?.lineTotal], [14_000, 28_000]);
  assert.deepEqual([spokenTotal?.lines[0]?.unitPrice, spokenTotal?.lines[0]?.lineTotal], [15_000, 25_000]);
});

test("matchesUnifiedItemAcrossDirectionsWithoutCopyingOppositeDirectionPrice", () => {
  const { drafts } = buildWithSaved([heard({ name: "gula", quantityText: "1" }), heard({ direction: "OUT", name: "kopi bubuk", amountText: "50 ribu" })]);
  assert.deepEqual([drafts[0]?.lines[0]?.itemId, drafts[0]?.lines[0]?.lineTotal], ["item-gula", null]);
  assert.deepEqual([drafts[1]?.lines[0]?.itemId, drafts[1]?.lines[0]?.itemName], [null, "kopi bubuk"]);
});

test("matchesASpokenPersonToTheSavedPerson", () => {
  const [known, unknown] = buildWithSaved([
    heard({ person: "pak  Budi", amountText: "30 ribu", paidText: "0" }),
    heard({ person: "Bu Ani", amountText: "20 ribu", paidText: "0" }),
  ]).drafts;
  assert.deepEqual([known?.personId, known?.personName], ["person-budi", "pak  Budi"]);
  assert.deepEqual([unknown?.personId, unknown?.personName], [null, "Bu Ani"]);
});

test("doesNotFlagAPrintedLineForDifferingFromTheSavedPrice", () => {
  const { warnings } = buildDrafts({
    heardLines: [heard({ direction: "OUT", name: "gula", quantityText: "2", amountText: "30000" })],
    source: "PHOTO",
    inputId: "input-2",
    todayBusinessDate: today,
    saved: savedRecords,
  });
  assert.deepEqual(warnings, []);
});

test("keepsThousandsSeparatedGramOrMlQuantityOutOfAmount", () => {
  const { drafts, warnings } = buildPrinted(
    [heard({ direction: "OUT", name: "beras", quantityText: "1.000 gram", unitPriceText: "14000" })],
    { seller: null, date: null, totalText: null },
  );
  const line = drafts[0]?.lines[0];
  assert.deepEqual([line?.quantity, line?.unit, line?.lineTotal], ["1", "kg", 14_000]);
  assert.deepEqual(warnings, []);
});

test("groupsLinesForTheSamePersonRegardlessOfCaseOrExtraSpaces", () => {
  const { drafts } = build([
    heard({ person: "Pak Budi", name: "kopi", amountText: "10 ribu", paidText: "0" }),
    heard({ person: "pak  budi", name: "teh", amountText: "5 ribu", paidText: "0" }),
  ]);
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0]?.total, 15_000);
});

test("flagsAnUnreadablePaidTextInsteadOfSilentlyLeavingUnpaid", () => {
  const { drafts, warnings } = build([
    heard({ person: "Bu Ani", name: "kue", amountText: "100 ribu", paidText: "sebagian" }),
  ]);
  assert.deepEqual(drafts[0]?.payments, []);
  assert.deepEqual(warnings.map((warning) => warning.code), ["UNCLEAR_READ"]);
});

test("ignoresAndFlagsAFutureVoiceDateOffsetAndSkipsDocumentWarningWhenNoDrafts", () => {
  const { drafts, warnings } = build([heard({ name: "kue", amountText: "50 ribu", dateOffset: 2 })]);
  assert.equal(drafts[0]?.businessDate, undefined);
  assert.deepEqual(warnings.map((warning) => warning.code), ["UNCLEAR_READ"]);

  const empty = buildPrinted([], { seller: null, date: "2026-12-01", totalText: "lunas" });
  assert.deepEqual([empty.drafts, empty.warnings], [[], []]);
});

test("convertsSeparateHeardUnitAliasesLikeOnsGramAndMlWithQuantityText", () => {
  const { drafts, warnings } = build([
    heard({ direction: "OUT", name: "daging", quantityText: "5", unit: "ons", amountText: "70 ribu" }),
    heard({ direction: "OUT", name: "telur", quantityText: "1.000", unit: "gram", unitPriceText: "28 ribu" }),
    heard({ direction: "OUT", name: "susu", quantityText: "500", unit: "ml", amountText: "10 ribu" }),
  ]);
  assert.deepEqual(
    drafts[0]?.lines.map((line) => [line.itemName, line.quantity, line.unit, line.lineTotal]),
    [
      ["daging", "0.5", "kg", 70_000],
      ["telur", "1", "kg", 28_000],
      ["susu", "0.5", "liter", 10_000],
    ],
  );
  assert.deepEqual(warnings, []);
});

test("stillMovesMoneyInQuantityTextToAmountEvenWhenHeardUnitIsSet", () => {
  const { drafts, warnings } = build([
    heard({ direction: "OUT", name: "beras", quantityText: "25 ribu", unit: "kg" }),
    heard({ direction: "OUT", name: "gula", quantityText: "25.000", unit: "kg" }),
    heard({ direction: "OUT", name: "minyak", quantityText: "25 ribu", unit: "gram" }),
    heard({ direction: "OUT", name: "telur", quantityText: "1.000", unit: "gram", amountText: "28 ribu" }),
    heard({ direction: "OUT", name: "tepung", quantityText: "seribu", unit: "gram", amountText: "15 ribu" }),
  ]);
  assert.deepEqual(
    drafts[0]?.lines.map((line) => [line.itemName, line.quantity, line.unit, line.lineTotal]),
    [
      ["beras", null, "kg", 25_000],
      ["gula", null, "kg", 25_000],
      ["minyak", null, null, 25_000],
      ["telur", "1", "kg", 28_000],
      ["tepung", "1", "kg", 15_000],
    ],
  );
  assert.deepEqual(warnings, []);
});

test("resolvesCategoryIdCategoryNameAndCanonicalItemNameForConfirmationScreen", () => {
  const saved: SavedRecords = {
    itemsByKey: new Map([
      [savedItemKey("IN", "Nasi Goreng"), { id: "item-nasi", name: "Nasi Goreng", categoryId: "cat-jual", unit: "porsi", savedPrice: 15_000 }],
      [savedItemKey("IN", "Es Teh"), { id: "item-teh", name: "Es Teh", categoryId: "cat-jual", unit: null, savedPrice: null }],
    ]),
    personIdsByName: new Map(),
    categories: [
      { id: "cat-jual", name: "Penjualan", direction: "IN" },
      { id: "cat-lain-in", name: "Pendapatan lain", direction: "IN" },
      { id: "cat-ops", name: "Operasional", direction: "OUT" },
      { id: "cat-bahan", name: "Bahan", direction: "OUT" },
      { id: "cat-lain-out", name: "Lainnya", direction: "OUT" },
    ],
  };

  const { drafts } = buildDrafts({
    heardLines: [
      heard({ direction: "IN", name: "nasi  goreng", quantityText: "2" }),
      heard({ direction: "IN", name: "es teh", quantityText: "3" }),
      heard({ direction: "IN", name: "kopi susu", quantityText: "1" }),
      heard({ direction: "OUT", name: "gas", amountText: "25 ribu", category: "bahan bakar" }),
      heard({ direction: "OUT", name: "gula", quantityText: "2 kg", amountText: "30 ribu" }),
    ],
    source: "VOICE",
    inputId: "input-f17",
    todayBusinessDate: today,
    saved,
  });

  const inLines = drafts.find((draft) => draft.direction === "IN")?.lines ?? [];
  const outLines = drafts.find((draft) => draft.direction === "OUT")?.lines ?? [];

  assert.deepEqual(
    inLines.map((line) => [line.itemId, line.itemName, line.categoryId, line.categoryName, line.unitPrice, line.lineTotal]),
    [
      ["item-nasi", "Nasi Goreng", "cat-jual", "Penjualan", 15_000, 30_000],
      // Existing item without saved price keeps unitPrice/lineTotal null so Simpan stays off.
      ["item-teh", "Es Teh", "cat-jual", "Penjualan", null, null],
      // New item gets itemId null, default IN category, and null prices.
      [null, "kopi susu", "cat-jual", "Penjualan", null, null],
    ],
  );
  assert.deepEqual(
    outLines.map((line) => [line.itemId, line.itemName, line.categoryId, line.categoryName, line.lineTotal]),
    [
      [null, "gas", "cat-ops", "Operasional", 25_000],
      [null, "gula", "cat-bahan", "Bahan", 30_000],
    ],
  );
});

test("setsPaymentLabelForPaidInFullDraftsIncludingAllUnpricedOnesAndNullOtherwise", () => {
  const { drafts } = build([
    // All-unpriced cash sale: payments stays empty at total 0, paymentLabel carries "cash".
    heard({ direction: "IN", name: "bakso", quantityText: "3" }),
    // All-unpriced QRIS sale: keeps "qris" label.
    heard({ direction: "IN", name: "soto", quantityText: "2", paymentLabel: "qris" }),
    // Unpriced bon: not paid in full.
    heard({ direction: "IN", name: "mie ayam", quantityText: "1", person: "Pak Budi", paidText: "0" }),
    // Unpriced partial payment: not paid in full.
    heard({ direction: "IN", name: "es campur", quantityText: "2", person: "Bu Ani", paidText: "20 ribu" }),
    // Priced paid-in-full sale.
    heard({ direction: "OUT", name: "gas", amountText: "25 ribu", paymentLabel: "transfer" }),
    // Priced partial DP: not paid in full.
    heard({ direction: "IN", name: "kue", amountText: "1 juta", person: "Bu Sari", paidText: "300 ribu" }),
    // Priced unreadable partial: not paid in full.
    heard({ direction: "IN", name: "nasi", amountText: "30 ribu", person: "Pak Joko", paidText: "sebagian" }),
  ]);

  assert.deepEqual(
    drafts.map((draft) => [draft.lines[0]?.itemName, draft.total, draft.payments.length, draft.paymentLabel]),
    [
      ["bakso", 0, 0, "cash"],
      ["soto", 0, 0, "qris"],
      ["mie ayam", 0, 0, null],
      ["es campur", 0, 0, null],
      ["gas", 25_000, 1, "transfer"],
      ["kue", 1_000_000, 1, null],
      ["nasi", 30_000, 0, null],
    ],
  );
});

test("mapsClarificationsToBuiltDraftAndLineIndicesAndResolvesCategoryIds", () => {
  const { drafts, clarifications } = buildDrafts({
    heardLines: [
      heard({ direction: "IN", name: "nasi goreng", amountText: "15 ribu" }),
      heard({ direction: "OUT", name: "gas", amountText: "25 ribu" }),
      heard({ direction: "IN", name: "es teh", amountText: "5 ribu" }),
    ],
    heardClarifications: [
      {
        lineIndex: 1,
        field: "category",
        question: "Gas ini masuk kategori apa?",
        options: [
          { label: "Operasional", value: "Operasional" },
          { label: "Bahan", value: "Bahan" },
        ],
      },
      {
        lineIndex: 2,
        field: "payment",
        question: "Es teh dibayar pakai apa?",
        options: [
          { label: "Tunai", value: "cash" },
          { label: "QRIS", value: "qris" },
        ],
      },
    ],
    source: "VOICE",
    inputId: "in-1",
    todayBusinessDate: "2026-12-06",
    saved: {
      itemsByKey: new Map(),
      personIdsByName: new Map(),
      categories: [
        { id: "cat-ops", name: "Operasional", direction: "OUT" },
        { id: "cat-bahan", name: "Bahan", direction: "OUT" },
      ],
    },
  });

  // Lines 0 and 2 group into draft 0 (IN), line 1 is draft 1 (OUT).
  assert.equal(drafts.length, 2);
  assert.deepEqual(clarifications, [
    {
      draftIndex: 1,
      lineIndex: 0,
      field: "category",
      question: "Gas ini masuk kategori apa?",
      options: [
        { label: "Operasional", value: "Operasional", categoryId: "cat-ops" },
        { label: "Bahan", value: "Bahan", categoryId: "cat-bahan" },
      ],
    },
    {
      draftIndex: 0,
      lineIndex: 1,
      field: "payment",
      question: "Es teh dibayar pakai apa?",
      options: [
        { label: "Tunai", value: "cash", categoryId: null },
        { label: "QRIS", value: "qris", categoryId: null },
      ],
    },
  ]);
});

test("asksUnitConversionClarificationForUnknownBundleUnitAndSkipsWhenSaved", () => {
  const withoutConversion = buildDrafts({
    heardLines: [heard({ direction: "OUT", name: "teh pucuk harum", quantityText: "1", unit: "dus", amountText: "18 ribu" })],
    source: "VOICE",
    inputId: "in-2",
    todayBusinessDate: "2026-12-06",
  });
  assert.equal(withoutConversion.drafts[0]?.lines[0]?.unit, "dus");
  assert.equal(withoutConversion.clarifications.length, 1);
  assert.equal(withoutConversion.clarifications[0]?.field, "unitConversion");
  assert.equal(withoutConversion.clarifications[0]?.question, "1 dus teh pucuk harum isi berapa?");

  const withConversion = buildDrafts({
    heardLines: [heard({ direction: "OUT", name: "teh pucuk harum", quantityText: "1", unit: "dus", amountText: "18 ribu" })],
    source: "VOICE",
    inputId: "in-3",
    todayBusinessDate: "2026-12-06",
    saved: {
      itemsByKey: new Map(),
      personIdsByName: new Map(),
      unitConversionsByKey: new Map([["teh pucuk harum|dus", { multiplier: 6, baseUnit: "botol" }]]),
    },
  });
  assert.deepEqual(withConversion.clarifications, []);
});

test("fillsDefaultUnitFromStoreBusinessTypesWhenNoUnitWasSpoken", () => {
  const warung = buildDrafts({
    heardLines: [heard({ direction: "IN", name: "nasi goreng", quantityText: "2", amountText: "30 ribu" })],
    source: "VOICE",
    inputId: "in-4",
    todayBusinessDate: "2026-12-06",
    saved: { itemsByKey: new Map(), personIdsByName: new Map(), businessTypes: ["MAKANAN_MINUMAN"] },
  });
  assert.equal(warung.drafts[0]?.lines[0]?.unit, "porsi");

  const toko = buildDrafts({
    heardLines: [heard({ direction: "IN", name: "teh pucuk harum", quantityText: "3", amountText: "12 ribu" })],
    source: "VOICE",
    inputId: "in-5",
    todayBusinessDate: "2026-12-06",
    saved: { itemsByKey: new Map(), personIdsByName: new Map(), businessTypes: ["JUALAN_BARANG"] },
  });
  assert.equal(toko.drafts[0]?.lines[0]?.unit, "pcs");
});

test("usesUnitConversionSellAndBuyPricesAcrossDirectionsAndSupportsCustomUnits", () => {
  const saved: SavedRecords = {
    itemsByKey: new Map([
      [
        savedItemKey("IN", "Teh Pucuk Harum"),
        { id: "item-teh", name: "Teh Pucuk Harum", categoryId: "cat-jual", unit: "pcs", savedPrice: 3500 },
      ],
    ]),
    personIdsByName: new Map(),
    personNames: ["Ibu Sari", "Agen Grosir Jaya"],
    paymentMethods: ["Tunai", "GoPay"],
    unitConversionsByKey: new Map([
      [unitConversionKey("Teh Pucuk Harum", "dus"), { multiplier: 24, baseUnit: "pcs", sellPrice: 75000, buyPrice: 64000 }],
      [unitConversionKey("Teh Pucuk Harum", "tray_kecil"), { multiplier: 12, baseUnit: "pcs", sellPrice: 39000, buyPrice: 33000 }],
    ]),
  };

  // Selling 2 dus picks sellPrice (75.000), not pcs price (3.500).
  const soldDus = buildDrafts({
    heardLines: [heard({ direction: "IN", name: "teh pucuk harum", quantityText: "2", unit: "dus" })],
    source: "VOICE",
    inputId: "in-5",
    todayBusinessDate: "2026-12-07",
    saved,
  });
  assert.equal(soldDus.drafts[0]?.lines[0]?.unit, "dus");
  assert.equal(soldDus.drafts[0]?.lines[0]?.unitPrice, 75000);
  assert.equal(soldDus.drafts[0]?.lines[0]?.lineTotal, 150000);

  // Buying 3 dus matches the SOLD item cross-direction and picks buyPrice (64.000).
  const boughtDus = buildDrafts({
    heardLines: [heard({ direction: "OUT", name: "teh pucuk harum", quantityText: "3", unit: "dus" })],
    source: "VOICE",
    inputId: "in-6",
    todayBusinessDate: "2026-12-07",
    saved,
  });
  assert.equal(boughtDus.drafts[0]?.lines[0]?.itemId, "item-teh");
  assert.equal(boughtDus.drafts[0]?.lines[0]?.itemName, "Teh Pucuk Harum");
  assert.equal(boughtDus.drafts[0]?.lines[0]?.unit, "dus");
  assert.equal(boughtDus.drafts[0]?.lines[0]?.unitPrice, 64000);
  assert.equal(boughtDus.drafts[0]?.lines[0]?.lineTotal, 192000);

  // Custom unit saved on the item is recognised and priced.
  const customUnit = buildDrafts({
    heardLines: [heard({ direction: "IN", name: "teh pucuk harum", quantityText: "2", unit: "tray_kecil" })],
    source: "VOICE",
    inputId: "in-7",
    todayBusinessDate: "2026-12-07",
    saved,
  });
  assert.equal(customUnit.drafts[0]?.lines[0]?.unit, "tray_kecil");
  assert.equal(customUnit.drafts[0]?.lines[0]?.unitPrice, 39000);
  assert.equal(customUnit.drafts[0]?.lines[0]?.lineTotal, 78000);

  // Store catalog prompt context includes items, units, payment methods, and contacts.
  const ctx = formatStoreCatalogContext(saved);
  assert.ok(ctx?.includes("Teh Pucuk Harum"));
  assert.ok(ctx?.includes("dus=24pcs"));
  assert.ok(ctx?.includes("GoPay"));
  assert.ok(ctx?.includes("Ibu Sari"));
});

test("keepsSavedItemUnitLikeLusinInsteadOfConvertingToPieces", () => {
  const saved: SavedRecords = {
    itemsByKey: new Map([
      [
        savedItemKey("IN", "Teh Pucuk Harum"),
        { id: "item-teh", name: "Teh Pucuk Harum", categoryId: "cat-jual", unit: "pcs", savedPrice: 3500 },
      ],
    ]),
    personIdsByName: new Map(),
    unitConversionsByKey: new Map([
      [unitConversionKey("Teh Pucuk Harum", "lusin"), { multiplier: 12, baseUnit: "pcs", sellPrice: 40000, buyPrice: 34000 }],
    ]),
  };

  // Both { quantityText: "4", unit: "lusin" } and { quantityText: "4 lusin", unit: null }
  // must preserve quantity "4", unit "lusin", and use the saved lusin price.
  const separate = buildDrafts({
    heardLines: [heard({ direction: "IN", name: "Teh Pucuk Harum", quantityText: "4", unit: "lusin" })],
    source: "VOICE",
    inputId: "in-8",
    todayBusinessDate: "2026-12-07",
    saved,
  });
  assert.deepEqual(
    [separate.drafts[0]?.lines[0]?.quantity, separate.drafts[0]?.lines[0]?.unit, separate.drafts[0]?.lines[0]?.unitPrice, separate.drafts[0]?.lines[0]?.lineTotal],
    ["4", "lusin", 40000, 160000],
  );

  const combined = buildDrafts({
    heardLines: [heard({ direction: "IN", name: "Teh Pucuk Harum", quantityText: "4 lusin", unit: null })],
    source: "VOICE",
    inputId: "in-9",
    todayBusinessDate: "2026-12-07",
    saved,
  });
  assert.deepEqual(
    [combined.drafts[0]?.lines[0]?.quantity, combined.drafts[0]?.lines[0]?.unit, combined.drafts[0]?.lines[0]?.unitPrice, combined.drafts[0]?.lines[0]?.lineTotal],
    ["4", "lusin", 40000, 160000],
  );

  // When the item has NO saved lusin unit, fallback still converts "4 lusin" -> "48 pcs".
  const fallback = buildDrafts({
    heardLines: [heard({ direction: "IN", name: "Es Teh", quantityText: "4 lusin", unit: null })],
    source: "VOICE",
    inputId: "in-10",
    todayBusinessDate: "2026-12-07",
    saved,
  });
  assert.deepEqual([fallback.drafts[0]?.lines[0]?.quantity, fallback.drafts[0]?.lines[0]?.unit], ["48", "pcs"]);
});

test("preservesSavedItemBaseUnitLikeLusinAndHonorsPriceKindAndProposedUnitConversion", () => {
  const saved: SavedRecords = {
    itemsByKey: new Map([
      [savedItemKey("IN", "Telur"), { id: "item-telur", name: "Telur", categoryId: "cat-jual", unit: "lusin", savedPrice: 28_000 }],
      [savedItemKey("IN", "Aqua"), { id: "item-aqua", name: "Aqua", categoryId: "cat-jual", unit: "botol", savedPrice: 4_000 }],
    ]),
    personIdsByName: new Map(),
    unitConversionsByKey: new Map([
      [unitConversionKey("Aqua", "krat"), { multiplier: 24, baseUnit: "botol", sellPrice: 80_000, buyPrice: 65_000 }],
    ]),
  };

  // Saved base unit "lusin" (without an ItemUnitConversion row) stays "4 lusin", not "48 pcs".
  const telur = buildDrafts({
    heardLines: [heard({ direction: "IN", name: "telur", quantityText: "4 lusin" })],
    source: "VOICE",
    inputId: "in-11",
    todayBusinessDate: "2026-12-07",
    saved,
  });
  assert.deepEqual(
    [telur.drafts[0]?.lines[0]?.quantity, telur.drafts[0]?.lines[0]?.unit, telur.drafts[0]?.lines[0]?.unitPrice, telur.drafts[0]?.lines[0]?.lineTotal],
    ["4", "lusin", 28_000, 112_000],
  );

  // Explicit priceKind "BUY" picks buyPrice from saved unit conversion even on IN, and preserves priceKind on DraftLine.
  const buyOverride = buildDrafts({
    heardLines: [heard({ direction: "IN", name: "Aqua", quantityText: "2", unit: "krat", priceKind: "BUY" })],
    source: "VOICE",
    inputId: "in-12",
    todayBusinessDate: "2026-12-07",
    saved,
  });
  assert.deepEqual(
    [buyOverride.drafts[0]?.lines[0]?.priceKind, buyOverride.drafts[0]?.lines[0]?.unitPrice, buyOverride.drafts[0]?.lines[0]?.lineTotal],
    ["BUY", 65_000, 130_000],
  );

  // Proposed unit conversion ("1 dos isi 6 botol") is kept on DraftLine and suppresses redundant generic unitConversion clarification.
  const proposed = buildDrafts({
    heardLines: [
      heard({
        direction: "OUT",
        name: "Aqua",
        quantityText: "2",
        unit: "dos",
        amountText: "80 ribu",
        proposedUnitConversion: { unit: "dos", equals: 6, baseUnit: "botol" },
      }),
    ],
    source: "VOICE",
    inputId: "in-13",
    todayBusinessDate: "2026-12-07",
    saved,
  });
  assert.deepEqual(proposed.drafts[0]?.lines[0]?.proposedUnitConversion, { unit: "dos", equals: 6, baseUnit: "botol" });
  assert.equal(proposed.clarifications.filter((c) => c.field === "unitConversion").length, 0);

  // Exact duplicate of an already-saved conversion is suppressed so the owner isn't asked again.
  const duplicate = buildDrafts({
    heardLines: [
      heard({
        direction: "OUT",
        name: "Aqua",
        quantityText: "1",
        unit: "krat",
        amountText: "65 ribu",
        proposedUnitConversion: { unit: "krat", equals: 24, baseUnit: "botol" },
      }),
    ],
    source: "VOICE",
    inputId: "in-14",
    todayBusinessDate: "2026-12-07",
    saved,
  });
  assert.equal(duplicate.drafts[0]?.lines[0]?.proposedUnitConversion, null);
});

test("buildsCodeComputedLineTotalClarificationWhenPriceAmbiguous", () => {
  const { drafts, clarifications } = build([
    heard({ direction: "OUT", name: "gula", quantityText: "2 kg", amountText: "30 ribu", priceAmbiguous: true }),
  ]);
  assert.equal(drafts[0]?.lines[0]?.lineTotal, 30_000);
  const priceClarification = clarifications.find((c) => c.field === "lineTotal");
  assert.ok(priceClarification, "expected code-computed lineTotal clarification");
  assert.deepEqual(
    priceClarification.options.map((o) => o.value),
    ["30000", "60000"],
  );
});

test("keepsOpenUnitsAsSpokenAndCanonicalisesKiloToKg", () => {
  const { drafts } = build([
    heard({ direction: "IN", name: "kopi susu", quantityText: "3", unit: "gelas", unitPriceText: "15 ribu" }),
    heard({ direction: "IN", name: "potong rambut", quantityText: "2", unit: "kali", unitPriceText: "25 ribu" }),
    heard({ direction: "IN", name: "keripik", quantityText: "5 bungkus", unit: null, unitPriceText: "5 ribu" }),
    heard({ direction: "OUT", name: "gula", quantityText: "5", unit: "kilo", unitPriceText: "16 ribu" }),
  ]);
  const inLines = drafts.find((d) => d.direction === "IN")?.lines ?? [];
  const outLines = drafts.find((d) => d.direction === "OUT")?.lines ?? [];
  assert.deepEqual(
    inLines.map((l) => [l.itemName, l.quantity, l.unit, l.lineTotal]),
    [
      ["kopi susu", "3", "gelas", 45_000],
      ["potong rambut", "2", "kali", 50_000],
      ["keripik", "5", "bungkus", 25_000],
    ],
  );
  assert.deepEqual(
    outLines.map((l) => [l.itemName, l.quantity, l.unit, l.lineTotal]),
    [["gula", "5", "kg", 80_000]],
  );
});

test("defaultsPriceKindFromDirectionAndParsesPairedSellPrice", () => {
  const { drafts } = build([
    heard({ direction: "OUT", name: "kopi", quantityText: "10", unit: "bungkus", unitPriceText: "10 ribu", sellPriceText: "15 ribu" }),
    heard({ direction: "IN", name: "es teh", quantityText: "2", unit: "gelas", unitPriceText: "5 ribu" }),
  ]);
  const outLine = drafts.find((d) => d.direction === "OUT")?.lines[0];
  const inLine = drafts.find((d) => d.direction === "IN")?.lines[0];
  assert.deepEqual([outLine?.priceKind, outLine?.unitPrice, outLine?.lineTotal, outLine?.sellPrice], ["BUY", 10_000, 100_000, 15_000]);
  assert.deepEqual([inLine?.priceKind, inLine?.unitPrice, inLine?.lineTotal, inLine?.sellPrice], ["SELL", 5_000, 10_000, undefined]);
  assert.equal("sellPrice" in (inLine ?? {}), false);
});

test("buildsAmbiguousPriceClarificationEvenWhenModelUsesUnitPriceText", () => {
  const { clarifications } = build([
    heard({ direction: "OUT", name: "gula", quantityText: "2", unit: "kg", unitPriceText: "30 ribu", amountText: null, priceAmbiguous: true }),
  ]);
  const priceClarification = clarifications.find((c) => c.field === "lineTotal");
  assert.ok(priceClarification, "expected fallback code-computed lineTotal clarification");
  assert.deepEqual(
    priceClarification.options.map((o) => o.value),
    ["30000", "60000"],
  );
});

test("promotesSellPriceTextToUnitPriceOnInSalesLines", () => {
  const { drafts } = build([
    heard({
      direction: "IN",
      name: "es teh",
      quantityText: "4",
      unit: "gelas",
      unitPriceText: null,
      amountText: null,
      priceKind: "SELL",
      sellPriceText: "5 ribu",
    }),
  ]);
  const line = drafts[0]?.lines[0];
  assert.deepEqual([line?.unitPrice, line?.lineTotal, line?.priceKind], [5_000, 20_000, "SELL"]);
  assert.equal("sellPrice" in (line ?? {}), false);
});

test("deterministicallyReadsHargaAfterQuantityAsPerUnitPriceEvenWhenModelPutsItInAmountText", () => {
  // Exact V27 failure mode on Haiku (#122): even across repeated runs where the
  // model fluctuates between amountText and unitPriceText on
  // "jual kopi susu 5 gelas harga 15 ribu", code always returns Rp 15.000 x 5 = Rp 75.000.
  const v27Variants = [
    heard({ direction: "IN", name: "kopi susu", quantityText: "5", unit: "gelas", unitPriceText: null, amountText: "15 ribu", priceAmbiguous: true }),
    heard({ direction: "IN", name: "kopi susu", quantityText: "5", unit: "gelas", unitPriceText: "15 ribu", amountText: null, priceAmbiguous: false }),
    heard({ direction: "IN", name: "kopi susu", quantityText: "5", unit: "gelas", unitPriceText: null, amountText: "15000", priceAmbiguous: false }),
  ];
  for (const heardVariant of v27Variants) {
    const v27 = buildDrafts({
      heardLines: [heardVariant],
      source: "VOICE",
      inputId: "in-v27",
      todayBusinessDate: today,
      transcript: "jual kopi susu 5 gelas harga 15 ribu",
    });
    const line = v27.drafts[0]?.lines[0];
    assert.deepEqual([line?.unitPrice, line?.lineTotal, v27.drafts[0]?.total], [15_000, 75_000, 75_000]);
    assert.deepEqual(v27.clarifications.filter((c) => c.field === "lineTotal"), []);
  }

  // Also covers masing-masing, @ glued without space, satunya, per kilo, and harga beli/jual.
  const variants: { transcript: string; heardLine: HeardLine; wantUnitPrice: number; wantTotal: number }[] = [
    {
      transcript: "beli aqua 2 dos masing-masing 40 ribu",
      heardLine: heard({ direction: "OUT", name: "aqua", quantityText: "2", unit: "dos", amountText: "40 ribu" }),
      wantUnitPrice: 40_000,
      wantTotal: 80_000,
    },
    {
      transcript: "jual kopi 3 gelas @15rb",
      heardLine: heard({ direction: "IN", name: "kopi", quantityText: "3", unit: "gelas", amountText: "15rb" }),
      wantUnitPrice: 15_000,
      wantTotal: 45_000,
    },
    {
      transcript: "kemarin jual kopi susu 20 gelas, 18 ribu satunya",
      heardLine: heard({ direction: "IN", name: "kopi susu", quantityText: "20", unit: "gelas", amountText: "18 ribu" }),
      wantUnitPrice: 18_000,
      wantTotal: 360_000,
    },
    {
      transcript: "kulakan gula 5 kilo harga beli 16 ribu",
      heardLine: heard({ direction: "OUT", name: "gula", quantityText: "5", unit: "kg", amountText: "16 ribu", priceKind: "BUY" }),
      wantUnitPrice: 16_000,
      wantTotal: 80_000,
    },
    {
      transcript: "jual kue 2 loyang harga seratus dua puluh lima ribu",
      heardLine: heard({ direction: "IN", name: "kue", quantityText: "2", unit: "loyang", amountText: "seratus dua puluh lima ribu" }),
      wantUnitPrice: 125_000,
      wantTotal: 250_000,
    },
  ];
  for (const variant of variants) {
    const built = buildDrafts({
      heardLines: [variant.heardLine],
      source: "VOICE",
      inputId: "in-var",
      todayBusinessDate: today,
      transcript: variant.transcript,
    });
    assert.deepEqual(
      [built.drafts[0]?.lines[0]?.unitPrice, built.drafts[0]?.lines[0]?.lineTotal],
      [variant.wantUnitPrice, variant.wantTotal],
      variant.transcript,
    );
  }
});

test("keepsSpokenTotalsAndMultiLineNonMarkedAmountsUntouched", () => {
  // Total qualifiers ("total harga", "harga total", "semuanya", "aja") and bare
  // ambiguous utterances ("beli gula 2 kilo 30 ribu") must NOT be promoted.
  const nonPerUnit = [
    { transcript: "jual kopi susu 5 gelas total harga 60 ribu", name: "kopi susu", qty: "5", unit: "gelas", amount: "60 ribu", wantTotal: 60_000 },
    { transcript: "jual kopi susu 5 gelas harga total 60 ribu", name: "kopi susu", qty: "5", unit: "gelas", amount: "60 ribu", wantTotal: 60_000 },
    { transcript: "jual kopi susu 5 gelas harga 60 ribu semuanya", name: "kopi susu", qty: "5", unit: "gelas", amount: "60 ribu", wantTotal: 60_000 },
    { transcript: "nasi 2, 25 ribu aja", name: "nasi", qty: "2", unit: null, amount: "25 ribu", wantTotal: 25_000 },
    { transcript: "beli gula 2 kilo 30 ribu", name: "gula", qty: "2", unit: "kg", amount: "30 ribu", wantTotal: 30_000 },
    { transcript: "beli gula 2 kilo, harganya 30 ribu", name: "gula", qty: "2", unit: "kg", amount: "30 ribu", wantTotal: 30_000 },
  ];
  for (const sample of nonPerUnit) {
    const built = buildDrafts({
      heardLines: [heard({ direction: "IN", name: sample.name, quantityText: sample.qty, unit: sample.unit, amountText: sample.amount })],
      source: "VOICE",
      inputId: "in-total",
      todayBusinessDate: today,
      transcript: sample.transcript,
    });
    assert.deepEqual(
      [built.drafts[0]?.lines[0]?.unitPrice, built.drafts[0]?.lines[0]?.lineTotal],
      [null, sample.wantTotal],
      sample.transcript,
    );
  }

  // Multi-line isolation: only the line preceded by "harga 15 ribu" is promoted,
  // even when another line has the exact same numeric amount without a marker.
  const multi = buildDrafts({
    heardLines: [
      heard({ direction: "IN", name: "kopi susu", quantityText: "5", unit: "gelas", amountText: "15 ribu" }),
      heard({ direction: "IN", name: "es teh", quantityText: "3", unit: "gelas", amountText: "15 ribu" }),
    ],
    source: "VOICE",
    inputId: "in-multi",
    todayBusinessDate: today,
    transcript: "jual kopi susu 5 gelas harga 15 ribu, es teh 3 gelas 15 ribu",
  });
  assert.deepEqual(
    multi.drafts[0]?.lines.map((l) => [l.itemName, l.unitPrice, l.lineTotal]),
    [
      ["kopi susu", 15_000, 75_000],
      ["es teh", null, 15_000],
    ],
  );
});

test("doesNotPromoteHarganyaAndSupportsSixTokenSpokenAmounts", () => {
  const gulaHarganya = buildDrafts({
    heardLines: [
      heard({
        direction: "OUT",
        name: "gula",
        quantityText: "2",
        unit: "kg",
        amountText: "30 ribu",
        priceAmbiguous: true,
      }),
    ],
    source: "VOICE",
    inputId: "in-harganya",
    todayBusinessDate: today,
    transcript: "beli gula 2 kilo, harganya 30 ribu",
  });
  assert.deepEqual([gulaHarganya.drafts[0]?.lines[0]?.unitPrice, gulaHarganya.drafts[0]?.lines[0]?.lineTotal], [null, 30_000]);
  assert.equal(gulaHarganya.clarifications.some((c) => c.field === "lineTotal"), true);

  const sixToken = buildDrafts({
    heardLines: [
      heard({
        direction: "IN",
        name: "kue",
        quantityText: "2",
        unit: "loyang",
        amountText: "seratus dua puluh lima ribu",
      }),
    ],
    source: "VOICE",
    inputId: "in-six-token",
    todayBusinessDate: today,
    transcript: "jual kue 2 loyang harga seratus dua puluh lima ribu",
  });
  assert.deepEqual([sixToken.drafts[0]?.lines[0]?.unitPrice, sixToken.drafts[0]?.lines[0]?.lineTotal], [125_000, 250_000]);
});

test("forcesAmbiguousTotalAndClarificationForHarganyaAfterQuantityEvenWhenModelSetsUnitPrice", () => {
  // Exact #963 Haiku failure mode: model put "30 ribu" into unitPriceText with
  // priceAmbiguous: false on "beli gula 2 kilo, harganya 30 ribu".
  const modelVariants = [
    heard({ direction: "OUT", name: "gula", quantityText: "2", unit: "kg", unitPriceText: "30 ribu", amountText: null, priceAmbiguous: false }),
    heard({ direction: "OUT", name: "gula", quantityText: "2", unit: "kg", unitPriceText: null, amountText: "30 ribu", priceAmbiguous: false }),
    // Even if a model pre-multiplies 2 x 30 ribu into amountText "60 ribu", code recovers 30.000 and asks.
    heard({ direction: "OUT", name: "gula", quantityText: "2", unit: "kg", unitPriceText: null, amountText: "60 ribu", priceAmbiguous: false }),
  ];
  for (const variant of modelVariants) {
    const built = buildDrafts({
      heardLines: [variant],
      source: "VOICE",
      inputId: "in-harganya-force",
      todayBusinessDate: today,
      transcript: "beli gula 2 kilo, harganya 30 ribu",
    });
    const line = built.drafts[0]?.lines[0];
    assert.deepEqual([line?.unitPrice, line?.lineTotal, built.drafts[0]?.total], [null, 30_000, 30_000]);
    const clarification = built.clarifications.find((c) => c.field === "lineTotal");
    assert.ok(clarification, "expected deterministic lineTotal clarification for harganya");
    assert.deepEqual(
      clarification.options.map((o) => o.value),
      ["30000", "60000"],
    );
  }

  // Explicit per-unit suffix or total qualifier on "harganya" stays unambiguous.
  const perKilo = buildDrafts({
    heardLines: [heard({ direction: "OUT", name: "gula", quantityText: "2", unit: "kg", unitPriceText: "30 ribu" })],
    source: "VOICE",
    inputId: "in-harganya-per-kilo",
    todayBusinessDate: today,
    transcript: "beli gula 2 kilo, harganya 30 ribu per kilo",
  });
  assert.deepEqual([perKilo.drafts[0]?.lines[0]?.unitPrice, perKilo.drafts[0]?.lines[0]?.lineTotal], [30_000, 60_000]);
  assert.deepEqual(perKilo.clarifications.filter((c) => c.field === "lineTotal"), []);

  const totalAja = buildDrafts({
    heardLines: [heard({ direction: "OUT", name: "gula", quantityText: "2", unit: "kg", amountText: "30 ribu" })],
    source: "VOICE",
    inputId: "in-harganya-aja",
    todayBusinessDate: today,
    transcript: "beli gula 2 kilo, harganya 30 ribu aja",
  });
  assert.deepEqual([totalAja.drafts[0]?.lines[0]?.unitPrice, totalAja.drafts[0]?.lines[0]?.lineTotal], [null, 30_000]);
  assert.deepEqual(totalAja.clarifications.filter((c) => c.field === "lineTotal"), []);
});
