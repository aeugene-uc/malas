import { normaliseName } from "./normaliseName.js";
import { parseRupiah } from "./numberWords.js";

// Code, not the model, decides what a spoken price means (#122, #1021):
// 1. Explicit per-unit markers ("harga 15 ribu", "masing-masing 40 ribu", "@ 15 ribu",
//    "18 ribu satunya", "7 ribu per kilo") always read as the unit price.
// 2. Explicit total words ("total", "semuanya", "aja", and "jadi" right before the amount
//    in a new read) keep the amount as the line total.
// 3. "harganya X", or a bare X, after a quantity above 1 is ambiguous: the caller fills
//    the line and asks satuan or total, even if the model pre-multiplied qty * X.

type SpokenUnitPriceOptions = {
  transcript: string;
  itemName: string | null;
  quantity: string | null;
  unit: string | null;
  amount: number;
  lineCount: number;
};

// In a correction to an open draft "jadi" means "becomes" ("harganya jadi 20 ribu"), so
// it marks a total only in a new read ("5 gelas jadi 75 ribu").
type AmbiguousAmountOptions = SpokenUnitPriceOptions & { isRevision: boolean };

type Token = { text: string; start: number; end: number };

type MatchRule = {
  minQtyExclusive: number;
  matchesAmount: (parsed: number, numericQty: number, targetAmount: number) => boolean;
  // Returns the character offset where the owning clause ends (marker start or span start),
  // or null if the surrounding text does not match this rule.
  findMarkerStart: (before: string, after: string, spanStart: number) => number | null;
};

const TOTAL_AFTER_RE = /^(?:aja|saja|total|totalnya|semua|semuanya|keseluruhan)\b/;
const TOTAL_BEFORE_RE = /(?:^|[\s,;:])(?:total|totalnya|jumlah|jumlahnya|semua|semuanya|keseluruhan)(?:\s+harga(?:nya)?)?(?:\s+jadi)?\s*(?:rp\.?\s*)?$/;
const HARGA_TOTAL_BEFORE_RE = /(?:^|[\s,;:])harga\s+(?:total|semua|semuanya|keseluruhan)$/;
const PREFIX_UNIT_MARKER_RE =
  /(?:^|[\s,;:])(harga(?:\s+(?:satuan|jual|beli|modal|ecer|eceran|per\s+[a-z]+))?|masing[- ]masing|satunya|sebiji|sebuah|per(?:\s+[a-z]+)?|@)\s*(?:rp\.?\s*)?$/;
const HARGANYA_BEFORE_RE = /(?:^|[\s,;:])harganya(?:\s+jadi)?\s*(?:rp\.?\s*)?$/;
const JADI_BEFORE_RE = /(?:^|[\s,;:])jadi\s*(?:rp\.?\s*)?$/;
// A future selling price said during a purchase ("jualnya 15 ribu") belongs to sellPrice.
const OTHER_PRICE_BEFORE_RE = /(?:^|[\s,;:])(?:jualnya|belinya|modalnya)\s*(?:rp\.?\s*)?$/;
const SUFFIX_UNIT_MARKER_RE = /^(?:per\s+[a-z]+|satunya|sebiji|sebuah|satuan|masing[- ]masing)\b/;
const TRAILING_MULTIPLIER_RE = /^(?:ribu|rb|k|juta|jt|rupiah)\b/;

export function isSpokenPerUnitAmount(options: SpokenUnitPriceOptions): boolean {
  return (
    findMatchingSpokenAmount(options, {
      minQtyExclusive: 0,
      matchesAmount: (parsed, _qty, target) => parsed === target,
      findMarkerStart: (before, after, spanStart) => {
        if (TOTAL_AFTER_RE.test(after) || TOTAL_BEFORE_RE.test(before) || HARGA_TOTAL_BEFORE_RE.test(before)) {
          return null;
        }
        const prefixMatch = before.match(PREFIX_UNIT_MARKER_RE);
        const suffixMatch = after.match(SUFFIX_UNIT_MARKER_RE);
        if (prefixMatch === null && suffixMatch === null) {
          return null;
        }
        return prefixMatch !== null && prefixMatch.index !== undefined
          ? prefixMatch.index + (prefixMatch[0].length - prefixMatch[0].trimStart().length)
          : spanStart;
      },
    }) !== null
  );
}

