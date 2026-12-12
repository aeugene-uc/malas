import { createHash } from "node:crypto";
import { Prisma, type Category, type Item } from "@prisma/client";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";
import { buildWarning, type Warning } from "../warnings.js";
import { resolveBusinessDate } from "./businessDate.js";
import { defaultTrackStock } from "./catalogService.js";
import * as draftBuilder from "./draftBuilder.js";
import { normaliseName } from "./normaliseName.js";
import * as saveRules from "./saveRules.js";
import { TRANSACTION_ROW_SELECT, toTransactionRow, type TransactionRow } from "./transactionRows.js";

// Simpan (spec §7.3, contract "Transactions — the save path"). Code resolves
// names, recomputes every number (§5.1), flags what is unclear without blocking
// (§5.4) and makes a retried save replay instead of recording twice.

export type Direction = "IN" | "OUT";
export type Source = "TYPED" | "VOICE" | "PHOTO" | "NOTEBOOK";

export type PriceKind = "SELL" | "BUY";

export type SaveLine = {
  itemId: string | null;
  itemName: string | null;
  categoryId: string | null;
  quantity: string | null;
  unit: string | null;
  unitPrice: number | null;
  lineTotal: number | null;
  priceKind?: PriceKind | null;
  sellPrice?: number | null;
  sellUnit?: string | null;
  unitMultiplier?: number | null;
  unitBaseUnit?: string | null;
};

export type SavePayment = { date: string; amount: number; label: string | null };

export type SaveRequest = {
  businessDate: string | null;
  direction: Direction;
  total: number | null;
  personId: string | null;
  personName: string | null;
  dueDate: string | null;
  source: Source;
  inputId: string | null;
  linkedTransactionId: string | null;
  note: string | null;
  lines: SaveLine[];
  payments: SavePayment[];
};

export type SavedLineRow = TransactionRow["lines"][number] & { isNew: boolean };
export type SaveResponse = { transaction: Omit<TransactionRow, "lines"> & { lines: SavedLineRow[] }; warnings: Warning[] };

type Tx = Prisma.TransactionClient;

// The category a line gets when neither the owner nor its item chose one
// (spec §4.2's fixed list).
const DEFAULT_CATEGORY_BY_DIRECTION: Record<Direction, string> = { IN: "Penjualan", OUT: "Lainnya" };

export async function save(options: { storeId: string; request: SaveRequest; idempotencyKey: string }): Promise<SaveResponse> {
  const { storeId, request, idempotencyKey } = options;
  const { businessDate, ...content } = request;
  const requestHash = createHash("sha256").update(JSON.stringify(content)).digest("hex");
  const replayed = await findReplay({ storeId, idempotencyKey, requestHash, businessDate });
  if (replayed !== null) {
    return replayed;
  }
  try {
    return await prisma.$transaction(async (tx) => {
      const response = await writeTransaction(tx, storeId, request);
      await tx.idempotencyKey.create({ data: { storeId, key: idempotencyKey, requestHash, response: response as unknown as Prisma.InputJsonValue } });
      return response;
    });
  } catch (error) {
    // Two sends of the same draft at once: the second loses on the unique key
    // and its whole write rolls back, so it answers with the first one's save.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const winner = await findReplay({ storeId, idempotencyKey, requestHash, businessDate });
      if (winner !== null) {
        return winner;
      }
    }
    throw error;
  }
}

async function findReplay(options: { storeId: string; idempotencyKey: string; requestHash: string; businessDate: string | null }): Promise<SaveResponse | null> {
  const stored = await prisma.idempotencyKey.findUnique({ where: { storeId_key: { storeId: options.storeId, key: options.idempotencyKey } } });
  if (stored === null) {
    return null;
  }
  const response = stored.response as unknown as SaveResponse;
  // A save kept on the phone comes back with the day "Hari ini" was, which the
  // first send left out, so only a date that differs from the saved one counts.
  const isSameDate = options.businessDate === null || options.businessDate === response.transaction.businessDate;
  if (stored.requestHash !== options.requestHash || !isSameDate) {
    throw new ApiError({ code: "IDEMPOTENCY_CONFLICT", message: "Catatan ini sudah disimpan dengan isi lain" });
  }
  return response;
}

type PendingLine = {
  itemId: string | null;
  categoryId: string;
  quantity: string | null;
  unit: string | null;
  unitPrice: number | null;
  lineTotal: number;
  discount: number;
  isNew: boolean;
  warningCodes: ("PRICE_IMPLAUSIBLE" | "ITEM_NO_PRICE")[];
};

