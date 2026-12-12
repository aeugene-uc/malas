// Spec §7.3 and §9: number words are converted by code from a fixed list, never
// by the model. Values are kept in thousandths so "setengah" and "1,2 juta" stay
// exact without floats, matching Line.quantity's Decimal(12, 3).

export const UNITS = ["porsi", "pcs", "kg", "liter", "lembar", "jam", "malam", "bulan", "paket"] as const;

export type Unit = (typeof UNITS)[number];

export type Quantity = { quantity: string; unit: Unit | null };

type Thousandths = number;

const SCALE = 1000;

// Rupiah amounts that are complete on their own ("es teh goceng").
const rupiahBySlang: Record<string, number> = {
  cepek: 100,
  gopek: 500,
  seceng: 1_000,
  noceng: 2_000,
  goceng: 5_000,
  ceban: 10_000,
  goban: 50_000,
};

export const RUPIAH_SLANG = Object.keys(rupiahBySlang);

const valueByWord: Record<string, number> = {
  // The model splits "selusin" into "se" and "lusin".
  se: 1,
  nol: 0,
  satu: 1,
  dua: 2,
  tiga: 3,
  empat: 4,
  lima: 5,
  enam: 6,
  tujuh: 7,
  delapan: 8,
  sembilan: 9,
  sebelas: 11,
  selawe: 25,
  seket: 50,
  setengah: 0.5,
  seperempat: 0.25,
};

// "se-" means one: "seratus" is "satu ratus".
const wordsBySePrefixed: Record<string, string[]> = {
  sepuluh: ["satu", "puluh"],
  seratus: ["satu", "ratus"],
  seribu: ["satu", "ribu"],
  sejuta: ["satu", "juta"],
};

const multiplierByWord: Record<string, number> = {
  ribu: 1_000,
  rb: 1_000,
  k: 1_000,
  juta: 1_000_000,
  jt: 1_000_000,
  miliar: 1_000_000_000,
  milyar: 1_000_000_000,
};

// factor is in thousandths of the unit: one ons is 0.1 kg.
const unitByWord: Record<string, { unit: Unit; factor: number }> = {
  porsi: { unit: "porsi", factor: 1_000 },
  pcs: { unit: "pcs", factor: 1_000 },
  pc: { unit: "pcs", factor: 1_000 },
  biji: { unit: "pcs", factor: 1_000 },
  buah: { unit: "pcs", factor: 1_000 },
  lusin: { unit: "pcs", factor: 12_000 },
  kg: { unit: "kg", factor: 1_000 },
  kilo: { unit: "kg", factor: 1_000 },
  kilogram: { unit: "kg", factor: 1_000 },
  ons: { unit: "kg", factor: 100 },
  gram: { unit: "kg", factor: 1 },
  gr: { unit: "kg", factor: 1 },
  g: { unit: "kg", factor: 1 },
  liter: { unit: "liter", factor: 1_000 },
  ltr: { unit: "liter", factor: 1_000 },
  l: { unit: "liter", factor: 1_000 },
  ml: { unit: "liter", factor: 1 },
  mililiter: { unit: "liter", factor: 1 },
  lembar: { unit: "lembar", factor: 1_000 },
  jam: { unit: "jam", factor: 1_000 },
  malam: { unit: "malam", factor: 1_000 },
  bulan: { unit: "bulan", factor: 1_000 },
  paket: { unit: "paket", factor: 1_000 },
};

// True when the text carries a money word or currency/receipt marker (ribu,
// juta, Rp, rupiah, slang like goceng, or ",-"/“,00”), excluding bare grouped
// digits like "1.000" that can still be a gram or ml count.
export function hasMoneyWord(text: string): boolean {
  return tokenize(text).some(
    (word) =>
      word === "rupiah" ||
      CURRENCY_PREFIX.test(word) ||
      PRINTED_ENDING.test(word) ||
      Object.hasOwn(rupiahBySlang, word) ||
      Object.hasOwn(multiplierByWord, word),
  );
}

// True when the text carries any sign that it is money: ribu, juta, Rp, rupiah,
// slang like goceng, or digits grouped as 25.000. A bare number or number word
// after an item ("es teh selawe") has none of these and is a quantity (spec §7.3).
export function hasMoneyMarker(text: string): boolean {
  return hasMoneyWord(text) || tokenize(text).some((word) => /^\d{1,3}([.,]\d{3})+$/.test(word));
}

// True when the text is a convertible unit alias in unitByWord (e.g. "ons",
// "gram", "gr", "ml", "lusin", "kilo") that is not already a canonical Unit.
export function isUnitAlias(text: string): boolean {
  const words = tokenize(text);
  if (words.length !== 1) {
    return false;
  }
  const word = words[0] as string;
  return Object.hasOwn(unitByWord, word) && !(UNITS as readonly string[]).includes(word);
}

