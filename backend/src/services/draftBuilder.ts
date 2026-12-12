import type { ClarificationField, HeardClarification, HeardLine, PaymentLabel, PriceKind, ProposedUnitConversion } from "../ai/readPrompt.js";
import { buildWarning, type Warning } from "../warnings.js";
import { defaultUnitForBusinessTypes } from "./businessProfiles.js";
import { resolveCategory, type SavedCategory } from "./categories.js";
import { normaliseName } from "./normaliseName.js";
import { UNITS, hasMoneyMarker, hasMoneyWord, isUnitAlias, parseQuantity, parseRupiah, readSubUnit, readUnitSize, type Unit, type UnitSize } from "./numberWords.js";
import { resolveItemName } from "./spokenItemName.js";
import {
  findPriceClause,
  findPricedUnit,
  isHargaOnlyAmount,
  isSpokenEachAmount,
  isSpokenPerUnitAmount,
  isSpokenTotalAmount,
  resolveAmbiguousSpokenAmount,
  type BareCorrectionPrice,
  type SpokenReading,
} from "./spokenUnitPrice.js";

// Spec §9: code converts the numbers the model heard, matches names to the
// store's saved items and people, fills saved prices, groups lines into
// transactions and computes the totals. A line whose price is still unknown
// keeps `lineTotal: null`.

export type InputSource = "VOICE" | "PHOTO" | "NOTEBOOK";

// What the store already has, keyed with savedItemKey and normaliseName. Spec
// §7.3: a known name is matched silently and code fills its price.
export type SavedItem = { id: string; name?: string; categoryId: string | null; unit: string | null; savedPrice: number | null };
export type SavedUnitConversion = {
  multiplier: number;
  baseUnit: string | null;
  sellPrice?: number | null;
  buyPrice?: number | null;
};
export type SavedRecords = {
  itemsByKey: Map<string, SavedItem>;
  personIdsByName: Map<string, string>;
  personNames?: string[];
  categories?: SavedCategory[];
  unitConversionsByKey?: Map<string, SavedUnitConversion>;
  businessTypes?: string[];
  paymentMethods?: string[];
};

export const BUNDLE_UNITS = [
  "dus",
  "dos",
  "kardus",
  "box",
  "pak",
  "pack",
  "slop",
  "krat",
  "karton",
  "renteng",
  "renceng",
  "karung",
  "bal",
  "peti",
  "tray",
  "keranjang",
] as const;

const BUNDLE_UNIT_SET = new Set<string>(BUNDLE_UNITS);

// "1 dus = 1 dus" is saved when only the price of a dus is known, so it says
// nothing about what a dus holds.
export function isPackSizeKnown(conversion: { unitName: string; baseUnit: string | null }): boolean {
  const unit = conversion.unitName.toLowerCase();
  return !holdsSmallerUnits(unit) || conversion.baseUnit?.toLowerCase() !== unit;
}

export function holdsSmallerUnits(unit: string): boolean {
  return BUNDLE_UNIT_SET.has(unit.toLowerCase()) || unit.toLowerCase() === "lusin";
}

export function unitConversionKey(itemName: string, unitName: string): string {
  return `${normaliseName(itemName)}|${unitName.toLowerCase()}`;
}

const MAX_PROMPT_ITEMS = 60;
const MAX_PROMPT_PEOPLE = 40;

export function formatStoreCatalogContext(saved?: SavedRecords): string | null {
  if (saved === undefined) return null;
  const lines: string[] = [];

  const unitsByItemName = new Map<string, { displayName: string; units: Set<string> }>();
  for (const [key, item] of saved.itemsByKey.entries()) {
    const normalised = key.slice(key.indexOf("|") + 1);
    const existing = unitsByItemName.get(normalised) ?? {
      displayName: item.name ?? normalised,
      units: new Set<string>(),
    };
    if (item.unit !== null && item.unit.trim().length > 0) {
      existing.units.add(item.unit.trim());
    }
    unitsByItemName.set(normalised, existing);
  }
  if (saved.unitConversionsByKey !== undefined) {
    for (const [key, conv] of saved.unitConversionsByKey.entries()) {
      const sep = key.indexOf("|");
      if (sep <= 0) continue;
      const normalised = key.slice(0, sep);
      const unitName = key.slice(sep + 1);
      const existing = unitsByItemName.get(normalised) ?? {
        displayName: normalised,
        units: new Set<string>(),
      };
      const base = conv.baseUnit ?? "pcs";
      existing.units.add(`${unitName}=${conv.multiplier}${base}`);
      unitsByItemName.set(normalised, existing);
    }
  }
  if (unitsByItemName.size > 0) {
    const itemSummaries = [...unitsByItemName.values()]
      .slice(0, MAX_PROMPT_ITEMS)
      .map((entry) => (entry.units.size > 0 ? `${entry.displayName} (${[...entry.units].join(", ")})` : entry.displayName));
    lines.push(`Daftar barang & satuan toko: ${itemSummaries.join("; ")}.`);
  }
  if (saved.paymentMethods !== undefined && saved.paymentMethods.length > 0) {
    lines.push(`Metode pembayaran toko: ${saved.paymentMethods.join(", ")}.`);
  }
  if (saved.personNames !== undefined && saved.personNames.length > 0) {
    lines.push(`Kontak toko: ${saved.personNames.slice(0, MAX_PROMPT_PEOPLE).join(", ")}.`);
  }
  return lines.length > 0 ? lines.join("\n") : null;
}

// A sold item and a bought item can share a name ("gula" sold and bought), so
// the direction is part of the key.
export function savedItemKey(direction: "IN" | "OUT", name: string): string {
  return `${direction}|${normaliseName(name)}`;
}

export type DraftLine = {
  itemId: string | null;
  itemName: string | null;
  categoryId: string | null;
  // Display name of the resolved store category for the confirmation screen (F17).
  categoryName: string | null;
  // The model's guess. The server picks the real category from the fixed list.
  categoryHint: string | null;
  quantity: string | null;
  unit: string | null;
  unitPrice: number | null;
  lineTotal: number | null;
  // Price intent ("SELL" = harga jual, "BUY" = harga beli); explicit spoken intent wins, else direction.
  priceKind: PriceKind;
  // Optional future selling price mentioned during a purchase ("beli kopi 10 bungkus 10 ribu, jualnya 15 ribu"). Omitted when not spoken (#906).
  sellPrice?: number;
  // Set when the selling price is for a botol while the line is in dus.
  sellUnit?: string;
  // New unit conversion proposed from speech/photo ("1 dos isi 6 botol") for owner to accept (#106/#108).
  proposedUnitConversion: ProposedUnitConversion | null;
};

export type DraftPayment = { date: string; amount: number; label: PaymentLabel };

// The POST /transactions body from the backend contract.
export type Draft = {
  // Left out when the owner meant today. The server resolves it (spec §10).
  businessDate?: string;
  direction: "IN" | "OUT";
  total: number;
  personId: string | null;
  personName: string | null;
  dueDate: string | null;
  source: InputSource;
  inputId: string | null;
  note: null;
  lines: DraftLine[];
  payments: DraftPayment[];
  // Non-null when the draft is meant to be paid in full ("cash", "QRIS", ...),
  // so F17 can add the payment once the owner types missing prices on a
  // zero-total draft. Null for bon, tempo or partial payment.
  paymentLabel: PaymentLabel | null;
};

export type DraftWarning = Warning & { draftIndex: number; lineIndex: number };

export type DraftClarificationOption = {
  label: string;
  value: string;
  categoryId: string | null;
  // Satuan/total card: the unit price this choice sets (null for Total).
  unitPrice?: number | null;
  // priceTarget: the line this choice puts the spoken amount on.
  targetDraftIndex?: number;
  targetLineIndex?: number;
  // unitConversion: what the pack size counts in ("botol" in 24 botol).
  baseUnit?: string;
  // itemName: the saved item this choice is, and its total at the saved price.
  itemId?: string;
  lineTotal?: number;
};

// Every key after options is additive, so an older app still opens the draft.
export type DraftClarification = {
  draftIndex: number;
  lineIndex: number;
  field: ClarificationField | "priceTarget";
  question: string;
  options: DraftClarificationOption[];
  // "rupiah": the app shows a number field instead of options.
  inputKind?: "rupiah";
  // priceTarget: the amount the owner said.
  amount?: number;
};

export type BuiltDrafts = { drafts: Draft[]; warnings: DraftWarning[]; clarifications: DraftClarification[] };

// What a photo shows about the whole page: the seller on a receipt, the date
// printed or written on it, and its grand total (spec §9).
export type PrintedDocument = { seller: string | null; date: string | null; totalText: string | null };

