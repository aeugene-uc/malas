import { savedItemKey, type Draft, type DraftLine, type SavedRecords } from "../../src/services/draftBuilder.js";
import { normaliseName } from "../../src/services/normaliseName.js";
import type { Unit } from "../../src/services/numberWords.js";

// Scoring shared by S15's voice and photo sets (#15), so both are held to spec
// §2's bar the same way: at least 90% of lines fully correct (item, quantity,
// amount).

export type Direction = "IN" | "OUT";
export type ExpectedLine = { names: string[] | null; quantity: string | null; lineTotal: number | null };
export type ExpectedDraft = {
  direction: Direction;
  paid: "full" | number;
  person?: string;
  businessDate?: string;
  dueDate?: string;
  // A receipt's printed grand total, which wins over the sum of its lines.
  total?: number;
  lines: ExpectedLine[];
};
export type SavedSeed = { items: { direction: Direction; name: string; price: number; unit?: Unit }[]; people?: string[] };
export type CaseScore = { lineCount: number; correctLines: number; extraLines: number; draftChecks: number; passedDraftChecks: number; problems: string[] };

const SPEC_TARGET = 0.9;

// The running score of one set across all its reads.
export class SetTally {
  private readonly total: CaseScore = emptyScore();
  private readonly secondsPerRead: number[] = [];
  private failedReads = 0;

  addRead(label: string, note: string, score: CaseScore, seconds: number): void {
    this.secondsPerRead.push(seconds);
    this.total.lineCount += score.lineCount;
    this.total.correctLines += score.correctLines;
    this.total.extraLines += score.extraLines;
    this.total.draftChecks += score.draftChecks;
    this.total.passedDraftChecks += score.passedDraftChecks;
    const isPerfect = score.correctLines === score.lineCount && score.extraLines === 0 && score.passedDraftChecks === score.draftChecks;
    console.log(`${isPerfect ? "✔" : "✖"} ${label}  ${score.correctLines}/${score.lineCount} lines, ${seconds.toFixed(1)} s  ${note}`);
    for (const problem of score.problems) {
      console.log(`    ${problem}`);
    }
  }

  // A failed read counts every expected line as wrong.
  addFailedRead(label: string, expectedDrafts: ExpectedDraft[], seconds: number, failures: string[]): void {
    this.secondsPerRead.push(seconds);
    this.failedReads++;
    this.total.lineCount += expectedDrafts.flatMap((draft) => draft.lines).length;
    console.log(`✖ ${label}  read failed after ${seconds.toFixed(1)} s: ${failures.join("; ")}`);
  }

  printSummary(): void {
    const lineShare = this.total.correctLines / this.total.lineCount;
    const sortedSeconds = [...this.secondsPerRead].sort((a, b) => a - b);
    console.log("");
    console.log(`Lines fully correct: ${this.total.correctLines}/${this.total.lineCount} (${(lineShare * 100).toFixed(1)}%), spec §2 needs ${SPEC_TARGET * 100}%`);
    console.log(`Extra lines: ${this.total.extraLines}`);
    console.log(`Draft fields (paid, person, date, due date, printed total): ${this.total.passedDraftChecks}/${this.total.draftChecks}`);
    console.log(`Failed reads: ${this.failedReads} of ${this.secondsPerRead.length}`);
    console.log(`Seconds per read: median ${(sortedSeconds[Math.floor(sortedSeconds.length / 2)] ?? 0).toFixed(1)}, slowest ${(sortedSeconds.at(-1) ?? 0).toFixed(1)}`);
  }
}