async function writeTransaction(tx: Tx, storeId: string, request: SaveRequest): Promise<SaveResponse> {
  const entry = await prepareEntry(tx, { storeId, request, editingId: null });
  const original = await findReturOriginal(tx, { storeId, request });
  if (original !== null) {
    await requireReturFits(tx, { original, refund: -entry.total, editingId: null });
  }
  const returPlan = original === null ? null : saveRules.planRetur({ refund: -entry.total, openOnOriginal: original.total - sumAmounts(original.payments) });
  // §4.2: a retur's money is worked out by code, so the client's payments are
  // not used. The part that cancels an open balance is a matching pair of
  // payments that moves no cash; the rest is cash given back today.
  const payments = returPlan === null ? datePayments(request, entry.businessDate) : [{ date: entry.businessDate, amount: entry.total, label: RETUR_LABEL }];

  const created = await tx.transaction.create({
    data: {
      storeId,
      businessDate: toDbDate(entry.businessDate),
      direction: request.direction,
      total: entry.total,
      personId: entry.personId,
      dueDate: request.dueDate === null ? null : toDbDate(request.dueDate),
      linkedTransactionId: request.linkedTransactionId,
      source: request.source,
      inputId: request.inputId,
      note: request.note,
      payments: { create: payments.map((payment) => ({ date: toDbDate(payment.date), amount: payment.amount, label: payment.label })) },
    },
  });
  if (original !== null && returPlan !== null && returPlan.settledAgainstOriginal > 0) {
    await tx.payment.create({ data: { transactionId: original.id, date: toDbDate(entry.businessDate), amount: returPlan.settledAgainstOriginal, label: RETUR_LABEL } });
  }
  if (request.linkedTransactionId === null) {
    await syncLoanUtang(tx, { storeId, transactionId: created.id, request, entry });
  }

  const { warnings, newLineIds } = await writeLines(tx, { transactionId: created.id, entry });
  if (entry.duplicateId !== null) warnings.push(buildWarning("DUPLICATE_SUSPECTED", { transactionId: entry.duplicateId }));
  if (entry.isLumpSumMix) warnings.push(buildWarning("LUMP_SUM_WITH_ITEMISED", { transactionId: created.id }));
  if (returPlan === null && saveRules.isOverpaid(entry.total, request.payments)) warnings.push(buildWarning("OVERPAID", { transactionId: created.id }));
  return { transaction: await readSavedRow(tx, { transactionId: created.id, newLineIds }), warnings };
}

const RETUR_LABEL = "retur";

// What Simpan and an edit both work out before writing: the date, the person,
// every line with its money, the total and the soft warnings that need a query.
type Entry = {
  businessDate: string;
  total: number;
  personId: string | null;
  linesToSave: PendingLine[];
  hasTotalGap: boolean;
  duplicateId: string | null;
  isLumpSumMix: boolean;
  categories: Category[];
};

async function prepareEntry(tx: Tx, options: { storeId: string; request: SaveRequest; editingId: string | null }): Promise<Entry> {
  const { storeId, request } = options;
  const store = await tx.store.findUniqueOrThrow({ where: { id: storeId } });
  const today = resolveBusinessDate({ now: new Date(), timezone: store.timezone, dayChangeHour: store.dayChangeHour });
  const businessDate = request.businessDate ?? today;
  if (businessDate > today) {
    throw new ApiError({ code: "VALIDATION_FAILED", message: "Tanggal belum lewat", fields: { businessDate: "Tanggal belum lewat" } });
  }
  await requireOwnedLinks(tx, storeId, request);
  const personId = await resolvePerson(tx, storeId, request);
  const categories = await tx.category.findMany({ where: { storeId } });
  const defaultCategoryId = findDefaultCategory(categories, request.direction).id;

  const pendingLines: PendingLine[] = [];
  for (const [index, line] of request.lines.entries()) {
    pendingLines.push(await resolveLine(tx, { storeId, businessTypes: store.businessTypes, direction: request.direction, line, index, categories, defaultCategoryId }));
  }

  // The app keeps `total` equal to the line totals it knows, so a line whose
  // price only the server filled in adds to the total rather than becoming a
  // gap (#260: unknown prices travel as null).
  const knownLineSum = saveRules.sumLineTotals(request.lines.map((line) => ({ lineTotal: line.lineTotal ?? 0 })));
  const serverFilledSum = saveRules.sumLineTotals(pendingLines.filter((_, index) => request.lines[index]?.lineTotal === null));
  const computedLineSum = saveRules.sumLineTotals(pendingLines);
  // A client that priced those lines itself already counted them in `total`.
  const total = request.total === computedLineSum ? computedLineSum : (request.total ?? knownLineSum) + serverFilledSum;
  const settled = saveRules.settleTotalGap(pendingLines, total);
  const linesToSave = settled.lines;
  if (settled.extraLineTotal !== null) {
    linesToSave.push({ itemId: null, categoryId: defaultCategoryId, quantity: null, unit: null, unitPrice: null, lineTotal: settled.extraLineTotal, discount: 0, isNew: false, warningCodes: [] });
  }

  // A quantity heard wrong can multiply a price past what the columns hold.
  if ([total, ...linesToSave.flatMap((line) => [line.lineTotal, line.discount])].some((amount) => Math.abs(amount) > saveRules.MAX_MONEY)) {
    throw new ApiError({ code: "VALIDATION_FAILED", message: "Jumlah uang tidak valid", fields: { total: "Jumlah uang tidak valid" } });
  }

  const isSale = request.direction === "IN" && linesToSave.some((line) => categories.find((category) => category.id === line.categoryId)?.countedInProfit === true);
  return {
    businessDate,
    total,
    personId,
    linesToSave,
    hasTotalGap: request.lines.length > 0 && total !== computedLineSum,
    duplicateId: await findDuplicate(tx, { storeId, request, businessDate, total, editingId: options.editingId }),
    isLumpSumMix: isSale && (await mixesLumpSumAndItemised(tx, { storeId, businessDate, isItemised: linesToSave.some((line) => line.itemId !== null), editingId: options.editingId })),
    categories,
  };
}