type BuildOptions = {
  heardLines: HeardLine[];
  heardClarifications?: HeardClarification[];
  source: InputSource;
  inputId: string | null;
  // The store's business date today, from its timezone and day-change hour.
  todayBusinessDate: string;
  document?: PrintedDocument;
  saved?: SavedRecords;
  // Raw spoken transcript for deterministic per-unit price disambiguation (#122).
  transcript?: string;
  // True when the transcript corrects open drafts, where "jadi" means "becomes".
  isRevision?: boolean;
  // The items in the drafts that the transcript corrects.
  openItemNames?: string[];
  // A bare price said into open drafts, and those drafts' lines (#1021 rule 5).
  openDraftPrice?: OpenDraftPrice;
};

export type OpenDraftLine = {
  itemName: string | null;
  direction: "IN" | "OUT";
  unitPrice: number | null;
  lineTotal: number | null;
  // The pack size the owner already picked for this line.
  pack: Pack | null;
};
export type OpenDraftPrice = BareCorrectionPrice & { currentLines: OpenDraftLine[] };
export type Pack = { size: number; baseUnit: string };

const LOW_CONFIDENCE = 0.6;
// Wide on purpose: a needless question costs a tap, a bon saved as paid is wrong.
const PAYING_WORD_RE =
  /bayar|lunas|utang|cicil|kredit|\b(?:(?:nge)?bon(?:nya)?|dp(?:nya)?|panjar|tempo|titip|pinjam|nyusul|belakangan|nanti|besok|lusa|belum|dulu|(?:duit|uang)(?:nya)?)\b/i;
const NEUTRAL_WORDS = new Set(["dan", "sama", "terus", "harga", "harganya", "per", "total", "totalnya", "satunya", "rp"]);
const NOTHING_SAVED: SavedRecords = { itemsByKey: new Map(), personIdsByName: new Map() };

export function buildDrafts(options: BuildOptions): BuiltDrafts {
  const { source, inputId, todayBusinessDate, document } = options;
  const saved = options.saved ?? NOTHING_SAVED;
  const isPrinted = source !== "VOICE";
  const savedNames = [...saved.itemsByKey].map(([key, item]) => item.name ?? key.slice(key.indexOf("|") + 1));
  const resolvedItems = options.heardLines.map((heard) =>
    resolveItemName({
      name: heard.name,
      spokenName: heard.spokenName ?? null,
      unit: heard.unit,
      transcript: options.transcript ?? "",
      savedNames,
      openNames: options.openItemNames ?? [],
    }),
  );
  const hasNoVerb = options.isRevision !== true && options.transcript !== undefined && isOnlyItemsAndNumbers(options.transcript, options.heardLines);
  const heardLines = options.heardLines.map((heard, index) => {
    const { name, fittingNames } = resolvedItems[index]!;
    const line = { ...heard, person: heard.person ?? document?.seller ?? null, name };
    const isSale = hasNoVerb && heard.direction === "OUT" && (fittingNames.length > 0 ? fittingNames : [name]).every((each) => isOnlySold(each, saved));
    return isSale ? { ...line, direction: "IN" as const, priceKind: null, category: null } : line;
  });
  const whichItemQuestions = new Map<number, DraftClarification>();
  const drafts: Draft[] = [];
  const warnings: DraftWarning[] = [];
  const draftIndexByKey = new Map<string, number>();
  const lineTargetByHeardIndex = new Map<number, { draftIndex: number; lineIndex: number; direction: "IN" | "OUT" }>();
  const ambiguousPrices: { draftIndex: number; lineIndex: number; price: AmbiguousPrice }[] = [];
  const documentDate = readDocumentDate(document?.date ?? null, todayBusinessDate);
  const priceOverrides = planOpenDraftPrice(heardLines, options.openDraftPrice);

  for (let heardIndex = 0; heardIndex < heardLines.length; heardIndex++) {
    const heard = heardLines[heardIndex] as HeardLine;
    // A photo keeps such a line, so the owner sees that a row was unreadable.
    if (!isPrinted && isNothingHeard(heard)) continue;
    const key = groupKey(heard);
    let draftIndex = draftIndexByKey.get(key);
    if (draftIndex === undefined) {
      draftIndex = drafts.push(startDraft(heard, { source, inputId, todayBusinessDate, documentDate, saved })) - 1;
      draftIndexByKey.set(key, draftIndex);
    }
    const draft = drafts[draftIndex] as Draft;
    const priceOverride = priceOverrides.byHeardIndex.get(heardIndex);
    const lineContext: LineContext = {
      isPrinted,
      saved,
      ...(options.transcript === undefined ? {} : { transcript: options.transcript }),
      lineCount: heardLines.length,
      isRevision: options.isRevision === true,
      ...(priceOverride === undefined ? {} : { priceOverride }),
    };
    const { line, unclearFields, ambiguousPrice } = buildLine(heard, lineContext);
    draft.lines.push(line);
    const lineIndex = draft.lines.length - 1;
    const { fittingNames } = resolvedItems[heardIndex]!;
    if (fittingNames.length > 0) {
      const lineByName = new Map(fittingNames.map((name) => [name, buildLine({ ...heard, name }, lineContext).line]));
      whichItemQuestions.set(heardIndex, buildWhichItemQuestion({ draftIndex, lineIndex, spokenName: line.itemName ?? "", lineByName }));
    }
    lineTargetByHeardIndex.set(heardIndex, { draftIndex, lineIndex, direction: heard.direction });
    if (ambiguousPrice !== null) {
      ambiguousPrices.push({ draftIndex, lineIndex, price: ambiguousPrice });
    }
    const hasFutureDateOffset = documentDate === null && heard.dateOffset > 0;
    if (unclearFields.length > 0 || heard.confidence < LOW_CONFIDENCE || hasFutureDateOffset) {
      warnings.push({ ...buildWarning("UNCLEAR_READ"), draftIndex, lineIndex });
    }
  }
  if (!isPrinted) {
    alignPackBaseUnits(drafts, options.transcript);
  }

  for (const draft of drafts) {
    draft.total = draft.lines.reduce((sum, line) => sum + (line.lineTotal ?? 0), 0);
  }
  const hasUnclearDocument = applyPrintedTotal(drafts, document?.totalText ?? null);
  if (drafts.length > 0 && (hasUnclearDocument || (document?.date != null && documentDate === null))) {
    warnings.push({ ...buildWarning("UNCLEAR_READ"), draftIndex: 0, lineIndex: 0 });
  }
  const draftedLines = isPrinted ? heardLines : heardLines.filter((heard) => !isNothingHeard(heard));
  addPayments(drafts, draftedLines, draftIndexByKey, todayBusinessDate, warnings);
  // Rule 6: code asks for every voice price and every unknown pack size, so the
  // model's own choices, which may be invented or ask the same again, are dropped.
  // Nothing said about paying means paid in cash, so there is nothing to ask. An
  // answer about payment makes the whole draft paid or unpaid, so it would also
  // replace a DP the owner already said.
  const isPaymentUnsaid = options.transcript !== undefined && !PAYING_WORD_RE.test(options.transcript);
  const answerableClarifications = (options.heardClarifications ?? []).filter(
    (clarification) => clarification.field !== "payment" || (!isPaymentUnsaid && heardLines[clarification.lineIndex]?.paidText == null),
  );
  const heardClarifications = isPrinted
    ? answerableClarifications
    : answerableClarifications
        .filter((clarification) => clarification.field !== "lineTotal" && clarification.field !== "unitConversion")
        .filter((clarification) => clarification.field !== "itemName" || !whichItemQuestions.has(clarification.lineIndex))
        .flatMap((clarification) => keepKnownItemNames(clarification, { transcript: options.transcript ?? "", saved }));
  const priceTargetClarification = buildPriceTargetClarification(priceOverrides, lineTargetByHeardIndex, drafts);
  const targetedLineKeys = new Set([
    ...(priceTargetClarification?.options.map((option) => option.value) ?? []),
    ...ambiguousPrices.map((entry) => `${entry.draftIndex}:${entry.lineIndex}`),
  ]);
  const clarifications = [
    ...whichItemQuestions.values(),
    ...buildClarifications(heardClarifications, lineTargetByHeardIndex, saved.categories ?? []),
    ...ambiguousPrices.map((entry) => buildSatuanTotalCard(drafts, entry)),
    ...(isPrinted ? [] : buildMissingPriceQuestions(drafts, targetedLineKeys)),
    ...(priceTargetClarification === null ? [] : [priceTargetClarification]),
    ...buildUnitConversionClarifications(drafts, saved),
  ];
  return { drafts, warnings, clarifications };
}

// "jual dong" comes back as a sale with nothing in it, which is no entry.
function isNothingHeard(heard: HeardLine): boolean {
  const spokenParts = [heard.name, heard.quantityText, heard.unitPriceText, heard.amountText, heard.paidText, heard.person];
  return spokenParts.every((part) => part === null);
}

// "cuci setrika 3 kilo" says nothing about money in or out, so the model guesses.
function isOnlyItemsAndNumbers(transcript: string, heardLines: HeardLine[]): boolean {
  const itemWords = new Set(heardLines.flatMap((heard) => normaliseName(`${heard.spokenName ?? heard.name ?? ""} ${heard.unit ?? ""}`).split(" ")));
  const words = normaliseName(transcript.replace(/[.,!?](?=\s|$)/g, " ")).split(" ");
  return words.every((word) => itemWords.has(word) || isUnitAlias(word) || parseQuantity(word) !== null || hasMoneyWord(word) || NEUTRAL_WORDS.has(word));
}

