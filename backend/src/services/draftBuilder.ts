import type { ClarificationField, HeardClarification, HeardLine, PaymentLabel, PriceKind, ProposedUnitConversion } from "../ai/readPrompt.js";
import { buildWarning, type Warning } from "../warnings.js";
import { defaultUnitForBusinessTypes } from "./businessProfiles.js";
import { resolveCategory, type SavedCategory } from "./categories.js";
import { normaliseName } from "./normaliseName.js";
import { UNITS, hasMoneyMarker, hasMoneyWord, isUnitAlias, parseQuantity, parseRupiah, type Unit } from "./numberWords.js";
import { isSpokenPerUnitAmount, resolveAmbiguousHarganyaAmount } from "./spokenUnitPrice.js";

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
};

export type DraftClarification = {
  draftIndex: number;
  lineIndex: number;
  field: ClarificationField;
  question: string;
  options: DraftClarificationOption[];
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
};

const LOW_CONFIDENCE = 0.6;
const NOTHING_SAVED: SavedRecords = { itemsByKey: new Map(), personIdsByName: new Map() };

export function buildDrafts(options: BuildOptions): BuiltDrafts {
  const { source, inputId, todayBusinessDate, document } = options;
  const saved = options.saved ?? NOTHING_SAVED;
  const isPrinted = source !== "VOICE";
  const heardLines = options.heardLines.map((heard) => ({ ...heard, person: heard.person ?? document?.seller ?? null }));
  const drafts: Draft[] = [];
  const warnings: DraftWarning[] = [];
  const draftIndexByKey = new Map<string, number>();
  const lineTargetByHeardIndex = new Map<number, { draftIndex: number; lineIndex: number; direction: "IN" | "OUT" }>();
  const promotedPerUnitHeardIndices = new Set<number>();
  const forcedAmbiguousHeardIndices = new Set<number>();
  const documentDate = readDocumentDate(document?.date ?? null, todayBusinessDate);

  for (let heardIndex = 0; heardIndex < heardLines.length; heardIndex++) {
    const heard = heardLines[heardIndex] as HeardLine;
    const key = groupKey(heard);
    let draftIndex = draftIndexByKey.get(key);
    if (draftIndex === undefined) {
      draftIndex = drafts.push(startDraft(heard, { source, inputId, todayBusinessDate, documentDate, saved })) - 1;
      draftIndexByKey.set(key, draftIndex);
    }
    const draft = drafts[draftIndex] as Draft;
    const { line, unclearFields, promotedPerUnit, forcedAmbiguousPrice } = buildLine(heard, {
      isPrinted,
      saved,
      ...(options.transcript === undefined ? {} : { transcript: options.transcript }),
      lineCount: heardLines.length,
    });
    if (promotedPerUnit) {
      promotedPerUnitHeardIndices.add(heardIndex);
    }
    if (forcedAmbiguousPrice) {
      forcedAmbiguousHeardIndices.add(heardIndex);
    }
    draft.lines.push(line);
    const lineIndex = draft.lines.length - 1;
    lineTargetByHeardIndex.set(heardIndex, { draftIndex, lineIndex, direction: heard.direction });
    const hasFutureDateOffset = documentDate === null && heard.dateOffset > 0;
    if (unclearFields.length > 0 || heard.confidence < LOW_CONFIDENCE || hasFutureDateOffset) {
      warnings.push({ ...buildWarning("UNCLEAR_READ"), draftIndex, lineIndex });
    }
  }

  for (const draft of drafts) {
    draft.total = draft.lines.reduce((sum, line) => sum + (line.lineTotal ?? 0), 0);
  }
  const hasUnclearDocument = applyPrintedTotal(drafts, document?.totalText ?? null);
  if (drafts.length > 0 && (hasUnclearDocument || (document?.date != null && documentDate === null))) {
    warnings.push({ ...buildWarning("UNCLEAR_READ"), draftIndex: 0, lineIndex: 0 });
  }
  addPayments(drafts, heardLines, draftIndexByKey, todayBusinessDate, warnings);
  const baseClarifications = buildClarifications(options.heardClarifications ?? [], lineTargetByHeardIndex, saved.categories ?? []);
  const clarifications = [
    ...baseClarifications,
    ...buildAmbiguousPriceClarifications(
      heardLines,
      drafts,
      lineTargetByHeardIndex,
      baseClarifications,
      promotedPerUnitHeardIndices,
      forcedAmbiguousHeardIndices,
    ),
    ...buildUnitConversionClarifications(drafts, saved.unitConversionsByKey),
  ];
  return { drafts, warnings, clarifications };
}