const PER_UNIT_BEFORE_RE = /(?:^|[\s,;:])(?:per\s+([a-z]+)|se(biji|buah))\s*(?:rp\.?\s*)?$/;
const PER_UNIT_AFTER_RE = /^(?:per\s+([a-z]+)|se(kilo|kg|ons|liter|lusin|biji|buah))\b/;

// The unit in "18 ribu per ons", "per kilo 16 ribu" or "2 ribu sebiji", which
// can differ from the unit of the quantity.
export function findPricedUnit(options: Pick<SpokenUnitPriceOptions, "transcript" | "itemName" | "amount" | "lineCount">): string | null {
  let pricedUnit: string | null = null;
  findMatchingSpokenAmount(
    { ...options, quantity: "1", unit: null },
    {
      minQtyExclusive: 0,
      matchesAmount: (parsed, _qty, target) => parsed === target,
      findMarkerStart: (before, after, spanStart) => {
        const beforeMatch = before.match(PER_UNIT_BEFORE_RE);
        pricedUnit = readPricedUnitWord(after) ?? beforeMatch?.[1]?.replace(/nya$/, "") ?? beforeMatch?.[2] ?? null;
        return pricedUnit === null ? null : spanStart;
      },
    },
  );
  return pricedUnit;
}

// "per botolnya" and "sebiji" name the botol and the biji.
function readPricedUnitWord(textAfterPrice: string): string | null {
  const match = textAfterPrice.match(PER_UNIT_AFTER_RE);
  return (match?.[1] ?? match?.[2])?.replace(/nya$/, "") ?? null;
}

// True when the transcript says the amount is the whole line ("25 ribu aja",
// "totalnya 50 ribu", "5 gelas jadi 75 ribu" in a new read).
export function isSpokenTotalAmount(options: AmbiguousAmountOptions): boolean {
  return (
    findMatchingSpokenAmount(options, {
      minQtyExclusive: 0,
      matchesAmount: (parsed, _qty, target) => parsed === target,
      findMarkerStart: (before, after, spanStart) =>
        isTotalMarked({ before, after, isRevision: options.isRevision }) ? spanStart : null,
    }) !== null
  );
}

const HARGA_BEFORE_RE = /(?:^|[\s,;:])harga(?:\s+(?:jual|beli|modal|ecer|eceran))?\s*(?:rp\.?\s*)?$/;

// True for "harga X" with no other word that says what X prices. Below one unit
// ("setengah kilo harga 8 ribu") that can mean a kilo or the half kilo.
export function isHargaOnlyAmount(options: SpokenUnitPriceOptions): boolean {
  return (
    findMatchingSpokenAmount(options, {
      minQtyExclusive: 0,
      matchesAmount: (parsed, _qty, target) => parsed === target,
      findMarkerStart: (before, after, spanStart) =>
        HARGA_BEFORE_RE.test(before) && !SUFFIX_UNIT_MARKER_RE.test(after) && !TOTAL_AFTER_RE.test(after) ? spanStart : null,
    }) !== null
  );
}

// "satunya", "masing-masing" or "@": the price of each one, without saying each what.
const EACH_BEFORE_RE = /(?:^|[\s,;:])(?:masing[- ]masing|satunya|harga\s+satuan|@)\s*(?:rp\.?\s*)?$/;
const EACH_AFTER_RE = /^(?:satunya|satuan|masing[- ]masing)\b/;

export function isSpokenEachAmount(options: SpokenUnitPriceOptions): boolean {
  return (
    findMatchingSpokenAmount(options, {
      minQtyExclusive: 0,
      matchesAmount: (parsed, _qty, target) => parsed === target,
      findMarkerStart: (before, after, spanStart) => (EACH_BEFORE_RE.test(before) || EACH_AFTER_RE.test(after) ? spanStart : null),
    }) !== null
  );
}

// Returns the spoken figure X when a quantity is followed by "harganya X" or a bare X
// with no satuan or total word, even if the model pre-multiplied qty * X.
export function resolveAmbiguousSpokenAmount(options: AmbiguousAmountOptions): number | null {
  return findMatchingSpokenAmount(options, {
    minQtyExclusive: 0,
    matchesAmount: (parsed, qty, target) => parsed === target || Math.round(qty * parsed) === target,
    findMarkerStart: (before, after, spanStart) => {
      if (SUFFIX_UNIT_MARKER_RE.test(after) || isTotalMarked({ before, after, isRevision: options.isRevision })) {
        return null;
      }
      const harganyaMatch = before.match(HARGANYA_BEFORE_RE);
      if (harganyaMatch !== null && harganyaMatch.index !== undefined) {
        return harganyaMatch.index + (harganyaMatch[0].length - harganyaMatch[0].trimStart().length);
      }
      if (PREFIX_UNIT_MARKER_RE.test(before) || OTHER_PRICE_BEFORE_RE.test(before)) {
        return null;
      }
      return spanStart;
    },
  });
}

