import { normaliseName } from "./normaliseName.js";

// Spec §4.2: the category kinds every store has from the start. They are fixed:
// they cannot be renamed or deleted, because code relies on them (Pinjaman masuk
// opens an Utang, the not-in-profit ones get their own line in Analisis). The
// owner can add their own categories beside them.

type Direction = "IN" | "OUT";
type FixedCategory = { name: string; direction: Direction; countedInProfit: boolean };
export type SavedCategory = { id: string; name: string; direction: Direction };

export const DEFAULT_CATEGORY_BY_DIRECTION: Record<Direction, string> = { IN: "Penjualan", OUT: "Lainnya" };

export const FIXED_CATEGORIES: FixedCategory[] = [
  { name: "Penjualan", direction: "IN", countedInProfit: true },
  { name: "Pendapatan lain", direction: "IN", countedInProfit: true },
  { name: "Barang dagangan", direction: "OUT", countedInProfit: true },
  { name: "Bahan", direction: "OUT", countedInProfit: true },
  { name: "Operasional", direction: "OUT", countedInProfit: true },
  { name: "Gaji", direction: "OUT", countedInProfit: true },
  { name: "Sewa", direction: "OUT", countedInProfit: true },
  { name: "Lainnya", direction: "OUT", countedInProfit: true },
  { name: "Modal masuk", direction: "IN", countedInProfit: false },
  { name: "Ambil pribadi", direction: "OUT", countedInProfit: false },
  { name: "Pinjaman masuk", direction: "IN", countedInProfit: false },
  { name: "Bayar pinjaman", direction: "OUT", countedInProfit: false },
  // Money held or passed through for others, both received and handed on.
  { name: "Uang titipan", direction: "IN", countedInProfit: false },
  { name: "Uang titipan", direction: "OUT", countedInProfit: false },
];

// For a nested create when a store is made.
export function fixedCategoryRows(): (FixedCategory & { fixed: true })[] {
  return FIXED_CATEGORIES.map((category) => ({ ...category, fixed: true }));
}

// Ordered from most specific to most general so e.g. "bahan bakar" maps to
// Operasional rather than Bahan, and "bayar pinjaman" maps before general OUT.
const KEYWORDS_BY_DIRECTION: Record<Direction, [categoryName: string, keywords: string[]][]> = {
  IN: [
    ["Pinjaman masuk", ["pinjaman masuk", "pinjaman", "pinjam", "utang bank", "hutang bank", "kredit", "kur"]],
    ["Modal masuk", ["modal masuk", "modal", "suntik dana", "investasi"]],
    ["Uang titipan", ["uang titipan", "titipan", "titip"]],
    ["Pendapatan lain", ["pendapatan lain", "sewa", "kontrakan", "komisi", "cashback", "bunga", "arisan", "tip", "hadiah", "refund", "diskon"]],
    ["Penjualan", ["penjualan", "jual", "omzet", "dagang", "pesanan", "order"]],
  ],
  OUT: [
    ["Bayar pinjaman", ["bayar pinjaman", "cicilan", "angsuran", "pelunasan", "pinjaman", "kredit"]],
    ["Ambil pribadi", ["ambil pribadi", "pribadi", "prive", "uang saku", "jajan pribadi", "keperluan rumah"]],
    ["Uang titipan", ["uang titipan", "titipan", "titip"]],
    ["Gaji", ["gaji", "upah", "karyawan", "pegawai", "lembur", "thr"]],
    ["Sewa", ["sewa", "kontrak", "kontrakan", "kios", "ruko", "lapak"]],
    [
      "Operasional",
      [
        "operasional",
        "bahan bakar",
        "gas",
        "lpg",
        "elpiji",
        "bensin",
        "bbm",
        "pertalite",
        "pertamax",
        "solar",
        "listrik",
        "pln",
        "token",
        "air",
        "pdam",
        "galon",
        "wifi",
        "internet",
        "pulsa",
        "kuota",
        "transport",
        "ongkir",
        "parkir",
        "tol",
        "plastik",
        "kemasan",
        "kotak",
        "cup",
        "sedotan",
        "sabun",
        "tisu",
        "kebersihan",
        "perawatan",
        "servis",
        "service",
        "perbaikan",
        "alat tulis",
        "atk",
        "nota",
        "kertas",
      ],
    ],
    [
      "Bahan",
      [
        "bahan baku",
        "bahan",
        "bumbu",
        "sayur",
        "daging",
        "ayam",
        "ikan",
        "telur",
        "beras",
        "gula",
        "minyak",
        "tepung",
        "kopi",
        "teh",
        "susu",
        "es batu",
        "santan",
        "kecap",
        "garam",
        "cabe",
        "cabai",
        "bawang",
        "mie",
        "mi",
        "roti",
        "mentega",
        "margarin",
        "keju",
        "coklat",
        "sirup",
        "kain",
        "benang",
      ],
    ],
    ["Barang dagangan", ["barang dagangan", "dagangan", "kulakan", "stok", "grosir", "resell", "rokok", "snack", "jajanan", "minuman kemasan"]],
    ["Lainnya", ["lainnya", "lain lain"]],
  ],
};

// Picks the store category for a draft line (F17): saved item's category wins,
// then an exact match against store categories (including custom ones), then
// fixed-category keywords on hint and item name, then the direction default.
export function resolveCategory(options: {
  direction: Direction;
  savedCategoryId: string | null;
  categoryHint: string | null;
  itemName: string | null;
  categories: SavedCategory[];
}): { id: string; name: string } | null {
  const sameDirection = options.categories.filter((category) => category.direction === options.direction);
  if (sameDirection.length === 0) {
    return null;
  }
  if (options.savedCategoryId !== null) {
    const saved = sameDirection.find((category) => category.id === options.savedCategoryId);
    if (saved !== undefined) {
      return { id: saved.id, name: saved.name };
    }
  }
  if (options.categoryHint !== null) {
    const hint = normaliseName(options.categoryHint);
    const exact = sameDirection.find((category) => normaliseName(category.name) === hint);
    if (exact !== undefined) {
      return { id: exact.id, name: exact.name };
    }
  }
  for (const text of [options.categoryHint, options.itemName]) {
    const matchedName = text === null ? null : matchFixedCategoryName(options.direction, text);
    if (matchedName !== null) {
      const matched = sameDirection.find((category) => normaliseName(category.name) === normaliseName(matchedName));
      if (matched !== undefined) {
        return { id: matched.id, name: matched.name };
      }
    }
  }
  const fallback = sameDirection.find((category) => category.name === DEFAULT_CATEGORY_BY_DIRECTION[options.direction]) ?? sameDirection[0];
  return fallback === undefined ? null : { id: fallback.id, name: fallback.name };
}

function matchFixedCategoryName(direction: Direction, text: string): string | null {
  const cleaned = normaliseName(text.replace(/[^a-zA-Z0-9\s]/g, " "));
  if (cleaned === "") {
    return null;
  }
  for (const [categoryName, keywords] of KEYWORDS_BY_DIRECTION[direction]) {
    if (keywords.some((keyword) => hasKeyword(cleaned, keyword))) {
      return categoryName;
    }
  }
  return null;
}

function hasKeyword(normalisedText: string, keyword: string): boolean {
  const pattern = new RegExp(`(?:^|\\s)${keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|\\s)`);
  return pattern.test(normalisedText);
}