async function writeLines(tx: Tx, options: { transactionId: string; entry: Entry }): Promise<{ warnings: Warning[]; newLineIds: Set<string> }> {
  const warnings: Warning[] = [];
  const newLineIds = new Set<string>();
  for (const line of options.entry.linesToSave) {
    const { id } = await tx.line.create({
      data: { transactionId: options.transactionId, itemId: line.itemId, categoryId: line.categoryId, quantity: line.quantity, unit: line.unit, unitPrice: line.unitPrice, lineTotal: line.lineTotal, discount: line.discount },
    });
    if (line.isNew) newLineIds.add(id);
    warnings.push(...line.warningCodes.map((code) => buildWarning(code, { lineId: id })));
  }
  if (options.entry.hasTotalGap) {
    warnings.push(buildWarning("TOTAL_MISMATCH", { transactionId: options.transactionId }));
  }
  return { warnings, newLineIds };
}

async function readSavedRow(tx: Tx, options: { transactionId: string; newLineIds: Set<string> }): Promise<SaveResponse["transaction"]> {
  const row = toTransactionRow(await tx.transaction.findUniqueOrThrow({ where: { id: options.transactionId }, select: TRANSACTION_ROW_SELECT }));
  return { ...row, lines: row.lines.map((line) => ({ ...line, isNew: options.newLineIds.has(line.id) })) };
}

// A retur is an entry linked to its original with a negative total (§4.2). It
// must point the same way as the original.
async function findReturOriginal(tx: Tx, options: { storeId: string; request: SaveRequest }): Promise<{ id: string; total: number; payments: { amount: number }[] } | null> {
  const { request } = options;
  if (request.linkedTransactionId === null) {
    return null;
  }
  const original = await tx.transaction.findFirstOrThrow({
    where: { id: request.linkedTransactionId, storeId: options.storeId },
    select: { id: true, direction: true, total: true, payments: { select: { amount: true } } },
  });
  if (original.direction !== request.direction) {
    throw new ApiError({ code: "VALIDATION_FAILED", message: "Retur harus searah dengan catatan asal", fields: { direction: "Retur harus searah dengan catatan asal" } });
  }
  return request.total !== null && request.total < 0 ? original : null;
}

// More given back than was charged would take Masuk below what was sold.
async function requireReturFits(tx: Tx, options: { original: { id: string; total: number }; refund: number; editingId: string | null }): Promise<void> {
  const { original, refund, editingId } = options;
  if (refund > original.total - (await sumReturned(tx, { originalId: original.id, exceptId: editingId }))) {
    throw new ApiError({ code: "VALIDATION_FAILED", message: "Retur melebihi catatan asal", fields: { total: "Retur melebihi catatan asal" } });
  }
}

async function sumReturned(tx: Tx, options: { originalId: string; exceptId: string | null }): Promise<number> {
  const { originalId, exceptId } = options;
  const returs = await tx.transaction.aggregate({
    where: { linkedTransactionId: originalId, deletedAt: null, total: { lt: 0 }, ...(exceptId === null ? {} : { id: { not: exceptId } }) },
    _sum: { total: true },
  });
  return -(returs._sum.total ?? 0);
}

// §4.2: Pinjaman masuk opens an Utang of the same amount with the lender as the
// person. Bayar on that Utang is the Bayar pinjaman. An edit of the loan changes
// its Utang too, and an entry that is no longer a loan has none.
async function syncLoanUtang(tx: Tx, options: { storeId: string; transactionId: string; request: SaveRequest; entry: Entry }): Promise<void> {
  const { storeId, transactionId, request, entry } = options;
  const loanCategory = entry.categories.find((category) => category.fixed && category.direction === "IN" && category.name === LOAN_IN_CATEGORY);
  const loanAmount = saveRules.sumLineTotals(entry.linesToSave.filter((line) => line.categoryId === loanCategory?.id));
  // Above 0, because a purchase's Retur is linked the same way. An Utang the
  // owner deleted is found too, so an edit of the loan does not open a second one.
  const utang = await tx.transaction.findFirst({ where: { storeId, linkedTransactionId: transactionId, direction: "OUT", total: { gt: 0 } }, select: { id: true } });
  if (loanAmount <= 0) {
    // Unlinked, so an edit back to a loan opens a new Utang.
    if (utang !== null) await tx.transaction.update({ where: { id: utang.id }, data: { deletedAt: new Date(), linkedTransactionId: null } });
    return;
  }
  const repayCategory = entry.categories.find((category) => category.fixed && category.direction === "OUT" && category.name === LOAN_REPAY_CATEGORY);
  const money = {
    businessDate: toDbDate(entry.businessDate),
    total: loanAmount,
    personId: entry.personId,
    dueDate: request.dueDate === null ? null : toDbDate(request.dueDate),
    lines: { create: [{ categoryId: repayCategory?.id ?? null, lineTotal: loanAmount }] },
  };
  if (utang === null) {
    await tx.transaction.create({ data: { storeId, direction: "OUT", linkedTransactionId: transactionId, source: request.source, ...money } });
  } else {
    await tx.line.deleteMany({ where: { transactionId: utang.id } });
    await tx.transaction.update({ where: { id: utang.id }, data: money });
  }
}

const LOAN_IN_CATEGORY = "Pinjaman masuk";
const LOAN_REPAY_CATEGORY = "Bayar pinjaman";

// An entry for Hari ini comes without a date. Its payment does carry one, from
// when the app last loaded, and that is yesterday if it stayed open overnight.
function datePayments(request: SaveRequest, businessDate: string): SavePayment[] {
  return request.businessDate === null ? request.payments.map((payment) => ({ ...payment, date: businessDate })) : request.payments;
}

function sumAmounts(payments: { amount: number }[]): number {
  return payments.reduce((sum, payment) => sum + payment.amount, 0);
}

