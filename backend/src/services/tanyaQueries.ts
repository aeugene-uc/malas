import { prisma } from "../db.js";
import { BUNDLE_UNITS, isPackSizeKnown } from "./draftBuilder.js";
import { normaliseName } from "./normaliseName.js";
import type { OpenBalances, PeriodRange, RankOptions, Ranked, RankedRow, StockRow, TanyaQueries, Totals } from "./tanya.js";

// The 4 queries Tanya runs (spec §7.8), computed in code by spec §10's rules.
// Analisis (S7) uses the same rules and can build on these.
//
// - Masuk and Keluar count payments on their payment date, only in categories
//   counted in profit. A line with no category counts, like a plain sale.
// - Item and category figures count line totals on the transaction's date.
// - Days recorded are days with at least one entry, closed days left out.
// - Piutang is what customers still owe; Utang what the owner still owes, plus
//   any overpayment the owner must give back (Kembalikan).

export class StoreQueries implements TanyaQueries {
  constructor(
    private readonly storeId: string,
    // ISO weekdays, 1 is Monday.
    private readonly closedDays: number[],
  ) {}

  async totals(range: PeriodRange): Promise<Totals> {
    const { masuk, keluar } = splitPayments(await this.paymentsIn(range));
    return { masuk, keluar, daysRecorded: await this.daysRecorded(range) };
  }

  // Payments made in the period, with what each transaction's lines were for.
  // Tanya's totals and Analisis's summary both add these up with splitPayments,
  // so the two screens give the same numbers.
  async paymentsIn(range: { from: string; to: string }): Promise<DatedPaymentRow[]> {
    const payments = await prisma.payment.findMany({
      where: { date: { gte: toDate(range.from), lte: toDate(range.to) }, transaction: { storeId: this.storeId, deletedAt: null } },
      select: {
        date: true,
        amount: true,
        label: true,
        transaction: {
          select: { direction: true, lines: { select: { lineTotal: true, category: { select: { name: true, countedInProfit: true } } } } },
        },
      },
    });
    return payments.map((payment) => ({
      date: payment.date.toISOString().slice(0, 10),
      amount: payment.amount,
      label: payment.label,
      direction: payment.transaction.direction,
      lines: payment.transaction.lines.map((line) => ({
        lineTotal: line.lineTotal,
        categoryName: line.category?.name ?? null,
        countedInProfit: line.category?.countedInProfit ?? null,
      })),
    }));
  }

  async byItem(options: RankOptions): Promise<Ranked> {
    const [lines, conversions, daysRecorded] = await Promise.all([
      this.linesIn(options),
      prisma.itemUnitConversion.findMany({
        where: { storeId: this.storeId },
        select: { normalisedItemName: true, unitName: true, multiplier: true, baseUnit: true },
      }),
      this.daysRecorded(options.range),
    ]);
    const wanted = options.name === null ? null : normaliseName(options.name);
    const matchingLines: ItemRankLineInput[] = lines
      .filter((line) => line.item !== null)
      .filter((line) => wanted === null || (line.item?.normalisedName ?? "").includes(wanted))
      .map((line) => ({
        itemName: line.item!.name,
        normalisedName: line.item!.normalisedName,
        amount: line.lineTotal,
        quantity: line.quantity?.toString() ?? null,
        unit: line.unit,
        itemUnit: line.item!.unit,
      }));
    return {
      rows: rankItemLines({
        lines: matchingLines,
        conversions: conversions.map((conversion) => ({
          normalisedItemName: conversion.normalisedItemName,
          unitName: conversion.unitName,
          multiplier: Number(conversion.multiplier),
          baseUnit: conversion.baseUnit,
        })),
        limit: options.limit,
      }),
      daysRecorded,
    };
  }