function buildAmbiguousPriceClarifications(
  heardLines: HeardLine[],
  drafts: Draft[],
  lineTargetByHeardIndex: Map<number, { draftIndex: number; lineIndex: number; direction: "IN" | "OUT" }>,
  existing: DraftClarification[],
  promotedPerUnitHeardIndices: Set<number>,
  forcedAmbiguousHeardIndices: Set<number>,
): DraftClarification[] {
  const result: DraftClarification[] = [];
  for (let heardIndex = 0; heardIndex < heardLines.length; heardIndex++) {
    const heard = heardLines[heardIndex] as HeardLine;
    const isForcedAmbiguous = forcedAmbiguousHeardIndices.has(heardIndex);
    if (!isForcedAmbiguous && (heard.priceAmbiguous !== true || promotedPerUnitHeardIndices.has(heardIndex))) continue;
    const target = lineTargetByHeardIndex.get(heardIndex);
    if (target === undefined) continue;
    if (existing.some((c) => c.draftIndex === target.draftIndex && c.lineIndex === target.lineIndex && c.field === "lineTotal")) {
      continue;
    }
    const line = drafts[target.draftIndex]?.lines[target.lineIndex];
    if (line === undefined || line.quantity === null || line.lineTotal === null || line.lineTotal <= 0) continue;
    if (toThousandths(line.quantity) <= 1000) continue;
    // Handle both amountText / forced-ambiguous total and fallback unitPriceText.
    const spokenAmount = isForcedAmbiguous || heard.unitPriceText === null ? line.lineTotal : line.unitPrice;
    if (spokenAmount === null || spokenAmount <= 0) continue;
    const perUnitTotal = computeLineTotal({ amount: null, quantity: line.quantity, unitPrice: spokenAmount });
    if (perUnitTotal === null || perUnitTotal === spokenAmount) continue;
    const unitLabel = line.unit ?? "satuan";
    const qtyText = line.unit === null ? line.quantity : `${line.quantity} ${line.unit}`;
    const itemText = line.itemName === null ? "" : ` ${line.itemName}`;
    const rpAmount = formatRupiahLabel(spokenAmount);
    const rpPerUnitTotal = formatRupiahLabel(perUnitTotal);
    result.push({
      draftIndex: target.draftIndex,
      lineIndex: target.lineIndex,
      field: "lineTotal",
      question: `${rpAmount} itu total ${qtyText}${itemText} atau harga per ${unitLabel}?`,
      options: [
        { label: `Total ${rpAmount}`, value: String(spokenAmount), categoryId: null },
        { label: `${rpAmount}/${unitLabel} (Total ${rpPerUnitTotal})`, value: String(perUnitTotal), categoryId: null },
      ],
    });
  }
  return result;
}

function formatRupiahLabel(amount: number): string {
  return `Rp ${Math.round(amount).toLocaleString("id-ID")}`;
}

