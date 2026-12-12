import { ASK_SYSTEM_PROMPT, validateAskIntent, type AskIntent, type PeriodKind } from "../ai/askPrompt.js";
import { callModel } from "../ai/provider.js";
import { normaliseName } from "./normaliseName.js";

// Spec §7.8 "Tanya": the model picks a query, code runs it and writes the
// answer. Every number reaches the app as a figure behind a {fN} placeholder
// (#59), so none of them is ever written by the model. The answer compares and
// lists and never gives a cause.

export type PeriodRange = { kind: PeriodKind; offset: number; from: string; to: string };

export type Totals = { masuk: number; keluar: number; daysRecorded: number };

export type RankedRow = { name: string; amount: number; quantity: string | null; unit: string | null };

export type Ranked = { rows: RankedRow[]; daysRecorded: number };

export type OpenBalances = { rows: { personName: string | null; remaining: number }[]; total: number };

export type StockRow = {
  name: string;
  bought: number;
  sold: number;
  remaining: number;
  baseUnit: string | null;
  unconvertedUnits: string[];
};

export type AskTurn = { question: string; answer: string };

export type RankOptions = { range: PeriodRange; direction: "IN" | "OUT"; name: string | null; limit: number };

// The database half (S7's queries) provides these. Every amount is integer
// rupiah computed by §10's rules.
export type TanyaQueries = {
  totals(range: PeriodRange): Promise<Totals>;
  byItem(options: RankOptions): Promise<Ranked>;
  byCategory(options: RankOptions): Promise<Ranked>;
  hasItemOrCategory(name: string): Promise<boolean>;
  openBalances(kind: "PIUTANG" | "UTANG"): Promise<OpenBalances>;
  stock?(name: string | null): Promise<StockRow[]>;
};

export type TanyaFigure = { key: string; label: string; value: number; unit: string };

export type TanyaAnswer = {
  answer: string;
  figures: TanyaFigure[];
  daysRecorded: number | null;
  period: { from: string; to: string } | null;
  function: AskIntent["function"];
};

export type AskResult =
  | ({ isAnswered: true; model: string; tokens: number } & TanyaAnswer)
  | { isAnswered: false; failures: string[] };

type AskOptions = {
  question: string;
  // The last question on the Tanya screen, for follow-ups (#183).
  previousQuestion: string | null;
  // Sliding window of recent Q&A turns from the Tanya chat.
  history?: AskTurn[];
  todayBusinessDate: string;
  queries: TanyaQueries;
};

const NO_DATA = "Datanya belum ada.";
// "Habis berapa buat belanja?" names no category, it means all spending.
const SPENDING_WORDS = new Set(["belanja", "belanjaan", "pengeluaran"]);
const TOP_ROWS = 3;
const TOP_BALANCES = 5;

export async function askTanya(options: AskOptions): Promise<AskResult> {
  const userText = formatAskUserText(options);
  const reply = await callModel({ systemPrompt: ASK_SYSTEM_PROMPT, userText }, validateAskIntent);
  if (!reply.isRead) {
    return { isAnswered: false, failures: reply.failures };
  }
  const answer = await answerIntent(reply.data, options.todayBusinessDate, options.queries);
  return { isAnswered: true, model: reply.model, tokens: reply.tokens, ...answer };
}

function formatAskUserText(options: Pick<AskOptions, "question" | "previousQuestion" | "history">): string {
  const history = options.history ?? [];
  if (history.length > 0) {
    const lines = history.map((turn) =>
      turn.answer === "" ? `- Tanya: ${turn.question}` : `- Tanya: ${turn.question}\n  Jawab: ${turn.answer}`,
    );
    return `Percakapan sebelumnya:\n${lines.join("\n")}\nPertanyaan: ${options.question}`;
  }
  if (options.previousQuestion !== null) {
    return `Pertanyaan sebelumnya: ${options.previousQuestion}\nPertanyaan: ${options.question}`;
  }
  return `Pertanyaan: ${options.question}`;
}

