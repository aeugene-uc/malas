import { Prisma, type Category, type Item, type ItemUnitConversion, type Person } from "@prisma/client";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";
import { normaliseName } from "./normaliseName.js";
import { StoreQueries } from "./tanyaQueries.js";
import type { StockRow } from "./tanya.js";

// A store's items, people and categories (contract "Store and setup"). Every
// query is scoped by storeId from the token, so an id from another store is
// simply not found.

const SERVICE_UNITS = new Set(["jam", "sesi", "paket", "proyek", "layanan", "kali", "orang", "hari", "bulan"]);
const NON_STOCK_BUSINESS_TYPES = new Set(["JASA", "SEWA", "ANTAR_OJEK"]);

export function defaultTrackStock(businessTypes: unknown, unit: string | null): boolean {
  if (unit !== null && SERVICE_UNITS.has(unit.trim().toLowerCase())) {
    return false;
  }
  if (Array.isArray(businessTypes) && businessTypes.length > 0) {
    const types = businessTypes.filter((t): t is string => typeof t === "string");
    if (types.length > 0 && types.every((t) => NON_STOCK_BUSINESS_TYPES.has(t))) {
      return false;
    }
  }
  return true;
}

export type ItemKind = "SOLD" | "BOUGHT";
export type ItemJson = {
  id: string;
  name: string;
  kind: ItemKind;
  unit: string | null;
  savedPrice: number | null;
  categoryId: string | null;
  trackStock: boolean;
};
export type UnitConversionJson = {
  id: string;
  normalisedItemName: string;
  unitName: string;
  multiplier: number;
  baseUnit: string | null;
  savedPrice: number | null;
  sellPrice: number | null;
  buyPrice: number | null;
};
export type PersonJson = { id: string; name: string; whatsappNumber: string | null };
export type CategoryJson = { id: string; name: string; direction: "IN" | "OUT"; countedInProfit: boolean; fixed: boolean };

export type ItemInput = {
  name: string;
  kind: ItemKind;
  unit: string | null;
  savedPrice: number | null;
  categoryId: string | null;
  trackStock?: boolean;
};
export type ItemChanges = Partial<Omit<ItemInput, "kind">>;

// ---- Items ------------------------------------------------------------------

export async function listItems(storeId: string, filter: { q: string | null; kind: ItemKind | null }): Promise<ItemJson[]> {
  const items = await prisma.item.findMany({
    where: {
      storeId,
      ...(filter.kind === null ? {} : { kind: filter.kind }),
      ...(filter.q === null ? {} : { normalisedName: { contains: normaliseName(filter.q) } }),
    },
    orderBy: { name: "asc" },
  });
  return items.map(toItemJson);
}

export async function listStock(storeId: string): Promise<StockRow[]> {
  const queries = new StoreQueries(storeId, []);
  return queries.stock(null);
}

export async function createItem(storeId: string, input: ItemInput): Promise<ItemJson> {
  await requireCategory(storeId, input.categoryId, input.kind);
  let trackStock = input.trackStock;
  if (trackStock === undefined) {
    const store = await prisma.store.findUnique({ where: { id: storeId }, select: { businessTypes: true } });
    trackStock = defaultTrackStock(store?.businessTypes, input.unit);
  }
  const data = {
    storeId,
    name: input.name,
    kind: input.kind,
    unit: input.unit,
    savedPrice: input.savedPrice,
    categoryId: input.categoryId,
    trackStock,
    normalisedName: normaliseName(input.name),
  };
  return toItemJson(await withUniqueName(() => prisma.item.create({ data }), "Barang ini sudah ada"));
}