// What one of a spoken unit is in the unit it is saved in, in thousandths: one
// ons is 100 thousandths of a kg. Null for a unit with no fixed size (gelas, dus).
export type UnitSize = { word: string; unit: Unit; factor: number };

export function readUnitSize(word: string): UnitSize | null {
  const size = Object.hasOwn(unitByWord, word) ? unitByWord[word] : undefined;
  return size === undefined ? null : { word, ...size };
}

// The ons, gram or ml a quantity was said in ("5 ons"), which parseQuantity
// turns into kg or liter. Null when it was said in the saved unit itself.
export function readSubUnit(quantityText: string): UnitSize | null {
  const size = readUnitSize((tokenize(quantityText).at(-1) ?? "").replace(/^se(?=ons$|gram$)/, ""));
  return size !== null && size.factor < SCALE ? size : null;
}

// "Rp", "Rp." and "IDR", alone or stuck to the digits ("rp.12.500").
const CURRENCY_PREFIX = /^(rp|idr)(\.|$|(?=\d))/;
// Receipts end whole rupiah with ",-" or ",00" ("12.500,-", "2.500.000,00").
const PRINTED_ENDING = /\d(,-|\.-|,00|-)$/;

// Returns integer rupiah, or null when the text is not a clear amount, so the
// draft highlights it instead of guessing.
export function parseRupiah(text: string): number | null {
  const words = toMoneyWords(tokenize(text));
  const onlyWord = words.length === 1 ? words[0] : undefined;
  if (onlyWord !== undefined && onlyWord in rupiahBySlang) {
    return rupiahBySlang[onlyWord] ?? null;
  }
  const value = parseWords(words);
  if (value === null || value % SCALE !== 0) {
    return null;
  }
  return value / SCALE;
}

// Rupiah has no cents, so without ribu or juta a comma before exactly 3 digits
// is a thousands separator: minimarket receipts print "48,000". With a
// multiplier the comma stays a decimal point ("1,2 juta").
function toMoneyWords(words: string[]): string[] {
  const hasMultiplier = words.some((word) => Object.hasOwn(multiplierByWord, word));
  return words
    .filter((word) => word !== "rupiah")
    .map((word) => word.replace(CURRENCY_PREFIX, "").replace(/(,-|\.-|,00|-)$/, ""))
    .filter((word) => word !== "")
    .map((word) => (!hasMultiplier && /^\d{1,3}(,\d{3})+$/.test(word) ? word.replaceAll(",", "") : word));
}

// "setengah kilo" becomes { quantity: "0.5", unit: "kg" }. A bare number is a
// quantity with no unit (spec §7.3).
export function parseQuantity(text: string): Quantity | null {
  const words = tokenize(text);
  const lastWord = words.at(-1) ?? "";
  // Spoken "1 kilo setengah" / "dua liter seperempat" puts the fraction after the unit.
  if (words.length >= 2 && isFractionWord(lastWord)) {
    const unitWord = words.at(-2) ?? "";
    const unitBeforeFraction = unitByWord[unitWord] ?? matchSePrefixedUnit(unitWord);
    if (unitBeforeFraction !== undefined) {
      const prefixWords = words.slice(0, -2);
      const baseValue = unitWord in unitByWord ? parseWords(prefixWords) : prefixWords.length === 0 ? SCALE : null;
      const fractionValue = toThousandths(valueByWord[lastWord]);
      const combined = baseValue === null || fractionValue === null ? null : baseValue + fractionValue;
      return toQuantity(combined, unitBeforeFraction.unit, unitBeforeFraction.factor);
    }
  }
  const unitMatch = unitByWord[lastWord] ?? matchSePrefixedUnit(lastWord);
  if (unitMatch === undefined) {
    return toQuantity(parseWords(words), null, SCALE) ?? readQuantityWithOtherUnit(words);
  }
  const numberWords = words.slice(0, -1);
  const value = lastWord in unitByWord ? parseWords(numberWords) : numberWords.length === 0 ? SCALE : null;
  return toQuantity(value, unitMatch.unit, unitMatch.factor);
}

function isFractionWord(word: string): boolean {
  return word === "setengah" || word === "seperempat";
}

function toQuantity(value: Thousandths | null, unit: Unit | null, factor: number): Quantity | null {
  if (value === null || value === 0) {
    return null;
  }
  const inUnit = (value * factor) / SCALE;
  if (!Number.isInteger(inUnit)) {
    return null;
  }
  return { quantity: formatThousandths(inUnit), unit };
}

