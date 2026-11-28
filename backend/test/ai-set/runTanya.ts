import { readFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import { ASK_SYSTEM_PROMPT, validateAskIntent, type AskIntent, type BalanceKind, type PeriodKind, type TanyaFunction } from "../../src/ai/askPrompt.js";
import { callModel } from "../../src/ai/provider.js";
import { config } from "../../src/config.js";
import { normaliseName } from "../../src/services/normaliseName.js";

// Tanya live eval set, mirroring S15's voice runner (`run.ts`).
// Run with `npm run eval:tanya`, or `npm run eval:tanya -- 3` for three runs.
// Needs GEMMA_API_KEY in backend/.env. Not a *.test.ts because it calls the
// live model.

type ExpectedIntent = {
  function: TanyaFunction;
  period?: PeriodKind;
  periodOffset?: number;
  comparePeriodOffset?: number | null;
  direction?: "IN" | "OUT" | null;
  name?: string | null;
  balance?: BalanceKind | null;
};

type TanyaCase = {
  id: string;
  note: string;
  previousQuestion?: string;
  question: string;
  expected: ExpectedIntent;
};

type TanyaSet = { cases: TanyaCase[] };

const PAUSE_BETWEEN_READS_MS = 4_000;

const runs = Number(process.argv[2] ?? 1);
if (config.gemmaApiKey === "") {
  throw new Error("GEMMA_API_KEY is not set. Put your AI Studio key in backend/.env.");
}
const tanyaSet = JSON.parse(await readFile(new URL("./tanya.json", import.meta.url), "utf8")) as TanyaSet;

let totalCases = 0;
let passedCases = 0;
let failedReads = 0;
const secondsPerRead: number[] = [];

for (let run = 1; run <= runs; run++) {
  for (const tanyaCase of tanyaSet.cases) {
    totalCases++;
    const userText =
      tanyaCase.previousQuestion === undefined
        ? `Pertanyaan: ${tanyaCase.question}`
        : `Pertanyaan sebelumnya: ${tanyaCase.previousQuestion}\nPertanyaan: ${tanyaCase.question}`;
    const startedAt = Date.now();
    const reply = await callModel({ systemPrompt: ASK_SYSTEM_PROMPT, userText }, validateAskIntent);
    const seconds = (Date.now() - startedAt) / 1000;
    secondsPerRead.push(seconds);
    const label = `${tanyaCase.id} run ${run}`;
    if (!reply.isRead) {
      failedReads++;
      console.log(`✖ ${label}  read failed after ${seconds.toFixed(1)} s: ${reply.failures.join("; ")}`);
      await wait(PAUSE_BETWEEN_READS_MS);
      continue;
    }
    const problems = compareIntent(tanyaCase.expected, reply.data);
    if (problems.length === 0) {
      passedCases++;
      console.log(`✔ ${label}  ${seconds.toFixed(1)} s  ${tanyaCase.note}`);
    } else {
      console.log(`✖ ${label}  ${seconds.toFixed(1)} s  ${tanyaCase.note}`);
      for (const problem of problems) {
        console.log(`    ${problem}`);
      }
    }
    await wait(PAUSE_BETWEEN_READS_MS);
  }
}

const sortedSeconds = [...secondsPerRead].sort((a, b) => a - b);
console.log("");
console.log(`Cases passed: ${passedCases}/${totalCases} (${((passedCases / totalCases) * 100).toFixed(1)}%)`);
console.log(`Failed reads: ${failedReads} of ${secondsPerRead.length}`);
console.log(`Seconds per read: median ${(sortedSeconds[Math.floor(sortedSeconds.length / 2)] ?? 0).toFixed(1)}, slowest ${(sortedSeconds.at(-1) ?? 0).toFixed(1)}`);

function compareIntent(expected: ExpectedIntent, actual: AskIntent): string[] {
  const problems: string[] = [];
  if (actual.function !== expected.function) {
    problems.push(`function ${actual.function}, expected ${expected.function}`);
    return problems;
  }
  if (expected.period !== undefined && actual.period !== expected.period) {
    problems.push(`period ${actual.period}, expected ${expected.period}`);
  }
  if (expected.periodOffset !== undefined && actual.periodOffset !== expected.periodOffset) {
    problems.push(`periodOffset ${actual.periodOffset}, expected ${expected.periodOffset}`);
  }
  if (expected.comparePeriodOffset !== undefined) {
    // answerCompare defaults null to periodOffset - 1, so both match when that is expected.
    const effectiveCompare = actual.comparePeriodOffset ?? actual.periodOffset - 1;
    if (effectiveCompare !== expected.comparePeriodOffset) {
      problems.push(`comparePeriodOffset ${actual.comparePeriodOffset} (effective ${effectiveCompare}), expected ${expected.comparePeriodOffset}`);
    }
  }
  if (expected.direction !== undefined) {
    // answerRanked defaults direction null to IN for byItem and OUT for byCategory.
    const effectiveDirection =
      actual.direction ?? (actual.function === "byItem" ? "IN" : actual.function === "byCategory" ? "OUT" : null);
    if (effectiveDirection !== expected.direction) {
      problems.push(`direction ${actual.direction} (effective ${effectiveDirection}), expected ${expected.direction}`);
    }
  }
  if (expected.name !== undefined) {
    const expectedName = expected.name === null ? null : normaliseName(expected.name);
    const actualName = actual.name === null ? null : normaliseName(actual.name);
    if (actualName !== expectedName) {
      problems.push(`name ${JSON.stringify(actual.name)}, expected ${JSON.stringify(expected.name)}`);
    }
  }
  if (expected.balance !== undefined) {
    const effectiveBalance = actual.balance ?? "BOTH";
    if (effectiveBalance !== expected.balance) {
      problems.push(`balance ${actual.balance} (effective ${effectiveBalance}), expected ${expected.balance}`);
    }
  }
  return problems;
}
