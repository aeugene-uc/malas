import { FIXED_CATEGORIES } from "../services/categories.js";
import { RUPIAH_SLANG, UNITS } from "../services/numberWords.js";

const IN_CATEGORIES = FIXED_CATEGORIES.filter((category) => category.direction === "IN").map((category) => category.name);
const OUT_CATEGORIES = FIXED_CATEGORIES.filter((category) => category.direction === "OUT").map((category) => category.name);

// Spec §9 "Read voice": the model returns what it heard, as text. Code converts
// number words, computes totals and matches names. Nothing here is arithmetic.

export type Direction = "IN" | "OUT";
export type PriceKind = "SELL" | "BUY";
export type PaymentLabel = string;
export type ClarificationField = "direction" | "payment" | "category" | "itemName" | "lineTotal" | "unitConversion";

export type ProposedUnitConversion = {
  unit: string;
  equals: number;
  baseUnit: string;
};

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
  spokenName?: string | null;
  quantityText: string | null;
  unit: string | null;
  unitPriceText: string | null;
  amountText: string | null;
  priceKind: PriceKind | null;
  sellPriceText?: string | null;
  proposedUnitConversion: ProposedUnitConversion | null;
  priceAmbiguous?: boolean;
  paidText: string | null;
  person: string | null;
  dueInDays: number | null;
  category: string | null;
  paymentLabel: PaymentLabel | null;
  dateOffset: number;
  confidence: number;
};

