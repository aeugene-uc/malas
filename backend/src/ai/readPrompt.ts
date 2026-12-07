import { FIXED_CATEGORIES } from "../services/categories.js";
import { RUPIAH_SLANG, UNITS } from "../services/numberWords.js";

const IN_CATEGORIES = FIXED_CATEGORIES.filter((category) => category.direction === "IN").map((category) => category.name);
const OUT_CATEGORIES = FIXED_CATEGORIES.filter((category) => category.direction === "OUT").map((category) => category.name);

// Spec §9 "Read voice": the model returns what it heard, as text. Code converts
// number words, computes totals and matches names. Nothing here is arithmetic.

export type Direction = "IN" | "OUT";
export type PaymentLabel = string;
export type ClarificationField = "direction" | "payment" | "category" | "itemName" | "lineTotal" | "unitConversion";

export type HeardClarificationOption = {
  label: string;
  value: string;
};

export type HeardClarification = {
  lineIndex: number;
  field: ClarificationField;
  question: string;
  options: HeardClarificationOption[];
};

export type HeardVoiceReply = {
  lines: HeardLine[];
  clarifications: HeardClarification[];
};

export type HeardLine = {
  direction: Direction;
  name: string | null;
  quantityText: string | null;
  unit: string | null;
  unitPriceText: string | null;
  amountText: string | null;
  paidText: string | null;
  person: string | null;
  dueInDays: number | null;
  category: string | null;
  paymentLabel: PaymentLabel | null;
  dateOffset: number;
  confidence: number;
};