  // A name may be a category ("bensin" as Operasional's own) or an item bought
  // in any category, so both are searched.
  async byCategory(options: RankOptions): Promise<Ranked> {
    const lines = await this.linesIn(options);
    const wanted = options.name === null ? null : normaliseName(options.name);
    const rows: RankInput[] = [];
    for (const line of lines) {
      const categoryName = line.category?.name ?? "Tanpa kategori";
      const isCategoryMatch = wanted === null || normaliseName(categoryName).includes(wanted);
      const isItemMatch = wanted !== null && (line.item?.normalisedName ?? "").includes(wanted);
      if (isCategoryMatch) {
        rows.push({ label: categoryName, amount: line.lineTotal, quantity: null, unit: null });
      } else if (isItemMatch) {
        rows.push({ label: line.item?.name ?? categoryName, amount: line.lineTotal, quantity: null, unit: null });
      }
    }
    return { rows: rankRows(rows, options.limit), daysRecorded: await this.daysRecorded(options.range) };
  }

  // The whole name: an item called Tas Belanja is not what "belanja" means.
  async hasItemOrCategory(name: string): Promise<boolean> {
    const [itemCount, categoryCount] = await Promise.all([
      prisma.item.count({ where: { storeId: this.storeId, normalisedName: normaliseName(name) } }),
      prisma.category.count({ where: { storeId: this.storeId, name } }),
    ]);
    return itemCount + categoryCount > 0;
  }

  // asOf gives the balances at the end of a past period (Analisis); null is now.
  async openBalances(kind: "PIUTANG" | "UTANG", asOf: string | null = null): Promise<OpenBalances> {
    const transactions = await prisma.transaction.findMany({
      where: { storeId: this.storeId, deletedAt: null, ...(asOf === null ? {} : { businessDate: { lte: toDate(asOf) } }) },
      select: {
        direction: true,
        total: true,
        person: { select: { name: true } },
        payments: { where: asOf === null ? {} : { date: { lte: toDate(asOf) } }, select: { amount: true } },
      },
    });
    return sumOpenBalances(
      transactions.map((transaction) => ({
        direction: transaction.direction,
        total: transaction.total,
        paid: transaction.payments.reduce((sum, payment) => sum + payment.amount, 0),
        personName: transaction.person?.name ?? null,
      })),
      kind,
    );
  }

  private async linesIn(options: RankOptions) {
    return prisma.line.findMany({
      where: {
        transaction: {
          storeId: this.storeId,
          deletedAt: null,
          direction: options.direction,
          businessDate: { gte: toDate(options.range.from), lte: toDate(options.range.to) },
        },
      },
      select: {
        lineTotal: true,
        quantity: true,
        unit: true,
        item: { select: { name: true, normalisedName: true, unit: true } },
        category: { select: { name: true } },
      },
    });
  }

  async daysRecorded(range: { from: string; to: string }): Promise<number> {
    const entries = await prisma.transaction.findMany({
      where: { storeId: this.storeId, deletedAt: null, businessDate: { gte: toDate(range.from), lte: toDate(range.to) } },
      select: { businessDate: true },
    });
    return countDaysRecorded(
      entries.map((entry) => entry.businessDate),
      this.closedDays,
    );
  }

  async stock(name: string | null): Promise<StockRow[]> {
    const [lines, conversions] = await Promise.all([
      prisma.line.findMany({
        where: {
          itemId: { not: null },
          quantity: { not: null },
          item: { trackStock: true },
          transaction: { storeId: this.storeId, deletedAt: null },
        },
        select: {
          quantity: true,
          unit: true,
          transaction: { select: { direction: true } },
          item: { select: { name: true, normalisedName: true, unit: true } },
        },
      }),
      prisma.itemUnitConversion.findMany({
        where: { storeId: this.storeId },
        select: { normalisedItemName: true, unitName: true, multiplier: true, baseUnit: true },
      }),
    ]);
    return computeStockRows({
      name,
      lines: lines
        .filter((line) => line.item !== null && line.quantity !== null)
        .map((line) => ({
          itemName: line.item!.name,
          normalisedName: line.item!.normalisedName,
          direction: line.transaction.direction,
          quantity: Number(line.quantity),
          unit: line.unit ?? line.item!.unit ?? null,
        })),
      conversions: conversions.map((conversion) => ({
        normalisedItemName: conversion.normalisedItemName,
        unitName: conversion.unitName,
        multiplier: Number(conversion.multiplier),
        baseUnit: conversion.baseUnit,
      })),
    });
  }
}

export type StockLineInput = {
  itemName: string;
  normalisedName: string;
  direction: "IN" | "OUT";
  quantity: number;
  unit: string | null;
};