export async function answerIntent(intent: AskIntent, todayBusinessDate: string, queries: TanyaQueries): Promise<TanyaAnswer> {
  const range = resolvePeriod(intent.period, intent.periodOffset, todayBusinessDate);
  switch (intent.function) {
    case "totals":
      return answerTotals(intent, range, todayBusinessDate, queries);
    case "byItem":
    case "byCategory":
      if (await isAllSpending(intent.name, queries)) {
        return answerTotals({ ...intent, function: "totals", direction: "OUT", name: null }, range, todayBusinessDate, queries);
      }
      return answerRanked(intent, range, todayBusinessDate, queries);
    case "compare":
      return answerCompare(intent, range, todayBusinessDate, queries);
    case "openBalances":
      return answerOpenBalances(intent, queries);
    case "stock":
      return answerStock(intent, queries);
    case "none":
      return noData(intent, null);
  }
}

async function isAllSpending(name: string | null, queries: TanyaQueries): Promise<boolean> {
  return name !== null && SPENDING_WORDS.has(normaliseName(name)) && !(await queries.hasItemOrCategory(name));
}

async function answerStock(intent: AskIntent, queries: TanyaQueries): Promise<TanyaAnswer> {
  if (queries.stock === undefined) {
    return noData(intent, null);
  }
  const rows = await queries.stock(intent.name);
  if (rows.length === 0) {
    return noData(intent, null);
  }
  const figures = new FigureList();
  const top = rows.slice(0, TOP_ROWS);
  const parts = top.map((row) => {
    const unit = row.baseUnit ?? "";
    const remainingKey = figures.count(row.name, row.remaining, unit);
    const boughtKey = figures.count(`Beli ${row.name}`, row.bought, unit);
    const soldKey = figures.count(`Jual ${row.name}`, row.sold, unit);
    const unconvertedNote =
      row.unconvertedUnits.length > 0 ? ` (satuan ${row.unconvertedUnits.join(", ")} belum dikonversi)` : "";
    return `${row.name}: sisa ${remainingKey} (beli ${boughtKey}, jual ${soldKey})${unconvertedNote}`;
  });
  const answer = top.length === 1 ? `Sisa stok ${parts[0]}.` : `Stok barang: ${parts.join("; ")}.`;
  return { answer, figures: figures.all(), daysRecorded: null, period: null, function: intent.function };
}