export async function updateItem(storeId: string, itemId: string, changes: ItemChanges): Promise<ItemJson> {
  const item = await findOwned(prisma.item.findFirst({ where: { id: itemId, storeId } }), "Barang tidak ditemukan");
  if (changes.categoryId !== undefined) {
    await requireCategory(storeId, changes.categoryId, item.kind);
  }
  const newNormalisedName = changes.name === undefined ? item.normalisedName : normaliseName(changes.name);
  const data = changes.name === undefined ? changes : { ...changes, normalisedName: newNormalisedName };
  const updated = await withUniqueName(
    () =>
      prisma.$transaction(async (tx) => {
        const saved = await tx.item.update({ where: { id: itemId }, data });
        const oldNormalisedName = item.normalisedName;
        const otherKind: ItemKind = item.kind === "SOLD" ? "BOUGHT" : "SOLD";

        if (oldNormalisedName !== newNormalisedName) {
          // Keep opposite-kind sibling aligned with the unified Barang & Jasa item when no conflict exists.
          const sibling = await tx.item.findUnique({
            where: { storeId_normalisedName_kind: { storeId, normalisedName: oldNormalisedName, kind: otherKind } },
            select: { id: true },
          });
          if (sibling !== null) {
            const conflict = await tx.item.findUnique({
              where: { storeId_normalisedName_kind: { storeId, normalisedName: newNormalisedName, kind: otherKind } },
              select: { id: true },
            });
            if (conflict === null) {
              await tx.item.update({
                where: { id: sibling.id },
                data: {
                  name: saved.name,
                  normalisedName: newNormalisedName,
                  ...(changes.trackStock === undefined ? {} : { trackStock: changes.trackStock }),
                },
              });
            }
          }

          // Re-key ItemUnitConversion rows from oldNormalisedName -> newNormalisedName without colliding.
          const [oldConversions, targetConversions] = await Promise.all([
            tx.itemUnitConversion.findMany({ where: { storeId, normalisedItemName: oldNormalisedName } }),
            tx.itemUnitConversion.findMany({ where: { storeId, normalisedItemName: newNormalisedName }, select: { unitName: true } }),
          ]);
          const targetUnits = new Set(targetConversions.map((row) => row.unitName));
          for (const conversion of oldConversions) {
            if (!targetUnits.has(conversion.unitName)) {
              await tx.itemUnitConversion.update({
                where: { id: conversion.id },
                data: { normalisedItemName: newNormalisedName },
              });
              targetUnits.add(conversion.unitName);
            }
          }
        } else if (changes.trackStock !== undefined) {
          await tx.item.updateMany({
            where: { storeId, normalisedName: newNormalisedName, kind: otherKind },
            data: { trackStock: changes.trackStock },
          });
        }

        const oldUnit = item.unit?.trim().toLowerCase() ?? null;
        const newUnit = saved.unit?.trim().toLowerCase() ?? null;
        if (changes.unit !== undefined && oldUnit !== null && newUnit !== null && oldUnit !== newUnit) {
          const itemConversions = await tx.itemUnitConversion.findMany({
            where: { storeId, normalisedItemName: newNormalisedName },
          });
          const existingUnitNames = new Set(itemConversions.map((row) => row.unitName));
          for (const conversion of itemConversions) {
            if (Number(conversion.multiplier) === 1 && conversion.unitName === oldUnit) {
              if (!existingUnitNames.has(newUnit)) {
                await tx.itemUnitConversion.update({
                  where: { id: conversion.id },
                  data: { unitName: newUnit, baseUnit: newUnit },
                });
                existingUnitNames.add(newUnit);
              } else {
                await tx.itemUnitConversion.delete({ where: { id: conversion.id } });
              }
            } else if (conversion.baseUnit?.toLowerCase() === oldUnit) {
              await tx.itemUnitConversion.update({
                where: { id: conversion.id },
                data: { baseUnit: newUnit },
              });
            }
          }
        }

        // Keep any multiplier=1 base-unit paired-price row synced when Harga dasar changes.
        if (changes.savedPrice !== undefined) {
          const baseUnitKey = newUnit ?? "pcs";
          const baseConversion = await tx.itemUnitConversion.findUnique({
            where: { storeId_normalisedItemName_unitName: { storeId, normalisedItemName: newNormalisedName, unitName: baseUnitKey } },
          });
          if (baseConversion !== null && Number(baseConversion.multiplier) === 1) {
            await tx.itemUnitConversion.update({
              where: { id: baseConversion.id },
              data: item.kind === "SOLD" ? { savedPrice: changes.savedPrice } : { buyPrice: changes.savedPrice },
            });
          }
        }

        return saved;
      }),
    "Barang ini sudah ada",
  );
  return toItemJson(updated);
}