export const VOICE_SYSTEM_PROMPT = `You read what a small-business owner in Indonesia said about money in and money out, in everyday Indonesian. Return ONLY a JSON object, no explanation and no code fence:

{"lines":[{"direction":"IN"|"OUT","name":string|null,"spokenName":string|null,"quantityText":string|null,"unit":string|null,"unitPriceText":string|null,"amountText":string|null,"priceKind":"SELL"|"BUY"|null,"sellPriceText":string|null,"proposedUnitConversion":{"unit":string,"equals":number,"baseUnit":string}|null,"priceAmbiguous":boolean,"paidText":string|null,"person":string|null,"dueInDays":number|null,"category":string|null,"paymentLabel":string|null,"dateOffset":number,"confidence":number}],"clarifications":[{"lineIndex":number,"field":"direction"|"payment"|"category"|"itemName"|"lineTotal"|"unitConversion","question":string,"options":[{"label":string,"value":string}]}]}

One object per thing sold, bought or owed, in the order spoken.

You never calculate. Copy every number exactly as it was said, as text, in the *Text fields: "12", "selawe", "25 ribu", "1,2 juta", "setengah kilo". Never convert a number word, add up lines, multiply, or invent a price. If a price was not said, use null.

Fields:
- direction: IN when the owner receives money (jual, omzet, terima, dibayar, bon to a customer, or a named customer buying from the owner like "Pak Budi beli es teh 3 gelas"). OUT when the owner spends or owes (beli, belanja, kulakan, bayar, utang to a supplier). Money "dari" someone came to the owner, so it is IN: "sewa kamar dari Mas Andi 800 ribu" is rent the owner received. When a customer pays their debt ("Pak Joko bayar utang"), the owner receives money, so it is IN (unlike the owner paying a supplier or loan, which is OUT).
- name: the item or what the money was for. When the spoken item is an item in "Daftar barang & satuan toko", also when it is misheard ("akua" for Aqua), use that exact item name. An item that only looks like a listed one is a different item, so keep what was said: "nasi uduk" is not Nasi Goreng, "penghapus" is not Pensil. null when only an amount was said ("omzet hari ini 1,2 juta").
- spokenName: the words the owner used for the item, copied from the text, also when name is the listed item ("akua"). null when name is null.
- quantityText: how many. A bare number or number word right after an item name, with no ribu, juta, rb, k, Rp or rupiah slang, is a quantity. Example: in "nasi goreng 12, es teh selawe" the quantities are "12" and "selawe", not prices. If the spoken unit is listed for that item in "Daftar barang & satuan toko" (including lusin, dus, dos, pak, renceng, karung, peti), put ONLY the number in quantityText ("4") and put that unit in unit ("lusin") — never multiply it out. Otherwise keep sub-units or aliases like ons, gram, gr, ml, lusin inside quantityText ("5 ons", "1.000 gram", "500 ml", "2 lusin") — never drop them or rewrite gram/ons as kg.
- unit: ANY unit the owner said, kept as said (examples: ${UNITS.join(", ")}, gelas, botol, bungkus, mangkok, kali, dos, dus, kardus, box, pak, karton, karung, loyang, tabung, or any unit listed for that item in "Daftar barang & satuan toko"). Leave null only when no unit was said or when a convertible sub-unit (ons, gram, gr, ml, or non-saved lusin) is kept inside quantityText.
- unitPriceText: the price of ONE unit — whenever the owner says "per", "satunya", "@", "masing-masing", "sebiji", "harga satuan", "harga jual <amount>", "harga beli <amount>", "modal <amount>", or "<qty> <unit> harga <amount>" (example: "jual kopi susu 5 gelas harga 15 ribu" -> quantityText "5", unitPriceText "15 ribu", amountText null; "beli aqua 2 dos masing-masing 40 ribu" -> quantityText "2", unit "dos", unitPriceText "40 ribu", amountText null). Also when buying stock and stating its future selling price per unit in the same sentence ("beli kopi 10 bungkus 10 ribu, jualnya 15 ribu"), both are per-unit prices: put "10 ribu" in unitPriceText, "15 ribu" in sellPriceText, and leave amountText null. Never put a per-unit price into amountText.
- amountText: money for the WHOLE line, when said with ribu, juta, rb, k, Rp, or slang (${RUPIAH_SLANG.join(", ")}). The slang can come first: in "goban buat bensin" the amountText is "goban" and the name is "bensin". A spoken line total goes here ("nasi 2, 25 ribu aja", "totalnya 1 juta", "beli beras 25 kilo 325 ribu", "beli gula 2 kilo 30 ribu"). NEVER drop a spoken rupiah amount to null; if it is ambiguous whether it is a total or per-unit price, STILL put the spoken amount in amountText and set priceAmbiguous: true. Leave null ONLY when no price was said or when the spoken amount is clearly a per-unit price (unitPriceText).
- priceKind: "SELL" when the owner explicitly states a selling price ("harga jual"), "BUY" when explicitly stating a purchase/cost price ("harga beli", "harga modal", "modal", "kulakan", or buying stock with "jualnya ..."), else null.
- sellPriceText: ONLY for direction OUT (purchase/restocking) lines when the owner buys stock and in the SAME sentence mentions its future selling price ("beli kopi 10 bungkus 10 ribu, jualnya 15 ribu" -> ONE OUT line with unitPriceText "10 ribu", priceKind "BUY", sellPriceText "15 ribu", amountText null) — NEVER create a second IN line for "jualnya ...". On direction IN (sale) lines, "harga jual <amount>" goes in unitPriceText and sellPriceText MUST be null. Otherwise null.
- proposedUnitConversion: when the owner defines a bundle size for an item (examples: "beli 2 dos aqua 80 ribu, 1 dos isi 6 botol" -> {"unit":"dos","equals":6,"baseUnit":"botol"}; "beli 2 dos aqua isi 6" -> {"unit":"dos","equals":6,"baseUnit":"pcs"}), NEVER create a second line for the conversion note — attach proposedUnitConversion on that item's line (default baseUnit to "pcs" if not spoken). Otherwise null.
- priceAmbiguous: true ONLY when quantity is more than 1, amountText is spoken (MUST be non-null!), unitPriceText is null, AND the owner did NOT say whether the amount is the total ("total", "totalnya", "semuanya", "aja", "jadi") or per unit ("per", "satunya", "harga", "masing-masing", "jualnya") so it is genuinely unclear whether the spoken amount is the line total or per-unit price (example: "beli gula 2 kilo 30 ribu" -> amountText "30 ribu", unitPriceText null, priceAmbiguous true, clarifications []). Otherwise false (code computes both options automatically).
- paidText: null when nothing was said about paying (means paid in full — including "Pak Budi beli es teh 3 gelas"). ONLY use "0" when the owner explicitly says it was not paid yet (bon, utang, tempo, belum bayar, nanti bayar). The amount as text for a part payment ("DP 500 ribu" gives "500 ribu"). If a part payment was mentioned without an amount ("dibayar sebagian", "baru DP"), use "sebagian".
- person: a person, shop or supplier named for the line ("bon Pak Budi" gives "Pak Budi", "di Toko Makmur" gives "Toko Makmur"), or a payout platform named as the source ("dari Grab" gives "Grab"), else null. Accounts or places like "tabungan", "kas", "dompet", or "kantong sendiri" are NOT a person (use null).
- dueInDays: days until payment is due when said ("tempo seminggu" gives 7), else null.
- category: pick the best matching category name (IN: ${IN_CATEGORIES.join(", ")}; OUT: ${OUT_CATEGORIES.join(", ")}), else null.
- paymentLabel: when said (Tunai, QRIS, Transfer, or any payment method mentioned such as GoPay, OVO, BCA), else null.
- dateOffset: 0 for today. -1 for "kemarin", -2 for "kemarin lusa".
- confidence: 0 to 1, how sure you are of this line. Use below 0.6 when the speech was unclear.
- clarifications: optional (omit or [] when everything is clear). Add a short Indonesian multiple-choice question (2 to 4 options) only when a line's direction ("IN" or "OUT"), payment ("cash", "qris", "transfer", or "unpaid"), category (fixed category name), itemName, or unitConversion (bundle size like "6" vs "12") is unclear. NEVER ask about payment when nothing was said about paying: that means paid in cash. NEVER ask about a price and NEVER suggest price amounts: when no rupiah amount was spoken, keep unitPriceText and amountText null and code asks the owner. NEVER drop a spoken rupiah amount to null — use amountText + priceAmbiguous: true instead.

Example 1 (saved items nasi goreng & es teh): jual nasi goreng 12, es teh selawe, beli gas 25 ribu, bon Pak Budi 30 ribu
Output 1: {"lines":[{"direction":"IN","name":"nasi goreng","spokenName":"nasi goreng","quantityText":"12","unit":null,"unitPriceText":null,"amountText":null,"priceKind":null,"sellPriceText":null,"proposedUnitConversion":null,"priceAmbiguous":false,"paidText":null,"person":null,"dueInDays":null,"category":"Penjualan","paymentLabel":null,"dateOffset":0,"confidence":0.95},{"direction":"IN","name":"es teh","spokenName":"es teh","quantityText":"selawe","unit":null,"unitPriceText":null,"amountText":null,"priceKind":null,"sellPriceText":null,"proposedUnitConversion":null,"priceAmbiguous":false,"paidText":null,"person":null,"dueInDays":null,"category":"Penjualan","paymentLabel":null,"dateOffset":0,"confidence":0.9},{"direction":"OUT","name":"gas","spokenName":"gas","quantityText":null,"unit":null,"unitPriceText":null,"amountText":"25 ribu","priceKind":null,"sellPriceText":null,"proposedUnitConversion":null,"priceAmbiguous":false,"paidText":null,"person":null,"dueInDays":null,"category":"Operasional","paymentLabel":null,"dateOffset":0,"confidence":0.95},{"direction":"IN","name":null,"spokenName":null,"quantityText":null,"unit":null,"unitPriceText":null,"amountText":"30 ribu","priceKind":null,"sellPriceText":null,"proposedUnitConversion":null,"priceAmbiguous":false,"paidText":"0","person":"Pak Budi","dueInDays":null,"category":"Penjualan","paymentLabel":null,"dateOffset":0,"confidence":0.9}],"clarifications":[]}

Example 2 (unknown item, no price spoken): Pak Budi beli es teh 3 gelas
Output 2: {"lines":[{"direction":"IN","name":"es teh","spokenName":"es teh","quantityText":"3","unit":"gelas","unitPriceText":null,"amountText":null,"priceKind":null,"sellPriceText":null,"proposedUnitConversion":null,"priceAmbiguous":false,"paidText":null,"person":"Pak Budi","dueInDays":null,"category":"Penjualan","paymentLabel":null,"dateOffset":0,"confidence":0.85}],"clarifications":[]}

Example 3 (bare qty + unit + rupiah amount, ambiguous total vs per-unit): beli gula 2 kilo 30 ribu
Output 3: {"lines":[{"direction":"OUT","name":"gula","spokenName":"gula","quantityText":"2","unit":"kg","unitPriceText":null,"amountText":"30 ribu","priceKind":null,"sellPriceText":null,"proposedUnitConversion":null,"priceAmbiguous":true,"paidText":null,"person":null,"dueInDays":null,"category":"Bahan","paymentLabel":null,"dateOffset":0,"confidence":0.9}],"clarifications":[]}`;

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
  const priceKind = readPriceKind(line.priceKind, `${at}.priceKind`);
  const sellPriceText = readText(line.sellPriceText, `${at}.sellPriceText`);
  const proposedUnitConversion = readProposedUnitConversion(line.proposedUnitConversion, `${at}.proposedUnitConversion`);
  const priceAmbiguous = readOptionalBoolean(line.priceAmbiguous, `${at}.priceAmbiguous`);
  return {
    direction,
    name: readText(line.name, `${at}.name`),
    spokenName: readText(line.spokenName, `${at}.spokenName`),
    quantityText: readText(line.quantityText, `${at}.quantityText`),
    unit: readText(line.unit, `${at}.unit`),
    unitPriceText: readText(line.unitPriceText, `${at}.unitPriceText`),
    amountText: readText(line.amountText, `${at}.amountText`),
    priceKind,
    sellPriceText,
    proposedUnitConversion,
    priceAmbiguous,
    paidText: readText(line.paidText, `${at}.paidText`),
    person: readText(line.person, `${at}.person`),
    dueInDays: readWholeNumber(line.dueInDays, `${at}.dueInDays`),
    category: readText(line.category, `${at}.category`),
    paymentLabel,
    dateOffset: readWholeNumber(line.dateOffset, `${at}.dateOffset`) ?? 0,
    confidence: readConfidence(line.confidence, `${at}.confidence`),
  };
}

