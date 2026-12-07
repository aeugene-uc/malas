import { Readable } from "node:stream";
import type { Request } from "express";
import type { AiImage } from "../ai/provider.js";
import type { CurrentDraftInput, CurrentDraftLineInput, CurrentDraftPaymentInput } from "../ai/revisePrompt.js";
import { readAuth } from "../auth.js";
import { ApiError, handleAsync } from "../errors.js";
import * as aiReadService from "../services/aiReadService.js";
import type { ReadRequest } from "../services/aiReadService.js";

// POST /ai/read, in the two shapes the app sends (F6): JSON {kind: "VOICE",
// transcript} for Bicara, and multipart {kind: "PHOTO" | "NOTEBOOK", imageHash,
// image} for Foto.

const MAX_TRANSCRIPT_LENGTH = 4000;
const MAX_CURRENT_DRAFTS = 20;
const MAX_CURRENT_DRAFT_LINES = 100;
const MAX_CURRENT_DRAFT_PAYMENTS = 20;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
// The app sends photos 1600 px wide at JPEG 70, well under this.
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const MAX_FORM_BYTES = MAX_PHOTO_BYTES + 64 * 1024;

export const readInput = handleAsync(async (req, res) => {
  const request = await parseReadRequest(req);
  res.json(await aiReadService.readForStore(readAuth(res).storeId, request));
});

export async function parseReadRequest(req: Request): Promise<ReadRequest> {
  const contentType = req.get("content-type") ?? "";
  return contentType.startsWith("multipart/form-data") ? parsePhoto(req, contentType) : parseVoice(req);
}

function parseVoice(req: Request): ReadRequest {
  const body = (typeof req.body === "object" && req.body !== null ? req.body : {}) as Record<string, unknown>;
  if (body.kind !== "VOICE") {
    throw invalid("kind", "Jenis bacaan tidak dikenal");
  }
  const transcript = typeof body.transcript === "string" ? body.transcript.trim() : "";
  if (transcript === "" || transcript.length > MAX_TRANSCRIPT_LENGTH) {
    throw invalid("transcript", "Rekaman kosong atau terlalu panjang");
  }
  if (body.currentDrafts === undefined || body.currentDrafts === null) {
    return { kind: "VOICE", transcript };
  }
  const currentDrafts = parseCurrentDrafts(body.currentDrafts);
  return currentDrafts.length > 0 ? { kind: "VOICE", transcript, currentDrafts } : { kind: "VOICE", transcript };
}

function parseCurrentDrafts(raw: unknown): CurrentDraftInput[] {
  if (!Array.isArray(raw) || raw.length > MAX_CURRENT_DRAFTS) {
    throw invalid("currentDrafts", "Draf saat ini tidak valid");
  }
  return raw.map((entry) => parseCurrentDraft(entry));
}

function parseCurrentDraft(raw: unknown): CurrentDraftInput {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw invalid("currentDrafts", "Draf saat ini tidak valid");
  }
  const draft = raw as Record<string, unknown>;
  if (draft.direction !== "IN" && draft.direction !== "OUT") {
    throw invalid("currentDrafts", "Arah draf tidak valid");
  }
  const businessDate = readOptionalDraftDate(draft.businessDate);
  const dueDate = readOptionalDraftDate(draft.dueDate);
  const total = readOptionalFiniteNumber(draft.total) ?? 0;
  if (!Array.isArray(draft.lines) || draft.lines.length > MAX_CURRENT_DRAFT_LINES) {
    throw invalid("currentDrafts", "Baris draf tidak valid");
  }
  const lines = draft.lines.map((line) => parseCurrentDraftLine(line));
  const rawPayments = draft.payments ?? [];
  if (!Array.isArray(rawPayments) || rawPayments.length > MAX_CURRENT_DRAFT_PAYMENTS) {
    throw invalid("currentDrafts", "Pembayaran draf tidak valid");
  }
  const payments = rawPayments.map((payment) => parseCurrentDraftPayment(payment));
  return {
    businessDate,
    direction: draft.direction,
    total,
    personName: readOptionalDraftText(draft.personName, 120),
    dueDate,
    note: readOptionalDraftText(draft.note, 500),
    paymentLabel: readOptionalDraftText(draft.paymentLabel, 30),
    lines,
    payments,
  };
}