const BARE_CORRECTION_RE =
  /^(harganya|harga)?\s*(?:jadi\s+)?(.+?)\s*(per\s+[a-z]+|se(?:kilo|kg|ons|liter|lusin|biji|buah)|satunya|masing[- ]masing|aja|saja|total|totalnya|semuanya)?\s*[.!]?$/;
const MIN_CORRECTION_PRICE = 500;

// A correction that is only a price ("harganya 20 ribu", "harganya jadi 20 ribu
// per dus"), naming no item, and how to read it (#1021 rule 5). pricedUnit is
// the botol in "3 ribu per botol", which can differ from the line's dus.
// "each" is "satunya", which does not say each what.
export type SpokenReading = "unit" | "each" | "total" | "ambiguous";
export type BareCorrectionPrice = { amount: number; reading: SpokenReading; pricedUnit: string | null };

export function readBareCorrectionPrice(transcript: string): BareCorrectionPrice | null {
  const match = transcript.trim().toLowerCase().match(BARE_CORRECTION_RE);
  const amountText = match?.[2];
  if (match === null || amountText === undefined) {
    return null;
  }
  const amount = parseRupiah(amountText);
  if (amount === null || amount < MIN_CORRECTION_PRICE) {
    return null;
  }
  const qualifier = match[3] ?? null;
  if (qualifier === null) {
    // Rule 2: "harga X" is the price of one unit; "harganya X" is ambiguous.
    return { amount, reading: match[1] === "harga" ? "unit" : "ambiguous", pricedUnit: null };
  }
  const pricedUnit = readPricedUnitWord(qualifier);
  const reading = pricedUnit !== null ? "unit" : EACH_AFTER_RE.test(qualifier) ? "each" : "total";
  return { amount, reading, pricedUnit };
}

function isTotalMarked(options: { before: string; after: string; isRevision: boolean }): boolean {
  const { before, after, isRevision } = options;
  if (TOTAL_AFTER_RE.test(after) || TOTAL_BEFORE_RE.test(before) || HARGA_TOTAL_BEFORE_RE.test(before)) {
    return true;
  }
  return !isRevision && JADI_BEFORE_RE.test(before) && !HARGANYA_BEFORE_RE.test(before);
}

// The clause a spoken amount sits in, from the last "terus", "dan" or comma up to the
// amount, or null when the amount is not in the transcript.
export function findPriceClause(transcript: string, amount: number): string | null {
  const lower = transcript.toLowerCase();
  const tokens = tokenize(lower);
  for (let i = 0; i < tokens.length; i++) {
    for (let len = Math.min(6, tokens.length - i); len >= 1; len--) {
      const start = tokens[i]!.start;
      const end = tokens[i + len - 1]!.end;
      const rawSpan = lower.slice(start, end).replace(/^[.,;:]+|[.,;:]+$/g, "");
      if (rawSpan === "" || rawSpan === "@" || TRAILING_MULTIPLIER_RE.test(lower.slice(end).trimStart())) {
        continue;
      }
      if (parseRupiah(rawSpan) === amount && !isTailOfAmount({ lower, tokens, index: i, parsed: amount })) {
        return extractOwningClause(lower, start);
      }
    }
  }
  return null;
}