// An item the store has only bought says nothing: its first sale sounds the same.
function isOnlySold(itemName: string | null, saved: SavedRecords): boolean {
  return itemName !== null && saved.itemsByKey.has(savedItemKey("IN", itemName)) && !saved.itemsByKey.has(savedItemKey("OUT", itemName));
}

// "jual nasi 2" with Nasi Goreng and Nasi Uduk saved. A pick also fills in what
// that item costs when no price was said.
function buildWhichItemQuestion(options: {
  draftIndex: number;
  lineIndex: number;
  spokenName: string;
  lineByName: Map<string, DraftLine>;
}): DraftClarification {
  const { draftIndex, lineIndex, spokenName, lineByName } = options;
  return {
    draftIndex,
    lineIndex,
    field: "itemName",
    question: `${spokenName.charAt(0).toUpperCase()}${spokenName.slice(1)} yang mana?`,
    options: [...lineByName].map(([name, line]) => ({
      label: name,
      value: name,
      categoryId: null,
      ...(line.itemId === null ? {} : { itemId: line.itemId }),
      ...(line.unitPrice === null ? {} : { unitPrice: line.unitPrice }),
      ...(line.lineTotal === null ? {} : { lineTotal: line.lineTotal }),
    })),
  };
}

// Rule 3: the line stays unpriced until the owner picks, so a wrong guess can
// never be saved without a tap.
function buildSatuanTotalCard(
  drafts: Draft[],
  entry: { draftIndex: number; lineIndex: number; price: AmbiguousPrice },
): DraftClarification {
  const line = drafts[entry.draftIndex]?.lines[entry.lineIndex] as DraftLine;
  const { spokenAmount, unitPrice, unitPriceIfPerPiece } = entry.price;
  const unitLabel = entry.price.spokenUnit ?? line.unit ?? "satuan";
  const buildPerUnitOption = (label: string, price: number): DraftClarificationOption => {
    const total = computeLineTotal({ amount: null, quantity: line.quantity, unitPrice: price }) ?? spokenAmount;
    return { label: `Per ${label} (total ${formatRupiahLabel(total)})`, value: String(total), unitPrice: price, categoryId: null };
  };
  const otherOption =
    unitPriceIfPerPiece !== null
      ? buildPerUnitOption("pcs", unitPriceIfPerPiece)
      : { label: `Total ${formatRupiahLabel(spokenAmount)}`, value: String(spokenAmount), unitPrice: null, categoryId: null };
  return {
    draftIndex: entry.draftIndex,
    lineIndex: entry.lineIndex,
    field: "lineTotal",
    question: `${formatRupiahLabel(spokenAmount)} itu harga per ${unitLabel} atau ${unitPriceIfPerPiece !== null ? "per pcs" : "total"}?`,
    options: [buildPerUnitOption(unitLabel, unitPrice), otherOption],
  };
}

// Rule 6: no price heard means a number field, never suggested amounts. With a
// quantity above 1 the owner types the price of one unit.
function buildMissingPriceQuestions(drafts: Draft[], targetedLineKeys: Set<string>): DraftClarification[] {
  const result: DraftClarification[] = [];
  drafts.forEach((draft, draftIndex) => {
    draft.lines.forEach((line, lineIndex) => {
      if (line.lineTotal !== null || targetedLineKeys.has(`${draftIndex}:${lineIndex}`)) return;
      result.push({
        draftIndex,
        lineIndex,
        field: "lineTotal",
        inputKind: "rupiah",
        question: missingPriceQuestion(line),
        options: [],
      });
    });
  });
  return result;
}

function missingPriceQuestion(line: DraftLine): string {
  const itemText = line.itemName === null ? "" : ` ${line.itemName}`;
  if (line.quantity !== null && toThousandths(line.quantity) > 1000) {
    return `Berapa harga per ${line.unit ?? "satuan"}${itemText}?`;
  }
  if (line.quantity !== null) {
    const qtyText = line.unit === null ? line.quantity : `${line.quantity} ${line.unit}`;
    return `Berapa harga ${qtyText}${itemText}?`;
  }
  return line.itemName === null ? "Berapa harganya?" : `Berapa harga${itemText}?`;
}

type PlannedOpenDraftPrice = {
  byHeardIndex: Map<number, PriceOverride>;
  // Heard lines whose open line has no price, when there are two or more.
  targetHeardIndices: number[];
  amount: number | null;
  pricedUnit: string | null;
};

// Rule 5: a bare "harganya X" into open drafts goes to the one line with no
// price. Priced lines keep their price whatever the model returned. With two
// or more unpriced lines, nothing changes and the owner picks the line.
function planOpenDraftPrice(heardLines: HeardLine[], openDraftPrice: OpenDraftPrice | undefined): PlannedOpenDraftPrice {
  const byHeardIndex = new Map<number, PriceOverride>();
  if (openDraftPrice === undefined) {
    return { byHeardIndex, targetHeardIndices: [], amount: null, pricedUnit: null };
  }
  const unpricedCount = openDraftPrice.currentLines.filter((line) => line.lineTotal === null).length;
  const usedCurrentIndices = new Set<number>();
  const targetHeardIndices: number[] = [];
  heardLines.forEach((heard, heardIndex) => {
    const currentIndex = openDraftPrice.currentLines.findIndex(
      (current, index) =>
        !usedCurrentIndices.has(index) &&
        current.direction === heard.direction &&
        normaliseName(current.itemName ?? "") === normaliseName(heard.name ?? ""),
    );
    if (currentIndex === -1) return;
    usedCurrentIndices.add(currentIndex);
    const current = openDraftPrice.currentLines[currentIndex] as OpenDraftLine;
    if (current.lineTotal !== null || unpricedCount === 0) {
      byHeardIndex.set(heardIndex, { kind: "keep", unitPrice: current.unitPrice, lineTotal: current.lineTotal });
    } else if (unpricedCount === 1) {
      byHeardIndex.set(heardIndex, {
        kind: "spoken",
        amount: openDraftPrice.amount,
        reading: openDraftPrice.reading,
        pricedUnit: openDraftPrice.pricedUnit,
        pack: current.pack,
      });
    } else {
      byHeardIndex.set(heardIndex, { kind: "keep", unitPrice: null, lineTotal: null });
      targetHeardIndices.push(heardIndex);
    }
  });
  return { byHeardIndex, targetHeardIndices, amount: openDraftPrice.amount, pricedUnit: openDraftPrice.pricedUnit };
}

function buildPriceTargetClarification(
  planned: PlannedOpenDraftPrice,
  lineTargetByHeardIndex: Map<number, { draftIndex: number; lineIndex: number }>,
  drafts: Draft[],
): DraftClarification | null {
  if (planned.amount === null || planned.targetHeardIndices.length < 2) {
    return null;
  }
  const options: DraftClarificationOption[] = [];
  for (const heardIndex of planned.targetHeardIndices) {
    const target = lineTargetByHeardIndex.get(heardIndex);
    const line = target === undefined ? undefined : drafts[target.draftIndex]?.lines[target.lineIndex];
    if (target === undefined || line === undefined) continue;
    // A price per botol does not fit a line in dus as it is, so each line asks for its own price.
    if (planned.pricedUnit !== null && line.unit !== (readUnit(planned.pricedUnit) ?? planned.pricedUnit)) return null;
    const qtyText = line.quantity === null ? null : line.unit === null ? line.quantity : `${line.quantity} ${line.unit}`;
    const name = line.itemName ?? "Tanpa nama";
    options.push({
      label: qtyText === null ? name : `${name} (${qtyText})`,
      value: `${target.draftIndex}:${target.lineIndex}`,
      targetDraftIndex: target.draftIndex,
      targetLineIndex: target.lineIndex,
      categoryId: null,
    });
  }
  const first = options[0];
  if (first === undefined || options.length < 2) {
    return null;
  }
  return {
    draftIndex: first.targetDraftIndex as number,
    lineIndex: first.targetLineIndex as number,
    field: "priceTarget",
    question: `${formatRupiahLabel(planned.amount)} itu harga barang yang mana?`,
    amount: planned.amount,
    options,
  };
}

// "1 dus isi 6" defaults to pcs, but when the same read sells or buys that
// item in botol, the pack holds botol (#1021).
function alignPackBaseUnits(drafts: Draft[], transcript: string | undefined): void {
  if (transcript !== undefined && /\b(?:pcs|pieces|biji|buah)\b/i.test(transcript)) return;
  const lines = drafts.flatMap((draft) => draft.lines);
  for (const line of lines) {
    const proposed = line.proposedUnitConversion;
    if (proposed === null || proposed.baseUnit !== "pcs" || line.itemName === null) continue;
    const baseUnit = findLooseUnitOfItem(lines, line.itemName, proposed.unit);
    if (baseUnit !== null) {
      line.proposedUnitConversion = { ...proposed, baseUnit };
    }
  }
}