// ---- Lines ------------------------------------------------------------------

async function resolveLine(
  tx: Tx,
  options: { storeId: string; businessTypes: unknown; direction: Direction; line: SaveLine; index: number; categories: Category[]; defaultCategoryId: string },
): Promise<PendingLine> {
  const { storeId, direction, line, index } = options;
  const chosenCategoryId = requireCategory(options.categories, { categoryId: line.categoryId, direction, field: `lines.${index}.categoryId` });
  const kind = direction === "IN" ? "SOLD" : "BOUGHT";
  const effectivePriceKind: PriceKind = line.priceKind ?? (direction === "IN" ? "SELL" : "BUY");
  const found = await findItem(tx, { storeId, kind, line, field: `lines.${index}.itemId` });
  const unitConversion =
    found !== null && line.unit !== null
      ? await tx.itemUnitConversion.findUnique({
          where: {
            storeId_normalisedItemName_unitName: {
              storeId,
              normalisedItemName: found.normalisedName,
              unitName: line.unit.toLowerCase(),
            },
          },
        })
      : null;
  const isSameUnit =
    found === null ||
    line.unit === null ||
    found.unit === null ||
    line.unit.toLowerCase() === found.unit.toLowerCase();
  const savedPrice =
    unitConversion !== null
      ? (effectivePriceKind === "BUY" ? unitConversion.buyPrice : unitConversion.savedPrice)
      : isSameUnit
        ? (found?.savedPrice ?? null)
        : null;
  const money = saveRules.computeLineMoney(line, savedPrice);
  const foundCategoryId =
    found?.categoryId != null &&
    options.categories.some((category) => category.id === found.categoryId && category.direction === direction)
      ? found.categoryId
      : null;
  const categoryId = chosenCategoryId ?? foundCategoryId ?? options.defaultCategoryId;
  const isImplausible = line.unitPrice !== null && saveRules.isPriceImplausible(line.unitPrice, savedPrice);

  const isRetur = line.quantity !== null && line.quantity.startsWith("-");
  const isSingleUnit = line.quantity === null || saveRules.toMilli(line.quantity) === 1000;
  const effectiveUnitPrice =
    money.unitPrice ?? (!isRetur && isSingleUnit && money.lineTotal > 0 ? money.lineTotal : null);

  let item: Item | null = found;
  let isNew = false;
  if (item === null && line.itemName !== null) {
    // §7.3: a new item is created on save and marked Baru. If the opposite side
    // already has an item with this name, inherit its trackStock (and unit when
    // none was spoken) so stock tracking stays consistent across Jual and Beli.
    const normalisedName = normaliseName(line.itemName);
    const oppositeKind = kind === "SOLD" ? "BOUGHT" : "SOLD";
    const oppositeItem = await tx.item.findUnique({
      where: { storeId_normalisedName_kind: { storeId, normalisedName, kind: oppositeKind } },
    });
    const effectiveUnit = line.unit ?? oppositeItem?.unit ?? null;
    item = await tx.item.create({
      data: {
        storeId,
        name: line.itemName,
        normalisedName,
        kind,
        categoryId,
        savedPrice: effectiveUnitPrice,
        unit: effectiveUnit,
        trackStock: oppositeItem?.trackStock ?? defaultTrackStock(options.businessTypes, effectiveUnit),
      },
    });
    isNew = true;
  } else if (item !== null && !isImplausible) {
    await rememberLastPrice(tx, { item, line, effectiveUnitPrice, effectivePriceKind, isRetur });
  }

  const effectiveUnit = line.unit ?? item?.unit ?? null;
  const sellUnit = line.sellUnit?.trim().toLowerCase() ?? null;
  const isSoldInOtherUnit = sellUnit !== null && sellUnit !== "" && sellUnit !== effectiveUnit?.toLowerCase();
  if (isSoldInOtherUnit && item !== null && !isRetur && line.sellPrice != null && line.sellPrice > 0) {
    await saveSellPriceOfUnit(tx, { storeId, normalisedItemName: item.normalisedName, unitName: sellUnit, savedPrice: line.sellPrice });
  }
  const sellToSave =
    !isRetur && !isSoldInOtherUnit && line.sellPrice != null && line.sellPrice > 0
      ? line.sellPrice
      : !isRetur && !isImplausible && effectivePriceKind === "SELL" && effectiveUnitPrice !== null && effectiveUnitPrice > 0
        ? effectiveUnitPrice
        : null;
  const buyToSave =
    !isRetur && !isImplausible && effectivePriceKind === "BUY" && effectiveUnitPrice !== null && effectiveUnitPrice > 0
      ? effectiveUnitPrice
      : null;

  // A lusin is always 12, so stock can count it without asking.
  const packSize = line.unitMultiplier ?? (effectiveUnit?.toLowerCase() === "lusin" ? 12 : null);
  if (packSize !== null && packSize > 0 && item !== null && effectiveUnit !== null) {
    const unitName = effectiveUnit.toLowerCase();
    const trimmedBase = line.unitBaseUnit?.trim().toLowerCase() ?? "";
    const baseUnit = trimmedBase.length > 0 ? trimmedBase : ((await findLooseUnit(tx, item)) ?? "pcs");
    const unitKey = { storeId, normalisedItemName: item.normalisedName, unitName };
    const savedRow = await tx.itemUnitConversion.findUnique({ where: { storeId_normalisedItemName_unitName: unitKey } });
    const isPackSizeNew = savedRow === null || !draftBuilder.isPackSizeKnown(savedRow);
    await tx.itemUnitConversion.upsert({
      where: { storeId_normalisedItemName_unitName: unitKey },
      create: {
        storeId,
        normalisedItemName: item.normalisedName,
        unitName,
        multiplier: packSize,
        baseUnit,
        ...(sellToSave !== null ? { savedPrice: sellToSave } : {}),
        ...(buyToSave !== null ? { buyPrice: buyToSave } : {}),
      },
      update: {
        ...(line.unitMultiplier != null || isPackSizeNew ? { multiplier: packSize } : {}),
        ...(trimmedBase.length > 0 || isPackSizeNew ? { baseUnit } : {}),
        ...(sellToSave !== null ? { savedPrice: sellToSave } : {}),
        ...(buyToSave !== null ? { buyPrice: buyToSave } : {}),
      },
    });
  } else if (item !== null && (sellToSave !== null || buyToSave !== null)) {
    const unitName = (effectiveUnit ?? "pcs").toLowerCase();
    const existingConversion = await tx.itemUnitConversion.findUnique({
      where: {
        storeId_normalisedItemName_unitName: {
          storeId,
          normalisedItemName: item.normalisedName,
          unitName,
        },
      },
    });
    const oppositeKind = item.kind === "SOLD" ? "BOUGHT" : "SOLD";
    const oppositeItem = await tx.item.findUnique({
      where: { storeId_normalisedName_kind: { storeId, normalisedName: item.normalisedName, kind: oppositeKind } },
    });
    const isOtherUnitThanItem = item.unit !== null && item.unit.toLowerCase() !== unitName;
    const needsUnitRow =
      isOtherUnitThanItem ||
      (item.kind === "SOLD" && buyToSave !== null) ||
      (item.kind === "BOUGHT" && sellToSave !== null) ||
      oppositeItem !== null;
    if (existingConversion !== null) {
      await tx.itemUnitConversion.update({
        where: { id: existingConversion.id },
        data: {
          ...(sellToSave !== null ? { savedPrice: sellToSave } : {}),
          ...(buyToSave !== null ? { buyPrice: buyToSave } : {}),
        },
      });
    } else if (needsUnitRow) {
      const soldItem = item.kind === "SOLD" ? item : oppositeItem;
      const boughtItem = item.kind === "BOUGHT" ? item : oppositeItem;
      await tx.itemUnitConversion.create({
        data: {
          storeId,
          normalisedItemName: item.normalisedName,
          unitName,
          multiplier: 1,
          baseUnit: unitName,
          savedPrice: sellToSave ?? savedPriceInUnit(soldItem, unitName),
          buyPrice: buyToSave ?? savedPriceInUnit(boughtItem, unitName),
        },
      });
    }
  }

  const warningCodes: PendingLine["warningCodes"] = [];
  if (isImplausible) warningCodes.push("PRICE_IMPLAUSIBLE");
  if (money.hasNoPrice || (item !== null && money.unitPrice === null && item.savedPrice === null)) warningCodes.push("ITEM_NO_PRICE");
  return { itemId: item?.id ?? null, categoryId, quantity: line.quantity, unit: effectiveUnit, unitPrice: money.unitPrice, lineTotal: money.lineTotal, discount: money.discount, isNew, warningCodes };
}