export type UnitConversionInput = {
  normalisedItemName: string;
  unitName: string;
  multiplier: number;
  baseUnit: string | null;
};

const BUNDLE_UNIT_SET = new Set<string>(BUNDLE_UNITS);

export function computeStockRows(options: {
  name: string | null;
  lines: StockLineInput[];
  conversions: UnitConversionInput[];
}): StockRow[] {
  const wanted = options.name === null ? null : normaliseName(options.name);
  const conversionByKey = new Map<string, UnitConversionInput>();
  for (const conversion of options.conversions.filter(isPackSizeKnown)) {
    conversionByKey.set(`${conversion.normalisedItemName}|${conversion.unitName.toLowerCase()}`, conversion);
  }
  const byName = new Map<
    string,
    { name: string; bought: number; sold: number; baseUnit: string | null; unconvertedUnits: Set<string> }
  >();
  for (const line of options.lines) {
    if (wanted !== null && !line.normalisedName.includes(wanted)) {
      continue;
    }
    const existing = byName.get(line.normalisedName) ?? {
      name: line.itemName,
      bought: 0,
      sold: 0,
      baseUnit: null,
      unconvertedUnits: new Set<string>(),
    };
    const unitLower = line.unit?.toLowerCase() ?? null;
    const conversion = unitLower === null ? undefined : conversionByKey.get(`${line.normalisedName}|${unitLower}`);
    let effectiveQty = line.quantity;
    if (conversion !== undefined) {
      effectiveQty = line.quantity * conversion.multiplier;
      if (conversion.baseUnit !== null) {
        existing.baseUnit = conversion.baseUnit;
      }
    } else if (unitLower !== null && BUNDLE_UNIT_SET.has(unitLower)) {
      existing.unconvertedUnits.add(unitLower);
    } else if (line.unit !== null && existing.baseUnit === null) {
      existing.baseUnit = line.unit;
    }
    if (line.direction === "OUT") {
      existing.bought += effectiveQty;
    } else {
      existing.sold += effectiveQty;
    }
    byName.set(line.normalisedName, existing);
  }
  const roundQty = (value: number) => Math.round(value * 1000) / 1000;
  return [...byName.values()]
    .map((entry) => ({
      name: entry.name,
      bought: roundQty(entry.bought),
      sold: roundQty(entry.sold),
      remaining: roundQty(entry.bought - entry.sold),
      baseUnit: entry.baseUnit,
      unconvertedUnits: [...entry.unconvertedUnits],
    }))
    .sort((a, b) => Math.abs(b.remaining) - Math.abs(a.remaining) || b.sold - a.sold);
}

// ---- Pure rules, tested without a database ----------------------------------

// A transaction counts in profit unless all its lines sit in categories that do
// not (Modal masuk, Pinjaman masuk, ...). null is a line with no category.
export function isCountedInProfit(lineCategoryFlags: (boolean | null)[]): boolean {
  return lineCategoryFlags.length === 0 || lineCategoryFlags.some((flag) => flag !== false);
}

export type PaymentRow = {
  amount: number;
  label?: string | null;
  direction: "IN" | "OUT";
  lines: { lineTotal: number; categoryName: string | null; countedInProfit: boolean | null }[];
};

export type DatedPaymentRow = PaymentRow & { date: string };

export type PaymentMethodRow = {
  label: string;
  masuk: number;
  keluar: number;
  net: number;
};

export function normalisePaymentMethodLabel(raw: string | null | undefined): string {
  const trimmed = raw?.trim() ?? "";
  if (trimmed === "") return "Tunai";
  const lower = trimmed.toLowerCase();
  if (lower === "cash" || lower === "tunai") return "Tunai";
  if (lower === "qris") return "QRIS";
  if (lower === "transfer") return "Transfer";
  return trimmed;
}

