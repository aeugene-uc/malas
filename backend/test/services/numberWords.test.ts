import { test } from "node:test";
import assert from "node:assert/strict";
import { hasMoneyMarker, hasMoneyWord, isUnitAlias, parseQuantity, parseRupiah } from "../../src/services/numberWords.js";

test("readsSlangAmountsFromTheFixedList", () => {
  assert.equal(parseRupiah("goceng"), 5_000);
  assert.equal(parseRupiah("ceban"), 10_000);
  assert.equal(parseRupiah("gopek"), 500);
});

test("readsRibuAndJutaInWordsAndDigits", () => {
  assert.equal(parseRupiah("25 ribu"), 25_000);
  assert.equal(parseRupiah("25rb"), 25_000);
  assert.equal(parseRupiah("15k"), 15_000);
  assert.equal(parseRupiah("1,2 juta"), 1_200_000);
  assert.equal(parseRupiah("1,2jt"), 1_200_000);
  assert.equal(parseRupiah("setengah juta"), 500_000);
});

test("readsSpelledOutIndonesianNumbers", () => {
  assert.equal(parseRupiah("dua ratus lima puluh ribu"), 250_000);
  assert.equal(parseRupiah("seratus dua puluh lima ribu"), 125_000);
  assert.equal(parseRupiah("dua belas ribu"), 12_000);
  assert.equal(parseRupiah("seribu lima ratus"), 1_500);
  assert.equal(parseRupiah("dua juta lima ratus ribu"), 2_500_000);
  assert.equal(parseRupiah("selawe ribu"), 25_000);
});

test("treatsDotBeforeThreeDigitsAsThousandsSeparator", () => {
  assert.equal(parseRupiah("Rp 25.000"), 25_000);
  assert.equal(parseRupiah("rp1.250.000"), 1_250_000);
});

test("readsTheWaysReceiptsPrintRupiah", () => {
  assert.equal(parseRupiah("48,000"), 48_000);
  assert.equal(parseRupiah("Rp18,000"), 18_000);
  assert.equal(parseRupiah("1,250,000"), 1_250_000);
  assert.equal(parseRupiah("Rp. 12.500"), 12_500);
  assert.equal(parseRupiah("rp.12.500"), 12_500);
  assert.equal(parseRupiah("IDR 12.500"), 12_500);
  assert.equal(parseRupiah("12.500,-"), 12_500);
  assert.equal(parseRupiah("Rp 12.500,00"), 12_500);
  assert.equal(parseRupiah("2.500.000,00"), 2_500_000);
  // With a multiplier the comma is still a decimal point.
  assert.equal(parseRupiah("1,250 juta"), 1_250_000);
});

test("returnsNullForUnclearAmountsSoTheDraftFlagsThem", () => {
  assert.equal(parseRupiah("ribuan"), null);
  assert.equal(parseRupiah("dua goceng"), null);
  assert.equal(parseRupiah("1,5"), null);
  assert.equal(parseRupiah(""), null);
  assert.equal(parseRupiah("puluh"), null);
});

test("readsBareNumbersAsQuantityWithoutUnit", () => {
  assert.deepEqual(parseQuantity("12"), { quantity: "12", unit: null });
  assert.deepEqual(parseQuantity("selawe"), { quantity: "25", unit: null });
});

test("readsHalfAKiloAsDecimalString", () => {
  assert.deepEqual(parseQuantity("setengah kilo"), { quantity: "0.5", unit: "kg" });
  assert.deepEqual(parseQuantity("1,5 kg"), { quantity: "1.5", unit: "kg" });
  assert.deepEqual(parseQuantity("sekilo"), { quantity: "1", unit: "kg" });
});

test("convertsOnsToKilograms", () => {
  assert.deepEqual(parseQuantity("3 ons"), { quantity: "0.3", unit: "kg" });
});

test("mapsUnitAliasesToSpecUnits", () => {
  assert.deepEqual(parseQuantity("2 porsi"), { quantity: "2", unit: "porsi" });
  assert.deepEqual(parseQuantity("tiga biji"), { quantity: "3", unit: "pcs" });
});