// "Beli 2 dus, jualnya 4 ribu per botol": the price belongs to a botol.
async function saveSellPriceOfUnit(
  tx: Tx,
  row: { storeId: string; normalisedItemName: string; unitName: string; savedPrice: number },
): Promise<void> {
  const { storeId, normalisedItemName, unitName, savedPrice } = row;
  await tx.itemUnitConversion.upsert({
    where: { storeId_normalisedItemName_unitName: { storeId, normalisedItemName, unitName } },
    create: { ...row, multiplier: 1, baseUnit: unitName },
    update: { savedPrice },
  });
}

// What the item is counted in when loose, bought or sold: telur in butir.
async function findLooseUnit(tx: Tx, item: Item): Promise<string | null> {
  const items = await tx.item.findMany({ where: { storeId: item.storeId, normalisedName: item.normalisedName } });
  const units = items.map((each) => each.unit?.toLowerCase()).filter((unit) => unit !== undefined);
  return units.find((unit) => !draftBuilder.holdsSmallerUnits(unit)) ?? null;
}

// The price of a dus says nothing about the price of a botol.
function savedPriceInUnit(item: Item | null, unitName: string): number | null {
  return (item?.unit ?? "pcs").toLowerCase() === unitName ? (item?.savedPrice ?? null) : null;
}

// Match items within the transaction's own kind (SOLD for IN, BOUGHT for OUT)
// so a sale never attaches to a BOUGHT item or inherits an OUT category, and
// a purchase always links to a BOUGHT item (keeping price-rise alerts working).
async function findItem(tx: Tx, options: { storeId: string; kind: "SOLD" | "BOUGHT"; line: SaveLine; field: string }): Promise<Item | null> {
  const { storeId, kind, line } = options;
  if (line.itemId !== null) {
    const item = await tx.item.findFirst({ where: { id: line.itemId, storeId } });
    if (item === null) {
      throw new ApiError({ code: "VALIDATION_FAILED", message: "Barang tidak ditemukan", fields: { [options.field]: "Barang tidak ditemukan" } });
    }
    if (item.kind === kind) {
      return item;
    }
    return tx.item.findUnique({ where: { storeId_normalisedName_kind: { storeId, normalisedName: item.normalisedName, kind } } });
  }
  if (line.itemName === null) {
    return null;
  }
  const normalisedName = normaliseName(line.itemName);
  return tx.item.findUnique({ where: { storeId_normalisedName_kind: { storeId, normalisedName, kind } } });
}

