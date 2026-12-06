import { readText } from "./readPrompt.js";

// Spec §7.8 and §9 "Tanya": the model only picks one of 5 query functions and
// its parameters. Code runs the query and writes the answer, so every number
// the owner reads comes from code (#59).

export type TanyaFunction = "totals" | "byItem" | "byCategory" | "compare" | "openBalances" | "stock" | "none";
export type PeriodKind = "hari" | "minggu" | "bulan" | "tahun";
export type BalanceKind = "PIUTANG" | "UTANG" | "BOTH";

export type AskIntent = {
  function: TanyaFunction;
  period: PeriodKind;
  // 0 is the current period, -1 the one before ("bulan lalu").
  periodOffset: number;
  // For compare: the period to compare against, usually periodOffset - 1.
  comparePeriodOffset: number | null;
  direction: "IN" | "OUT" | null;
  // An item or category the question names ("bensin").
  name: string | null;
  balance: BalanceKind | null;
};

const FUNCTIONS: TanyaFunction[] = ["totals", "byItem", "byCategory", "compare", "openBalances", "stock", "none"];
const PERIODS: PeriodKind[] = ["hari", "minggu", "bulan", "tahun"];
const BALANCES: BalanceKind[] = ["PIUTANG", "UTANG", "BOTH"];

export const ASK_SYSTEM_PROMPT = `You route a small-business owner's question, in everyday Indonesian, to one query over their own bookkeeping records. Return ONLY a JSON object, no explanation and no code fence:

{"function":"totals"|"byItem"|"byCategory"|"compare"|"openBalances"|"stock"|"none","period":"hari"|"minggu"|"bulan"|"tahun","periodOffset":number,"comparePeriodOffset":number|null,"direction":"IN"|"OUT"|null,"name":string|null,"balance":"PIUTANG"|"UTANG"|"BOTH"|null}

You never answer the question and never write a number from the records. Code runs the query and writes the answer.

Functions:
- totals: overall money in, money out or profit for one period with no specific item or category ("pemasukan bulan ini brp?", "untung minggu ini?").
- byItem: what sold most, or how much of one item was sold or bought ("apa yang paling laku minggu ini?", "kopi terjual berapa hari ini?" -> byItem, direction IN, name "kopi", hari 0; "beli teh pucuk berapa?" -> byItem, direction OUT, name "teh pucuk").
- byCategory: spending or income by category or expense kind ("berapa habis untuk bensin bulan ini?", "belanja bahan baku habis berapa?", "keluar paling banyak buat apa?").
- compare: one period against another ("bulan ini dibanding bulan lalu gimana?").
- openBalances: who still owes or is owed ("siapa yang belum bayar?" is PIUTANG, "utang saya ke siapa aja?" is UTANG).
- stock: remaining stock or inventory of one item or all stocked items ("stok teh pucuk harum berapa?", "sisa stok berapa?", "teh pucuk sisa berapa?"). Set name to the item name, or null when asking about all items.
- none: anything else, including causes ("kenapa sepi?"), advice, the future, or questions about other businesses.

Fields:
- period and periodOffset: "hari ini" is hari 0, "kemarin" hari -1, "minggu ini" minggu 0, "minggu lalu" minggu -1, "bulan lalu" bulan -1, "tahun kemarin" or "thn kmrn" tahun -1. When no time is said, or when function is none or stock, use bulan 0 (periodOffset is always 0 or negative).
- comparePeriodOffset: only for compare. When only one period is said, compare it with the one before it.
- direction: IN for sales and money in (terjual, dijual, laku, jual, masuk, omzet), OUT for spending and money out (beli, belanja, keluar, bayar), null for both. Never mark terjual, dijual or laku as OUT.
- name: the item or category the question names, without verbs like jual, terjual, dijual, laku, beli or belanja ("nasi goreng", not "nasi goreng terjual"), else null.
- balance: only for openBalances.

A message may include previous conversation turns (previous questions and answers). Use that sliding window to fill in whatever the new question leaves out (item name, direction, period, or function): after asking about "teh pucuk harum", a follow-up "belinya berapa?" means byItem, direction OUT, name "teh pucuk harum", and "sisa stoknya berapa?" means stock, name "teh pucuk harum". After "pemasukan bln ini brp?", "klo thn kmrn?" means totals, direction IN, tahun -1. If the new question stands on its own, ignore the previous turns.`;

const NONE_INTENT: AskIntent = {
  function: "none",
  period: "bulan",
  periodOffset: 0,
  comparePeriodOffset: null,
  direction: null,
  name: null,
  balance: null,
};

// The model's reply is a trust boundary (CLAUDE.md), so every field is checked
// and anything outside the contract throws. callModel then retries once.
export function validateAskIntent(value: unknown): AskIntent {
  const reply = (value ?? {}) as Record<string, unknown>;
  const fn = pickFrom(FUNCTIONS, reply.function, "function");
  // Out-of-scope questions ignore every other field.
  if (fn === "none") {
    return { ...NONE_INTENT };
  }
  const direction = reply.direction ?? null;
  if (direction !== null && direction !== "IN" && direction !== "OUT") {
    throw new Error("direction must be IN, OUT or null");
  }
  const periodOffset = readOffset(reply.periodOffset ?? 0, "periodOffset");
  const comparePeriodOffset = reply.comparePeriodOffset == null ? null : readOffset(reply.comparePeriodOffset, "comparePeriodOffset");
  // A future period has no records, so answer "Datanya belum ada." instead of 503.
  if (periodOffset > 0 || (comparePeriodOffset !== null && comparePeriodOffset > 0)) {
    return { ...NONE_INTENT };
  }
  return {
    function: fn,
    period: reply.period == null ? "bulan" : pickFrom(PERIODS, reply.period, "period"),
    periodOffset,
    comparePeriodOffset,
    direction,
    name: readText(reply.name, "name"),
    balance: reply.balance == null ? null : pickFrom(BALANCES, reply.balance, "balance"),
  };
}

function pickFrom<T extends string>(allowed: T[], value: unknown, path: string): T {
  const match = allowed.find((candidate) => candidate === value);
  if (match === undefined) {
    throw new Error(`${path} must be one of ${allowed.join(", ")}`);
  }
  return match;
}

// Positive whole numbers pass here so validateAskIntent can turn future periods
// into `none`, while non-integers and far-past offsets still fail validation.
function readOffset(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < -50) {
    throw new Error(`${path} must be a whole number of at least -50`);
  }
  return value;
}