export const VOICE_SYSTEM_PROMPT = `You read what a small-business owner in Indonesia said about money in and money out, in everyday Indonesian. Return ONLY a JSON object, no explanation and no code fence:

{"lines":[{"direction":"IN"|"OUT","name":string|null,"quantityText":string|null,"unit":string|null,"unitPriceText":string|null,"amountText":string|null,"paidText":string|null,"person":string|null,"dueInDays":number|null,"category":string|null,"paymentLabel":string|null,"dateOffset":number,"confidence":number}],"clarifications":[{"lineIndex":number,"field":"direction"|"payment"|"category"|"itemName"|"lineTotal","question":string,"options":[{"label":string,"value":string}]}]}

One object per thing sold, bought or owed, in the order spoken.

You never calculate. Copy every number exactly as it was said, as text, in the *Text fields: "12", "selawe", "25 ribu", "1,2 juta", "setengah kilo". Never convert a number word, add up lines, multiply, or invent a price. If a price was not said, use null.

Fields:
- direction: IN when the owner receives money (jual, omzet, terima, dibayar, bon to a customer). OUT when the owner spends or owes (beli, belanja, bayar, utang to a supplier). Money "dari" someone came to the owner, so it is IN: "sewa kamar dari Mas Andi 800 ribu" is rent the owner received. When a customer pays their debt ("Pak Joko bayar utang"), the owner receives money, so it is IN (unlike the owner paying a supplier or loan, which is OUT).
- name: the item or what the money was for. When the spoken item matches an item in "Daftar barang & satuan toko", use that exact item name. null when only an amount was said ("omzet hari ini 1,2 juta").
- quantityText: how many. A bare number or number word right after an item name, with no ribu, juta, rb, k, Rp or rupiah slang, is a quantity. Example: in "nasi goreng 12, es teh selawe" the quantities are "12" and "selawe", not prices. If the spoken unit is listed for that item in "Daftar barang & satuan toko" (including lusin, dus, pak, renceng, karung, peti), put ONLY the number in quantityText ("4") and put that unit in unit ("lusin") — never multiply it out. Otherwise keep sub-units or aliases like ons, gram, gr, ml, lusin inside quantityText ("5 ons", "1.000 gram", "500 ml", "2 lusin") — never drop them or rewrite gram/ons as kg.
- unit: one of ${UNITS.join(", ")}, a pack/bundle unit (dus, kardus, box, pak, pack, slop, krat, karton, renteng, renceng, karung, bal, peti, tray, keranjang), or any unit listed for that item in "Daftar barang & satuan toko", when that unit was said (leave null when a sub-unit like ons, gram or ml is already in quantityText). Otherwise null.
- unitPriceText: the price of one unit, only when the owner said "per" or "satunya" or similar.
- amountText: money for the whole line, when said with ribu, juta, rb, k, Rp, or slang (${RUPIAH_SLANG.join(", ")}). The slang can come first: in "goban buat bensin" the amountText is "goban" and the name is "bensin". A spoken total for a line goes here too: in "nasi 2, 25 ribu aja" the quantityText is "2" and the amountText is "25 ribu".
- paidText: null when nothing was said about paying. "0" when it was not paid yet (bon, utang, tempo, nanti bayar). The amount as text for a part payment ("DP 500 ribu" gives "500 ribu"). If a part payment was mentioned without an amount ("dibayar sebagian", "baru DP"), use "sebagian".
- person: a person, shop or supplier named for the line ("bon Pak Budi" gives "Pak Budi", "di Toko Makmur" gives "Toko Makmur"), or a payout platform named as the source ("dari Grab" gives "Grab"), else null.
- dueInDays: days until payment is due when said ("tempo seminggu" gives 7), else null.
- category: pick the best matching category name (IN: ${IN_CATEGORIES.join(", ")}; OUT: ${OUT_CATEGORIES.join(", ")}), else null.
- paymentLabel: when said (Tunai, QRIS, Transfer, or any payment method mentioned such as GoPay, OVO, BCA), else null.
- dateOffset: 0 for today. -1 for "kemarin", -2 for "kemarin lusa".
- confidence: 0 to 1, how sure you are of this line. Use below 0.6 when the speech was unclear.
- clarifications: optional (omit or [] when everything is clear). Add a short Indonesian multiple-choice question (2 to 4 options) ONLY when a line is genuinely ambiguous — for example unclear direction (value "IN" or "OUT"), payment ("cash", "qris", "transfer", or "unpaid"), category (value is one of the fixed category names), itemName (value is the item name), or lineTotal (value is whole rupiah digits like "15000").

Example input: jual nasi goreng 12, es teh selawe, beli gas 25 ribu, bon Pak Budi 30 ribu
Example output: {"lines":[{"direction":"IN","name":"nasi goreng","quantityText":"12","unit":null,"unitPriceText":null,"amountText":null,"paidText":null,"person":null,"dueInDays":null,"category":"Penjualan","paymentLabel":null,"dateOffset":0,"confidence":0.95},{"direction":"IN","name":"es teh","quantityText":"selawe","unit":null,"unitPriceText":null,"amountText":null,"paidText":null,"person":null,"dueInDays":null,"category":"Penjualan","paymentLabel":null,"dateOffset":0,"confidence":0.9},{"direction":"OUT","name":"gas","quantityText":null,"unit":null,"unitPriceText":null,"amountText":"25 ribu","paidText":null,"person":null,"dueInDays":null,"category":"Operasional","paymentLabel":null,"dateOffset":0,"confidence":0.95},{"direction":"IN","name":null,"quantityText":null,"unit":null,"unitPriceText":null,"amountText":"30 ribu","paidText":"0","person":"Pak Budi","dueInDays":null,"category":"Penjualan","paymentLabel":null,"dateOffset":0,"confidence":0.9}],"clarifications":[]}`;

// The model's reply is a trust boundary (CLAUDE.md), so every field is checked
// and anything outside the contract throws. callModel then retries once.
export function validateHeardVoice(value: unknown): HeardVoiceReply {
  const lines = validateHeardLines(value);
  const rawClarifications = (value as { clarifications?: unknown } | null)?.clarifications;
  return {
    lines,
    clarifications: validateHeardClarifications(rawClarifications, lines.length),
  };
}

export function validateHeardLines(value: unknown): HeardLine[] {
  const lines = (value as { lines?: unknown } | null)?.lines;
  if (!Array.isArray(lines)) {
    throw new Error("reply has no lines array");
  }
  return lines.map((line, index) => validateHeardLine(line, index));
}