function findLooseUnitOfItem(lines: DraftLine[], itemName: string, packUnit: string): string | null {
  const name = normaliseName(itemName);
  for (const other of lines) {
    const unit = other.unit?.toLowerCase() ?? null;
    if (other.itemName === null || normaliseName(other.itemName) !== name || unit === null) continue;
    if (unit !== packUnit && unit !== "pcs" && !BUNDLE_UNIT_SET.has(unit)) return unit;
  }
  return null;
}

// An item sold per botol and bought per dus comes in a dus of botol.
function findLooseSavedUnit(saved: SavedRecords, itemName: string): string | null {
  const units = (["IN", "OUT"] as const).map((direction) => saved.itemsByKey.get(savedItemKey(direction, itemName))?.unit?.toLowerCase());
  return units.find((unit) => unit !== undefined && unit !== "lusin" && !BUNDLE_UNIT_SET.has(unit)) ?? null;
}

function formatRupiahLabel(amount: number): string {
  return `Rp ${Math.round(amount).toLocaleString("id-ID")}`;
}

function buildUnitConversionClarifications(drafts: Draft[], saved: SavedRecords): DraftClarification[] {
  const result: DraftClarification[] = [];
  const allLines = drafts.flatMap((draft) => draft.lines);
  for (let draftIndex = 0; draftIndex < drafts.length; draftIndex++) {
    const draft = drafts[draftIndex] as Draft;
    for (let lineIndex = 0; lineIndex < draft.lines.length; lineIndex++) {
      const line = draft.lines[lineIndex] as DraftLine;
      if (line.itemName === null || line.unit === null) continue;
      if (line.proposedUnitConversion !== null) continue;
      const unitLower = line.unit.toLowerCase();
      if (!BUNDLE_UNIT_SET.has(unitLower)) continue;
      const savedConversion = saved.unitConversionsByKey?.get(unitConversionKey(line.itemName, unitLower));
      if (savedConversion !== undefined && isPackSizeKnown({ unitName: unitLower, baseUnit: savedConversion.baseUnit })) continue;
      const isSack = unitLower === "karung";
      const baseUnit =
        findLooseUnitOfItem(allLines, line.itemName, unitLower) ??
        findLooseSavedUnit(saved, line.itemName) ??
        (isSack ? "kg" : "pcs");
      const packSizes = isSack ? [10, 25, 50] : [6, 12, 24];
      result.push({
        draftIndex,
        lineIndex,
        field: "unitConversion",
        question: `1 ${unitLower} ${line.itemName} isi berapa?`,
        options: packSizes.map((size) => ({ label: `${size} ${baseUnit}`, value: String(size), categoryId: null, baseUnit })),
      });
    }
  }
  return result;
}

// For a line with no name the model offers answers like "Batal" or "Lainnya",
// and a tap would save an item called that. Only names the owner said or has
// saved stay; the owner can always type a name in the line itself.
function keepKnownItemNames(
  clarification: HeardClarification,
  context: { transcript: string; saved: SavedRecords },
): HeardClarification[] {
  if (clarification.field !== "itemName") return [clarification];
  const transcript = normaliseName(context.transcript);
  const { itemsByKey } = context.saved;
  const options = clarification.options.filter(
    ({ value }) =>
      transcript.includes(normaliseName(value)) ||
      itemsByKey.has(savedItemKey("IN", value)) ||
      itemsByKey.has(savedItemKey("OUT", value)),
  );
  return options.length === 0 ? [] : [{ ...clarification, options }];
}

function buildClarifications(
  heardClarifications: HeardClarification[],
  lineTargetByHeardIndex: Map<number, { draftIndex: number; lineIndex: number; direction: "IN" | "OUT" }>,
  categories: SavedCategory[],
): DraftClarification[] {
  const result: DraftClarification[] = [];
  for (const clarification of heardClarifications) {
    const target = lineTargetByHeardIndex.get(clarification.lineIndex);
    if (target === undefined) {
      continue;
    }
    const options: DraftClarificationOption[] = clarification.options.map((option) => {
      let categoryId: string | null = null;
      if (clarification.field === "category") {
        const matched = resolveCategory({
          direction: target.direction,
          savedCategoryId: null,
          categoryHint: option.value,
          itemName: null,
          categories,
        });
        categoryId = matched?.id ?? null;
      }
      return { label: option.label, value: option.value, categoryId };
    });
    result.push({
      draftIndex: target.draftIndex,
      lineIndex: target.lineIndex,
      field: clarification.field,
      question: clarification.question,
      options,
    });
  }
  return result;
}

// A printed grand total wins over the sum of the lines (spec §10); the server
// then flags the gap as TOTAL_MISMATCH. It only applies when the page became one
// transaction, because a notebook page can mix money in and money out.
// Returns true when the printed total was there but could not be read.
function applyPrintedTotal(drafts: Draft[], totalText: string | null): boolean {
  if (totalText === null || drafts.length !== 1) {
    return false;
  }
  const printedTotal = parseRupiah(totalText);
  if (printedTotal === null) {
    return true;
  }
  (drafts[0] as Draft).total = printedTotal;
  return false;
}

// A date from the page counts only when it is a real past or present date. A
// misread year would otherwise put the entry in the future, which the server
// rejects (contract: future dates are the one rejected date).
function readDocumentDate(date: string | null, todayBusinessDate: string): string | null {
  return date !== null && isRealDate(date) && date <= todayBusinessDate ? date : null;
}

