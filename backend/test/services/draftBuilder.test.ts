import { test } from "node:test";
import assert from "node:assert/strict";
import type { HeardLine } from "../../src/ai/readPrompt.js";
import { readBareCorrectionPrice } from "../../src/services/spokenUnitPrice.js";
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

test("makesNoDraftFromSpeechWithNothingInItButKeepsAnUnreadablePhotoRow", () => {
  const nothingHeard = heard({ category: "Penjualan" });
  const sale = heard({ name: "es teh", amountText: "5 ribu" });

  assert.deepEqual(build([nothingHeard]).drafts, []);
  assert.deepEqual(build([nothingHeard, sale]).drafts.map((draft) => [draft.lines.length, draft.total]), [[1, 5_000]]);

  const photo = buildDrafts({ heardLines: [nothingHeard], source: "PHOTO", inputId: "input-1", todayBusinessDate: today });
  assert.equal(photo.drafts.length, 1);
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

test("asksNothingAboutAPaymentTheOwnerAlreadySaid", () => {
  const askedFields = (paidText: string | null, source: "VOICE" | "PHOTO") =>
    buildDrafts({
      heardLines: [heard({ person: "Bu Ani", name: "kue lapis", amountText: "200 ribu", paidText })],
      heardClarifications: [
        {
          lineIndex: 0,
          field: "payment",
          question: "DP 50 ribu ini untuk pesanan yang mana?",
          options: [
            { label: "Semua pesanan", value: "all" },
            { label: "Kue lapis saja", value: "kue lapis" },
          ],
        },
      ],
      source,
      inputId: "input-1",
      todayBusinessDate: today,
      transcript: "Bu Ani pesan kue lapis 200 ribu DP 50 ribu",
    }).clarifications.map((clarification) => clarification.field);
  assert.deepEqual(askedFields("50 ribu", "VOICE"), []);
  assert.deepEqual(askedFields("50 ribu", "PHOTO"), []);
  assert.deepEqual(askedFields(null, "VOICE"), ["payment"]);
});

test("asksAboutThePaymentOnlyWhenTheOwnerSaidSomethingAboutPaying", () => {
  const isAsked = (transcript: string) => {
    const { drafts, clarifications } = buildDrafts({
      heardLines: [heard({ name: "es teh", quantityText: "4", unit: "gelas", amountText: "20 ribu" })],
      heardClarifications: [
        {
          lineIndex: 0,
          field: "payment",
          question: "Pembayarannya pakai apa?",
          options: [
            { label: "Tunai", value: "cash" },
            { label: "Belum dibayar", value: "unpaid" },
          ],
        },
      ],
      source: "VOICE",
      inputId: "input-1",
      todayBusinessDate: today,
      transcript,
    });
    assert.deepEqual(drafts[0]?.payments, [{ date: today, amount: 20_000, label: "cash" }]);
    return clarifications.some((clarification) => clarification.field === "payment");
  };
  const ordinarySales = ["jual es teh 4 gelas total 20 ribu", "Bu Ani beli es teh 4 gelas total 20 ribu", "tadi laku es teh 4 gelas, totalnya 20 ribu"];
  assert.deepEqual(ordinarySales.map(isAsked), [false, false, false]);
  const wordsAboutPaying = ["bayar pakai yang biasa", "lunas kayaknya", "Hutang", "ngebon kayaknya", "duitnya gampang", "nyusul ya", "besok aja", "nanti aja", "belum"];
  for (const words of wordsAboutPaying) {
    assert.equal(isAsked(`jual es teh 4 gelas total 20 ribu, ${words}`), true, words);
  }
});

test("recordsAPartPaymentForADpAndLeavesTheRestOpen", () => {
  const draft = build([heard({ person: "Bu Ani", name: "kue pesanan", amountText: "2 juta", paidText: "500 ribu" })]).drafts[0];
  assert.deepEqual([draft?.total, draft?.payments.map((payment) => payment.amount)], [2_000_000, [500_000]]);
});

test("countsACustomersChangeAsNeitherMasukNorKembalikan", () => {
  const readPayment = (line: Partial<HeardLine>) => {
    const draft = build([heard({ amountText: "20 ribu", ...line })]).drafts[0];
    return [draft?.total, draft?.payments.map((payment) => payment.amount), draft?.paymentLabel];
  };
  assert.deepEqual(readPayment({ direction: "IN", name: "es teh", paidText: "50 ribu" }), [20_000, [20_000], "cash"]);
  assert.deepEqual(readPayment({ direction: "OUT", name: "gas", paidText: "50 ribu", paymentLabel: "qris" }), [20_000, [20_000], "qris"]);
  // §4.1: a named person is owed the extra (Kembalikan).
  assert.deepEqual(readPayment({ person: "Pak Budi", name: "es teh", paidText: "50 ribu" }), [20_000, [50_000], "cash"]);
  assert.deepEqual(readPayment({ name: "es teh", paidText: "5 ribu" }), [20_000, [5_000], null]);
});

test("keepsTheSpokenPaymentWhileAPriceIsStillMissing", () => {
  const priced = heard({ direction: "IN", name: "es teh", amountText: "5 ribu", paidText: "20 ribu" });
  const unpriced = heard({ direction: "IN", name: "kue", quantityText: "2", paidText: "20 ribu" });
  const readPayment = (lines: HeardLine[]) => build(lines).drafts.map((draft) => [draft.total, draft.payments.map((payment) => payment.amount), draft.paymentLabel]);
  assert.deepEqual(readPayment([unpriced]), [[0, [20_000], null]]);
  assert.deepEqual(readPayment([priced, unpriced]), [[5_000, [20_000], null]]);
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
    // Unpriced partial payment: kept as said, and not paid in full.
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
      ["es campur", 0, 1, null],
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

test("asksThePackSizeOnceInTheUnitTheItemIsSoldIn", () => {
  const readCards = (options: { name: string; unit: string; soldIn: string | null }) =>
    buildDrafts({
      heardLines: [heard({ direction: "OUT", name: options.name, quantityText: "2", unit: options.unit, amountText: "80 ribu" })],
      source: "VOICE",
      inputId: "input-1",
      todayBusinessDate: today,
      saved: {
        itemsByKey: new Map([[savedItemKey("IN", options.name), { id: "item-1", name: options.name, categoryId: null, unit: options.soldIn, savedPrice: null }]]),
        personIdsByName: new Map(),
      },
      heardClarifications: [
        { lineIndex: 0, field: "unitConversion", question: "Isi berapa?", options: [{ label: "12 biji", value: "12" }, { label: "Lainnya", value: "other" }] },
      ],
    }).clarifications.filter((card) => card.field === "unitConversion");

  const [dusCard, ...otherCards] = readCards({ name: "Teh Pucuk", unit: "dus", soldIn: "botol" });
  assert.deepEqual(otherCards, []);
  assert.deepEqual(dusCard?.options.map((option) => [option.label, option.value, option.baseUnit]), [["6 botol", "6", "botol"], ["12 botol", "12", "botol"], ["24 botol", "24", "botol"]]);

  const sackCards = readCards({ name: "Beras", unit: "karung", soldIn: null });
  assert.deepEqual(sackCards.map((card) => card.options.map((option) => option.label)), [["10 kg", "25 kg", "50 kg"]]);
});

test("stillAsksWhatABundleHoldsWhenOnlyItsPriceIsSaved", () => {
  const { clarifications } = buildDrafts({
    heardLines: [heard({ direction: "OUT", name: "teh pucuk", quantityText: "1", unit: "dus", amountText: "18 ribu" })],
    source: "VOICE",
    inputId: "input-1",
    todayBusinessDate: today,
    saved: {
      itemsByKey: new Map(),
      personIdsByName: new Map(),
      unitConversionsByKey: new Map([[unitConversionKey("teh pucuk", "dus"), { multiplier: 1, baseUnit: "dus", buyPrice: 18_000 }]]),
    },
  });

  assert.deepEqual(clarifications.map((clarification) => clarification.field), ["unitConversion"]);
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

test("offersOnlyItemNamesTheOwnerSaidOrSaved", () => {
  const readNames = (transcript: string, values: string[]) =>
    buildDrafts({
      heardLines: [heard({ amountText: "5 ribu" })],
      source: "VOICE",
      inputId: "input-1",
      todayBusinessDate: today,
      transcript,
      saved: {
        itemsByKey: new Map([[savedItemKey("IN", "Teh Pucuk"), { id: "item-teh", name: "Teh Pucuk", categoryId: null, unit: null, savedPrice: null }]]),
        personIdsByName: new Map(),
      },
      heardClarifications: [
        { lineIndex: 0, field: "itemName", question: "Barang apa yang dijual?", options: values.map((value) => ({ label: value, value })) },
      ],
    }).clarifications.map((clarification) => clarification.options.map((option) => option.value));

  assert.deepEqual(readNames("jual 5 ribu", ["Lainnya", "Batal"]), []);
  assert.deepEqual(readNames("jual Es Teh atau es jeruk 5 ribu", ["es teh", "es jeruk", "other"]), [["es teh", "es jeruk"]]);
  assert.deepEqual(readNames("jual teh 5 ribu", ["teh pucuk", "cancel"]), [["teh pucuk"]]);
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

});

test("asksThePricePerLusinUnlessOnlyAPieceHasASavedPrice", () => {
  const sellFourLusin = (savedPiecePrice: number | null) => {
    const built = voice({
      lines: [heard({ direction: "IN", name: "Es Teh", quantityText: "4 lusin" })],
      transcript: "jual es teh 4 lusin",
      saved: {
        itemsByKey: new Map([[savedItemKey("IN", "Es Teh"), { id: "item-teh", categoryId: null, unit: "pcs", savedPrice: savedPiecePrice }]]),
        personIdsByName: new Map(),
      },
    });
    const line = built.drafts[0]?.lines[0];
    const questions = built.clarifications.filter((card) => card.field === "lineTotal").map((card) => card.question);
    return [line?.quantity, line?.unit, line?.lineTotal, ...questions];
  };
  assert.deepEqual(sellFourLusin(null), ["4", "lusin", null, "Berapa harga per lusin Es Teh?"]);
  assert.deepEqual(sellFourLusin(3_000), ["48", "pcs", 144_000]);
});

test("asksForThePriceInsteadOfUsingTheOneSavedForAnotherUnit", () => {
  const buyTwoAqua = (unit: string, savedUnit: string | null) =>
    buildDrafts({
      heardLines: [heard({ direction: "OUT", name: "Aqua", quantityText: "2", unit })],
      source: "VOICE",
      inputId: "input-1",
      todayBusinessDate: today,
      saved: {
        itemsByKey: new Map([[savedItemKey("OUT", "Aqua"), { id: "item-aqua", name: "Aqua", categoryId: null, unit: savedUnit, savedPrice: 20_000 }]]),
        personIdsByName: new Map(),
      },
    }).drafts[0]?.lines[0]?.lineTotal;

  assert.equal(buyTwoAqua("botol", "dus"), null);
  assert.equal(buyTwoAqua("dus", "dus"), 40_000);
  // Saved with no unit: the price of one piece, so not the price of a dus.
  assert.equal(buyTwoAqua("dus", null), null);
  assert.equal(buyTwoAqua("botol", null), 40_000);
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

// #1021 with Eugene's rule 3 (#1048): code decides satuan or total when the words
// or a saved price say which, and otherwise leaves the line unpriced and asks.
function voice(options: { lines: HeardLine[]; transcript: string; saved?: SavedRecords; isRevision?: boolean; openDraftPrice?: Parameters<typeof buildDrafts>[0]["openDraftPrice"] }) {
  return buildDrafts({
    heardLines: options.lines,
    source: "VOICE",
    inputId: "in-1021",
    todayBusinessDate: today,
    transcript: options.transcript,
    ...(options.saved === undefined ? {} : { saved: options.saved }),
    ...(options.isRevision === undefined ? {} : { isRevision: options.isRevision }),
    ...(options.openDraftPrice === undefined ? {} : { openDraftPrice: options.openDraftPrice }),
  });
}

function priceCards(built: ReturnType<typeof buildDrafts>) {
  return built.clarifications.filter((c) => c.field === "lineTotal" && c.inputKind === undefined);
}

test("leavesGulaHarganyaUnpricedWithAPerOrTotalCardWhateverTheModelReturned", () => {
  const modelVariants = [
    heard({ direction: "OUT", name: "gula", quantityText: "2", unit: "kg", unitPriceText: "30 ribu", priceAmbiguous: false }),
    heard({ direction: "OUT", name: "gula", quantityText: "2", unit: "kg", amountText: "30 ribu", priceAmbiguous: false }),
    heard({ direction: "OUT", name: "gula", quantityText: "2", unit: "kg", amountText: "60 ribu", priceAmbiguous: false }),
  ];
  for (const variant of modelVariants) {
    const built = voice({ lines: [variant], transcript: "beli gula 2 kilo, harganya 30 ribu" });
    const line = built.drafts[0]?.lines[0];
    assert.deepEqual([line?.unitPrice, line?.lineTotal, built.drafts[0]?.total], [null, null, 0]);
    assert.deepEqual(built.clarifications, [
      {
        draftIndex: 0,
        lineIndex: 0,
        field: "lineTotal",
        question: "Rp 30.000 itu harga per kg atau total?",
        options: [
          { label: "Per kg (total Rp 60.000)", value: "60000", unitPrice: 30_000, categoryId: null },
          { label: "Total Rp 30.000", value: "30000", unitPrice: null, categoryId: null },
        ],
      },
    ]);
  }
});

test("pricesALineInTheUnitTheOwnerSaidNotTheOneItIsSavedIn", () => {
  const buy = (options: { transcript: string; quantityText: string; unit?: string; price: string; saved?: SavedRecords }) => {
    const { transcript, quantityText, unit, price, saved } = options;
    // The model puts the price in either field, so both must read the same.
    const results = [{ unitPriceText: price }, { amountText: price }].map((priceField) => {
      const line = heard({ direction: "OUT", name: "cabe", quantityText, unit: unit ?? null, ...priceField });
      const built = voice({ lines: [line], transcript, ...(saved === undefined ? {} : { saved }) });
      const [drafted] = built.drafts[0]?.lines ?? [];
      const labels = priceCards(built).flatMap((card) => card.options.map((option) => `${option.label} @${option.unitPrice}`));
      return [drafted?.quantity, drafted?.unit, drafted?.unitPrice, drafted?.lineTotal, ...labels];
    });
    assert.deepEqual(results[0], results[1], transcript);
    return results[0];
  };

  assert.deepEqual(buy({ transcript: "beli cabe 10 lusin harga 20 ribu", quantityText: "10 lusin", price: "20 ribu" }), ["10", "lusin", 20_000, 200_000]);
  assert.deepEqual(buy({ transcript: "beli cabe selusin 30 ribu", quantityText: "selusin", price: "30 ribu" }), ["1", "lusin", 30_000, 30_000]);
  assert.deepEqual(buy({ transcript: "beli cabe selusin 30 ribu", quantityText: "se", unit: "lusin", price: "30 ribu" }), ["1", "lusin", 30_000, 30_000]);
  assert.deepEqual(buy({ transcript: "beli cabe 2 lusin, 2 ribu per biji", quantityText: "2 lusin", price: "2 ribu" }), ["24", "pcs", 2_000, 48_000]);
  assert.deepEqual(buy({ transcript: "beli cabe 3 lusin 2 ribu sebiji", quantityText: "3 lusin", price: "2 ribu" }), ["36", "pcs", 2_000, 72_000]);
  assert.deepEqual(buy({ transcript: "beli cabe 3 lusin sebuah 2 ribu", quantityText: "3", unit: "lusin", price: "2 ribu" }), ["36", "pcs", 2_000, 72_000]);
  const boughtPerLusin: SavedRecords = {
    itemsByKey: new Map([[savedItemKey("OUT", "cabe"), { id: "item-cabe", categoryId: null, unit: "lusin", savedPrice: 20_000 }]]),
    personIdsByName: new Map(),
  };
  assert.deepEqual(buy({ transcript: "beli cabe 3 lusin 2 ribu sebiji", quantityText: "3 lusin", price: "2 ribu", saved: boughtPerLusin }), ["3", "lusin", 24_000, 72_000]);
  assert.deepEqual(buy({ transcript: "beli cabe 24 biji 20 ribu per lusin", quantityText: "24 biji", price: "20 ribu" }), ["24", "pcs", 1_667, 40_000]);
  assert.deepEqual(buy({ transcript: "beli cabe 3 ons 18 ribu per ons", quantityText: "3", unit: "ons", price: "18 ribu" }), ["0.3", "kg", 180_000, 54_000]);
  assert.deepEqual(buy({ transcript: "beli cabe 1 kilo harga per ons 9 ribu", quantityText: "1 kilo", price: "9 ribu" }), ["1", "kg", 90_000, 90_000]);
  assert.deepEqual(buy({ transcript: "beli cabe 500 gram 60 ribu per kilo", quantityText: "500 gram", price: "60 ribu" }), ["0.5", "kg", 60_000, 30_000]);
  assert.deepEqual(buy({ transcript: "beli cabe 500 gram harga 8 ribu", quantityText: "500 gram", price: "8 ribu" }), ["0.5", "kg", null, 8_000]);
  assert.deepEqual(buy({ transcript: "beli cabe 3 ons 18 ribu", quantityText: "3 ons", price: "18 ribu" }), ["0.3", "kg", null, 18_000]);

  // "harga" after several ons can mean one ons or all of them.
  const severalOns = { transcript: "beli cabe 5 ons harga 10 ribu", quantityText: "5 ons", price: "10 ribu" };
  assert.deepEqual(buy(severalOns), ["0.5", "kg", null, null, "Per ons (total Rp 50.000) @100000", "Total Rp 10.000 @null"]);
  const overAKilo = ["1.5", "kg", null, null, "Per ons (total Rp 120.000) @80000", "Total Rp 8.000 @null"];
  assert.deepEqual(buy({ transcript: "beli cabe 15 ons 8 ribu", quantityText: "15 ons", price: "8 ribu" }), overAKilo);
  assert.deepEqual(buy({ transcript: "beli cabe 15 ons harga 8 ribu", quantityText: "15 ons", price: "8 ribu" }), overAKilo);
  const inGrams = ["1.5", "kg", null, null, "Per kg (total Rp 24.000) @16000", "Total Rp 16.000 @null"];
  assert.deepEqual(buy({ transcript: "beli cabe 1500 gram harga 16 ribu", quantityText: "1500 gram", price: "16 ribu" }), inGrams);
  const savedAt = (savedPrice: number): SavedRecords => ({
    itemsByKey: new Map([[savedItemKey("OUT", "cabe"), { id: "item-cabe", categoryId: null, unit: "kg", savedPrice }]]),
    personIdsByName: new Map(),
  });
  assert.deepEqual(buy({ ...severalOns, saved: savedAt(90_000) }), ["0.5", "kg", 100_000, 50_000]);
  assert.deepEqual(buy({ ...severalOns, saved: savedAt(22_000) }), ["0.5", "kg", null, 10_000]);
});

test("readsASentenceWithoutAVerbAsASaleOfAnItemThatIsOnlySold", () => {
  const item = (id: string, unit: string, savedPrice: number) => ({ id, categoryId: null, unit, savedPrice });
  const saved: SavedRecords = {
    itemsByKey: new Map([
      [savedItemKey("IN", "Cuci Setrika"), item("item-cuci", "kg", 8_000)],
      [savedItemKey("OUT", "Gula"), item("item-gula", "kg", 16_000)],
      [savedItemKey("IN", "Cuci Motor"), item("item-motor", "kali", 15_000)],
      [savedItemKey("IN", "Aqua"), item("item-aqua-jual", "botol", 5_000)],
      [savedItemKey("OUT", "Aqua"), item("item-aqua-beli", "botol", 3_000)],
    ]),
    personIdsByName: new Map(),
  };
  const read = (options: { transcript: string; name: string; unit: string; isRevision?: boolean }) => {
    const { transcript, name, unit, isRevision } = options;
    const line = heard({ direction: "OUT", name, spokenName: name.toLowerCase(), quantityText: "3", unit, category: "Operasional", priceKind: "BUY" });
    const built = voice({ lines: [line], transcript, saved, ...(isRevision === undefined ? {} : { isRevision }) });
    return [built.drafts[0]?.direction, built.drafts[0]?.lines[0]?.lineTotal];
  };

  const cuci = { name: "Cuci Setrika", unit: "kg" };
  assert.deepEqual(read({ ...cuci, transcript: "Cuci setrika 3 kilo." }), ["IN", 24_000]);
  assert.deepEqual(read({ ...cuci, transcript: "cuci setrika tiga kilo harga 8 ribu" }), ["IN", 24_000]);
  assert.equal(read({ name: "Cuci", unit: "kali", transcript: "cuci 3 kali" })[0], "IN");
  assert.equal(read({ ...cuci, transcript: "bayar cuci setrika 3 kilo" })[0], "OUT");
  assert.equal(read({ ...cuci, transcript: "cuci setrika 3 kilo", isRevision: true })[0], "OUT");
  // A first sale of bought goods sounds like this too, so the model's reading stays.
  assert.equal(read({ name: "Gula", unit: "kg", transcript: "gula 3 kilo" })[0], "OUT");
  assert.equal(read({ name: "Aqua", unit: "botol", transcript: "aqua 3 botol" })[0], "OUT");
  assert.equal(read({ name: "Bensin", unit: "liter", transcript: "bensin 3 liter" })[0], "OUT");
});

test("putsASellingPriceOnTheUnitItIsFor", () => {
  const readSell = (options: { transcript: string; unit: string; sell: string; buy?: string; pack?: number; isRevision?: boolean }) => {
    const { transcript, unit, sell, buy, pack, isRevision } = options;
    const proposedUnitConversion = pack === undefined ? null : { unit, equals: pack, baseUnit: "botol" };
    const built = voice({
      lines: [
        heard({ direction: "OUT", name: "sprite", quantityText: "2", unit, unitPriceText: buy ?? null, sellPriceText: sell, proposedUnitConversion }),
      ],
      transcript,
      ...(isRevision === undefined ? {} : { isRevision }),
    });
    const line = built.drafts[0]?.lines[0];
    return [line?.sellPrice, line?.sellUnit];
  };

  const dus = { unit: "dus", buy: "60 ribu", sell: "4 ribu" };
  assert.deepEqual(readSell({ ...dus, transcript: "beli sprite 2 dus harga 60 ribu, jualnya 4 ribu per botol" }), [4_000, "botol"]);
  assert.deepEqual(readSell({ ...dus, pack: 24, transcript: "beli sprite 2 dus isi 24 botol harga 60 ribu, jualnya 4 ribu" }), [4_000, "botol"]);
  assert.deepEqual(readSell({ ...dus, transcript: "beli sprite 2 dus harga 60 ribu, jualnya 4 ribu" }), [4_000, "pcs"]);
  assert.deepEqual(readSell({ ...dus, sell: "75 ribu", transcript: "beli sprite 2 dus harga 60 ribu, jualnya 75 ribu" }), [75_000, undefined]);
  assert.deepEqual(readSell({ unit: "dus", sell: "4 ribu", transcript: "beli sprite 2 dus, jualnya 4 ribu" }), [undefined, undefined]);
  assert.deepEqual(readSell({ unit: "kg", buy: "14 ribu", sell: "2 ribu", transcript: "beli sprite 2 kilo harga 14 ribu, jualnya 2 ribu per ons" }), [20_000, undefined]);
  assert.deepEqual(readSell({ ...dus, buy: "60000", sell: "4000", isRevision: true, transcript: "spritenya jadi 3 dus" }), [4_000, "pcs"]);
});

test("neverReadsTheEndOfTheSellingPriceAsTheBuyingPrice", () => {
  const buyRoti = (quantity: string, buyText: string, sellText: string) => {
    const built = voice({
      lines: [heard({ direction: "OUT", name: "roti", quantityText: quantity, unit: "bungkus", unitPriceText: buyText, sellPriceText: sellText })],
      transcript: `beli roti ${quantity} bungkus harga ${buyText}, jualnya ${sellText}`,
    });
    const line = built.drafts[0]?.lines[0];
    return [line?.unitPrice, line?.lineTotal, line?.sellPrice];
  };
  // 10 x "ribu" is 10.000 too, and 2 x "lima ribu" as well.
  assert.deepEqual(buyRoti("10", "10 ribu", "15 ribu"), [10_000, 100_000, 15_000]);
  assert.deepEqual(buyRoti("2", "sepuluh ribu", "dua puluh lima ribu"), [10_000, 20_000, 25_000]);
  assert.deepEqual(buyRoti("5", "1 juta", "1 juta 200 ribu"), [1_000_000, 5_000_000, 1_200_000]);
  assert.deepEqual(buyRoti("2", "dua puluh lima ribu", "lima ribu"), [25_000, 50_000, 5_000]);
});

test("readsASecondPriceSaidRightAfterTheFirst", () => {
  const corrected = voice({
    lines: [heard({ direction: "OUT", name: "roti", quantityText: "5", unitPriceText: "30 ribu" })],
    transcript: "beli roti 5 harganya 25 ribu 30 ribu aja",
  });
  assert.equal(corrected.drafts[0]?.lines[0]?.lineTotal, 30_000);
});

test("readsAPriceForLessThanOneUnitAsTheWholeLineOrAsks", () => {
  const buyGula = (options: { transcript: string; quantityText: string; savedPrice?: number }) => {
    const { transcript, quantityText, savedPrice } = options;
    const saved: SavedRecords = {
      itemsByKey: new Map(
        savedPrice === undefined ? [] : [[savedItemKey("OUT", "gula"), { id: "item-gula", categoryId: null, unit: "kg", savedPrice }]],
      ),
      personIdsByName: new Map(),
    };
    const price = transcript.match(/\d+ ribu/)?.[0] ?? null;
    const [inUnitPrice, inAmount] = [{ unitPriceText: price }, { amountText: price }].map((priceField) => {
      const built = voice({ lines: [heard({ direction: "OUT", name: "gula", quantityText, ...priceField })], transcript, saved });
      const labels = priceCards(built).flatMap((card) => card.options.map((option) => `${option.label} @${option.unitPrice}`));
      return [built.drafts[0]?.lines[0]?.lineTotal, ...labels];
    });
    assert.deepEqual(inUnitPrice, inAmount, transcript);
    return inUnitPrice;
  };

  assert.deepEqual(buyGula({ transcript: "beli gula setengah kilo 8 ribu", quantityText: "setengah kilo" }), [8_000]);
  assert.deepEqual(buyGula({ transcript: "beli gula 0.5 kilo harganya 8 ribu", quantityText: "0.5 kilo" }), [8_000]);
  assert.deepEqual(buyGula({ transcript: "beli gula setengah kilo 16 ribu per kilo", quantityText: "setengah kilo" }), [8_000]);
  assert.deepEqual(buyGula({ transcript: "beli gula setengah lusin 12 ribu", quantityText: "setengah lusin" }), [12_000]);

  const halfKilo = { transcript: "beli gula setengah kilo harga 8 ribu", quantityText: "setengah kilo" };
  assert.deepEqual(buyGula(halfKilo), [null, "Per kg (total Rp 4.000) @8000", "Total Rp 8.000 @null"]);
  assert.deepEqual(buyGula({ ...halfKilo, savedPrice: 16_000 }), [8_000]);
  assert.deepEqual(buyGula({ ...halfKilo, savedPrice: 9_000 }), [4_000]);
  const quarterKilo = { transcript: "beli gula seperempat kilo harga 5 ribu", quantityText: "seperempat kilo" };
  assert.deepEqual(buyGula(quarterKilo), [null, "Per kg (total Rp 1.250) @5000", "Total Rp 5.000 @null"]);
  const halfLusin = { transcript: "beli gula setengah lusin harga 12 ribu", quantityText: "setengah lusin" };
  assert.deepEqual(buyGula(halfLusin), [null, "Per lusin (total Rp 6.000) @12000", "Total Rp 12.000 @null"]);
});

test("asksWhetherEachMeansALusinOrAPiece", () => {
  const buyPensil = (options: { price: string; savedPrice?: number }) => {
    const { price, savedPrice } = options;
    const built = voice({
      lines: [heard({ direction: "OUT", name: "pensil", quantityText: "3 lusin", unitPriceText: price })],
      transcript: `beli pensil 3 lusin ${price} satunya`,
      saved: {
        itemsByKey: new Map(
          savedPrice === undefined ? [] : [[savedItemKey("OUT", "pensil"), { id: "item-pensil", categoryId: null, unit: "lusin", savedPrice }]],
        ),
        personIdsByName: new Map(),
      },
    });
    const line = built.drafts[0]?.lines[0];
    const labels = priceCards(built).flatMap((card) => card.options.map((option) => `${option.label} @${option.unitPrice}`));
    return [line?.unitPrice, line?.lineTotal, ...labels];
  };

  assert.deepEqual(buyPensil({ price: "2 ribu" }), [null, null, "Per lusin (total Rp 6.000) @2000", "Per pcs (total Rp 72.000) @24000"]);
  assert.deepEqual(buyPensil({ price: "2 ribu", savedPrice: 25_000 }), [24_000, 72_000]);
  assert.deepEqual(buyPensil({ price: "24 ribu", savedPrice: 25_000 }), [24_000, 72_000]);
});

test("turnsAPricePerBotolIntoThePriceOfADusOrAsks", () => {
  const buyAqua = (options: { transcript: string; pack?: number; savedPack?: number }) => {
    const [inUnitPrice, inAmount] = [{ unitPriceText: "3 ribu" }, { amountText: "3 ribu" }].map((priceField) => readAqua({ ...options, priceField }));
    assert.deepEqual(inUnitPrice, inAmount, options.transcript);
    return inUnitPrice;
  };
  const readAqua = (options: { transcript: string; pack?: number; savedPack?: number; priceField: Partial<HeardLine> }) => {
    const { transcript, pack, savedPack, priceField } = options;
    const proposedUnitConversion = pack === undefined ? null : { unit: "dus", equals: pack, baseUnit: "botol" };
    const unitConversionsByKey = new Map(
      savedPack === undefined ? [] : [[unitConversionKey("aqua", "dus"), { multiplier: savedPack, baseUnit: "botol", buyPrice: 50_000 }]],
    );
    const built = voice({
      lines: [heard({ direction: "OUT", name: "aqua", quantityText: "2", unit: "dus", ...priceField, proposedUnitConversion })],
      transcript,
      saved: { itemsByKey: new Map(), personIdsByName: new Map(), unitConversionsByKey },
    });
    const [line] = built.drafts[0]?.lines ?? [];
    const questions = built.clarifications.filter((card) => card.field === "lineTotal").map((card) => card.question);
    return [line?.unitPrice, line?.lineTotal, ...questions];
  };

  assert.deepEqual(buyAqua({ transcript: "beli aqua 2 dus isi 24 botol harga 3 ribu per botol", pack: 24 }), [72_000, 144_000]);
  assert.deepEqual(buyAqua({ transcript: "beli aqua 2 dus isi 24 botol, 3 ribu sebiji", pack: 24 }), [72_000, 144_000]);
  assert.deepEqual(buyAqua({ transcript: "beli aqua 2 dus harganya 3 ribu per botolnya", savedPack: 6 }), [18_000, 36_000]);
  assert.deepEqual(buyAqua({ transcript: "beli aqua 2 dus harga 3 ribu per botol" }), [null, null, "Berapa harga per dus aqua?"]);
  assert.deepEqual(buyAqua({ transcript: "beli aqua 2 dus harga 3 ribu per dus", savedPack: 6 }), [3_000, 6_000]);
});

test("asksPerOrTotalForABareAmountAfterAQuantityWhenBuyingOrSelling", () => {
  const beras = voice({
    lines: [heard({ direction: "OUT", name: "beras", quantityText: "25", unit: "kg", amountText: "325 ribu" })],
    transcript: "beli beras 25 kilo 325 ribu",
  });
  assert.deepEqual([beras.drafts[0]?.lines[0]?.unitPrice, beras.drafts[0]?.lines[0]?.lineTotal], [null, null]);
  assert.deepEqual(priceCards(beras).map((c) => [c.question, "selectedValue" in c, c.options.map((o) => o.label)]), [
    ["Rp 325.000 itu harga per kg atau total?", false, ["Per kg (total Rp 8.125.000)", "Total Rp 325.000"]],
  ]);
  assert.deepEqual(priceCards(beras)[0]?.options.map((o) => o.value), ["8125000", "325000"]);

  const nasi = voice({
    lines: [heard({ direction: "IN", name: "nasi goreng", quantityText: "3", unit: "porsi", amountText: "45 ribu" })],
    transcript: "jual nasi goreng 3 porsi 45 ribu",
  });
  assert.deepEqual([nasi.drafts[0]?.lines[0]?.unitPrice, nasi.drafts[0]?.lines[0]?.lineTotal], [null, null]);
  assert.equal(priceCards(nasi).length, 1);

  const noTranscript = build([heard({ direction: "OUT", name: "gula", quantityText: "2", unit: "kg", unitPriceText: "30 ribu", priceAmbiguous: true })]);
  assert.deepEqual([noTranscript.drafts[0]?.lines[0]?.unitPrice, noTranscript.drafts[0]?.lines[0]?.lineTotal], [null, null]);
  assert.equal(priceCards(noTranscript).length, 1);
});

test("asksPerOrTotalForEachBareLineOfAMultiItemSaleLikeA12", () => {
  const built = voice({
    lines: [
      heard({ name: "es teh", quantityText: "5", unit: "gelas", amountText: "5 ribu" }),
      heard({ name: "kopi", quantityText: "2", unit: "gelas", amountText: "10 ribu" }),
    ],
    transcript: "jual es teh 5 gelas 5 ribu sama kopi 2 gelas 10 ribu",
  });
  assert.deepEqual(built.drafts[0]?.lines.map((l) => [l.unitPrice, l.lineTotal]), [[null, null], [null, null]]);
  assert.deepEqual(priceCards(built).map((c) => c.question), [
    "Rp 5.000 itu harga per gelas atau total?",
    "Rp 10.000 itu harga per gelas atau total?",
  ]);
  assert.deepEqual(built.clarifications.filter((c) => c.inputKind === "rupiah"), []);
});

test("readsABuyPricePairedWithJualnyaAsPerUnitWithoutACard", () => {
  const built = voice({
    lines: [heard({ direction: "OUT", name: "kopi", quantityText: "10", unit: "bungkus", amountText: "10 ribu", sellPriceText: "15 ribu" })],
    transcript: "beli kopi 10 bungkus 10 ribu, jualnya 15 ribu",
  });
  const line = built.drafts[0]?.lines[0];
  assert.deepEqual([line?.unitPrice, line?.lineTotal, line?.sellPrice], [10_000, 100_000, 15_000]);
  assert.deepEqual(priceCards(built), []);
});

test("picksTheReadingCloserToTheSavedPriceForThatUnit", () => {
  const savedAt = (savedPrice: number): SavedRecords => ({
    itemsByKey: new Map([[savedItemKey("OUT", "gula"), { id: "item-gula", categoryId: null, unit: "kg", savedPrice }]]),
    personIdsByName: new Map(),
  });
  const line = heard({ direction: "OUT", name: "gula", quantityText: "2", unit: "kg", amountText: "30 ribu" });
  const nearTotal = voice({ lines: [line], transcript: "beli gula 2 kilo harganya 30 ribu", saved: savedAt(16_000) });
  assert.deepEqual([nearTotal.drafts[0]?.lines[0]?.unitPrice, nearTotal.drafts[0]?.lines[0]?.lineTotal], [null, 30_000]);
  assert.deepEqual(priceCards(nearTotal), []);

  const nearSatuan = voice({ lines: [line], transcript: "beli gula 2 kilo harganya 30 ribu", saved: savedAt(28_000) });
  assert.deepEqual([nearSatuan.drafts[0]?.lines[0]?.unitPrice, nearSatuan.drafts[0]?.lines[0]?.lineTotal], [30_000, 60_000]);
  assert.deepEqual(priceCards(nearSatuan), []);
});

test("letsExplicitTotalAndSatuanWordsDecideWithoutACard", () => {
  const totals = [
    { transcript: "jual kopi susu 5 gelas total harga 60 ribu", amount: "60 ribu", want: 60_000 },
    { transcript: "jual kopi susu 5 gelas harga total 60 ribu", amount: "60 ribu", want: 60_000 },
    { transcript: "jual kopi susu 5 gelas harga 60 ribu semuanya", amount: "60 ribu", want: 60_000 },
    { transcript: "jual kopi susu 5 gelas 60 ribu aja", amount: "60 ribu", want: 60_000 },
    { transcript: "jual kopi susu 5 gelas jadi 75 ribu", amount: "75 ribu", want: 75_000 },
  ];
  for (const sample of totals) {
    const built = voice({
      lines: [heard({ name: "kopi susu", quantityText: "5", unit: "gelas", unitPriceText: sample.amount, priceAmbiguous: true })],
      transcript: sample.transcript,
    });
    assert.deepEqual([built.drafts[0]?.lines[0]?.unitPrice, built.drafts[0]?.lines[0]?.lineTotal], [null, sample.want], sample.transcript);
    assert.deepEqual(priceCards(built), [], sample.transcript);
  }
  const perUnit = [
    "jual kopi susu 5 gelas harga 15 ribu",
    "jual kopi susu 5 gelas masing-masing 15 ribu",
    "jual kopi susu 5 gelas 15 ribu per gelas",
    "jual kopi susu 5 gelas @ 15 ribu",
    "jual kopi susu 5 gelas 15 ribu satunya",
  ];
  for (const transcript of perUnit) {
    const built = voice({ lines: [heard({ name: "kopi susu", quantityText: "5", unit: "gelas", amountText: "15 ribu" })], transcript });
    assert.deepEqual([built.drafts[0]?.lines[0]?.unitPrice, built.drafts[0]?.lines[0]?.lineTotal], [15_000, 75_000], transcript);
    assert.deepEqual(priceCards(built), [], transcript);
  }
});

test("readsJadiAsBecomesInACorrectionButAsTotalInANewRead", () => {
  const es = (amountText: string) => heard({ name: "es teh", quantityText: "2", unit: "gelas", amountText });
  const perGelas = voice({ lines: [es("6 ribu")], transcript: "harganya jadi 6 ribu per gelas", isRevision: true });
  assert.deepEqual([perGelas.drafts[0]?.lines[0]?.unitPrice, perGelas.drafts[0]?.lines[0]?.lineTotal], [6_000, 12_000]);
  assert.deepEqual(priceCards(perGelas), []);

  const becomes = voice({ lines: [es("20 ribu")], transcript: "harganya jadi 20 ribu", isRevision: true });
  assert.deepEqual([becomes.drafts[0]?.lines[0]?.unitPrice, becomes.drafts[0]?.lines[0]?.lineTotal], [null, null]);
  assert.equal(priceCards(becomes).length, 1);

  const bareJadi = voice({ lines: [es("20 ribu")], transcript: "es tehnya jadi 20 ribu", isRevision: true });
  assert.equal(priceCards(bareJadi).length, 1);
});

test("fillsBothPricesForQuantityOneAndOnlyTheTotalWithNoQuantity", () => {
  const saved: SavedRecords = {
    itemsByKey: new Map([[savedItemKey("OUT", "gas"), { id: "item-gas", categoryId: null, unit: null, savedPrice: 22_000 }]]),
    personIdsByName: new Map(),
  };
  const one = voice({ lines: [heard({ direction: "OUT", name: "aqua", quantityText: "1", unit: "dus", amountText: "20 ribu" })], transcript: "beli aqua 1 dus 20 ribu" });
  assert.deepEqual([one.drafts[0]?.lines[0]?.unitPrice, one.drafts[0]?.lines[0]?.lineTotal], [20_000, 20_000]);
  assert.deepEqual(priceCards(one), []);

  const none = voice({ lines: [heard({ direction: "OUT", name: "gas", amountText: "25 ribu" })], transcript: "beli gas 25 ribu", saved });
  assert.deepEqual([none.drafts[0]?.lines[0]?.unitPrice, none.drafts[0]?.lines[0]?.lineTotal], [null, 25_000]);
});

test("readsEugenesAquaSentenceWithBuyPriceFromItsOwnClauseAndBotolPack", () => {
  const built = voice({
    lines: [
      heard({
        direction: "OUT",
        name: "aqua",
        quantityText: "1",
        unit: "dus",
        amountText: "Rp20.000",
        priceKind: "SELL",
        sellPriceText: "Rp20.000",
        proposedUnitConversion: { unit: "dus", equals: 6, baseUnit: "pcs" },
      }),
      heard({ direction: "IN", name: "aqua", quantityText: "2", unit: "botol", amountText: "Rp3.000" }),
    ],
    transcript: "tadi aku beli aqua 1 dus isi 6 harganya Rp20.000 terus aku jual 2 botol harganya Rp3.000",
  });
  const outLine = built.drafts.find((d) => d.direction === "OUT")?.lines[0];
  const inLine = built.drafts.find((d) => d.direction === "IN")?.lines[0];
  assert.deepEqual([outLine?.priceKind, outLine?.unitPrice, outLine?.lineTotal, "sellPrice" in (outLine ?? {})], ["BUY", 20_000, 20_000, false]);
  assert.deepEqual(outLine?.proposedUnitConversion, { unit: "dus", equals: 6, baseUnit: "botol" });
  assert.deepEqual([inLine?.unitPrice, inLine?.lineTotal], [null, null]);
  assert.deepEqual(priceCards(built).map((c) => c.question), ["Rp 3.000 itu harga per botol atau total?"]);
});

test("asksANumberFieldWhenNoPriceWasHeardAndDropsTheModelsInventedChoices", () => {
  const built = buildDrafts({
    heardLines: [
      heard({ direction: "OUT", name: "aqua", quantityText: "1", unit: "dus", proposedUnitConversion: { unit: "dus", equals: 6, baseUnit: "pcs" } }),
      heard({ direction: "IN", name: "aqua", quantityText: "2", unit: "botol", amountText: "Rp3.000" }),
      heard({ direction: "IN", name: "es teh", quantityText: "3", unit: "gelas" }),
    ],
    heardClarifications: [
      { lineIndex: 0, field: "lineTotal", question: "Berapa?", options: [{ label: "Rp 30.000", value: "30000" }, { label: "Rp 36.000", value: "36000" }] },
    ],
    source: "VOICE",
    inputId: "in-no-price",
    todayBusinessDate: today,
    transcript: "tadi aku beli aqua 1 dus isi 6 harganya terus aku jual 2 botol harganya Rp3.000, es teh 3 gelas",
  });
  const questions = built.clarifications.filter((c) => c.inputKind === "rupiah");
  assert.deepEqual(
    questions.map((c) => [c.question, c.options]),
    [
      ["Berapa harga 1 dus aqua?", []],
      ["Berapa harga per gelas es teh?", []],
    ],
  );
  assert.equal(built.clarifications.some((c) => c.options.some((o) => o.value === "30000" || o.value === "36000")), false);
  assert.equal(built.drafts.find((d) => d.direction === "OUT")?.lines[0]?.proposedUnitConversion?.baseUnit, "botol");
  const packQuestion = built.clarifications.find((c) => c.field === "unitConversion");
  assert.equal(packQuestion, undefined);
});

test("putsABarePriceCorrectionOnTheOneUnpricedLineAndKeepsPricedLines", () => {
  const built = voice({
    lines: [
      heard({ direction: "OUT", name: "aqua", quantityText: "1", unit: "dus" }),
      heard({ direction: "IN", name: "aqua", quantityText: "2", unit: "botol", amountText: "20 ribu" }),
    ],
    transcript: "harganya 20 ribu",
    isRevision: true,
    openDraftPrice: {
      amount: 20_000,
      reading: "ambiguous",
      pricedUnit: null,
      currentLines: [
        { itemName: "aqua", direction: "OUT", unitPrice: null, lineTotal: null, pack: null },
        { itemName: "aqua", direction: "IN", unitPrice: 3_000, lineTotal: 6_000, pack: null },
      ],
    },
  });
  const outLine = built.drafts.find((d) => d.direction === "OUT")?.lines[0];
  const inLine = built.drafts.find((d) => d.direction === "IN")?.lines[0];
  assert.deepEqual([outLine?.unitPrice, outLine?.lineTotal], [20_000, 20_000]);
  assert.deepEqual([inLine?.unitPrice, inLine?.lineTotal], [3_000, 6_000]);
  assert.deepEqual(built.clarifications.filter((c) => c.field !== "unitConversion"), []);
});

test("readsABarePriceCorrectionInTheUnitItNames", () => {
  const correct = (options: { said: string; quantity: string; unit: string; pack?: { size: number; baseUnit: string } }) => {
    const { said, quantity, unit, pack } = options;
    const built = voice({
      lines: [heard({ direction: "OUT", name: "aqua", quantityText: quantity, unit })],
      transcript: said,
      isRevision: true,
      openDraftPrice: {
        ...readBareCorrectionPrice(said)!,
        currentLines: [{ itemName: "aqua", direction: "OUT", unitPrice: null, lineTotal: null, pack: pack ?? null }],
      },
    });
    const line = built.drafts[0]?.lines[0];
    const questions = built.clarifications.filter((card) => card.field === "lineTotal").map((card) => card.question);
    return [line?.quantity, line?.unit, line?.lineTotal, ...questions];
  };

  const dus = { quantity: "2", unit: "dus" };
  assert.deepEqual(correct({ ...dus, said: "harganya 3 ribu per botol", pack: { size: 24, baseUnit: "botol" } }), ["2", "dus", 144_000]);
  assert.deepEqual(correct({ ...dus, said: "harganya 3 ribu per botol" }), ["2", "dus", null, "Berapa harga per dus aqua?"]);
  assert.deepEqual(correct({ ...dus, said: "harganya 60 ribu per dus" }), ["2", "dus", 120_000]);
  assert.deepEqual(correct({ quantity: "0.5", unit: "kg", said: "harganya 8 ribu per ons" }), ["0.5", "kg", 40_000]);
  assert.deepEqual(correct({ quantity: "0.5", unit: "kg", said: "harga 8 ribu" }), ["0.5", "kg", null, "Rp 8.000 itu harga per kg atau total?"]);
  assert.deepEqual(correct({ quantity: "3", unit: "lusin", said: "2 ribu sebiji" }), ["36", "pcs", 72_000]);
  assert.deepEqual(correct({ quantity: "3", unit: "lusin", said: "2 ribu satunya" }), ["3", "lusin", null, "Rp 2.000 itu harga per lusin atau per pcs?"]);
  assert.deepEqual(correct({ quantity: "3", unit: "lusin", said: "harganya 24 ribu per lusin" }), ["3", "lusin", 72_000]);
});

test("asksEachPriceWhenTheUnitNamedFitsNoneOfTheUnpricedLines", () => {
  const built = voice({
    lines: [heard({ direction: "OUT", name: "aqua", quantityText: "1", unit: "dus" }), heard({ direction: "OUT", name: "teh", quantityText: "2", unit: "dus" })],
    transcript: "harganya 3 ribu per botol",
    isRevision: true,
    openDraftPrice: {
      ...readBareCorrectionPrice("harganya 3 ribu per botol")!,
      currentLines: ["aqua", "teh"].map((itemName) => ({ itemName, direction: "OUT" as const, unitPrice: null, lineTotal: null, pack: null })),
    },
  });
  const questions = built.clarifications.filter((card) => card.field !== "unitConversion").map((card) => card.question);
  assert.deepEqual(questions, ["Berapa harga 1 dus aqua?", "Berapa harga per dus teh?"]);
});

test("asksWhichItemWhenABarePriceCorrectionFitsSeveralUnpricedLines", () => {
  const built = voice({
    lines: [
      heard({ direction: "OUT", name: "aqua", quantityText: "1", unit: "dus", amountText: "20 ribu" }),
      heard({ direction: "OUT", name: "gula", quantityText: "2", unit: "kg" }),
    ],
    transcript: "harganya 20 ribu",
    isRevision: true,
    openDraftPrice: {
      amount: 20_000,
      reading: "ambiguous",
      pricedUnit: null,
      currentLines: [
        { itemName: "aqua", direction: "OUT", unitPrice: null, lineTotal: null, pack: null },
        { itemName: "gula", direction: "OUT", unitPrice: null, lineTotal: null, pack: null },
      ],
    },
  });
  assert.deepEqual(built.drafts[0]?.lines.map((l) => l.lineTotal), [null, null]);
  assert.deepEqual(built.clarifications.filter((c) => c.field !== "unitConversion"), [
    {
      draftIndex: 0,
      lineIndex: 0,
      field: "priceTarget",
      question: "Rp 20.000 itu harga barang yang mana?",
      amount: 20_000,
      options: [
        { label: "aqua (1 dus)", value: "0:0", targetDraftIndex: 0, targetLineIndex: 0, categoryId: null },
        { label: "gula (2 kg)", value: "0:1", targetDraftIndex: 0, targetLineIndex: 1, categoryId: null },
      ],
    },
  ]);
});

test("keepsV27AtSeventyFiveThousandAndCardsOnlyTheBareLine", () => {
  const built = voice({
    lines: [
      heard({ name: "kopi susu", quantityText: "5", unit: "gelas", amountText: "15 ribu" }),
      heard({ name: "es teh", quantityText: "3", unit: "gelas", amountText: "15 ribu" }),
    ],
    transcript: "jual kopi susu 5 gelas harga 15 ribu, es teh 3 gelas 15 ribu",
  });
  assert.deepEqual(
    built.drafts[0]?.lines.map((l) => [l.itemName, l.unitPrice, l.lineTotal]),
    [
      ["kopi susu", 15_000, 75_000],
      ["es teh", null, null],
    ],
  );
  assert.deepEqual(priceCards(built).map((c) => c.lineIndex), [1]);
});

test("readsSixTokenSpokenAmountsAfterHarga", () => {
  const built = voice({
    lines: [heard({ name: "kue", quantityText: "2", unit: "loyang", amountText: "seratus dua puluh lima ribu" })],
    transcript: "jual kue 2 loyang harga seratus dua puluh lima ribu",
  });
  assert.deepEqual([built.drafts[0]?.lines[0]?.unitPrice, built.drafts[0]?.lines[0]?.lineTotal], [125_000, 250_000]);
});