// §7.3 + #116: an item's saved price becomes the last price used for its own
// side (SOLD <-> SELL, BOUGHT <-> BUY), so buying a sold item never overwrites
// its selling price. A retur's price is the old one, so it changes nothing.
async function rememberLastPrice(
  tx: Tx,
  options: { item: Item; line: SaveLine; effectiveUnitPrice: number | null; effectivePriceKind: PriceKind; isRetur: boolean },
): Promise<void> {
  const { item, line, effectiveUnitPrice, effectivePriceKind, isRetur } = options;
  const changes: Prisma.ItemUpdateInput = {};
  const matchesKind =
    (item.kind === "SOLD" && effectivePriceKind === "SELL") ||
    (item.kind === "BOUGHT" && effectivePriceKind === "BUY");
  const isSameUnit = line.unit === null || item.unit === null || line.unit.toLowerCase() === item.unit.toLowerCase();
  if (matchesKind && isSameUnit && effectiveUnitPrice !== null && effectiveUnitPrice > 0 && !isRetur && effectiveUnitPrice !== item.savedPrice) {
    changes.savedPrice = effectiveUnitPrice;
  } else if (item.kind === "SOLD" && isSameUnit && line.sellPrice != null && line.sellPrice > 0 && !isRetur && line.sellPrice !== item.savedPrice) {
    changes.savedPrice = line.sellPrice;
  }
  if (item.unit === null && line.unit !== null) changes.unit = line.unit;
  if (Object.keys(changes).length > 0) {
    await tx.item.update({ where: { id: item.id }, data: changes });
  }
}

function requireCategory(categories: Category[], options: { categoryId: string | null; direction: Direction; field: string }): string | null {
  if (options.categoryId === null) {
    return null;
  }
  const category = categories.find((candidate) => candidate.id === options.categoryId);
  if (category === undefined || category.direction !== options.direction) {
    throw new ApiError({ code: "VALIDATION_FAILED", message: "Kategori tidak cocok", fields: { [options.field]: "Kategori tidak cocok" } });
  }
  return category.id;
}

function findDefaultCategory(categories: Category[], direction: Direction): Category {
  const name = DEFAULT_CATEGORY_BY_DIRECTION[direction];
  const category = categories.find((candidate) => candidate.fixed && candidate.direction === direction && candidate.name === name);
  if (category === undefined) {
    // Every store is created with the fixed categories (S4), so this is a bug.
    throw new Error(`Store has no fixed category ${name}`);
  }
  return category;
}

// ---- Person and links -------------------------------------------------------

// §7.3: names are matched by code. An unknown name becomes a new person.
async function resolvePerson(tx: Tx, storeId: string, request: SaveRequest): Promise<string | null> {
  if (request.personId !== null) {
    const person = await tx.person.findFirst({ where: { id: request.personId, storeId } });
    if (person === null) {
      throw new ApiError({ code: "VALIDATION_FAILED", message: "Orang tidak ditemukan", fields: { personId: "Orang tidak ditemukan" } });
    }
    return person.id;
  }
  if (request.personName === null) {
    return null;
  }
  const wantedName = normaliseName(request.personName);
  const people = await tx.person.findMany({ where: { storeId }, select: { id: true, name: true } });
  const match = people.find((person) => normaliseName(person.name) === wantedName);
  return match?.id ?? (await tx.person.create({ data: { storeId, name: request.personName } })).id;
}

async function requireOwnedLinks(tx: Tx, storeId: string, request: SaveRequest): Promise<void> {
  if (request.inputId !== null && (await tx.input.findFirst({ where: { id: request.inputId, storeId } })) === null) {
    throw new ApiError({ code: "VALIDATION_FAILED", message: "Bacaan tidak ditemukan", fields: { inputId: "Bacaan tidak ditemukan" } });
  }
  if (request.linkedTransactionId !== null && (await tx.transaction.findFirst({ where: { id: request.linkedTransactionId, storeId, deletedAt: null } })) === null) {
    throw new ApiError({ code: "VALIDATION_FAILED", message: "Catatan asal tidak ditemukan", fields: { linkedTransactionId: "Catatan asal tidak ditemukan" } });
  }
}

// ---- Soft warnings ----------------------------------------------------------

// §7.3: the same photo twice, or the same date, direction and total as an
// entry already saved (a sale spoken and then photographed).
async function findDuplicate(tx: Tx, options: { storeId: string; request: SaveRequest; businessDate: string; total: number; editingId: string | null }): Promise<string | null> {
  const { storeId, request } = options;
  const notThisEntry = options.editingId === null ? {} : { id: { not: options.editingId } };
  const sameEntry = await tx.transaction.findFirst({
    where: { storeId, deletedAt: null, ...notThisEntry, businessDate: toDbDate(options.businessDate), direction: request.direction, total: options.total },
    select: { id: true },
  });
  if (sameEntry !== null) {
    return sameEntry.id;
  }
  if (request.inputId === null) {
    return null;
  }
  const input = await tx.input.findUniqueOrThrow({ where: { id: request.inputId }, select: { imageHash: true } });
  if (input.imageHash === null) {
    return null;
  }
  const samePhoto = await tx.transaction.findFirst({
    where: { storeId, deletedAt: null, inputId: { not: request.inputId }, input: { imageHash: input.imageHash } },
    select: { id: true },
  });
  return samePhoto?.id ?? null;
}

