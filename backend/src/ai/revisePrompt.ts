import { FIXED_CATEGORIES } from "../services/categories.js";
import { RUPIAH_SLANG, UNITS } from "../services/numberWords.js";
import type { Direction, PriceKind } from "./readPrompt.js";

const IN_CATEGORIES = FIXED_CATEGORIES.filter((category) => category.direction === "IN").map((category) => category.name);
const OUT_CATEGORIES = FIXED_CATEGORIES.filter((category) => category.direction === "OUT").map((category) => category.name);

// Shape accepted from POST /ai/read { kind: "VOICE", transcript, currentDrafts }
// (#107). Matches the Draft[] JSON sent by Flutter's Draft.toJson() / /ai/read.

export type CurrentDraftPaymentInput = {
  date: string | null;
  amount: number;
  label: string | null;
};

export type CurrentDraftLineInput = {
  itemId: string | null;
  itemName: string | null;
  categoryId: string | null;
  categoryName: string | null;
  quantity: string | null;
  unit: string | null;
  unitPrice: number | null;
  lineTotal: number | null;
  priceKind: PriceKind | null;
  sellPrice: number | null;
  unitMultiplier: number | null;
  unitBaseUnit: string | null;
};

export type CurrentDraftInput = {
  businessDate: string | null;
  direction: Direction;
  total: number;
  personName: string | null;
  dueDate: string | null;
  note: string | null;
  paymentLabel: string | null;
  lines: CurrentDraftLineInput[];
  payments: CurrentDraftPaymentInput[];
};

export type CategoryRef = { id: string; name: string };

