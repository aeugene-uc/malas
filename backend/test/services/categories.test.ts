import { test } from "node:test";
import assert from "node:assert/strict";
import { FIXED_CATEGORIES, resolveCategory, type SavedCategory } from "../../src/services/categories.js";

const storeCategories: SavedCategory[] = [
  ...FIXED_CATEGORIES.map((category, index) => ({
    id: `cat-${index}`,
    name: category.name,
    direction: category.direction,
  })),
  { id: "cat-custom-out", name: "Kemasan Khusus", direction: "OUT" },
  { id: "cat-custom-in", name: "Katering", direction: "IN" },
];

function resolve(overrides: Partial<Parameters<typeof resolveCategory>[0]> & { direction: "IN" | "OUT" }) {
  return resolveCategory({
    savedCategoryId: null,
    categoryHint: null,
    itemName: null,
    categories: storeCategories,
    ...overrides,
  });
}

test("keepsTheSavedItemsExistingCategoryOverAnyHint", () => {
  const custom = storeCategories.find((c) => c.id === "cat-custom-out")!;
  const matched = resolve({
    direction: "OUT",
    savedCategoryId: custom.id,
    categoryHint: "Bahan",
    itemName: "gula",
  });
  assert.deepEqual(matched, { id: "cat-custom-out", name: "Kemasan Khusus" });
});

test("matchesExactFixedAndCustomStoreCategoriesForTheSameDirection", () => {
  assert.equal(resolve({ direction: "IN", categoryHint: "katering" })?.id, "cat-custom-in");
  assert.equal(resolve({ direction: "OUT", categoryHint: "Kemasan  Khusus" })?.id, "cat-custom-out");
  assert.equal(resolve({ direction: "OUT", categoryHint: "Bahan" })?.name, "Bahan");
  assert.equal(resolve({ direction: "IN", categoryHint: "Uang titipan" })?.name, "Uang titipan");
  assert.equal(resolve({ direction: "OUT", categoryHint: "Uang titipan" })?.name, "Uang titipan");
  // Same-name category in the opposite direction is never picked.
  assert.notEqual(
    resolve({ direction: "IN", categoryHint: "Uang titipan" })?.id,
    resolve({ direction: "OUT", categoryHint: "Uang titipan" })?.id,
  );
});

test("mapsCommonIndonesianHintsAndItemNamesToFixedCategories", () => {
  // "bahan bakar" contains "bahan", so Operasional must win over Bahan.
  assert.equal(resolve({ direction: "OUT", categoryHint: "bahan bakar", itemName: "gas" })?.name, "Operasional");
  assert.equal(resolve({ direction: "OUT", itemName: "bensin" })?.name, "Operasional");
  assert.equal(resolve({ direction: "OUT", itemName: "token listrik" })?.name, "Operasional");
  assert.equal(resolve({ direction: "OUT", itemName: "beras" })?.name, "Bahan");
  assert.equal(resolve({ direction: "OUT", itemName: "gaji karyawan" })?.name, "Gaji");
  assert.equal(resolve({ direction: "OUT", itemName: "sewa kios" })?.name, "Sewa");
  assert.equal(resolve({ direction: "OUT", itemName: "ambil pribadi" })?.name, "Ambil pribadi");
  assert.equal(resolve({ direction: "OUT", itemName: "cicilan bank" })?.name, "Bayar pinjaman");
  assert.equal(resolve({ direction: "OUT", categoryHint: "kulakan", itemName: "rokok" })?.name, "Barang dagangan");
  assert.equal(resolve({ direction: "IN", itemName: "sewa kamar" })?.name, "Pendapatan lain");
  assert.equal(resolve({ direction: "IN", itemName: "tambah modal" })?.name, "Modal masuk");
  assert.equal(resolve({ direction: "IN", itemName: "pinjaman bank" })?.name, "Pinjaman masuk");
});

test("matchesWholeWordsOnlyAndFallsBackToTheDirectionDefault", () => {
  // "petugas" contains "gas" as a substring and must not match Operasional.
  assert.equal(resolve({ direction: "OUT", itemName: "petugas" })?.name, "Lainnya");
  assert.equal(resolve({ direction: "OUT", itemName: "aneka hal" })?.name, "Lainnya");
  assert.equal(resolve({ direction: "IN", itemName: "nasi goreng" })?.name, "Penjualan");
  assert.equal(resolve({ direction: "IN" })?.name, "Penjualan");
  assert.equal(resolveCategory({ direction: "IN", savedCategoryId: null, categoryHint: "Penjualan", itemName: null, categories: [] }), null);
});
