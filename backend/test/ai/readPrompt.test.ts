import { test } from "node:test";
import assert from "node:assert/strict";
import { VOICE_SYSTEM_PROMPT, validateHeardLines, validateHeardVoice } from "../../src/ai/readPrompt.js";
import { RUPIAH_SLANG } from "../../src/services/numberWords.js";

const validLine = { direction: "IN", name: "kopi", quantityText: "3", dateOffset: 0, confidence: 0.9 };

test("acceptsALineWithOnlyTheFieldsTheModelHad", () => {
  const [line] = validateHeardLines({ lines: [validLine] });
  assert.deepEqual([line?.direction, line?.quantityText, line?.amountText, line?.dateOffset], ["IN", "3", null, 0]);
});

test("turnsANumberTheModelReturnedIntoText", () => {
  const [line] = validateHeardLines({ lines: [{ ...validLine, quantityText: 12 }] });
  assert.equal(line?.quantityText, "12");
});

test("rejectsReplyShapesOutsideTheContract", () => {
  for (const reply of [
    { items: [] },
    null,
    { lines: [{ ...validLine, direction: "MASUK" }] },
    { lines: [{ ...validLine, paymentLabel: 123 }] },
    { lines: [{ ...validLine, dueInDays: 1.5 }] },
    { lines: [{ ...validLine, confidence: 7 }] },
    { lines: [{ ...validLine, name: { text: "kopi" } }] },
  ]) {
    assert.throws(() => validateHeardLines(reply), Error, JSON.stringify(reply));
  }
});

test("tellsTheModelTheSelaweRuleWithTheSpecExample", () => {
  assert.match(VOICE_SYSTEM_PROMPT, /es teh selawe/);
  assert.match(VOICE_SYSTEM_PROMPT, /quantities are "12" and "selawe", not prices/);
});

test("namesEverySlangAmountCodeReadsAndTheRuleForMoneyReceivedFromSomeone", () => {
  for (const slang of RUPIAH_SLANG) {
    assert.match(VOICE_SYSTEM_PROMPT, new RegExp(`\\b${slang}\\b`), slang);
  }
  assert.match(VOICE_SYSTEM_PROMPT, /"goban buat bensin" the amountText is "goban"/);
  assert.match(VOICE_SYSTEM_PROMPT, /sewa kamar dari Mas Andi 800 ribu" is rent the owner received/);
});

test("tellsTheModelThatAShopOrSupplierCountsAsPerson", () => {
  assert.match(VOICE_SYSTEM_PROMPT, /a person, shop or supplier named for the line/);
  assert.match(VOICE_SYSTEM_PROMPT, /"di Toko Makmur" gives "Toko Makmur"/);
});

test("tellsTheModelToReturnSebagianForAPartPaymentWithoutAnAmount", () => {
  assert.match(VOICE_SYSTEM_PROMPT, /"sebagian"/);
  assert.match(VOICE_SYSTEM_PROMPT, /dibayar sebagian/);
  assert.match(VOICE_SYSTEM_PROMPT, /baru DP/);
});

test("tellsTheModelToKeepSubUnitsLikeOnsGramAndMlInsideQuantityText", () => {
  assert.match(VOICE_SYSTEM_PROMPT, /"5 ons"/);
  assert.match(VOICE_SYSTEM_PROMPT, /"1\.000 gram"/);
});

test("tellsTheModelThatAPayoutPlatformCountsAsPerson", () => {
  assert.match(VOICE_SYSTEM_PROMPT, /payout platform/);
  assert.match(VOICE_SYSTEM_PROMPT, /"dari Grab" gives "Grab"/);
});

test("listsTheFixedCategoriesByDirectionInTheVoicePrompt", () => {
  assert.match(VOICE_SYSTEM_PROMPT, /Penjualan, Pendapatan lain, Modal masuk, Pinjaman masuk, Uang titipan/);
  assert.match(VOICE_SYSTEM_PROMPT, /Barang dagangan, Bahan, Operasional, Gaji, Sewa, Lainnya, Ambil pribadi, Bayar pinjaman, Uang titipan/);
});

test("tellsTheModelThatACustomerPayingDebtIsIn", () => {
  assert.match(VOICE_SYSTEM_PROMPT, /"Pak Joko bayar utang"/);
});

test("validatesOptionalClarificationsAndDefaultsToEmptyArray", () => {
  const withoutClarifications = validateHeardVoice({
    lines: [{ direction: "IN", name: "es teh", confidence: 0.9 }],
  });
  assert.deepEqual(withoutClarifications.clarifications, []);

  const withClarifications = validateHeardVoice({
    lines: [{ direction: "OUT", name: "gas", amountText: "25 ribu", confidence: 0.5 }],
    clarifications: [
      {
        lineIndex: 0,
        field: "direction",
        question: "Gas 25 ribu ini masuk atau keluar?",
        options: [
          { label: "Masuk (Jual)", value: "IN" },
          { label: "Keluar (Beli)", value: "OUT" },
        ],
      },
    ],
  });
  assert.equal(withClarifications.clarifications.length, 1);
  assert.equal(withClarifications.clarifications[0]?.field, "direction");
  assert.equal(withClarifications.clarifications[0]?.options.length, 2);

  assert.throws(
    () =>
      validateHeardVoice({
        lines: [{ direction: "IN", name: "es teh", confidence: 0.5 }],
        clarifications: [
          {
            lineIndex: 0,
            field: "direction",
            question: "Masuk?",
            options: [{ label: "Ya", value: "IN" }],
          },
        ],
      }),
    /2 to 4 choices/,
  );
});

test("validatesPriceKindAndProposedUnitConversionAndDocumentsThemInPrompt", () => {
  const [line] = validateHeardLines({
    lines: [
      {
        direction: "OUT",
        name: "aqua",
        quantityText: "2",
        unit: "dos",
        amountText: "80 ribu",
        priceKind: "BUY",
        proposedUnitConversion: { unit: "Dos", equals: 6, baseUnit: "Botol" },
        confidence: 0.9,
      },
    ],
  });
  assert.equal(line?.priceKind, "BUY");
  assert.deepEqual(line?.proposedUnitConversion, { unit: "dos", equals: 6, baseUnit: "botol" });

  assert.throws(() => validateHeardLines({ lines: [{ ...validLine, priceKind: "GROSIR" }] }), /priceKind/);
  assert.throws(
    () => validateHeardLines({ lines: [{ ...validLine, proposedUnitConversion: { unit: "dos", equals: 0, baseUnit: "botol" } }] }),
    /equals/,
  );
  assert.match(VOICE_SYSTEM_PROMPT, /proposedUnitConversion/);
  assert.match(VOICE_SYSTEM_PROMPT, /Pak Budi beli es teh 3 gelas/);
});