// Spec §9 + #107: the model receives the current drafts plus the owner's spoken
// correction and returns the COMPLETE revised HeardVoiceReply. Code still does
// all arithmetic via buildDrafts.
export const VOICE_REVISE_SYSTEM_PROMPT = `You revise existing transaction drafts for a small-business owner in Indonesia based on what the owner just said. Return ONLY a JSON object in the exact schema below, with no explanation and no code fence:

{"lines":[{"direction":"IN"|"OUT","name":string|null,"spokenName":string|null,"quantityText":string|null,"unit":string|null,"unitPriceText":string|null,"amountText":string|null,"priceKind":"SELL"|"BUY"|null,"sellPriceText":string|null,"proposedUnitConversion":{"unit":string,"equals":number,"baseUnit":string}|null,"priceAmbiguous":boolean,"paidText":string|null,"person":string|null,"dueInDays":number|null,"category":string|null,"paymentLabel":string|null,"dateOffset":number,"confidence":number}],"clarifications":[{"lineIndex":number,"field":"direction"|"payment"|"category"|"itemName"|"lineTotal"|"unitConversion","question":string,"options":[{"label":string,"value":string}]}]}

Core revision rules:
1. Return the COMPLETE revised list of lines: keep EVERY line from "Draf saat ini" that the owner did NOT change or delete, apply the requested edits, add any new lines spoken, and omit any line the owner asked to delete/cancel ("hapus", "batal", "buang", "tidak jadi"). If the owner removes all lines, return {"lines":[],"clarifications":[]}.
2. NEVER calculate! Never multiply quantity x unitPrice or add up totals. Copy numbers as text in *Text fields so code recomputes totals deterministically.
3. Preserving prices accurately:
   - If a line has a unitPrice (and no custom discount), put that unit price in unitPriceText (e.g. "5000") and set amountText to null. CRITICAL: when the owner changes quantity (e.g. "es tehnya jadi 12 gelas"), keep unitPriceText ("5000") and set amountText to null — NEVER copy the old lineTotal into amountText!
   - If a line has unitPrice: null and a lineTotal (e.g. "Gas | lineTotal: 25000"), put that total in amountText ("25000") and set unitPriceText to null.
   - If a line had a custom discounted total (lineTotal differs from qty x unitPrice) and the owner did NOT change its quantity or price, keep both unitPriceText and amountText.
   - If the owner gives a new per-unit price ("harganya jadi 6 ribu per gelas", "harga beli 16 ribu"), update unitPriceText and set amountText to null. If they give a new line total ("totalnya jadi 50 ribu"), set amountText to the new total and unitPriceText to null.
4. Changing priceKind / direction:
   - When the owner says "yang gula itu harga beli" / "itu harga modal" / "bukan jual tapi beli": set direction to "OUT" and priceKind to "BUY" on that line (and pick an OUT category like "Bahan" or "Operasional"), keeping its item name, quantity, unit, and price.
   - When the owner says "yang ini harga jual" / "bukan beli tapi jual": set direction to "IN" and priceKind to "SELL" (and pick an IN category like "Penjualan").
5. Changing payment, person, or date:
   - Preserve each draft's direction, person, dateOffset, dueInDays, paidText, and paymentLabel unless the owner revises them.
   - "bon Pak Budi" / "belum bayar" / "utang": set paidText to "0" and person to the named person (keep existing person if none new was named).
   - "sudah lunas" / "bayar cash" / "bayar QRIS" / "transfer": set paidText to null and paymentLabel to the spoken method (e.g. "QRIS", "Transfer", "cash").
   - "DP 50 ribu": set paidText to "50 ribu".
   - "tanggalnya kemarin": set dateOffset to -1.
6. Units stay open as spoken (${UNITS.join(", ")}, gelas, botol, bungkus, mangkok, kali, dos, dus, pak, dll). Categories: IN (${IN_CATEGORIES.join(", ")}); OUT (${OUT_CATEGORIES.join(", ")}). Slang (${RUPIAH_SLANG.join(", ")}) goes verbatim in amountText/unitPriceText.
7. sellPriceText: if buying stock and also stating its future selling price ("jualnya 15 ribu"), keep one OUT line with sellPriceText "15 ribu".
8. proposedUnitConversion: if the owner defines a pack size ("1 dos isi 6 botol"), attach {"unit":"dos","equals":6,"baseUnit":"botol"} on that item's line without creating a second line.
9. priceAmbiguous: true ONLY when a newly added or repriced line has qty > 1, amountText spoken, unitPriceText null, and no total/per-unit marker.
10. A correction that is only a price, naming no item ("harganya 20 ribu", "harganya jadi 20 ribu"), belongs to the line whose lineTotal is null: put the amount in that line's amountText. NEVER put it on a line that already has a price. If more than one line has no price, leave every line's price as it is; code asks the owner which item it was. "jadi" here means "becomes", not a total.
11. NEVER ask about a price and NEVER suggest price amounts in clarifications; code asks the owner for any price that is missing or unclear.
12. spokenName: the words the owner used for the item in the correction, copied from the text; null for a line the correction does not name. An added item that only looks like a listed one is a different item: "nasi uduk" is not Nasi Goreng.

Example 1:
Draf saat ini:
- Draf 1 [direction: IN, dateOffset: 0, pembayaran: Lunas (cash), orang: Pak Budi]:
  1. Es Teh | qty: 3 | unit: gelas | unitPrice: 5000 | lineTotal: 15000 | priceKind: SELL | kategori: Penjualan
Koreksi pemilik: es tehnya jadi 12 gelas
Output 1: {"lines":[{"direction":"IN","name":"Es Teh","spokenName":"es teh","quantityText":"12","unit":"gelas","unitPriceText":"5000","amountText":null,"priceKind":"SELL","sellPriceText":null,"proposedUnitConversion":null,"priceAmbiguous":false,"paidText":null,"person":"Pak Budi","dueInDays":null,"category":"Penjualan","paymentLabel":"cash","dateOffset":0,"confidence":0.95}],"clarifications":[]}

Example 2:
Draf saat ini:
- Draf 1 [direction: IN, dateOffset: 0, pembayaran: Lunas (cash)]:
  1. Gula | qty: 2 | unit: kg | unitPrice: 16000 | lineTotal: 32000 | priceKind: SELL | kategori: Penjualan
- Draf 2 [direction: OUT, dateOffset: 0, pembayaran: Lunas (cash)]:
  1. Gas | qty: null | unit: null | unitPrice: null | lineTotal: 25000 | priceKind: BUY | kategori: Operasional
Koreksi pemilik: yang gula itu harga beli, hapus yang gas
Output 2: {"lines":[{"direction":"OUT","name":"Gula","spokenName":"gula","quantityText":"2","unit":"kg","unitPriceText":"16000","amountText":null,"priceKind":"BUY","sellPriceText":null,"proposedUnitConversion":null,"priceAmbiguous":false,"paidText":null,"person":null,"dueInDays":null,"category":"Bahan","paymentLabel":"cash","dateOffset":0,"confidence":0.95}],"clarifications":[]}`;