async function answerTotals(
  intent: AskIntent,
  range: PeriodRange,
  todayBusinessDate: string,
  queries: TanyaQueries,
): Promise<TanyaAnswer> {
  const previousRange = range.offset === 0 ? resolvePeriod(intent.period, -1, todayBusinessDate) : null;
  // Keluar names no largest category: that counts what was bought, so with an
  // unpaid purchase it is not a part of the money that went out.
  const [totals, previous, bestSellers] = await Promise.all([
    queries.totals(range),
    previousRange === null ? Promise.resolve(null) : queries.totals(previousRange),
    intent.direction === "OUT" ? Promise.resolve(null) : queries.byItem({ range, direction: "IN", name: null, limit: 1 }),
  ]);
  if (totals.daysRecorded === 0) {
    return noData(intent, range);
  }
  const figures = new FigureList();
  const label = periodLabel(range);
  const prevLabel = previousRange === null ? null : periodLabel(previousRange);
  const hasPrev = previous !== null && prevLabel !== null && previous.daysRecorded > 0;
  const bestSeller = bestSellers?.rows[0];
  const parts: string[] = [];

  if (intent.direction === "IN") {
    const base = `Masuk ${label} ${figures.money("Masuk", totals.masuk)}`;
    parts.push(hasPrev ? `${base}, ${trendFromPrevious(totals.masuk, previous.masuk, prevLabel, figures, `Masuk ${prevLabel}`)}.` : `${base}.`);
  } else if (intent.direction === "OUT") {
    const base = `Keluar ${label} ${figures.money("Keluar", totals.keluar)}`;
    parts.push(hasPrev ? `${base}, ${trendFromPrevious(totals.keluar, previous.keluar, prevLabel, figures, `Keluar ${prevLabel}`)}.` : `${base}.`);
  } else if (range.kind === "hari") {
    // Spec §7.6: a single day shows no profit, so a big purchase does not read as a loss.
    parts.push(`Masuk ${label} ${figures.money("Masuk", totals.masuk)}, keluar ${figures.money("Keluar", totals.keluar)}.`);
    if (hasPrev) {
      parts.push(`Masuk ${prevLabel} ${figures.money(`Masuk ${prevLabel}`, previous.masuk)} (${trendWord(totals.masuk, previous.masuk)}).`);
    }
  } else {
    const untung = totals.masuk - totals.keluar;
    parts.push(`Masuk ${label} ${figures.money("Masuk", totals.masuk)}, keluar ${figures.money("Keluar", totals.keluar)}, untung ${figures.money("Untung", untung)}.`);
    if (hasPrev) {
      const prevUntung = previous.masuk - previous.keluar;
      parts.push(`Untung ${prevLabel} ${figures.money(`Untung ${prevLabel}`, prevUntung)} (${trendWord(untung, prevUntung)}).`);
    }
  }

  if (bestSeller !== undefined && bestSeller.amount > 0) {
    parts.push(`Terlaris: ${bestSeller.name} ${figures.money(bestSeller.name, bestSeller.amount)}.`);
  }

  return { answer: parts.join(" "), figures: figures.all(), daysRecorded: totals.daysRecorded, period: periodOf(range), function: intent.function };
}

async function answerRanked(
  intent: AskIntent,
  range: PeriodRange,
  todayBusinessDate: string,
  queries: TanyaQueries,
): Promise<TanyaAnswer> {
  const isByItem = intent.function === "byItem";
  // "Paling laku" is about sales, "habis untuk" about spending.
  const direction = intent.direction ?? (isByItem ? "IN" : "OUT");
  const rankOptions: RankOptions = { range, direction, name: intent.name, limit: TOP_ROWS };
  const runRank = (options: RankOptions) => (isByItem ? queries.byItem(options) : queries.byCategory(options));
  const previousRange = intent.name !== null && range.offset === 0 ? resolvePeriod(intent.period, -1, todayBusinessDate) : null;

  const [ranked, previousRanked] = await Promise.all([
    runRank(rankOptions),
    previousRange === null ? Promise.resolve(null) : runRank({ ...rankOptions, range: previousRange }),
  ]);
  if (ranked.rows.length === 0 || ranked.daysRecorded === 0) {
    return noData(intent, range);
  }
  const figures = new FigureList();
  const label = periodLabel(range);
  const rowTexts = ranked.rows.map((row) => {
    const quantity = row.quantity === null ? null : figures.quantity(row.name, row.quantity, row.unit);
    const amount = figures.money(row.name, row.amount);
    return quantity === null ? `${row.name} ${amount}` : `${row.name} ${quantity} (${amount})`;
  });

  if (intent.name !== null) {
    const currentRow = ranked.rows.length === 1 ? (ranked.rows[0] as RankedRow) : null;
    const prevRow = currentRow === null ? undefined : previousRanked?.rows.find((row) => row.name === currentRow.name);
    const prevLabel = previousRange === null ? null : periodLabel(previousRange);
    const comparison =
      currentRow !== null && prevRow !== undefined && prevRow.amount > 0 && prevLabel !== null
        ? `, ${trendFromPrevious(currentRow.amount, prevRow.amount, prevLabel, figures, `${currentRow.name} ${prevLabel}`)}`
        : "";
    const answer = `${capitalise(label)}: ${rowTexts.join(", ")}${comparison}.`;
    return { answer, figures: figures.all(), daysRecorded: ranked.daysRecorded, period: periodOf(range), function: intent.function };
  }

  const answer = `${rankedHeading(isByItem, direction)} ${label}: ${rowTexts.join(", ")}.`;
  return { answer, figures: figures.all(), daysRecorded: ranked.daysRecorded, period: periodOf(range), function: intent.function };
}