// §12: "Sudah ada penjualan rinci hari ini" before a lump sum, and the reverse.
async function mixesLumpSumAndItemised(tx: Tx, options: { storeId: string; businessDate: string; isItemised: boolean; editingId: string | null }): Promise<boolean> {
  const notThisEntry = options.editingId === null ? {} : { id: { not: options.editingId } };
  const sameDaySales = await tx.transaction.findMany({
    where: { storeId: options.storeId, deletedAt: null, ...notThisEntry, direction: "IN", businessDate: toDbDate(options.businessDate), lines: { some: { category: { countedInProfit: true } } } },
    select: { lines: { select: { itemId: true } } },
  });
  return saveRules.mixesLumpSumAndItemised({
    isItemised: options.isItemised,
    sameDaySales: sameDaySales.map((sale) => ({ isItemised: sale.lines.some((line) => line.itemId !== null) })),
  });
}

// A business date is a calendar day, stored as that day at UTC midnight.
function toDbDate(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

// ---- Delete and Batal -------------------------------------------------------

// §7.5: delete is soft, and the payments go with it because every query skips
// a deleted transaction's payments. Its returs and a loan's Utang go with it
// too, or they would count without the entry they belong to. Batal on the toast
// is the restore.
export async function deleteTransaction(storeId: string, transactionId: string): Promise<void> {
  await setDeletedAt({ storeId, transactionId, deletedAt: new Date() });
}

export async function restoreTransaction(storeId: string, transactionId: string): Promise<void> {
  await setDeletedAt({ storeId, transactionId, deletedAt: null });
}

async function setDeletedAt(options: { storeId: string; transactionId: string; deletedAt: Date | null }): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const target = await tx.transaction.findFirst({
      where: { id: options.transactionId, storeId: options.storeId },
      select: { id: true, linkedTransactionId: true, total: true, deletedAt: true },
    });
    if (target === null) {
      throw new ApiError({ code: "NOT_FOUND", message: "Catatan tidak ditemukan" });
    }
    // A linked entry the owner deleted before has another time, so it stays deleted.
    await tx.transaction.updateMany({
      where: { storeId: options.storeId, linkedTransactionId: target.id, deletedAt: target.deletedAt },
      data: { deletedAt: options.deletedAt },
    });
    await tx.transaction.update({ where: { id: target.id }, data: { deletedAt: options.deletedAt } });
    if (target.linkedTransactionId !== null && target.total < 0) {
      await syncReturPaymentsOnOriginal(tx, options.storeId, target.linkedTransactionId);
    }
  });
}