function findMatchingSpokenAmount(options: SpokenUnitPriceOptions, rule: MatchRule): number | null {
  const { transcript, itemName, quantity, unit, amount, lineCount } = options;
  if (quantity === null || amount <= 0) {
    return null;
  }
  const numericQty = Number(quantity);
  if (!Number.isFinite(numericQty) || numericQty <= rule.minQtyExclusive) {
    return null;
  }
  const lower = transcript.toLowerCase();
  const tokens = tokenize(lower);
  if (tokens.length === 0) {
    return null;
  }

  for (let i = 0; i < tokens.length; i++) {
    for (let len = Math.min(6, tokens.length - i); len >= 1; len--) {
      const start = tokens[i]!.start;
      const end = tokens[i + len - 1]!.end;
      const rawSpan = lower.slice(start, end).replace(/^[.,;:]+|[.,;:]+$/g, "");
      if (rawSpan === "" || rawSpan === "@") {
        continue;
      }
      const after = lower.slice(end).trimStart();
      // Do not match a prefix like "15" when "ribu" follows immediately.
      if (TRAILING_MULTIPLIER_RE.test(after)) {
        continue;
      }
      const parsed = parseRupiah(rawSpan);
      if (parsed === null || parsed <= 0 || isTailOfAmount({ lower, tokens, index: i, parsed }) || !rule.matchesAmount(parsed, numericQty, amount)) {
        continue;
      }
      const before = lower.slice(0, start).trimEnd();
      const markerStart = rule.findMarkerStart(before, after, start);
      if (markerStart === null) {
        continue;
      }
      // A correction often starts with the price ("harganya jadi 20 ribu"), so its
      // clause is empty; that only identifies the line when there is one.
      const clause = extractOwningClause(lower, markerStart);
      if (lineCount <= 1 || (clause !== "" && clauseMatchesLine({ clause, itemName, quantity, unit }))) {
        return parsed;
      }
    }
  }
  return null;
}

// The end of a spoken price is not another price: "ribu" in "15 ribu" reads as
// 1.000 and "lima ribu" in "dua puluh lima ribu" as 5.000, and a quantity times
// that can equal the real price.
function isTailOfAmount(options: { lower: string; tokens: Token[]; index: number; parsed: number }): boolean {
  const { lower, tokens, index, parsed } = options;
  const token = tokens[index]!;
  const previous = tokens[index - 1];
  if (previous === undefined || lower.slice(previous.end, token.start).trim() !== "") {
    return false;
  }
  if (TRAILING_MULTIPLIER_RE.test(token.text) || previous.text === "puluh" || previous.text === "ratus") {
    return true;
  }
  // "1 juta 200 ribu" is one price, "25 ribu 30 ribu" is two.
  return TRAILING_MULTIPLIER_RE.test(previous.text) && parsed < (parseRupiah(previous.text) ?? 0);
}

function tokenize(text: string): Token[] {
  const result: Token[] = [];
  for (const match of text.matchAll(/@|[^\s,;:@]+/g)) {
    if (match.index !== undefined) {
      result.push({ text: match[0], start: match.index, end: match.index + match[0].length });
    }
  }
  return result;
}

function extractOwningClause(lower: string, upToIndex: number): string {
  const prefix = lower.slice(0, upToIndex).trimEnd();
  if (prefix === "") {
    return "";
  }
  const boundaries = [...prefix.matchAll(/[,;]|\b(?:dan|sama|terus)\b/g)];
  if (boundaries.length === 0) {
    return prefix;
  }
  const last = boundaries[boundaries.length - 1]!;
  const afterLast = prefix.slice(last.index! + last[0].length).trim();
  if (afterLast !== "") {
    return afterLast;
  }
  // Handle pauses like "jual kopi susu 20 gelas, 18 ribu satunya" or
  // "beli gula 2 kilo, harganya 30 ribu" where a comma sits right before the price/marker.
  const prevEnd = boundaries.length >= 2 ? boundaries[boundaries.length - 2]!.index! + boundaries[boundaries.length - 2]![0].length : 0;
  return prefix.slice(prevEnd, last.index!).trim();
}

// A later clause often names only the quantity and unit ("terus aku jual 2 botol
// harganya 3 ribu" for Aqua), so that matches too.
function clauseMatchesLine(options: { clause: string; itemName: string | null; quantity: string; unit: string | null }): boolean {
  const { clause, itemName, quantity, unit } = options;
  const normClause = normaliseName(clause);
  if (itemName !== null) {
    const normItem = normaliseName(itemName);
    if (normItem !== "" && normClause.includes(normItem)) {
      return true;
    }
    const words = normItem.split(" ").filter((word) => word.length >= 3);
    if (words.some((word) => normClause.includes(word))) {
      return true;
    }
  }
  const escapedQty = escapeRegExp(quantity.toLowerCase());
  if (itemName === null) {
    return new RegExp(`(?:^|[^0-9a-z])${escapedQty}(?:$|[^0-9a-z])`).test(normClause);
  }
  if (unit === null) {
    return false;
  }
  return new RegExp(`(?:^|[^0-9a-z])${escapedQty}\\s*${escapeRegExp(unit.toLowerCase())}(?:$|[^0-9a-z])`).test(normClause);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