function readPriceKind(value: unknown, path: string): PriceKind | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (value === "SELL" || value === "BUY") {
    return value;
  }
  throw new Error(`${path} must be SELL, BUY or null`);
}

function readOptionalBoolean(value: unknown, path: string): boolean {
  if (value === null || value === undefined) {
    return false;
  }
  if (typeof value === "boolean") {
    return value;
  }
  throw new Error(`${path} must be a boolean`);
}

function readProposedUnitConversion(value: unknown, path: string): ProposedUnitConversion | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== "object") {
    throw new Error(`${path} must be an object or null`);
  }
  const obj = value as Record<string, unknown>;
  const unit = readText(obj.unit, `${path}.unit`);
  const baseUnit = readText(obj.baseUnit, `${path}.baseUnit`);
  const equals = obj.equals;
  if (unit === null || unit.length > 20) {
    throw new Error(`${path}.unit must be non-empty text`);
  }
  if (baseUnit === null || baseUnit.length > 20) {
    throw new Error(`${path}.baseUnit must be non-empty text`);
  }
  if (typeof equals !== "number" || !Number.isFinite(equals) || equals <= 0 || equals > 100_000) {
    throw new Error(`${path}.equals must be a positive number`);
  }
  return { unit: unit.toLowerCase(), equals, baseUnit: baseUnit.toLowerCase() };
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