// Entries keep their lines: Line.itemId is set to null (schema onDelete).
export async function deleteItem(storeId: string, itemId: string): Promise<void> {
  const { count } = await prisma.item.deleteMany({ where: { id: itemId, storeId } });
  if (count === 0) {
    throw new ApiError({ code: "NOT_FOUND", message: "Barang tidak ditemukan" });
  }
}

// ---- Unit conversions -------------------------------------------------------

export async function listUnitConversions(storeId: string): Promise<UnitConversionJson[]> {
  const rows = await prisma.itemUnitConversion.findMany({
    where: { storeId },
    orderBy: [{ normalisedItemName: "asc" }, { unitName: "asc" }],
  });
  return rows.map(toUnitConversionJson);
}

export async function upsertUnitConversion(
  storeId: string,
  input: {
    itemName: string;
    unitName: string;
    multiplier: number;
    baseUnit: string | null;
    savedPrice: number | null;
    buyPrice: number | null;
  },
): Promise<UnitConversionJson> {
  const normalisedItemName = normaliseName(input.itemName);
  const unitName = input.unitName.trim().toLowerCase();
  const row = await prisma.itemUnitConversion.upsert({
    where: { storeId_normalisedItemName_unitName: { storeId, normalisedItemName, unitName } },
    create: {
      storeId,
      normalisedItemName,
      unitName,
      multiplier: input.multiplier,
      baseUnit: input.baseUnit ?? "pcs",
      savedPrice: input.savedPrice,
      buyPrice: input.buyPrice,
    },
    update: {
      multiplier: input.multiplier,
      baseUnit: input.baseUnit ?? "pcs",
      savedPrice: input.savedPrice,
      buyPrice: input.buyPrice,
    },
  });
  return toUnitConversionJson(row);
}

export async function deleteUnitConversion(storeId: string, conversionId: string): Promise<void> {
  const { count } = await prisma.itemUnitConversion.deleteMany({ where: { id: conversionId, storeId } });
  if (count === 0) {
    throw new ApiError({ code: "NOT_FOUND", message: "Satuan bundel tidak ditemukan" });
  }
}

// ---- People -----------------------------------------------------------------

export async function listPeople(storeId: string, q: string | null): Promise<PersonJson[]> {
  const people = await prisma.person.findMany({
    where: { storeId, ...(q === null ? {} : { name: { contains: q.trim() } }) },
    orderBy: { name: "asc" },
  });
  return people.map(toPersonJson);
}

export async function createPerson(storeId: string, input: { name: string; whatsappNumber: string | null }): Promise<PersonJson> {
  return toPersonJson(await prisma.person.create({ data: { storeId, ...input } }));
}

export async function updatePerson(storeId: string, personId: string, changes: Partial<{ name: string; whatsappNumber: string | null }>): Promise<PersonJson> {
  await findOwned(prisma.person.findFirst({ where: { id: personId, storeId } }), "Orang tidak ditemukan");
  return toPersonJson(await prisma.person.update({ where: { id: personId }, data: changes }));
}

// Their entries stay, without a person (schema onDelete).
export async function deletePerson(storeId: string, personId: string): Promise<void> {
  const { count } = await prisma.person.deleteMany({ where: { id: personId, storeId } });
  if (count === 0) {
    throw new ApiError({ code: "NOT_FOUND", message: "Orang tidak ditemukan" });
  }
}

// ---- Categories -------------------------------------------------------------