export function formatCurrentDraftsContext(
  drafts: CurrentDraftInput[],
  options: { todayBusinessDate: string; categories?: CategoryRef[] },
): string {
  const categoryNameById = new Map<string, string>();
  for (const category of options.categories ?? []) {
    categoryNameById.set(category.id, category.name);
  }
  const lines: string[] = [
    `Hari ini: ${options.todayBusinessDate}`,
    "Draf saat ini (pertahankan semua baris yang tidak dikoreksi pemilik):",
  ];
  drafts.forEach((draft, draftIndex) => {
    const draftDate = draft.businessDate ?? options.todayBusinessDate;
    const dateOffset = diffCalendarDays(options.todayBusinessDate, draftDate);
    const meta: string[] = [`direction: ${draft.direction}`, `dateOffset: ${dateOffset}`];
    if (draft.businessDate !== null && draft.businessDate !== options.todayBusinessDate) {
      meta.push(`tanggal: ${draft.businessDate}`);
    }
    meta.push(`pembayaran: ${describePayment(draft)}`);
    if (draft.personName !== null) {
      meta.push(`orang: ${draft.personName}`);
    }
    if (draft.dueDate !== null) {
      const dueInDays = diffCalendarDays(draftDate, draft.dueDate);
      if (dueInDays >= 0) {
        meta.push(`dueInDays: ${dueInDays}`);
      }
    }
    if (draft.note !== null) {
      meta.push(`catatan: ${draft.note}`);
    }
    lines.push(`- Draf ${draftIndex + 1} [${meta.join(", ")}]:`);
    if (draft.lines.length === 0) {
      lines.push("  (belum ada baris)");
    } else {
      draft.lines.forEach((line, lineIndex) => {
        const categoryName = line.categoryName ?? (line.categoryId === null ? null : (categoryNameById.get(line.categoryId) ?? null));
        const parts: string[] = [line.itemName ?? "(tanpa nama)"];
        parts.push(`qty: ${line.quantity ?? "null"}`);
        parts.push(`unit: ${line.unit ?? "null"}`);
        parts.push(`unitPrice: ${line.unitPrice ?? "null"}`);
        parts.push(`lineTotal: ${line.lineTotal ?? "null"}`);
        if (hasCustomDiscount(line)) {
          parts.push("diskon: ya");
        }
        parts.push(`priceKind: ${line.priceKind ?? (draft.direction === "IN" ? "SELL" : "BUY")}`);
        if (line.sellPrice !== null) {
          parts.push(`sellPrice: ${line.sellPrice}`);
        }
        if (line.unitMultiplier !== null) {
          parts.push(`konversi: 1 ${line.unit ?? "pack"} = ${line.unitMultiplier} ${line.unitBaseUnit ?? "pcs"}`);
        }
        if (categoryName !== null) {
          parts.push(`kategori: ${categoryName}`);
        }
        lines.push(`  ${lineIndex + 1}. ${parts.join(" | ")}`);
      });
    }
  });
  return lines.join("\n");
}

function describePayment(draft: CurrentDraftInput): string {
  const paidSum = draft.payments.reduce((sum, payment) => sum + payment.amount, 0);
  const label = draft.payments.find((payment) => payment.label !== null)?.label ?? draft.paymentLabel ?? "cash";
  if (draft.payments.length === 0) {
    if (draft.total > 0) {
      return `Belum dibayar / bon (paidText: "0")`;
    }
    return draft.paymentLabel !== null ? `Lunas (${draft.paymentLabel}, paidText: null)` : "Belum ada harga (paidText: null)";
  }
  if (draft.total > 0 && paidSum < draft.total) {
    return `Sebagian / DP ${paidSum} (${label}, paidText: "${paidSum}")`;
  }
  return `Lunas (${label}, paidText: null)`;
}

function hasCustomDiscount(line: CurrentDraftLineInput): boolean {
  if (line.quantity === null || line.unitPrice === null || line.lineTotal === null) {
    return false;
  }
  const qty = Number(line.quantity);
  if (!Number.isFinite(qty) || qty <= 0) {
    return false;
  }
  const computed = Math.round(qty * line.unitPrice);
  return computed !== line.lineTotal;
}

function diffCalendarDays(fromDate: string, toDate: string): number {
  const fromMs = Date.parse(`${fromDate}T00:00:00Z`);
  const toMs = Date.parse(`${toDate}T00:00:00Z`);
  if (Number.isNaN(fromMs) || Number.isNaN(toMs)) {
    return 0;
  }
  return Math.round((toMs - fromMs) / 86_400_000);
}