function buildUnitConversionClarifications(
  drafts: Draft[],
  unitConversionsByKey?: Map<string, SavedUnitConversion>,
): DraftClarification[] {
  const result: DraftClarification[] = [];
  for (let draftIndex = 0; draftIndex < drafts.length; draftIndex++) {
    const draft = drafts[draftIndex] as Draft;
    for (let lineIndex = 0; lineIndex < draft.lines.length; lineIndex++) {
      const line = draft.lines[lineIndex] as DraftLine;
      if (line.itemName === null || line.unit === null) continue;
      if (line.proposedUnitConversion !== null) continue;
      const unitLower = line.unit.toLowerCase();
      if (!BUNDLE_UNIT_SET.has(unitLower)) continue;
      if (unitConversionsByKey?.has(unitConversionKey(line.itemName, unitLower))) continue;
      result.push({
        draftIndex,
        lineIndex,
        field: "unitConversion",
        question: `1 ${unitLower} ${line.itemName} isi berapa?`,
        options: [
          { label: "6 pcs", value: "6", categoryId: null },
          { label: "12 pcs", value: "12", categoryId: null },
          { label: "24 pcs", value: "24", categoryId: null },
        ],
      });
    }
  }
  return result;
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
function buildLine(
  heard: HeardLine,
  context: { isPrinted: boolean; saved: SavedRecords; transcript?: string; lineCount: number },
): { line: DraftLine; unclearFields: string[]; promotedPerUnit: boolean; forcedAmbiguousPrice: boolean } {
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
  const { savedUnit, strippedQuantityText } = extractSavedConversionUnit(
    itemName,
    savedItem?.unit ?? null,
    heard.quantityText,
    heard.unit,
    saved,
  );
  const quantityWithUnit =
    savedUnit !== null
      ? strippedQuantityText
      : combineQuantityAndUnit(heard.quantityText, heard.unit, heard.amountText);
  const heardTexts = moveMoneyToAmount({ quantityText: quantityWithUnit, amountText: heard.amountText });
  const { quantityText, amountText } = isPrinted ? heardTexts : moveBareNumberToQuantity(heardTexts);

  const quantity = convert(quantityText, parseQuantity, "quantity", unclearFields);
  let heardUnitPrice = convert(heard.unitPriceText, parseRupiah, "unitPrice", unclearFields);
  let amount = convert(amountText, parseRupiah, "amount", unclearFields);
  let promotedPerUnit = false;
  let forcedAmbiguousPrice = false;
  const harganyaCandidate = heardUnitPrice ?? amount;
  const resolvedHarganyaAmount =
    !isPrinted &&
    context.transcript !== undefined &&
    quantity !== null &&
    toThousandths(quantity.quantity) > 1000 &&
    harganyaCandidate !== null
      ? resolveAmbiguousHarganyaAmount({
          transcript: context.transcript,
          itemName,
          quantity: quantity.quantity,
          amount: harganyaCandidate,
          lineCount: context.lineCount,
        })
      : null;
  if (resolvedHarganyaAmount !== null) {
    heardUnitPrice = null;
    amount = resolvedHarganyaAmount;
    forcedAmbiguousPrice = true;
  } else if (
    !isPrinted &&
    context.transcript !== undefined &&
    heardUnitPrice === null &&
    amount !== null &&
    quantity !== null &&
    isSpokenPerUnitAmount({
      transcript: context.transcript,
      itemName,
      quantity: quantity.quantity,
      amount,
      lineCount: context.lineCount,
    })
  ) {
    heardUnitPrice = amount;
    amount = null;
    promotedPerUnit = true;
  }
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
  // Never copy the base pcs price onto a bundle unit line.
  const effectivePriceKind: PriceKind = heard.priceKind ?? (heard.direction === "IN" ? "SELL" : "BUY");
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
  } else if (
    resolvedUnit !== null &&
    BUNDLE_UNIT_SET.has(resolvedUnit.toLowerCase()) &&
    savedItem?.unit?.toLowerCase() !== resolvedUnit.toLowerCase()
  ) {
    savedUnitPrice = null;
  } else {
    const priceDirSavedItem =
      itemName === null ? undefined : saved.itemsByKey.get(savedItemKey(effectivePriceKind === "SELL" ? "IN" : "OUT", itemName));
    savedUnitPrice = priceDirSavedItem?.savedPrice ?? null;
  }
  // Spec §7.3: code fills prices from saved items/units when none was said.
  // If a model places an IN sale's "harga jual" into sellPriceText instead of
  // unitPriceText (e.g. Haiku on "jual es teh 4 gelas harga jual 5 ribu"),
  // promote it to the line's unitPrice and omit the redundant paired sellPrice.
  const parsedSellPrice = heard.sellPriceText == null ? null : parseRupiah(heard.sellPriceText);
  const effectiveHeardUnitPrice =
    heardUnitPrice ?? (heard.direction === "IN" && parsedSellPrice !== null ? parsedSellPrice : null);
  const sellPrice = heard.direction === "IN" ? null : parsedSellPrice;
  const unitPrice = effectiveHeardUnitPrice ?? savedUnitPrice;
  const proposedUnitConversion = resolveProposedUnitConversion(heard.proposedUnitConversion ?? null, itemName, saved);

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
    ...(sellPrice === null ? {} : { sellPrice }),
    proposedUnitConversion,
  };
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
  return { line, unclearFields, promotedPerUnit, forcedAmbiguousPrice };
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

function extractSavedConversionUnit(
  itemName: string | null,
  savedItemUnit: string | null,
  quantityText: string | null,
  heardUnit: string | null,
  saved: SavedRecords,
): { savedUnit: string | null; strippedQuantityText: string | null } {
  const savedBaseUnitLower = savedItemUnit?.trim().toLowerCase() ?? null;
  const hasSavedUnit = (unit: string): boolean =>
    (savedBaseUnitLower !== null && savedBaseUnitLower === unit) ||
    (itemName !== null && saved.unitConversionsByKey?.has(unitConversionKey(itemName, unit)) === true);

  if (savedBaseUnitLower === null && (itemName === null || saved.unitConversionsByKey === undefined || saved.unitConversionsByKey.size === 0)) {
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
    if (draft.total === 0) {
      // Nothing said about paying means paid in full once the owner fills in prices (F17).
      draft.paymentLabel = heard.paidText === null ? label : null;
      continue;
    }
    const paid = heard.paidText === null ? draft.total : parseRupiah(heard.paidText);
    if (paid === null) {
      warnings.push({ ...buildWarning("UNCLEAR_READ"), draftIndex, lineIndex: 0 });
    } else if (paid > 0) {
      draft.payments.push({
        date: draft.businessDate ?? todayBusinessDate,
        amount: paid,
        label,
      });
      if (paid >= draft.total) {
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