test("convertsGramsMillilitresDozensAndFractions", () => {
  assert.deepEqual(parseQuantity("250 gram"), { quantity: "0.25", unit: "kg" });
  assert.deepEqual(parseQuantity("500ml"), { quantity: "0.5", unit: "liter" });
  assert.deepEqual(parseQuantity("1 L"), { quantity: "1", unit: "liter" });
  assert.deepEqual(parseQuantity("2 lusin"), { quantity: "24", unit: "pcs" });
  assert.deepEqual(parseQuantity("1/2 kg"), { quantity: "0.5", unit: "kg" });
  assert.equal(parseQuantity("1/3 kg"), null);
});

test("keepsTheNumberWhenTheUnitIsNotInTheList", () => {
  for (const text of ["2 bungkus", "2 dus", "1 bks", "2 btl", "tiga gelas"]) {
    assert.equal(parseQuantity(text)?.unit, null, text);
  }
  assert.deepEqual(parseQuantity("2 bungkus"), { quantity: "2", unit: null });
  assert.deepEqual(parseQuantity("tiga gelas"), { quantity: "3", unit: null });
});

test("returnsNullForZeroOrUnknownQuantity", () => {
  assert.equal(parseQuantity("0 kg"), null);
  assert.equal(parseQuantity("banyak"), null);
  assert.equal(parseQuantity("0,0001 kg"), null);
});

test("tellsMoneyFromABareNumberByItsMarker", () => {
  for (const text of ["25 ribu", "25rb", "15k", "1,2 juta", "Rp 12", "ceban", "25.000", "48,000", "IDR 500", "Rp. 12", "500,-", "500 rupiah"]) {
    assert.equal(hasMoneyMarker(text), true, text);
  }
  for (const text of ["selawe", "12", "setengah", "tiga"]) {
    assert.equal(hasMoneyMarker(text), false, text);
  }
});

test("readsRupiahWithTrailingWordPunctuationAndHalfAfterMultiplier", () => {
  assert.equal(parseRupiah("25 ribu rupiah"), 25_000);
  assert.equal(parseRupiah("500 rupiah"), 500);
  assert.equal(parseRupiah("25 ribu."), 25_000);
  assert.equal(parseRupiah("goceng."), 5_000);
  assert.equal(parseRupiah("25.000."), 25_000);
  assert.equal(parseRupiah("25.000,"), 25_000);
  assert.equal(parseRupiah("sejuta setengah"), 1_500_000);
  assert.equal(parseRupiah("2 juta setengah"), 2_500_000);
  assert.equal(parseRupiah("15 ribu setengah"), 15_500);
  assert.equal(parseRupiah("2 juta seperempat"), 2_250_000);
});

test("readsAbbreviatedUnitsWithTrailingDotMoreAliasesAndPostUnitFractions", () => {
  assert.deepEqual(parseQuantity("500 gr."), { quantity: "0.5", unit: "kg" });
  assert.deepEqual(parseQuantity("250 ml."), { quantity: "0.25", unit: "liter" });
  assert.deepEqual(parseQuantity("2 lusin."), { quantity: "24", unit: "pcs" });
  assert.deepEqual(parseQuantity("2 ltr"), { quantity: "2", unit: "liter" });
  assert.deepEqual(parseQuantity("2 kilogram"), { quantity: "2", unit: "kg" });
  assert.deepEqual(parseQuantity("500 mililiter"), { quantity: "0.5", unit: "liter" });
  assert.deepEqual(parseQuantity("3 pc"), { quantity: "3", unit: "pcs" });
  assert.deepEqual(parseQuantity("1 kilo setengah"), { quantity: "1.5", unit: "kg" });
  assert.deepEqual(parseQuantity("dua liter seperempat"), { quantity: "2.25", unit: "liter" });
});

test("distinguishesMoneyWordsFromBareGroupedDigitsAndIdentifiesUnitAliases", () => {
  for (const text of ["25 ribu", "25rb", "15k", "1,2 juta", "Rp 12", "ceban", "500 rupiah", "500,-"]) {
    assert.equal(hasMoneyWord(text), true, text);
  }
  for (const text of ["1.000", "25.000", "48,000", "12", "selawe"]) {
    assert.equal(hasMoneyWord(text), false, text);
  }
  for (const unit of ["ons", "gram", "gr.", "ml", "lusin", "kilo", "biji"]) {
    assert.equal(isUnitAlias(unit), true, unit);
  }
  for (const unit of ["kg", "liter", "pcs", "porsi", "bungkus", "2 ons"]) {
    assert.equal(isUnitAlias(unit), false, unit);
  }
});