// Each expected line is matched to one line the read produced, in the same
// direction and with a matching name. It is fully correct when its quantity and
// line total are both right. Lines the read made that match nothing are extra.
export function scoreCase(expectedDrafts: ExpectedDraft[], drafts: Draft[]): CaseScore {
  const score = emptyScore();
  const actualLines = drafts.flatMap((draft) => draft.lines.map((line) => ({ line, draft, isUsed: false })));
  for (const expectedDraft of expectedDrafts) {
    let matchedDraft: Draft | null = null;
    for (const expectedLine of expectedDraft.lines) {
      score.lineCount++;
      const sameDirection = actualLines.filter((actual) => !actual.isUsed && actual.draft.direction === expectedDraft.direction);
      const match =
        expectedLine.names === null
          ? (sameDirection.find((actual) => actual.line.lineTotal === expectedLine.lineTotal) ?? sameDirection[0])
          : sameDirection.find((actual) => isNameMatch(expectedLine.names ?? [], actual.line));
      const name = expectedLine.names?.[0] ?? `${expectedDraft.direction} ${expectedLine.lineTotal}`;
      if (match === undefined) {
        score.problems.push(`${name}: no matching line`);
        continue;
      }
      match.isUsed = true;
      matchedDraft ??= match.draft;
      const lineProblems = compareLine(expectedLine, match.line);
      if (lineProblems.length === 0) {
        score.correctLines++;
      }
      score.problems.push(...lineProblems.map((problem) => `${name}: ${problem}`));
    }
    score.draftChecks += countDraftChecks(expectedDraft);
    if (matchedDraft !== null) {
      const draftProblems = compareDraft(expectedDraft, matchedDraft);
      score.passedDraftChecks += countDraftChecks(expectedDraft) - draftProblems.length;
      score.problems.push(...draftProblems.map((problem) => `${expectedDraft.direction} draft: ${problem}`));
    }
  }
  for (const extra of actualLines.filter((actual) => !actual.isUsed)) {
    score.extraLines++;
    score.problems.push(`extra line: ${extra.draft.direction} ${extra.line.itemName ?? "(no name)"} ${extra.line.quantity ?? "-"} ${extra.line.lineTotal ?? "-"}`);
  }
  return score;
}

export function toSavedRecords(seed: SavedSeed | undefined): SavedRecords {
  const itemsByKey = new Map(
    (seed?.items ?? []).map((item, index) => [
      savedItemKey(item.direction, item.name),
      { id: `saved-item-${index}`, categoryId: null, unit: item.unit ?? null, savedPrice: item.price },
    ]),
  );
  const personIdsByName = new Map((seed?.people ?? []).map((name, index) => [normaliseName(name), `saved-person-${index}`]));
  return { itemsByKey, personIdsByName };
}

function emptyScore(): CaseScore {
  return { lineCount: 0, correctLines: 0, extraLines: 0, draftChecks: 0, passedDraftChecks: 0, problems: [] };
}

function isNameMatch(names: string[], line: DraftLine): boolean {
  if (line.itemName === null) {
    return false;
  }
  const heard = normaliseName(line.itemName);
  return names.map(normaliseName).some((name) => heard === name || heard.includes(name) || name.includes(heard));
}

function compareLine(expected: ExpectedLine, actual: DraftLine): string[] {
  const problems: string[] = [];
  if (actual.quantity !== expected.quantity) {
    problems.push(`quantity ${JSON.stringify(actual.quantity)}, expected ${JSON.stringify(expected.quantity)}`);
  }
  if (actual.lineTotal !== expected.lineTotal) {
    problems.push(`line total ${actual.lineTotal}, expected ${expected.lineTotal}`);
  }
  return problems;
}

// Paid is always checked; person, business date and due date when the case
// names them. A case without businessDate expects today, which is left out. A
// printed total is checked when the case gives one.
function countDraftChecks(expected: ExpectedDraft): number {
  return 3 + (expected.dueDate === undefined ? 0 : 1) + (expected.total === undefined ? 0 : 1);
}

function compareDraft(expected: ExpectedDraft, actual: Draft): string[] {
  const problems: string[] = [];
  const paid = actual.payments.reduce((sum, payment) => sum + payment.amount, 0);
  const expectedPaid = expected.paid === "full" ? actual.total : expected.paid;
  if (paid !== expectedPaid) {
    problems.push(`paid ${paid}, expected ${expected.paid === "full" ? `full (${actual.total})` : expected.paid}`);
  }
  const expectedPerson = expected.person === undefined ? null : normaliseName(expected.person);
  const actualPerson = actual.personName === null ? null : normaliseName(actual.personName);
  if (actualPerson !== expectedPerson) {
    problems.push(`person ${JSON.stringify(actual.personName)}, expected ${JSON.stringify(expected.person ?? null)}`);
  }
  if ((actual.businessDate ?? null) !== (expected.businessDate ?? null)) {
    problems.push(`date ${actual.businessDate ?? "today"}, expected ${expected.businessDate ?? "today"}`);
  }
  if (expected.dueDate !== undefined && actual.dueDate !== expected.dueDate) {
    problems.push(`due ${actual.dueDate}, expected ${expected.dueDate}`);
  }
  if (expected.total !== undefined && actual.total !== expected.total) {
    problems.push(`total ${actual.total}, expected ${expected.total}`);
  }
  return problems;
}