// "2 bungkus" or "1 btl": the unit is not in §4.1, but the number is still the
// quantity, so it is kept without a unit rather than lost.
function readQuantityWithOtherUnit(words: string[]): Quantity | null {
  const lastWord = words.at(-1) ?? "";
  if (words.length < 2 || !/^[a-z]+\.?$/.test(lastWord)) {
    return null;
  }
  return toQuantity(parseWords(words.slice(0, -1)), null, SCALE);
}

// "sekilo" is one kilo.
function matchSePrefixedUnit(word: string): { unit: Unit; factor: number } | undefined {
  return word.startsWith("se") ? unitByWord[word.slice(2)] : undefined;
}

function tokenize(text: string): string[] {
  const separated = text
    .toLowerCase()
    .replace(/(\d)([a-z])/g, "$1 $2")
    .replace(/([a-z])(\d)/g, "$1 $2");
  return separated
    .split(/\s+/)
    .map(stripWordPunctuation)
    .filter((word) => word !== "")
    .flatMap((word) => wordsBySePrefixed[word] ?? [word]);
}

// Speech-to-text and printed abbreviations often end a token with a dot or
// comma ("25 ribu.", "500 gr.", "goceng.", "25.000."). Printed endings like
// "12.500,-" end with "-", so they stay untouched.
function stripWordPunctuation(word: string): string {
  return /^[a-z0-9.,]+[.,]$/.test(word) ? word.replace(/[.,]+$/, "") : word;
}

// Builds the number left to right: "dua ratus lima puluh ribu" is 250 x 1000.
// `group` holds the part below the next ribu/juta, `lastValue` the most recent
// digit word, which "puluh" and "ratus" scale.
function parseWords(words: string[]): Thousandths | null {
  if (words.length === 0) {
    return null;
  }
  let total: Thousandths = 0;
  let group: Thousandths = 0;
  let lastValue: Thousandths | null = null;
  let lastMultiplier: number | null = null;

  for (const word of words) {
    const value = parseDigits(word) ?? toThousandths(valueByWord[word]);
    if (value !== null) {
      // "sejuta setengah" or "15 ribu setengah": a fraction right after ribu/juta
      // means half/quarter of that multiplier, not 0.5 rupiah.
      if (isFractionWord(word) && group === 0 && lastMultiplier !== null) {
        total += value * lastMultiplier;
        lastValue = null;
        lastMultiplier = null;
        continue;
      }
      group += value;
      lastValue = value;
      lastMultiplier = null;
      continue;
    }
    if (word === "belas" && lastValue !== null) {
      group += 10 * SCALE;
      lastValue = null;
      lastMultiplier = null;
      continue;
    }
    const scaleBy = word === "puluh" ? 10 : word === "ratus" ? 100 : null;
    if (scaleBy !== null && lastValue !== null) {
      group += lastValue * (scaleBy - 1);
      lastValue = null;
      lastMultiplier = null;
      continue;
    }
    const multiplier = multiplierByWord[word];
    if (multiplier === undefined) {
      return null;
    }
    total += (group === 0 ? SCALE : group) * multiplier;
    group = 0;
    lastValue = null;
    lastMultiplier = multiplier;
  }
  return total + group;
}

function toThousandths(value: number | undefined): Thousandths | null {
  return value === undefined ? null : Math.round(value * SCALE);
}

// Indonesian writing: "25.000" is twenty-five thousand and "1,2" is one point
// two. A dot is a thousands separator only before groups of exactly 3 digits.
function parseDigits(word: string): Thousandths | null {
  const fractionMatch = /^(\d+)\/(\d+)$/.exec(word);
  if (fractionMatch !== null) {
    return parseFraction(Number(fractionMatch[1]), Number(fractionMatch[2]));
  }
  const thousandsSeparated = /^\d{1,3}(\.\d{3})+$/.test(word);
  const normalised = thousandsSeparated ? word.replaceAll(".", "") : word.replace(",", ".");
  const match = /^(\d+)(?:\.(\d{1,3}))?$/.exec(normalised);
  if (match === null) {
    return null;
  }
  const whole = Number(match[1]);
  const fraction = Number((match[2] ?? "").padEnd(3, "0"));
  return whole * SCALE + fraction;
}

// "1/2 kg". A fraction that is not exact in thousandths ("1/3") is unclear.
function parseFraction(numerator: number, denominator: number): Thousandths | null {
  const value = (numerator * SCALE) / denominator;
  return denominator === 0 || !Number.isInteger(value) ? null : value;
}

function formatThousandths(value: Thousandths): string {
  const whole = Math.trunc(value / SCALE);
  const fraction = String(value % SCALE).padStart(3, "0").replace(/0+$/, "");
  return fraction === "" ? String(whole) : `${whole}.${fraction}`;
}