async function answerCompare(
  intent: AskIntent,
  range: PeriodRange,
  todayBusinessDate: string,
  queries: TanyaQueries,
): Promise<TanyaAnswer> {
  const otherRange = resolvePeriod(intent.period, intent.comparePeriodOffset ?? intent.periodOffset - 1, todayBusinessDate);
  const [current, other] = await Promise.all([queries.totals(range), queries.totals(otherRange)]);
  if (current.daysRecorded === 0 && other.daysRecorded === 0) {
    return noData(intent, range);
  }
  const figures = new FigureList();
  const labelA = periodLabel(range);
  const labelB = periodLabel(otherRange);
  const lines: [string, number, number][] = [
    ["Masuk", current.masuk, other.masuk],
    ["Keluar", current.keluar, other.keluar],
  ];
  if (range.kind !== "hari") {
    lines.push(["Untung", current.masuk - current.keluar, other.masuk - other.keluar]);
  }
  const selected = lines.filter(([name]) => intent.direction === null || name === (intent.direction === "IN" ? "Masuk" : "Keluar"));
  const answer = selected
    .map(([name, a, b], index) => {
      const first = figures.money(`${name} ${labelA}`, a);
      if (a === b) {
        return index === 0 ? `${name} ${labelA} ${first} sama dengan ${labelB}.` : `${name} ${first} (sama).`;
      }
      const second = figures.money(`${name} ${labelB}`, b);
      const delta = figures.money(`Selisih ${name}`, Math.abs(a - b));
      const directionWord = a > b ? "naik" : "turun";
      return index === 0
        ? `${name} ${labelA} ${first}, ${labelB} ${second} (${directionWord} ${delta}).`
        : `${name} ${first} vs ${second} (${directionWord} ${delta}).`;
    })
    .join(" ");
  return { answer, figures: figures.all(), daysRecorded: current.daysRecorded, period: periodOf(range), function: intent.function };
}

async function answerOpenBalances(intent: AskIntent, queries: TanyaQueries): Promise<TanyaAnswer> {
  const figures = new FigureList();
  const kind = intent.balance ?? "BOTH";
  if (kind === "BOTH") {
    const [piutang, utang] = await Promise.all([queries.openBalances("PIUTANG"), queries.openBalances("UTANG")]);
    const piutangPart = formatBalanceSummary("Piutang", piutang, figures);
    const utangPart = formatBalanceSummary("Utang", utang, figures);
    const answer = `${piutangPart} · ${utangPart}.`;
    return { answer, figures: figures.all(), daysRecorded: null, period: null, function: intent.function };
  }
  const balances = await queries.openBalances(kind);
  if (balances.rows.length === 0) {
    const answer = kind === "PIUTANG" ? "Tidak ada yang belum bayar." : "Tidak ada utang yang belum dibayar.";
    return { answer, figures: [], daysRecorded: null, period: null, function: intent.function };
  }
  const rowTexts = balances.rows.slice(0, TOP_BALANCES).map((row) => {
    const name = row.personName ?? "Tanpa nama";
    return `${name} ${figures.money(name, row.remaining)}`;
  });
  const remainingCount = balances.rows.length - TOP_BALANCES;
  const overflow = remainingCount > 0 ? `, dan ${figures.count("Lainnya", remainingCount, "orang")} lainnya` : "";
  const heading = kind === "PIUTANG" ? "Belum bayar" : "Belum dibayar ke";
  const answer = `${heading}: ${rowTexts.join(", ")}${overflow}. Total ${figures.money("Total", balances.total)}.`;
  return { answer, figures: figures.all(), daysRecorded: null, period: null, function: intent.function };
}

