import { test } from "node:test";
import assert from "node:assert/strict";
import { ASK_SYSTEM_PROMPT, validateAskIntent } from "../../src/ai/askPrompt.js";

test("acceptsAMinimalReplyAndDefaultsToThisMonth", () => {
  const intent = validateAskIntent({ function: "totals" });
  assert.deepEqual(intent, {
    function: "totals",
    period: "bulan",
    periodOffset: 0,
    comparePeriodOffset: null,
    direction: null,
    name: null,
    balance: null,
  });
});

test("rejectsRepliesOutsideTheContract", () => {
  for (const reply of [
    null,
    { function: "forecast" },
    { function: "totals", period: "dekade" },
    { function: "totals", periodOffset: -51 },
    { function: "totals", periodOffset: 1.5 },
    { function: "totals", periodOffset: -1.5 },
    { function: "totals", direction: "MASUK" },
    { function: "openBalances", balance: "SEMUA" },
    { function: "compare", comparePeriodOffset: "lalu" },
  ]) {
    assert.throws(() => validateAskIntent(reply), Error, JSON.stringify(reply));
  }
});

test("tellsTheModelNotToAnswerAndHowToUseThePreviousQuestion", () => {
  assert.match(ASK_SYSTEM_PROMPT, /never answer the question and never write a number/);
  assert.match(ASK_SYSTEM_PROMPT, /"klo thn kmrn\?" means totals, direction IN, tahun -1/);
  assert.match(ASK_SYSTEM_PROMPT, /causes \("kenapa sepi\?"\)/);
});

test("acceptsNoneEvenWhenTheModelIncludedAFuturePeriodOffset", () => {
  const intent = validateAskIntent({ function: "none", period: "bulan", periodOffset: 1, direction: "IN" });
  assert.deepEqual(intent, {
    function: "none",
    period: "bulan",
    periodOffset: 0,
    comparePeriodOffset: null,
    direction: null,
    name: null,
    balance: null,
  });
});

test("tellsTheModelThatPeriodOffsetIsNeverPositive", () => {
  assert.match(ASK_SYSTEM_PROMPT, /periodOffset is always 0 or negative/);
});

test("distinguishesOverallTotalsFromNamedCategorySpending", () => {
  assert.match(ASK_SYSTEM_PROMPT, /overall money in, money out or profit/);
  assert.match(ASK_SYSTEM_PROMPT, /bahan baku/);
});

test("tellsTheModelThatTerjualMeansSalesInAndStaysOutOfItemName", () => {
  assert.match(ASK_SYSTEM_PROMPT, /terjual.*IN/);
  assert.match(ASK_SYSTEM_PROMPT, /without verbs like jual, terjual, dijual, laku, beli or belanja/);
});

test("turnsAFuturePeriodOffsetIntoNoneSoTanyaSaysDatanyaBelumAda", () => {
  const expectedNone = {
    function: "none",
    period: "bulan",
    periodOffset: 0,
    comparePeriodOffset: null,
    direction: null,
    name: null,
    balance: null,
  };
  assert.deepEqual(validateAskIntent({ function: "totals", period: "bulan", periodOffset: 1 }), expectedNone);
  assert.deepEqual(validateAskIntent({ function: "compare", period: "bulan", periodOffset: 0, comparePeriodOffset: 1 }), expectedNone);
});