export async function listCategories(storeId: string): Promise<CategoryJson[]> {
  const categories = await prisma.category.findMany({ where: { storeId }, orderBy: [{ fixed: "desc" }, { name: "asc" }] });
  return categories.map(toCategoryJson);
}

export async function createCategory(storeId: string, input: { name: string; direction: "IN" | "OUT"; countedInProfit: boolean }): Promise<CategoryJson> {
  return toCategoryJson(await withUniqueName(() => prisma.category.create({ data: { storeId, ...input, fixed: false } }), "Kategori ini sudah ada"));
}

export async function updateCategory(storeId: string, categoryId: string, changes: Partial<{ name: string; countedInProfit: boolean }>): Promise<CategoryJson> {
  const category = await findOwned(prisma.category.findFirst({ where: { id: categoryId, storeId } }), "Kategori tidak ditemukan");
  requireNotFixed(category, "Kategori tetap tidak bisa diubah");
  return toCategoryJson(await withUniqueName(() => prisma.category.update({ where: { id: categoryId }, data: changes }), "Kategori ini sudah ada"));
}

// Spec §4.2: fixed categories cannot be deleted. Lines and items of a deleted
// category keep existing without one (schema onDelete).
export async function deleteCategory(storeId: string, categoryId: string): Promise<void> {
  const category = await findOwned(prisma.category.findFirst({ where: { id: categoryId, storeId } }), "Kategori tidak ditemukan");
  requireNotFixed(category, "Kategori tetap tidak bisa dihapus");
  await prisma.category.delete({ where: { id: categoryId } });
}

// ---- Shared -----------------------------------------------------------------

// An item's category must be this store's, and point the same way: a sold item
// in a money-in category, a bought item in a money-out one.
async function requireCategory(storeId: string, categoryId: string | null, kind: ItemKind): Promise<void> {
  if (categoryId === null) {
    return;
  }
  const category = await prisma.category.findFirst({ where: { id: categoryId, storeId } });
  if (category === null || category.direction !== (kind === "SOLD" ? "IN" : "OUT")) {
    throw new ApiError({ code: "VALIDATION_FAILED", message: "Kategori tidak cocok", fields: { categoryId: "Kategori tidak cocok" } });
  }
}

function requireNotFixed(category: Category, message: string): void {
  if (category.fixed) {
    throw new ApiError({ code: "VALIDATION_FAILED", message, fields: { categoryId: message } });
  }
}

async function findOwned<T>(lookup: Promise<T | null>, notFoundMessage: string): Promise<T> {
  const record = await lookup;
  if (record === null) {
    throw new ApiError({ code: "NOT_FOUND", message: notFoundMessage });
  }
  return record;
}

// The database's unique index decides a duplicate name, even for two requests at once.
async function withUniqueName<T>(write: () => Promise<T>, message: string): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ApiError({ code: "VALIDATION_FAILED", message, fields: { name: message } });
    }
    throw error;
  }
}

function toItemJson(item: Item): ItemJson {
  return {
    id: item.id,
    name: item.name,
    kind: item.kind,
    unit: item.unit,
    savedPrice: item.savedPrice,
    categoryId: item.categoryId,
    trackStock: item.trackStock,
  };
}

function toPersonJson(person: Person): PersonJson {
  return { id: person.id, name: person.name, whatsappNumber: person.whatsappNumber };
}

function toCategoryJson(category: Category): CategoryJson {
  return { id: category.id, name: category.name, direction: category.direction, countedInProfit: category.countedInProfit, fixed: category.fixed };
}

function toUnitConversionJson(row: ItemUnitConversion): UnitConversionJson {
  return {
    id: row.id,
    normalisedItemName: row.normalisedItemName,
    unitName: row.unitName,
    multiplier: Number(row.multiplier),
    baseUnit: row.baseUnit,
    savedPrice: row.savedPrice,
    sellPrice: row.savedPrice,
    buyPrice: row.buyPrice,
  };
}