export function groupPaymentsByMethod(payments: PaymentRow[]): PaymentMethodRow[] {
  const byKey = new Map<string, PaymentMethodRow>();
  for (const payment of payments) {
    const label = normalisePaymentMethodLabel(payment.label);
    const key = label.toLowerCase();
    const existing = byKey.get(key) ?? { label, masuk: 0, keluar: 0, net: 0 };
    if (payment.direction === "IN") {
      existing.masuk += payment.amount;
    } else {
      existing.keluar += payment.amount;
    }
    existing.net = existing.masuk - existing.keluar;
    byKey.set(key, existing);
  }
  return [...byKey.values()].sort((a, b) => b.masuk + b.keluar - (a.masuk + a.keluar));
}

// Spec §7.6: money not counted in profit gets its own line, in four groups.
// Loans and money held for others are shown net: in minus out.
export type NotCountedInProfit = { modal: number; ambilPribadi: number; pinjaman: number; titipan: number };

type NotCountedGroup = keyof NotCountedInProfit;
const GROUP_BY_CATEGORY: Record<string, NotCountedGroup> = {
  "Modal masuk": "modal",
  "Ambil pribadi": "ambilPribadi",
  "Pinjaman masuk": "pinjaman",
  "Bayar pinjaman": "pinjaman",
  "Uang titipan": "titipan",
};

// Adds up payments into Masuk, Keluar and the not-in-profit groups. A payment
// not counted in profit goes to the group of its transaction's largest line.
export function splitPayments(payments: PaymentRow[]): { masuk: number; keluar: number; notCountedInProfit: NotCountedInProfit } {
  let masuk = 0;
  let keluar = 0;
  const notCountedInProfit: NotCountedInProfit = { modal: 0, ambilPribadi: 0, pinjaman: 0, titipan: 0 };
  for (const payment of payments) {
    if (isCountedInProfit(payment.lines.map((line) => line.countedInProfit))) {
      if (payment.direction === "IN") masuk += payment.amount;
      else keluar += payment.amount;
      continue;
    }
    const largestLine = [...payment.lines].sort((a, b) => b.lineTotal - a.lineTotal)[0];
    const group = GROUP_BY_CATEGORY[largestLine?.categoryName ?? ""];
    if (group !== undefined) {
      notCountedInProfit[group] += payment.direction === "IN" ? payment.amount : -payment.amount;
    }
  }
  return { masuk, keluar, notCountedInProfit };
}

export function countDaysRecorded(businessDates: Date[], closedDays: number[]): number {
  const openDays = new Set<string>();
  for (const date of businessDates) {
    const isoWeekday = date.getUTCDay() === 0 ? 7 : date.getUTCDay();
    if (!closedDays.includes(isoWeekday)) {
      openDays.add(date.toISOString().slice(0, 10));
    }
  }
  return openDays.size;
}

export type RankInput = { label: string; amount: number; quantity: string | null; unit: string | null };

export type ItemRankLineInput = {
  itemName: string;
  normalisedName: string;
  amount: number;
  quantity: string | null;
  unit: string | null;
  itemUnit: string | null;
};

