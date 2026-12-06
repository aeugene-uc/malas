// Maps each "Jenis usaha" choice (store.businessTypes) to boilerplate units,
// bundle hints, and typical categories used by /ai/read and draftBuilder.

export type BusinessProfile = {
  label: string;
  defaultUnit: string;
  commonBundles: string[];
  typicalOutCategory: string;
};

export const BUSINESS_PROFILES: Record<string, BusinessProfile> = {
  MAKANAN_MINUMAN: {
    label: "Makanan & Minuman",
    defaultUnit: "porsi",
    commonBundles: ["dus", "pak", "krat"],
    typicalOutCategory: "Bahan",
  },
  JUALAN_BARANG: {
    label: "Jualan Barang / Toko",
    defaultUnit: "pcs",
    commonBundles: ["dus", "box", "pak", "lusin", "karton", "renteng"],
    typicalOutCategory: "Barang dagangan",
  },
  BIKIN_PESANAN: {
    label: "Bikin Pesanan / PO",
    defaultUnit: "pcs",
    commonBundles: ["lusin", "box", "pak"],
    typicalOutCategory: "Bahan",
  },
  JASA: {
    label: "Jasa",
    defaultUnit: "paket",
    commonBundles: ["paket"],
    typicalOutCategory: "Operasional",
  },
  SEWA: {
    label: "Sewa / Kos",
    defaultUnit: "bulan",
    commonBundles: ["malam", "bulan"],
    typicalOutCategory: "Operasional",
  },
  ANTAR_OJEK: {
    label: "Antar / Ojek",
    defaultUnit: "paket",
    commonBundles: ["paket"],
    typicalOutCategory: "Operasional",
  },
  TANI_TERNAK_IKAN: {
    label: "Tani / Ternak / Ikan",
    defaultUnit: "kg",
    commonBundles: ["karung", "bal", "krat"],
    typicalOutCategory: "Bahan",
  },
  AGEN: {
    label: "Agen / Grosir",
    defaultUnit: "pcs",
    commonBundles: ["dus", "slop", "bal", "karton"],
    typicalOutCategory: "Barang dagangan",
  },
};

export function defaultUnitForBusinessTypes(businessTypes?: string[]): string | null {
  if (businessTypes === undefined || businessTypes.length === 0) {
    return null;
  }
  for (const type of businessTypes) {
    const profile = BUSINESS_PROFILES[type];
    if (profile !== undefined) {
      return profile.defaultUnit;
    }
  }
  return null;
}

export function formatBusinessContext(businessTypes?: string[]): string | null {
  if (businessTypes === undefined || businessTypes.length === 0) {
    return null;
  }
  const profiles = businessTypes
    .map((type) => BUSINESS_PROFILES[type])
    .filter((profile): profile is BusinessProfile => profile !== undefined);
  if (profiles.length === 0) {
    return null;
  }
  const labels = profiles.map((p) => p.label).join(", ");
  const units = [...new Set(profiles.map((p) => p.defaultUnit))].join(", ");
  const bundles = [...new Set(profiles.flatMap((p) => p.commonBundles))].join(", ");
  const outCategories = [...new Set(profiles.map((p) => p.typicalOutCategory))].join(", ");
  return `Konteks usaha: ${labels} (satuan umum: ${units}; bundel umum: ${bundles}; kategori belanja utama: ${outCategories}).`;
}