// Keeps the original entry's paired "retur" payments aligned with its active
// linked returs whenever a retur is deleted, restored, or edited.
async function syncReturPaymentsOnOriginal(tx: Tx, storeId: string, originalId: string): Promise<void> {
  const original = await tx.transaction.findFirst({
    where: { id: originalId, storeId },
    select: { id: true, total: true, payments: { select: { amount: true, label: true } } },
  });
  if (original === null) {
    return;
  }
  const nonReturPaid = sumAmounts(original.payments.filter((payment) => payment.label !== RETUR_LABEL));
  await tx.payment.deleteMany({ where: { transactionId: originalId, label: RETUR_LABEL } });
  const activeReturs = await tx.transaction.findMany({
    where: { storeId, linkedTransactionId: originalId, deletedAt: null, total: { lt: 0 } },
    select: { businessDate: true, total: true },
    orderBy: [{ businessDate: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });
  let paidSoFar = nonReturPaid;
  for (const retur of activeReturs) {
    const plan = saveRules.planRetur({ refund: -retur.total, openOnOriginal: original.total - paidSoFar });
    if (plan.settledAgainstOriginal > 0) {
      await tx.payment.create({
        data: { transactionId: originalId, date: retur.businessDate, amount: plan.settledAgainstOriginal, label: RETUR_LABEL },
      });
      paidSoFar += plan.settledAgainstOriginal;
    }
  }
}

// ---- Edit -------------------------------------------------------------------

// §7.5: every edit keeps the earlier version. Payments are not part of an
// edit, so an edit below what was paid leaves the extra as Kembalikan. The one
// exception is an entry paid in full on its own day by a single payment (§11),
// whose payment follows the corrected total: a typo is not money owed back.
export async function edit(options: { storeId: string; transactionId: string; request: SaveRequest }): Promise<SaveResponse> {
  const { storeId, transactionId, request } = options;
  return prisma.$transaction(async (tx) => {
    const existing = await tx.transaction.findFirst({ where: { id: transactionId, storeId, deletedAt: null }, include: { lines: true, payments: true } });
    if (existing === null) {
      throw new ApiError({ code: "NOT_FOUND", message: "Catatan tidak ditemukan" });
    }
    const keptRequest = { ...request, linkedTransactionId: existing.linkedTransactionId, inputId: existing.inputId };
    const entry = await prepareEntry(tx, { storeId, request: keptRequest, editingId: transactionId });
    const original = existing.total < 0 ? await findReturOriginal(tx, { storeId, request: keptRequest }) : null;
    if (original !== null) {
      await requireReturFits(tx, { original, refund: -entry.total, editingId: transactionId });
    }
    const returned = await sumReturned(tx, { originalId: transactionId, exceptId: null });
    if (returned > 0 && entry.total < returned) {
      throw new ApiError({ code: "VALIDATION_FAILED", message: "Total di bawah yang sudah diretur", fields: { total: "Total di bawah yang sudah diretur" } });
    }
    await tx.editHistory.create({ data: { transactionId, previous: toEditSnapshot(existing) as unknown as Prisma.InputJsonValue } });

    const onlyPayment = existing.payments.length === 1 ? existing.payments[0] : undefined;
    const wasPaidInFullOnItsDay = onlyPayment !== undefined && onlyPayment.amount === existing.total && onlyPayment.date.getTime() === existing.businessDate.getTime();
    if (wasPaidInFullOnItsDay) {
      await tx.payment.update({ where: { id: onlyPayment.id }, data: { amount: entry.total, date: toDbDate(entry.businessDate) } });
    }
    await tx.line.deleteMany({ where: { transactionId } });
    await tx.transaction.update({
      where: { id: transactionId },
      data: {
        businessDate: toDbDate(entry.businessDate),
        direction: request.direction,
        total: entry.total,
        personId: entry.personId,
        dueDate: request.dueDate === null ? null : toDbDate(request.dueDate),
        note: request.note,
      },
    });
    const { warnings, newLineIds } = await writeLines(tx, { transactionId, entry });
    if (existing.linkedTransactionId === null) {
      await syncLoanUtang(tx, { storeId, transactionId, request, entry });
    }
    if (existing.linkedTransactionId !== null && (existing.total < 0 || entry.total < 0)) {
      await syncReturPaymentsOnOriginal(tx, storeId, existing.linkedTransactionId);
    }
    const paidNow = wasPaidInFullOnItsDay ? entry.total : sumAmounts(existing.payments);
    if (paidNow > entry.total) warnings.push(buildWarning("OVERPAID", { transactionId }));
    if (entry.duplicateId !== null) warnings.push(buildWarning("DUPLICATE_SUSPECTED", { transactionId: entry.duplicateId }));
    if (entry.isLumpSumMix) warnings.push(buildWarning("LUMP_SUM_WITH_ITEMISED", { transactionId }));
    return { transaction: await readSavedRow(tx, { transactionId, newLineIds }), warnings };
  });
}

type EditSnapshot = {
  businessDate: string;
  direction: Direction;
  total: number;
  personId: string | null;
  dueDate: string | null;
  note: string | null;
  lines: { itemId: string | null; categoryId: string | null; quantity: string | null; unit: string | null; unitPrice: number | null; lineTotal: number; discount: number }[];
  payments: { date: string; amount: number; label: string | null }[];
};

function toEditSnapshot(transaction: Prisma.TransactionGetPayload<{ include: { lines: true; payments: true } }>): EditSnapshot {
  return {
    businessDate: toIsoDate(transaction.businessDate),
    direction: transaction.direction,
    total: transaction.total,
    personId: transaction.personId,
    dueDate: transaction.dueDate === null ? null : toIsoDate(transaction.dueDate),
    note: transaction.note,
    lines: transaction.lines.map((line) => ({
      itemId: line.itemId,
      categoryId: line.categoryId,
      quantity: line.quantity?.toString() ?? null,
      unit: line.unit,
      unitPrice: line.unitPrice,
      lineTotal: line.lineTotal,
      discount: line.discount,
    })),
    payments: transaction.payments.map((payment) => ({ date: toIsoDate(payment.date), amount: payment.amount, label: payment.label })),
  };
}

// ---- Bayar ------------------------------------------------------------------

export type PaymentJson = { id: string; date: string; amount: number; label: string | null };

// §7.4: Bayar records a full or part payment, today unless a date is given.
// More than what is left is saved, and the extra shows as Kembalikan (§12).
export async function pay(options: { storeId: string; transactionId: string; amount: number; date: string | null; label: string | null }): Promise<{ payment: PaymentJson; transaction: TransactionRow; warnings: Warning[] }> {
  const { storeId, transactionId } = options;
  return prisma.$transaction(async (tx) => {
    const transaction = await tx.transaction.findFirst({ where: { id: transactionId, storeId, deletedAt: null }, include: { payments: true, store: true } });
    if (transaction === null) {
      throw new ApiError({ code: "NOT_FOUND", message: "Catatan tidak ditemukan" });
    }
    const today = resolveBusinessDate({ now: new Date(), timezone: transaction.store.timezone, dayChangeHour: transaction.store.dayChangeHour });
    const date = options.date ?? today;
    if (date > today) {
      throw new ApiError({ code: "VALIDATION_FAILED", message: "Tanggal belum lewat", fields: { date: "Tanggal belum lewat" } });
    }
    const payment = await tx.payment.create({ data: { transactionId, date: toDbDate(date), amount: options.amount, label: options.label } });
    const warnings = sumAmounts(transaction.payments) + options.amount > transaction.total ? [buildWarning("OVERPAID", { transactionId })] : [];
    const row = toTransactionRow(await tx.transaction.findUniqueOrThrow({ where: { id: transactionId }, select: TRANSACTION_ROW_SELECT }));
    return { payment: { id: payment.id, date, amount: payment.amount, label: payment.label }, transaction: row, warnings };
  });
}

export async function deletePayment(storeId: string, paymentId: string): Promise<void> {
  const { count } = await prisma.payment.deleteMany({ where: { id: paymentId, transaction: { storeId } } });
  if (count === 0) {
    throw new ApiError({ code: "NOT_FOUND", message: "Pembayaran tidak ditemukan" });
  }
}

function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}