function parseCurrentDraftLine(raw: unknown): CurrentDraftLineInput {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw invalid("currentDrafts", "Baris draf tidak valid");
  }
  const line = raw as Record<string, unknown>;
  const rawQuantity = line.quantity ?? null;
  let quantity: string | null = null;
  if (typeof rawQuantity === "string") {
    const trimmed = rawQuantity.trim();
    quantity = trimmed === "" ? null : trimmed.slice(0, 30);
  } else if (typeof rawQuantity === "number" && Number.isFinite(rawQuantity)) {
    quantity = String(rawQuantity);
  } else if (rawQuantity !== null) {
    throw invalid("currentDrafts", "Jumlah barang draf tidak valid");
  }
  const rawPriceKind = line.priceKind ?? null;
  if (rawPriceKind !== null && rawPriceKind !== "SELL" && rawPriceKind !== "BUY") {
    throw invalid("currentDrafts", "Jenis harga draf tidak valid");
  }
  return {
    itemId: readOptionalDraftText(line.itemId, 191),
    itemName: readOptionalDraftText(line.itemName, 120),
    categoryId: readOptionalDraftText(line.categoryId, 191),
    categoryName: readOptionalDraftText(line.categoryName, 80),
    quantity,
    unit: readOptionalDraftText(line.unit, 30),
    unitPrice: readOptionalFiniteNumber(line.unitPrice),
    lineTotal: readOptionalFiniteNumber(line.lineTotal),
    priceKind: rawPriceKind,
    sellPrice: readOptionalFiniteNumber(line.sellPrice),
    unitMultiplier: readOptionalFiniteNumber(line.unitMultiplier),
    unitBaseUnit: readOptionalDraftText(line.unitBaseUnit, 30),
  };
}

function parseCurrentDraftPayment(raw: unknown): CurrentDraftPaymentInput {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw invalid("currentDrafts", "Pembayaran draf tidak valid");
  }
  const payment = raw as Record<string, unknown>;
  const amount = readOptionalFiniteNumber(payment.amount);
  if (amount === null || amount < 0) {
    throw invalid("currentDrafts", "Jumlah bayar draf tidak valid");
  }
  return {
    date: readOptionalDraftDate(payment.date),
    amount,
    label: readOptionalDraftText(payment.label, 30),
  };
}

function readOptionalDraftText(value: unknown, maxLength: number): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== "string") {
    throw invalid("currentDrafts", "Data draf tidak valid");
  }
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed.slice(0, maxLength);
}

function readOptionalDraftDate(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) {
    throw invalid("currentDrafts", "Tanggal draf tidak valid");
  }
  return value;
}

function readOptionalFiniteNumber(value: unknown): number | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw invalid("currentDrafts", "Angka draf tidak valid");
  }
  return value;
}

async function parsePhoto(req: Request, contentType: string): Promise<ReadRequest> {
  // The size is checked before anything is read into memory.
  const declaredBytes = Number(req.get("content-length"));
  if (!Number.isFinite(declaredBytes) || declaredBytes <= 0 || declaredBytes > MAX_FORM_BYTES) {
    throw invalid("image", "Foto terlalu besar");
  }
  const form = await readForm(req, contentType);
  const kind = form.get("kind");
  if (kind !== "PHOTO" && kind !== "NOTEBOOK") {
    throw invalid("kind", "Jenis foto tidak dikenal");
  }
  const image = form.get("image");
  if (!(image instanceof File) || image.size === 0 || image.size > MAX_PHOTO_BYTES) {
    throw invalid("image", "Foto tidak ada atau terlalu besar");
  }
  const bytes = Buffer.from(await image.arrayBuffer());
  const mimeType = detectImageType(bytes);
  if (mimeType === null) {
    throw invalid("image", "Berkas ini bukan foto");
  }
  return { kind, image: { mimeType, base64: bytes.toString("base64") } };
}

// Node's own fetch Request parses multipart, so no upload package is needed.
async function readForm(req: Request, contentType: string): Promise<FormData> {
  const webRequest = new globalThis.Request("http://localhost/ai/read", {
    method: "POST",
    headers: { "content-type": contentType },
    body: Readable.toWeb(req) as unknown as ReadableStream<Uint8Array>,
    duplex: "half",
  } as RequestInit & { duplex: "half" });
  try {
    return await webRequest.formData();
  } catch {
    // A body that is not valid multipart cannot be read: the owner can retry.
    throw invalid("image", "Foto tidak terbaca");
  }
}

// The app sends photos without a content type, so the first bytes decide.
function detectImageType(bytes: Buffer): AiImage["mimeType"] | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") {
    return "image/webp";
  }
  return null;
}

function invalid(field: string, message: string): ApiError {
  return new ApiError({ code: "VALIDATION_FAILED", message, fields: { [field]: message } });
}