// "2026-02-30" has the right shape but is not a day.
function isRealDate(date: string): boolean {
  const parsed = new Date(`${date}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(date);
}

// Lines from one sale or one purchase belong to one transaction (spec §4.1),
// so lines that differ in direction, person, date or how they were paid do not.
function groupKey(heard: HeardLine): string {
  const person = heard.person === null ? "" : normaliseName(heard.person);
  const dateOffset = heard.dateOffset > 0 ? 0 : heard.dateOffset;
  return [heard.direction, person, heard.dueInDays, dateOffset, heard.paidText, heard.paymentLabel].join("|");
}

function startDraft(
  heard: HeardLine,
  context: { source: InputSource; inputId: string | null; todayBusinessDate: string; documentDate: string | null; saved: SavedRecords },
): Draft {
  // Future business dates are rejected on save, so positive offsets clamp to today.
  const safeOffset = heard.dateOffset > 0 ? 0 : heard.dateOffset;
  const businessDate = context.documentDate ?? addDays(context.todayBusinessDate, safeOffset);
  const draft: Draft = {
    direction: heard.direction,
    total: 0,
    personId: heard.person === null ? null : (context.saved.personIdsByName.get(normaliseName(heard.person)) ?? null),
    personName: heard.person,
    // "Tempo seminggu" counts from the day of the sale, not from today.
    dueDate: heard.dueInDays === null ? null : addDays(businessDate, heard.dueInDays),
    source: context.source,
    inputId: context.inputId,
    note: null,
    lines: [],
    payments: [],
    paymentLabel: null,
  };
  if (businessDate !== context.todayBusinessDate) {
    draft.businessDate = businessDate;
  }
  return draft;
}

// A field the model gave but code could not turn into a number is unclear: it
// stays null and the line is flagged, never guessed (spec §7.3).
type LineContext = {
  isPrinted: boolean;
  saved: SavedRecords;
  transcript?: string;
  lineCount: number;
  isRevision: boolean;
  priceOverride?: PriceOverride;
};

// What an open-draft price correction does to one line (#1021 rule 5).
export type PriceOverride =
  | { kind: "keep"; unitPrice: number | null; lineTotal: number | null }
  | { kind: "spoken"; amount: number; reading: SpokenReading; pricedUnit: string | null; pack: Pack | null };

// "other" is the total, or each piece of a lusin.
type AmbiguousReading = "unit" | "other" | "ask";

// unitPrice is per line.unit. spokenUnit is set when that is not the unit the
// owner said: "5 ons" is saved as 0.5 kg. unitPriceIfPerPiece is set when the
// other reading is not the total but each piece: "3 lusin 2 ribu satunya".
type AmbiguousPrice = { spokenAmount: number; unitPrice: number; spokenUnit: string | null; unitPriceIfPerPiece: number | null };

function buildLine(
  heard: HeardLine,
  context: LineContext,
): { line: DraftLine; unclearFields: string[]; ambiguousPrice: AmbiguousPrice | null } {
  const { isPrinted, saved } = context;
  const unclearFields: string[] = [];
  const sameDirSavedItem = heard.name === null ? undefined : saved.itemsByKey.get(savedItemKey(heard.direction, heard.name));
  const otherDirection = heard.direction === "IN" ? "OUT" : "IN";
  const crossDirSavedItem =
    sameDirSavedItem !== undefined || heard.name === null
      ? undefined
      : saved.itemsByKey.get(savedItemKey(otherDirection, heard.name));
  const savedItem = sameDirSavedItem ?? crossDirSavedItem;
  const itemName = savedItem?.name ?? heard.name;

  // If the spoken unit (in heard.unit or trailing inside quantityText, e.g.
  // "4 lusin") matches a saved unit conversion OR the item's own saved base
  // unit (like Telur saved in "lusin"), keep that unit instead of converting it
  // through hardcoded aliases like lusin -> 12 pcs (#106).
  const spokenOverride = context.priceOverride?.kind === "spoken" ? context.priceOverride : null;
  const pricedUnit =
    spokenOverride !== null
      ? spokenOverride.pricedUnit
      : readPricedUnit(heard, { itemName, isPrinted, transcript: context.transcript, lineCount: context.lineCount });
  const { savedUnit, strippedQuantityText } = extractSavedConversionUnit({
    itemName,
    savedItemUnit: savedItem?.unit ?? null,
    quantityText: heard.quantityText?.replace(/^selusin\b/i, "1 lusin") ?? null,
    heardUnit: heard.unit,
    isLusinKept:
      isPriceHeard(heard) || context.priceOverride !== undefined
        ? pricedUnit === null || pricedUnit === "lusin"
        : itemName === null || !hasSavedPiecePrice({ itemName, direction: heard.direction, saved }),
    saved,
  });
  const quantityWithUnit =
    savedUnit !== null
      ? strippedQuantityText
      : combineQuantityAndUnit(heard.quantityText, heard.unit, heard.amountText);
  const heardTexts = moveMoneyToAmount({ quantityText: quantityWithUnit, amountText: heard.amountText });
  const { quantityText, amountText } = isPrinted ? heardTexts : moveBareNumberToQuantity(heardTexts);

  const quantity = convert(quantityText, parseQuantity, "quantity", unclearFields);
  let heardUnitPrice = convert(heard.unitPriceText, parseRupiah, "unitPrice", unclearFields);
  let amount = convert(amountText, parseRupiah, "amount", unclearFields);
  const spokenUnit = savedUnit ?? quantity?.unit ?? readUnit(heard.unit) ?? heard.unit?.toLowerCase() ?? null;
  const reading = readSpokenPrice({
    heard,
    quantity: quantity?.quantity ?? null,
    heardUnitPrice,
    amount,
    itemName,
    unit: spokenUnit,
    subUnit: quantityText === null ? null : readSubUnit(quantityText),
    pricedUnit,
    isPrinted,
    context,
  });
  heardUnitPrice = reading.heardUnitPrice;
  amount = reading.amount;
  const resolvedCategory = resolveCategory({
    direction: heard.direction,
    savedCategoryId: sameDirSavedItem?.categoryId ?? null,
    categoryHint: heard.category,
    itemName,
    categories: saved.categories ?? [],
  });

  const explicitUnit =
    savedUnit ??
    quantity?.unit ??
    readUnit(heard.unit) ??
    extractTrailingOpenUnit(quantityText, quantity?.unit ?? null) ??
    savedItem?.unit ??
    null;
  const fallbackUnit =
    explicitUnit === null && quantity?.quantity != null && itemName !== null
      ? defaultUnitForBusinessTypes(saved.businessTypes)
      : null;
  const resolvedUnit = explicitUnit ?? fallbackUnit;

  // Resolve unit-specific sell/buy price when the line uses a saved unit
  // conversion (e.g. 1 dus = 24 pcs, Jual 75.000 / Beli 64.000). Respect an
  // explicit priceKind ("SELL" / "BUY") when spoken, otherwise follow direction.
  // Never copy the price of one unit onto a line in another.
  const effectivePriceKind: PriceKind =
    readClausePriceKind({ heard, price: heardUnitPrice ?? amount ?? reading.ambiguousAmount, isPrinted, transcript: context.transcript }) ??
    (heard.direction === "IN" ? "SELL" : "BUY");
  const directConversion =
    itemName !== null && resolvedUnit !== null
      ? saved.unitConversionsByKey?.get(unitConversionKey(itemName, resolvedUnit))
      : undefined;
  const fallbackBaseConversion =
    directConversion === undefined && itemName !== null && resolvedUnit === null
      ? (() => {
          const pcs = saved.unitConversionsByKey?.get(unitConversionKey(itemName, "pcs"));
          return pcs !== undefined && pcs.multiplier === 1 ? pcs : undefined;
        })()
      : undefined;
  const conversion = directConversion ?? fallbackBaseConversion;
  let savedUnitPrice: number | null = null;
  if (conversion !== undefined) {
    savedUnitPrice = effectivePriceKind === "SELL" ? (conversion.sellPrice ?? null) : (conversion.buyPrice ?? null);
  } else {
    const priceDirSavedItem =
      itemName === null ? undefined : saved.itemsByKey.get(savedItemKey(effectivePriceKind === "SELL" ? "IN" : "OUT", itemName));
    const savedItemUnit = priceDirSavedItem?.unit?.toLowerCase() ?? null;
    const lineUnit = resolvedUnit?.toLowerCase() ?? null;
    // An item saved with no unit is priced per piece, which a dus is not.
    const isPerPiece = savedItemUnit === null && lineUnit !== null && !BUNDLE_UNIT_SET.has(lineUnit);
    const isSameUnit = lineUnit === null || lineUnit === savedItemUnit || isPerPiece;
    savedUnitPrice = isSameUnit ? (priceDirSavedItem?.savedPrice ?? null) : null;
  }
  const proposedUnitConversion = resolveProposedUnitConversion(heard.proposedUnitConversion ?? null, itemName, saved);
  const isPricedPerPiece =
    pricedUnit !== null && resolvedUnit !== null && holdsSmallerUnits(resolvedUnit) && !holdsSmallerUnits(pricedUnit);
  if (isPricedPerPiece) {
    // "2 dus harga 3 ribu per botol" prices what a dus holds. With no known pack
    // size the price of a dus is unknown too, so the owner is asked for it.
    const packSize = findPackSize({
      bundleUnit: resolvedUnit,
      pieceUnit: pricedUnit,
      picked: spokenOverride?.pack ?? null,
      proposed: proposedUnitConversion,
      saved: directConversion,
    });
    const piecePrice = heardUnitPrice ?? amount;
    heardUnitPrice = packSize === null || piecePrice === null ? null : Math.round(piecePrice * packSize);
    amount = null;
    savedUnitPrice = null;
  }
  // Spec §7.3: code fills prices from saved items/units when none was said.
  // If a model places an IN sale's "harga jual" into sellPriceText instead of
  // unitPriceText (e.g. Haiku on "jual es teh 4 gelas harga jual 5 ribu"),
  // promote it to the line's unitPrice and omit the redundant paired sellPrice.
  const parsedSellPrice = heard.sellPriceText == null ? null : parseRupiah(heard.sellPriceText);
  const effectiveHeardUnitPrice =
    heardUnitPrice ?? (heard.direction === "IN" && parsedSellPrice !== null ? parsedSellPrice : null);
  const sellPrice =
    heard.direction === "IN" ||
    !isSellPriceSpoken({ sellPrice: parsedSellPrice, isPrinted, transcript: context.transcript, isRevision: context.isRevision })
      ? null
      : parsedSellPrice;
  const ambiguousAmount = reading.ambiguousAmount;
  const unitPriceIfPerUnit =
    ambiguousAmount === null ? null : reading.ambiguousUnit === undefined ? ambiguousAmount : toSavedUnitPrice(ambiguousAmount, reading.ambiguousUnit);
  const pieceCount =
    reading.isEachOfLusin === true
      ? findPackSize({ bundleUnit: "lusin", pieceUnit: "pcs", picked: null, proposed: proposedUnitConversion, saved: directConversion })
      : null;
  const unitPriceIfPerPiece = ambiguousAmount === null || pieceCount === null ? null : Math.round(ambiguousAmount * pieceCount);
  const ambiguousReading =
    ambiguousAmount === null || unitPriceIfPerUnit === null || quantity === null
      ? null
      : chooseAmbiguousReading({
          unitPriceIfPerUnit,
          otherUnitPrice: unitPriceIfPerPiece ?? (ambiguousAmount * 1000) / toThousandths(quantity.quantity),
          savedUnitPrice,
          hasPairedSellPrice: sellPrice !== null && unitPriceIfPerPiece === null,
        });
  if (ambiguousReading === "other" && unitPriceIfPerPiece !== null) {
    heardUnitPrice = unitPriceIfPerPiece;
  } else if (ambiguousAmount !== null && ambiguousReading === "other") {
    amount = ambiguousAmount;
  } else if (ambiguousAmount !== null && ambiguousReading === "unit") {
    amount = null;
    heardUnitPrice = unitPriceIfPerUnit;
  }
  const ambiguousPrice =
    ambiguousAmount !== null && unitPriceIfPerUnit !== null && ambiguousReading === "ask"
      ? { spokenAmount: ambiguousAmount, unitPrice: unitPriceIfPerUnit, spokenUnit: reading.ambiguousUnit?.word ?? null, unitPriceIfPerPiece }
      : null;
  // Rule 1: with quantity 1 the satuan and the total are the same figure. With
  // no quantity there is no unit to price, so a saved price is not filled in.
  const isSingleUnitTotal = !isPrinted && amount !== null && quantity !== null && toThousandths(quantity.quantity) === 1000;
  const isQuantityless = !isPrinted && amount !== null && quantity === null;
  const unitPrice =
    ambiguousReading === "ask" || (ambiguousReading === "other" && unitPriceIfPerPiece === null)
      ? null
      : ambiguousReading !== null
        ? heardUnitPrice
        : effectiveHeardUnitPrice ?? (isSingleUnitTotal ? amount : isQuantityless ? null : savedUnitPrice);

  const line: DraftLine = {
    itemId: savedItem?.id ?? null,
    itemName,
    categoryId: resolvedCategory?.id ?? sameDirSavedItem?.categoryId ?? null,
    categoryName: resolvedCategory?.name ?? null,
    categoryHint: heard.category,
    quantity: quantity?.quantity ?? null,
    unit: resolvedUnit,
    unitPrice,
    lineTotal: computeLineTotal({ amount, quantity: quantity?.quantity ?? null, unitPrice }),
    priceKind: effectivePriceKind,
    proposedUnitConversion,
  };
  if (sellPrice !== null) {
    const pieceUnit =
      proposedUnitConversion?.baseUnit ??
      (directConversion !== undefined && line.unit !== null && isPackSizeKnown({ unitName: line.unit, baseUnit: directConversion.baseUnit })
        ? directConversion.baseUnit
        : null) ??
      (itemName === null ? null : findLooseSavedUnit(saved, itemName)) ??
      "pcs";
    Object.assign(line, readSellPrice({ sellPrice, line, pieceUnit, transcript: isPrinted ? undefined : context.transcript }));
  }
  // A spoken total that differs from quantity x price is a discount the owner
  // meant ("nasi 2, 25 ribu aja"). On a printed line all three are written
  // down, so a gap means one digit was misread (spec §9). A saved price is not
  // written on the page, so it is left out of this check.
  const quantityTimesPrice = computeLineTotal({ amount: null, quantity: line.quantity, unitPrice: heardUnitPrice });
  if (isPrinted && amount !== null && quantityTimesPrice !== null && amount !== quantityTimesPrice) {
    unclearFields.push("lineTotal");
  }
  // Notebooks often drop the thousands ("kopi 15" for Rp 15.000). A few rupiah
  // is possible but rare, so the value stays and the line is flagged.
  const isBareSmallAmount = amountText !== null && amount !== null && amount < 1000 && !hasMoneyMarker(amountText);
  if (isPrinted && isBareSmallAmount) {
    unclearFields.push("amount");
  }
  if (context.priceOverride?.kind === "keep") {
    line.unitPrice = context.priceOverride.unitPrice;
    line.lineTotal = context.priceOverride.lineTotal;
  }
  return { line, unclearFields, ambiguousPrice };
}

// "2 lusin" with no price becomes 24 pcs only when that is what has a price.
function hasSavedPiecePrice(options: { itemName: string; direction: "IN" | "OUT"; saved: SavedRecords }): boolean {
  const { itemName, direction, saved } = options;
  const item = saved.itemsByKey.get(savedItemKey(direction, itemName));
  const pieceRow = saved.unitConversionsByKey?.get(unitConversionKey(itemName, "pcs"));
  const rowPrice = direction === "IN" ? pieceRow?.sellPrice : pieceRow?.buyPrice;
  const itemPrice = (item?.unit ?? "pcs").toLowerCase() === "pcs" ? item?.savedPrice : null;
  return (rowPrice ?? itemPrice ?? null) !== null;
}

function isPriceHeard(heard: HeardLine): boolean {
  return heard.unitPriceText !== null || heard.amountText !== null;
}

function readPricedUnit(
  heard: HeardLine,
  context: { itemName: string | null; isPrinted: boolean; transcript: string | undefined; lineCount: number },
): string | null {
  const priceText = heard.unitPriceText ?? heard.amountText;
  const amount = priceText === null ? null : parseRupiah(priceText);
  if (context.isPrinted || context.transcript === undefined || amount === null) {
    return null;
  }
  return findPricedUnit({ transcript: context.transcript, itemName: context.itemName, amount, lineCount: context.lineCount });
}

// How many of the priced piece a bundle holds. "pcs" and "biji" fit any pack.
function findPackSize(options: {
  bundleUnit: string;
  pieceUnit: string;
  picked: Pack | null;
  proposed: ProposedUnitConversion | null;
  saved: SavedUnitConversion | undefined;
}): number | null {
  const { bundleUnit, picked, proposed, saved } = options;
  const pieceUnit = readUnit(options.pieceUnit);
  const pack: Pack | null =
    picked ??
    (proposed !== null && proposed.unit === bundleUnit.toLowerCase()
      ? { size: proposed.equals, baseUnit: proposed.baseUnit }
      : saved !== undefined && isPackSizeKnown({ unitName: bundleUnit, baseUnit: saved.baseUnit })
        ? { size: saved.multiplier, baseUnit: saved.baseUnit ?? "pcs" }
        : bundleUnit.toLowerCase() === "lusin"
          ? { size: 12, baseUnit: "pcs" }
          : null);
  const isSamePiece = pack !== null && (pieceUnit === "pcs" || pack.baseUnit === "pcs" || pack.baseUnit === pieceUnit);
  return pack !== null && isSamePiece ? pack.size : null;
}

// 18.000 per ons is 180.000 per kg.
function toSavedUnitPrice(price: number, spokenUnit: UnitSize): number {
  return Math.round((price * 1000) / spokenUnit.factor);
}

// ambiguousUnit is set when the question is about ons, not about the kg it is saved in.
type SpokenPriceReading = {
  heardUnitPrice: number | null;
  amount: number | null;
  ambiguousAmount: number | null;
  ambiguousUnit?: UnitSize;
  isEachOfLusin?: boolean;
};

// "24 biji 20 ribu per lusin" is 1.667 each, but the line is exactly 40.000.
function readPriceInSavedUnit(options: { price: number; spokenUnit: UnitSize; quantity: string | null }): SpokenPriceReading {
  const { price, spokenUnit, quantity } = options;
  const heardUnitPrice = toSavedUnitPrice(price, spokenUnit);
  const isExact = (price * 1000) % spokenUnit.factor === 0;
  const amount = isExact || quantity === null ? null : Math.round((price * toThousandths(quantity)) / spokenUnit.factor);
  return { heardUnitPrice, amount, ambiguousAmount: null };
}

// Rules 2 and 3 of #1021: explicit satuan or total words decide at once; a
// quantity above 1 with "harganya X" or a bare X is ambiguous and asks.
function readSpokenPrice(options: {
  heard: HeardLine;
  quantity: string | null;
  heardUnitPrice: number | null;
  amount: number | null;
  itemName: string | null;
  unit: string | null;
  subUnit: UnitSize | null;
  pricedUnit: string | null;
  isPrinted: boolean;
  context: LineContext;
}): SpokenPriceReading {
  const { heard, quantity, heardUnitPrice, amount, itemName, unit, subUnit, isPrinted, context } = options;
  const override = context.priceOverride;
  const pricedUnit = options.pricedUnit === null ? null : readUnitSize(options.pricedUnit);
  if (override?.kind === "spoken") {
    if (pricedUnit !== null && pricedUnit.unit === unit) {
      return readPriceInSavedUnit({ price: override.amount, spokenUnit: pricedUnit, quantity });
    }
    if (override.reading === "total") return { heardUnitPrice: null, amount: override.amount, ambiguousAmount: null };
    if (override.reading === "each" && unit === "lusin") {
      return { heardUnitPrice: null, amount: null, ambiguousAmount: override.amount, isEachOfLusin: true };
    }
    const isPerUnit = override.reading === "unit" || override.reading === "each";
    const isHargaBelowOne = override.reading === "unit" && options.pricedUnit === null && quantity !== null && toThousandths(quantity) < 1000;
    if (isPerUnit && !isHargaBelowOne) return { heardUnitPrice: override.amount, amount: null, ambiguousAmount: null };
    const isAboveOne = quantity !== null && toThousandths(quantity) > 1000;
    return isAboveOne || isHargaBelowOne
      ? { heardUnitPrice: null, amount: null, ambiguousAmount: override.amount }
      : { heardUnitPrice: null, amount: override.amount, ambiguousAmount: null };
  }
  const candidate = heardUnitPrice ?? amount;
  if (isPrinted || candidate === null || quantity === null) {
    return { heardUnitPrice, amount, ambiguousAmount: null };
  }
  if (pricedUnit !== null && pricedUnit.unit === unit) {
    return readPriceInSavedUnit({ price: candidate, spokenUnit: pricedUnit, quantity });
  }
  const isAboveOne = toThousandths(quantity) > 1000;
  const transcript = context.transcript;
  if (transcript === undefined) {
    // Without a transcript only the model's own flag can say the price is unclear.
    const isModelAmbiguous = isAboveOne && heard.priceAmbiguous === true;
    return isModelAmbiguous ? { heardUnitPrice: null, amount: null, ambiguousAmount: candidate } : { heardUnitPrice, amount, ambiguousAmount: null };
  }
  const spoken = { transcript, itemName, quantity, unit, lineCount: context.lineCount, isRevision: context.isRevision };
  if (isSpokenTotalAmount({ ...spoken, amount: candidate })) {
    return { heardUnitPrice: null, amount: candidate, ambiguousAmount: null };
  }
  if (subUnit !== null) {
    const hasUnitMarker = isSpokenPerUnitAmount({ ...spoken, amount: candidate });
    const isOneOns = subUnit.word === "ons" && toThousandths(quantity) === subUnit.factor;
    const isOnsQuestion = subUnit.word === "ons" && !isOneOns && (hasUnitMarker || isAboveOne);
    if (isOnsQuestion) {
      return { heardUnitPrice: null, amount: null, ambiguousAmount: candidate, ambiguousUnit: subUnit };
    }
    // Nobody prices one gram or ml, so "500 gram harga 8 ribu" is the whole line.
    if (!isAboveOne) {
      return { heardUnitPrice: null, amount: candidate, ambiguousAmount: null };
    }
  }
  if (unit === "lusin" && isSpokenEachAmount({ ...spoken, amount: candidate })) {
    return { heardUnitPrice: null, amount: null, ambiguousAmount: candidate, isEachOfLusin: true };
  }
  const unmarkedAmount = resolveAmbiguousSpokenAmount({ ...spoken, amount: candidate });
  if (isAboveOne && unmarkedAmount !== null) {
    return { heardUnitPrice: null, amount: null, ambiguousAmount: unmarkedAmount };
  }
  const isBelowOne = toThousandths(quantity) < 1000;
  if (isBelowOne && unmarkedAmount !== null) {
    // "setengah kilo 8 ribu" is what the half kilo cost.
    return { heardUnitPrice: null, amount: unmarkedAmount, ambiguousAmount: null };
  }
  if ((isBelowOne || subUnit !== null) && isHargaOnlyAmount({ ...spoken, amount: candidate })) {
    return { heardUnitPrice: null, amount: null, ambiguousAmount: candidate };
  }
  if (heardUnitPrice === null && amount !== null && isSpokenPerUnitAmount({ ...spoken, amount })) {
    return { heardUnitPrice: amount, amount: null, ambiguousAmount: null };
  }
  if (isAboveOne && heard.priceAmbiguous === true && heardUnitPrice === null) {
    return { heardUnitPrice: null, amount: null, ambiguousAmount: candidate };
  }
  return { heardUnitPrice, amount, ambiguousAmount: null };
}

// Rule 3: a saved price for this unit picks the closer reading. A buy price
// paired with "jualnya" is per unit, like the selling price beside it. With
// neither, code cannot tell, so it asks.
function chooseAmbiguousReading(options: {
  unitPriceIfPerUnit: number;
  otherUnitPrice: number;
  savedUnitPrice: number | null;
  hasPairedSellPrice: boolean;
}): AmbiguousReading {
  const { unitPriceIfPerUnit, otherUnitPrice, savedUnitPrice, hasPairedSellPrice } = options;
  if (savedUnitPrice !== null) {
    return Math.abs(otherUnitPrice - savedUnitPrice) < Math.abs(unitPriceIfPerUnit - savedUnitPrice) ? "other" : "unit";
  }
  return hasPairedSellPrice ? "unit" : "ask";
}

// Rule 4: buy or sell comes from the clause the price sits in. A selling price
// on a purchase counts only after "jual" or "jualnya".
function readClausePriceKind(options: {
  heard: HeardLine;
  price: number | null;
  isPrinted: boolean;
  transcript: string | undefined;
}): PriceKind | null {
  const { heard, price, isPrinted, transcript } = options;
  if (heard.priceKind === null || isPrinted || transcript === undefined || price === null) {
    return heard.priceKind;
  }
  const clause = findPriceClause(transcript, price);
  if (clause === null) {
    return heard.priceKind;
  }
  const isSellWord = SELL_WORD_RE.test(clause);
  const isBuyWord = BUY_WORD_RE.test(clause);
  if (heard.priceKind === "SELL" && heard.direction === "OUT" && !isSellWord) return null;
  if (heard.priceKind === "BUY" && heard.direction === "IN" && !isBuyWord) return null;
  return heard.priceKind;
}

const SELL_WORD_RE = /\b(?:jual|jualnya|dijual)\b/;
const BUY_WORD_RE = /\b(?:beli|belinya|dibeli|modal|modalnya|kulakan|belanja)\b/;

function isSellPriceSpoken(options: {
  sellPrice: number | null;
  isPrinted: boolean;
  transcript: string | undefined;
  isRevision: boolean;
}): boolean {
  const { sellPrice, isPrinted, transcript, isRevision } = options;
  if (sellPrice === null) return false;
  if (isPrinted || transcript === undefined) return true;
  const clause = findPriceClause(transcript, sellPrice);
  // A correction says only what changes, so the open draft's selling price is not in it.
  return clause === null ? isRevision : SELL_WORD_RE.test(clause);
}

// Goods bought by the dus are usually sold by the botol, so "jualnya 4 ribu" on a
// line in dus is the price of a botol when a dus was bought for more than that.
function readSellPrice(options: {
  sellPrice: number;
  line: DraftLine;
  pieceUnit: string;
  transcript: string | undefined;
}): { sellPrice?: number; sellUnit?: string } {
  const { sellPrice, line, pieceUnit, transcript } = options;
  const namedUnit = transcript === undefined ? null : findPricedUnit({ transcript, itemName: line.itemName, amount: sellPrice, lineCount: 1 });
  if (namedUnit !== null) {
    const size = namedUnit === "lusin" ? null : readUnitSize(namedUnit);
    const price = size === null ? sellPrice : toSavedUnitPrice(sellPrice, size);
    const unit = size === null ? namedUnit : size.unit === "pcs" ? pieceUnit : size.unit;
    return unit === line.unit ? { sellPrice: price } : { sellPrice: price, sellUnit: unit };
  }
  if (line.unit === null || !holdsSmallerUnits(line.unit)) {
    return { sellPrice };
  }
  const boughtFor = line.unitPrice ?? computeUnitPrice(line);
  if (boughtFor === null) {
    // Not known yet whether 4.000 is for a dus or a botol, so it is not saved.
    return {};
  }
  return sellPrice < boughtFor ? { sellPrice, sellUnit: pieceUnit } : { sellPrice };
}

function computeUnitPrice(line: DraftLine): number | null {
  const thousandths = line.quantity === null ? 0 : toThousandths(line.quantity);
  return line.lineTotal === null || thousandths === 0 ? null : (line.lineTotal * 1000) / thousandths;
}

type LineTexts = { quantityText: string | null; amountText: string | null };

// When the model puts a convertible unit alias like "ons", "gram" or "ml" in
// `unit` instead of inside `quantityText`, combine them so `parseQuantity`
// converts it via `unitByWord` and `moveMoneyToAmount` does not treat "1.000"
// as Rp 1.000. Skip canonical units (already handled by `readUnit`) and skip
// explicit money words when `amountText` is null so `#45` still moves money
// like "25 ribu" or "25.000" + "kg" to `amountText`.
function combineQuantityAndUnit(
  quantityText: string | null,
  unit: string | null,
  amountText: string | null,
): string | null {
  if (quantityText === null || unit === null || !isUnitAlias(unit)) {
    return quantityText;
  }
  if (amountText === null && hasMoneyWord(quantityText)) {
    return quantityText;
  }
  return parseQuantity(quantityText)?.unit === null ? `${quantityText} ${unit}` : quantityText;
}

// The model sometimes puts "goban" in quantityText. Text with ribu, juta, Rp or
// slang is money, never a count, so it becomes the line's amount (#45). Only
// move text that parses as rupiah so quantities like "1.000 gram" stay intact.
function moveMoneyToAmount(heard: LineTexts): LineTexts {
  const { quantityText, amountText } = heard;
  if (amountText !== null || quantityText === null || !hasMoneyMarker(quantityText) || parseRupiah(quantityText) === null) {
    return { quantityText, amountText };
  }
  return { quantityText: null, amountText: quantityText };
}

// The model sometimes puts "selawe" in amountText. Without ribu, juta, Rp or
// slang it is a quantity, and a quantity is never a few rupiah (spec §7.3). A
// printed receipt never writes a number word, so this is for speech only.
function moveBareNumberToQuantity(heard: LineTexts): LineTexts {
  const { quantityText, amountText } = heard;
  if (quantityText !== null || amountText === null || hasMoneyMarker(amountText)) {
    return { quantityText, amountText };
  }
  const asRupiah = parseRupiah(amountText);
  const isSmallNumber = asRupiah !== null && asRupiah < 1000;
  return isSmallNumber ? { quantityText: amountText, amountText: null } : { quantityText, amountText };
}

function convert<T>(
  text: string | null,
  parse: (text: string) => T | null,
  fieldName: string,
  unclearFields: string[],
): T | null {
  if (text === null) {
    return null;
  }
  const value = parse(text);
  if (value === null) {
    unclearFields.push(fieldName);
  }
  return value;
}

function resolveProposedUnitConversion(
  proposed: ProposedUnitConversion | null,
  itemName: string | null,
  saved: SavedRecords,
): ProposedUnitConversion | null {
  if (proposed === null) return null;
  const unit = proposed.unit.trim().toLowerCase();
  const baseUnit = proposed.baseUnit.trim().toLowerCase();
  if (unit === "" || baseUnit === "" || !Number.isFinite(proposed.equals) || proposed.equals <= 0) {
    return null;
  }
  if (itemName !== null) {
    const existing = saved.unitConversionsByKey?.get(unitConversionKey(itemName, unit));
    if (existing !== undefined && existing.multiplier === proposed.equals && (existing.baseUnit?.toLowerCase() ?? "pcs") === baseUnit) {
      return null;
    }
  }
  return { unit, equals: proposed.equals, baseUnit };
}

function extractSavedConversionUnit(options: {
  itemName: string | null;
  savedItemUnit: string | null;
  quantityText: string | null;
  heardUnit: string | null;
  // A price said with "2 lusin" is for a lusin, so the line must stay in lusin.
  isLusinKept: boolean;
  saved: SavedRecords;
}): { savedUnit: string | null; strippedQuantityText: string | null } {
  const { itemName, savedItemUnit, quantityText, heardUnit, isLusinKept, saved } = options;
  const savedBaseUnitLower = savedItemUnit?.trim().toLowerCase() ?? null;
  const hasSavedUnit = (unit: string): boolean =>
    (isLusinKept && unit === "lusin") ||
    (savedBaseUnitLower !== null && savedBaseUnitLower === unit) ||
    (itemName !== null && saved.unitConversionsByKey?.has(unitConversionKey(itemName, unit)) === true);

  if (!isLusinKept && savedBaseUnitLower === null && (itemName === null || saved.unitConversionsByKey === undefined || saved.unitConversionsByKey.size === 0)) {
    return { savedUnit: null, strippedQuantityText: quantityText };
  }

  if (heardUnit !== null) {
    const unitLower = heardUnit.trim().toLowerCase();
    if (unitLower.length > 0 && hasSavedUnit(unitLower)) {
      return { savedUnit: unitLower, strippedQuantityText: stripTrailingUnit(quantityText, unitLower) };
    }
  }
  if (quantityText !== null) {
    const trimmed = quantityText.trim();
    const match = trimmed.match(/^(.+?)\s+([a-zA-Z0-9_]+)\.?$/);
    if (match !== null) {
      const leading = match[1]!.trim();
      const trailing = match[2]!.toLowerCase();
      if (leading.length > 0 && hasSavedUnit(trailing)) {
        return { savedUnit: trailing, strippedQuantityText: leading };
      }
    }
  }
  return { savedUnit: null, strippedQuantityText: quantityText };
}

function stripTrailingUnit(quantityText: string | null, unitLower: string): string | null {
  if (quantityText === null) return null;
  const trimmed = quantityText.trim();
  const match = trimmed.match(/^(.+?)\s+([a-zA-Z0-9_]+)\.?$/);
  if (match !== null && match[2]!.toLowerCase() === unitLower) {
    return match[1]!.trim();
  }
  return quantityText;
}

const UNIT_CANONICAL_ALIASES: Record<string, string> = {
  kilo: "kg",
  kilogram: "kg",
  ltr: "liter",
  l: "liter",
  pc: "pcs",
  biji: "pcs",
  buah: "pcs",
};

const OPEN_UNIT_PATTERN = /^[a-z][a-z0-9\s-]{0,19}$/;

// Units are open (#106/#882): keep any clean unit the owner said (gelas, botol,
// bungkus, mangkok, kali, dos, etc.) while canonicalising standard aliases like
// "kilo" -> "kg" and rejecting money words or bare digits.
function readUnit(text: string | null): string | null {
  if (text === null) return null;
  const lower = text.trim().toLowerCase().replace(/\.+$/, "");
  if (lower.length === 0 || lower.length > 20 || hasMoneyWord(lower) || !OPEN_UNIT_PATTERN.test(lower)) {
    return null;
  }
  if (lower in UNIT_CANONICAL_ALIASES) {
    return UNIT_CANONICAL_ALIASES[lower] as string;
  }
  // Sub-unit aliases (gram, ons, ml, lusin) only convert via parseQuantity (or
  // match a saved unit via extractSavedConversionUnit); never leave bare "gram"
  // on a line that had no quantity.
  if (isUnitAlias(lower)) {
    return null;
  }
  return lower;
}

// When parseQuantity extracted a number from e.g. "3 gelas" or "20 bungkus"
// with unit: null (because gelas/bungkus are outside the fixed conversion map),
// keep the trailing open unit word so it is never dropped (#106/#882).
function extractTrailingOpenUnit(quantityText: string | null, parsedUnit: string | null): string | null {
  if (quantityText === null || parsedUnit !== null) return null;
  const match = quantityText.trim().match(/^.+?\s+([a-zA-Z][a-zA-Z0-9-]{0,19})\.?$/);
  if (match === null) return null;
  const candidate = match[1]!.toLowerCase();
  // Never steal Indonesian number words ("dua belas", "lima puluh", "setengah").
  if (NUMBER_TRAILER_WORDS.has(candidate) || isUnitAlias(candidate)) return null;
  return readUnit(candidate);
}

const NUMBER_TRAILER_WORDS = new Set([
  "nol",
  "satu",
  "dua",
  "tiga",
  "empat",
  "lima",
  "enam",
  "tujuh",
  "delapan",
  "sembilan",
  "sepuluh",
  "sebelas",
  "belas",
  "puluh",
  "ratus",
  "seratus",
  "setengah",
  "seperempat",
  "selawe",
  "selikur",
  "seket",
]);

// Spec §10: a spoken or printed total wins, otherwise quantity x unit price.
function computeLineTotal(parts: { amount: number | null; quantity: string | null; unitPrice: number | null }): number | null {
  if (parts.amount !== null) {
    return parts.amount;
  }
  if (parts.quantity === null || parts.unitPrice === null) {
    return null;
  }
  return Math.round((toThousandths(parts.quantity) * parts.unitPrice) / 1000);
}

// "0.5" is 500, so money never goes through a float multiplication.
function toThousandths(quantity: string): number {
  const [whole = "0", fraction = ""] = quantity.split(".");
  return Number(whole) * 1000 + Number(fraction.padEnd(3, "0"));
}

// Nothing said about paying means paid in full on the day. "bon" or "tempo"
// means nothing paid yet, and "DP 500 ribu" an open balance (spec §7.3).
function addPayments(
  drafts: Draft[],
  heardLines: HeardLine[],
  draftIndexByKey: Map<string, number>,
  todayBusinessDate: string,
  warnings: DraftWarning[],
): void {
  const handledDrafts = new Set<number>();
  for (const heard of heardLines) {
    const draftIndex = draftIndexByKey.get(groupKey(heard)) as number;
    const draft = drafts[draftIndex] as Draft;
    if (handledDrafts.has(draftIndex)) {
      continue;
    }
    handledDrafts.add(draftIndex);
    const label: PaymentLabel = heard.paymentLabel ?? "cash";
    if (draft.total === 0 && heard.paidText === null) {
      // Nothing said about paying means paid in full once the owner fills in prices (F17).
      draft.paymentLabel = label;
      continue;
    }
    const spokenPaid = heard.paidText === null ? draft.total : parseRupiah(heard.paidText);
    // "20 ribu, bayar 50 ribu" with nobody named: the change went back over the
    // counter, so it is not money in and not owed to anyone (Kembalikan). With a
    // price still missing, the app compares once the owner has filled it in.
    const hasEveryPrice = draft.lines.every((line) => line.lineTotal !== null);
    const isChangeGiven = hasEveryPrice && heard.person === null && spokenPaid !== null && spokenPaid > draft.total;
    const paid = isChangeGiven ? draft.total : spokenPaid;
    if (paid === null) {
      warnings.push({ ...buildWarning("UNCLEAR_READ"), draftIndex, lineIndex: 0 });
    } else if (paid > 0) {
      draft.payments.push({
        date: draft.businessDate ?? todayBusinessDate,
        amount: paid,
        label,
      });
      if (hasEveryPrice && paid >= draft.total) {
        draft.paymentLabel = label;
      }
    }
  }
}

// Plain calendar arithmetic on a date string, so no clock or timezone is read.
function addDays(date: string, days: number): string {
  const moved = new Date(`${date}T00:00:00Z`);
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved.toISOString().slice(0, 10);
}