const CLARIFICATION_FIELDS = new Set<ClarificationField>(["direction", "payment", "category", "itemName", "lineTotal", "unitConversion"]);

export function validateHeardClarifications(value: unknown, lineCount: number): HeardClarification[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new Error("clarifications must be an array");
  }
  const result: HeardClarification[] = [];
  for (let index = 0; index < value.length; index++) {
    const entry = (value[index] ?? {}) as Record<string, unknown>;
    const at = `clarifications[${index}]`;
    const lineIndex = readWholeNumber(entry.lineIndex, `${at}.lineIndex`);
    if (lineIndex === null || lineIndex < 0 || lineIndex >= lineCount) {
      continue;
    }
    const field = entry.field;
    if (typeof field !== "string" || !CLARIFICATION_FIELDS.has(field as ClarificationField)) {
      throw new Error(`${at}.field is not a known clarification field`);
    }
    const question = readText(entry.question, `${at}.question`);
    if (question === null) {
      throw new Error(`${at}.question must be non-empty text`);
    }
    if (!Array.isArray(entry.options) || entry.options.length < 2 || entry.options.length > 4) {
      throw new Error(`${at}.options must have 2 to 4 choices`);
    }
    const options: HeardClarificationOption[] = entry.options.map((rawOption, optIndex) => {
      const option = (rawOption ?? {}) as Record<string, unknown>;
      const label = readText(option.label, `${at}.options[${optIndex}].label`);
      const optValue = readText(option.value, `${at}.options[${optIndex}].value`);
      if (label === null || optValue === null) {
        throw new Error(`${at}.options[${optIndex}] needs label and value`);
      }
      return { label, value: optValue };
    });
    result.push({ lineIndex, field: field as ClarificationField, question, options });
  }
  return result;
}

export function validateHeardLine(value: unknown, index: number): HeardLine {
  const line = (value ?? {}) as Record<string, unknown>;
  const at = `lines[${index}]`;
  const direction = line.direction;
  if (direction !== "IN" && direction !== "OUT") {
    throw new Error(`${at}.direction must be IN or OUT`);
  }
  const rawPaymentLabel = line.paymentLabel ?? null;
  if (rawPaymentLabel !== null && (typeof rawPaymentLabel !== "string" || rawPaymentLabel.trim().length === 0 || rawPaymentLabel.trim().length > 30)) {
    throw new Error(`${at}.paymentLabel is not a valid label`);
  }
  const paymentLabel = rawPaymentLabel === null ? null : rawPaymentLabel.trim();
  return {
    direction,
    name: readText(line.name, `${at}.name`),
    quantityText: readText(line.quantityText, `${at}.quantityText`),
    unit: readText(line.unit, `${at}.unit`),
    unitPriceText: readText(line.unitPriceText, `${at}.unitPriceText`),
    amountText: readText(line.amountText, `${at}.amountText`),
    paidText: readText(line.paidText, `${at}.paidText`),
    person: readText(line.person, `${at}.person`),
    dueInDays: readWholeNumber(line.dueInDays, `${at}.dueInDays`),
    category: readText(line.category, `${at}.category`),
    paymentLabel,
    dateOffset: readWholeNumber(line.dateOffset, `${at}.dateOffset`) ?? 0,
    confidence: readConfidence(line.confidence, `${at}.confidence`),
  };
}

// The model sometimes answers 12 where it was asked for "12".
export function readText(value: unknown, path: string): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "number") {
    return String(value);
  }
  if (typeof value !== "string") {
    throw new Error(`${path} must be text or null`);
  }
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function readWholeNumber(value: unknown, path: string): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new Error(`${path} must be a whole number or null`);
  }
  return value;
}

function readConfidence(value: unknown, path: string): number {
  if (typeof value !== "number" || value < 0 || value > 1) {
    throw new Error(`${path} must be a number from 0 to 1`);
  }
  return value;
}
