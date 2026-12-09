import { normaliseName } from "./normaliseName.js";
import { parseRupiah } from "./numberWords.js";

// Deterministic code rule (#122): when the owner speaks a quantity followed by
// an explicit per-unit price marker ("harga 15 ribu", "harga jual 5 ribu",
// "harga beli 16 ribu", "masing-masing 40 ribu", "@ 15 ribu", "18 ribu satunya",
// "7 ribu per kilo"), read that rupiah figure as unitPrice even if the model
// placed it into amountText instead of unitPriceText.

type SpokenUnitPriceOptions = {
  transcript: string;
  itemName: string | null;
  quantity: string | null;
  amount: number;
  lineCount: number;
};

type Token = { text: string; start: number; end: number };

const TOTAL_AFTER_RE = /^(?:aja|saja|total|totalnya|semua|semuanya|keseluruhan)\b/;
const TOTAL_BEFORE_RE = /(?:^|[\s,;:])(?:total|totalnya|jumlah|semua|semuanya|keseluruhan)(?:\s+harga(?:nya)?)?$/;
const HARGA_TOTAL_BEFORE_RE = /(?:^|[\s,;:])harga\s+(?:total|semua|semuanya|keseluruhan)$/;
const PREFIX_UNIT_MARKER_RE =
  /(?:^|[\s,;:])(harga(?:\s+(?:satuan|jual|beli|modal|ecer|eceran|per\s+[a-z]+))?|masing[- ]masing|satunya|sebiji|per(?:\s+[a-z]+)?|@)\s*(?:rp\.?\s*)?$/;
const HARGANYA_BEFORE_RE = /(?:^|[\s,;:])harganya\s*(?:rp\.?\s*)?$/;
const SUFFIX_UNIT_MARKER_RE = /^(?:per\s+[a-z]+|satunya|sebiji|satuan|masing[- ]masing)\b/;
const TRAILING_MULTIPLIER_RE = /^(?:ribu|rb|k|juta|jt|rupiah)\b/;

export function isSpokenPerUnitAmount(options: SpokenUnitPriceOptions): boolean {
  const { transcript, itemName, quantity, amount, lineCount } = options;
  if (quantity === null || amount <= 0) {
    return false;
  }
  const numericQty = Number(quantity);
  if (!Number.isFinite(numericQty) || numericQty <= 0) {
    return false;
  }
  const lower = transcript.toLowerCase();
  const tokens = tokenize(lower);
  if (tokens.length === 0) {
    return false;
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
      if (parsed !== amount) {
        continue;
      }
      const before = lower.slice(0, start).trimEnd();
      if (TOTAL_AFTER_RE.test(after) || TOTAL_BEFORE_RE.test(before) || HARGA_TOTAL_BEFORE_RE.test(before)) {
        continue;
      }
      const prefixMatch = before.match(PREFIX_UNIT_MARKER_RE);
      const suffixMatch = after.match(SUFFIX_UNIT_MARKER_RE);
      if (prefixMatch === null && suffixMatch === null) {
        continue;
      }
      const markerStart =
        prefixMatch !== null && prefixMatch.index !== undefined
          ? prefixMatch.index + (prefixMatch[0].length - prefixMatch[0].trimStart().length)
          : start;
      const clause = extractOwningClause(lower, markerStart);
      if (clause === "") {
        continue;
      }
      if (lineCount <= 1) {
        return true;
      }
      if (clauseMatchesLine(clause, itemName, quantity)) {
        return true;
      }
    }
  }
  return false;
}

// Deterministic code rule (#122 / #965): when the owner says "harganya X" after
// a quantity > 1 without an explicit total or per-unit qualifier (e.g.
// "beli gula 2 kilo, harganya 30 ribu"), treat X as ambiguous regardless of
// whether the model placed it in unitPriceText or amountText.
export function isSpokenAmbiguousHarganyaAmount(options: SpokenUnitPriceOptions): boolean {
  const { transcript, itemName, quantity, amount, lineCount } = options;
  if (quantity === null || amount <= 0) {
    return false;
  }
  const numericQty = Number(quantity);
  if (!Number.isFinite(numericQty) || numericQty <= 1) {
    return false;
  }
  const lower = transcript.toLowerCase();
  const tokens = tokenize(lower);
  if (tokens.length === 0) {
    return false;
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
      if (TRAILING_MULTIPLIER_RE.test(after)) {
        continue;
      }
      const parsed = parseRupiah(rawSpan);
      if (parsed !== amount) {
        continue;
      }
      const before = lower.slice(0, start).trimEnd();
      if (TOTAL_AFTER_RE.test(after) || TOTAL_BEFORE_RE.test(before) || SUFFIX_UNIT_MARKER_RE.test(after)) {
        continue;
      }
      const harganyaMatch = before.match(HARGANYA_BEFORE_RE);
      if (harganyaMatch === null || harganyaMatch.index === undefined) {
        continue;
      }
      const markerStart = harganyaMatch.index + (harganyaMatch[0].length - harganyaMatch[0].trimStart().length);
      const clause = extractOwningClause(lower, markerStart);
      if (clause === "") {
        continue;
      }
      if (lineCount <= 1 || clauseMatchesLine(clause, itemName, quantity)) {
        return true;
      }
    }
  }
  return false;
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
  // "jual kopi susu 5 gelas, harganya 15 ribu" where a comma sits right before the price/marker.
  const prevEnd = boundaries.length >= 2 ? boundaries[boundaries.length - 2]!.index! + boundaries[boundaries.length - 2]![0].length : 0;
  return prefix.slice(prevEnd, last.index!).trim();
}

function clauseMatchesLine(clause: string, itemName: string | null, quantity: string): boolean {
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
    return false;
  }
  const escapedQty = quantity.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^0-9a-z])${escapedQty}(?:$|[^0-9a-z])`).test(normClause);
}