// Converts bundle-unit item lines (e.g. 2 dus with 1 dus = 6 botol) into base
// units before ranking so Tanya never sums 2 dus + 3 botol into "5 botol".
export function rankItemLines(options: {
  lines: ItemRankLineInput[];
  conversions: UnitConversionInput[];
  limit: number;
}): RankedRow[] {
  const conversionByKey = new Map<string, UnitConversionInput>();
  for (const conversion of options.conversions) {
    conversionByKey.set(`${conversion.normalisedItemName}|${conversion.unitName.toLowerCase()}`, conversion);
  }
  const totalsByName = new Map<
    string,
    { name: string; amount: number; thousandths: number | null; unit: string | null; hasMixedUnits: boolean }
  >();
  for (const line of options.lines) {
    const existing = totalsByName.get(line.normalisedName) ?? {
      name: line.itemName,
      amount: 0,
      thousandths: null,
      unit: null,
      hasMixedUnits: false,
    };
    existing.amount += line.amount;
    if (line.quantity !== null) {
      const effectiveUnit = line.unit ?? line.itemUnit ?? null;
      const unitLower = effectiveUnit?.toLowerCase() ?? null;
      const conversion = unitLower === null ? undefined : conversionByKey.get(`${line.normalisedName}|${unitLower}`);
      let lineThousandths = toThousandths(line.quantity);
      let resolvedUnit = effectiveUnit;
      if (conversion !== undefined) {
        lineThousandths = Math.round(lineThousandths * conversion.multiplier);
        resolvedUnit = conversion.baseUnit ?? line.itemUnit ?? effectiveUnit;
      }
      if (existing.unit === null && resolvedUnit !== null) {
        existing.unit = resolvedUnit;
      } else if (
        existing.unit !== null &&
        resolvedUnit !== null &&
        existing.unit.toLowerCase() !== resolvedUnit.toLowerCase()
      ) {
        existing.hasMixedUnits = true;
      }
      existing.thousandths = (existing.thousandths ?? 0) + lineThousandths;
    }
    totalsByName.set(line.normalisedName, existing);
  }
  return [...totalsByName.values()]
    .map((total) => ({
      name: total.name,
      amount: total.amount,
      quantity: total.thousandths === null || total.hasMixedUnits ? null : formatThousandths(total.thousandths),
      unit: total.hasMixedUnits ? null : total.unit,
    }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, options.limit);
}

// Adds up lines with the same label, largest amount first. Quantities add in
// thousandths so "0.5" + "0.25" stays exact.
export function rankRows(rows: RankInput[], limit: number): RankedRow[] {
  const totalsByLabel = new Map<
    string,
    { amount: number; thousandths: number | null; unit: string | null; hasMixedUnits: boolean }
  >();
  for (const row of rows) {
    const total = totalsByLabel.get(row.label) ?? { amount: 0, thousandths: null, unit: row.unit, hasMixedUnits: false };
    total.amount += row.amount;
    if (row.quantity !== null) {
      if (total.unit === null && row.unit !== null) {
        total.unit = row.unit;
      } else if (total.unit !== null && row.unit !== null && total.unit.toLowerCase() !== row.unit.toLowerCase()) {
        total.hasMixedUnits = true;
      }
      total.thousandths = (total.thousandths ?? 0) + toThousandths(row.quantity);
    }
    totalsByLabel.set(row.label, total);
  }
  return [...totalsByLabel.entries()]
    .map(([name, total]) => ({
      name,
      amount: total.amount,
      quantity: total.thousandths === null || total.hasMixedUnits ? null : formatThousandths(total.thousandths),
      unit: total.hasMixedUnits ? null : total.unit,
    }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, limit);
}

export type BalanceInput = { direction: "IN" | "OUT"; total: number; paid: number; personName: string | null };

export function sumOpenBalances(transactions: BalanceInput[], kind: "PIUTANG" | "UTANG"): OpenBalances {
  const remainingByPerson = new Map<string | null, number>();
  for (const transaction of transactions) {
    const remaining = transaction.total - transaction.paid;
    const isPiutang = transaction.direction === "IN" && remaining > 0;
    // Money out not yet paid, or money in paid beyond its total (Kembalikan).
    const owedByOwner = transaction.direction === "OUT" ? Math.max(0, remaining) : Math.max(0, -remaining);
    const amount = kind === "PIUTANG" ? (isPiutang ? remaining : 0) : owedByOwner;
    if (amount > 0) {
      remainingByPerson.set(transaction.personName, (remainingByPerson.get(transaction.personName) ?? 0) + amount);
    }
  }
  const rows = [...remainingByPerson.entries()].map(([personName, remaining]) => ({ personName, remaining })).sort((a, b) => b.remaining - a.remaining);
  return { rows, total: rows.reduce((sum, row) => sum + row.remaining, 0) };
}

function toDate(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00Z`);
}

function toThousandths(quantity: string): number {
  const negative = quantity.startsWith("-");
  const [whole = "0", fraction = ""] = quantity.replace("-", "").split(".");
  const value = Number(whole) * 1000 + Number(fraction.padEnd(3, "0").slice(0, 3));
  return negative ? -value : value;
}

function formatThousandths(value: number): string {
  const sign = value < 0 ? "-" : "";
  const absolute = Math.abs(value);
  const fraction = String(absolute % 1000).padStart(3, "0").replace(/0+$/, "");
  const whole = Math.trunc(absolute / 1000);
  return fraction === "" ? `${sign}${whole}` : `${sign}${whole}.${fraction}`;
}