function formatBalanceSummary(label: string, balances: OpenBalances, figures: FigureList): string {
  const total = figures.money(label, balances.total);
  const top = balances.rows[0];
  if (top === undefined || top.remaining <= 0) {
    return `${label} ${total}`;
  }
  const name = top.personName ?? "Tanpa nama";
  return `${label} ${total} (terbesar ${name} ${figures.money(name, top.remaining)})`;
}

function trendFromPrevious(
  current: number,
  previous: number,
  prevLabel: string,
  figures: FigureList,
  figureLabel: string,
): string {
  if (current === previous) {
    return `sama dengan ${prevLabel}`;
  }
  return `${current > previous ? "naik" : "turun"} dari ${prevLabel} (${figures.money(figureLabel, previous)})`;
}

function rankedHeading(isByItem: boolean, direction: "IN" | "OUT"): string {
  if (isByItem) {
    return direction === "IN" ? "Paling laku" : "Belanja terbesar";
  }
  return direction === "OUT" ? "Keluar terbesar" : "Masuk terbesar";
}

function noData(intent: AskIntent, range: PeriodRange | null): TanyaAnswer {
  return { answer: NO_DATA, figures: [], daysRecorded: null, period: range === null ? null : periodOf(range), function: intent.function };
}

// Collects figures and hands back their placeholders in order: {f0}, {f1}, ...
class FigureList {
  private readonly figures: TanyaFigure[] = [];

  money(label: string, rupiah: number): string {
    return this.add({ label, value: rupiah, unit: "IDR" });
  }

  quantity(label: string, quantity: string, unit: string | null): string {
    return this.add({ label, value: Number(quantity), unit: unit ?? "" });
  }

  count(label: string, value: number, unit: string): string {
    return this.add({ label, value, unit });
  }

  all(): TanyaFigure[] {
    return this.figures;
  }

  private add(figure: Omit<TanyaFigure, "key">): string {
    const key = `f${this.figures.length}`;
    this.figures.push({ key, ...figure });
    return `{${key}}`;
  }
}

function trendWord(current: number, other: number): string {
  if (current === other) {
    return "sama";
  }
  return current > other ? "naik" : "turun";
}

// Calendar periods on business dates. A week runs Monday to Sunday, as in
// Analisis (F7). The current period ends today.
export function resolvePeriod(kind: PeriodKind, offset: number, todayBusinessDate: string): PeriodRange {
  const today = new Date(`${todayBusinessDate}T00:00:00Z`);
  let from: Date;
  let to: Date;
  if (kind === "hari") {
    from = shiftDays(today, offset);
    to = from;
  } else if (kind === "minggu") {
    const daysSinceMonday = (today.getUTCDay() + 6) % 7;
    from = shiftDays(today, offset * 7 - daysSinceMonday);
    to = shiftDays(from, 6);
  } else if (kind === "bulan") {
    from = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + offset, 1));
    to = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + offset + 1, 0));
  } else {
    from = new Date(Date.UTC(today.getUTCFullYear() + offset, 0, 1));
    to = new Date(Date.UTC(today.getUTCFullYear() + offset, 11, 31));
  }
  const toDate = toIsoDate(to);
  return { kind, offset, from: toIsoDate(from), to: toDate > todayBusinessDate ? todayBusinessDate : toDate };
}

const LABELS: Record<PeriodKind, [current: string, previous: string, unit: string]> = {
  hari: ["hari ini", "kemarin", "hari"],
  minggu: ["minggu ini", "minggu lalu", "minggu"],
  bulan: ["bulan ini", "bulan lalu", "bulan"],
  tahun: ["tahun ini", "tahun lalu", "tahun"],
};

function periodLabel(range: PeriodRange): string {
  const [current, previous, unit] = LABELS[range.kind];
  if (range.offset === 0) {
    return current;
  }
  return range.offset === -1 ? previous : `${-range.offset} ${unit} lalu`;
}

function periodOf(range: PeriodRange): { from: string; to: string } {
  return { from: range.from, to: range.to };
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function shiftDays(date: Date, days: number): Date {
  const moved = new Date(date);
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved;
}

function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}
