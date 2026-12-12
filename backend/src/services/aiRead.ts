import { callModel, type AiImage } from "../ai/provider.js";
import {
  NOTEBOOK_SYSTEM_PROMPT,
  PRICE_LIST_SYSTEM_PROMPT,
  RECEIPT_SYSTEM_PROMPT,
  validateHeardPage,
  validateHeardPriceList,
} from "../ai/photoPrompt.js";
import { VOICE_SYSTEM_PROMPT, validateHeardVoice } from "../ai/readPrompt.js";
import {
  VOICE_REVISE_SYSTEM_PROMPT,
  formatCurrentDraftsContext,
  type CurrentDraftInput,
} from "../ai/revisePrompt.js";
import { formatBusinessContext } from "./businessProfiles.js";
import { buildDrafts, formatStoreCatalogContext, type BuiltDrafts, type OpenDraftPrice, type SavedRecords } from "./draftBuilder.js";
import { readBareCorrectionPrice } from "./spokenUnitPrice.js";
import { buildPriceList, type PriceListResult } from "./priceList.js";

// Spec §9 "Read voice". A failed read returns no drafts so the caller shows an
// empty draft and does not count the read against the plan quota (spec §12).
export type ReadResult =
  | ({ isRead: true; model: string; tokens: number } & BuiltDrafts)
  | { isRead: false; failures: string[] };

type ReadOptions = {
  transcript: string;
  inputId: string | null;
  todayBusinessDate: string;
  // The store's saved items and people, for matching names and filling prices.
  saved?: SavedRecords;
  // Optional current drafts to revise by voice (#107).
  currentDrafts?: CurrentDraftInput[];
};

export async function readVoiceTranscript(options: ReadOptions): Promise<ReadResult> {
  const parts: string[] = [];
  const businessContext = formatBusinessContext(options.saved?.businessTypes);
  if (businessContext !== null) parts.push(businessContext);
  const catalogContext = formatStoreCatalogContext(options.saved);
  if (catalogContext !== null) parts.push(catalogContext);
  const isRevision = options.currentDrafts !== undefined && options.currentDrafts.length > 0;
  if (isRevision) {
    parts.push(
      formatCurrentDraftsContext(options.currentDrafts!, {
        todayBusinessDate: options.todayBusinessDate,
        ...(options.saved?.categories === undefined ? {} : { categories: options.saved.categories }),
      }),
    );
    parts.push(`Koreksi pemilik: ${options.transcript}`);
  } else {
    parts.push(options.transcript);
  }
  const userText = parts.join("\n");
  const reply = await callModel(
    { systemPrompt: isRevision ? VOICE_REVISE_SYSTEM_PROMPT : VOICE_SYSTEM_PROMPT, userText },
    validateHeardVoice,
  );
  if (!reply.isRead) {
    return reply;
  }
  const openDraftPrice = isRevision ? findOpenDraftPrice(options.transcript, options.currentDrafts!) : null;
  const built = buildDrafts({
    heardLines: reply.data.lines,
    heardClarifications: reply.data.clarifications,
    source: "VOICE",
    inputId: options.inputId,
    todayBusinessDate: options.todayBusinessDate,
    transcript: options.transcript,
    isRevision,
    ...(isRevision ? { openItemNames: options.currentDrafts!.flatMap((draft) => draft.lines.flatMap((line) => line.itemName ?? [])) } : {}),
    ...(openDraftPrice === null ? {} : { openDraftPrice }),
    ...(options.saved === undefined ? {} : { saved: options.saved }),
  });
  return { isRead: true, model: reply.model, tokens: reply.tokens, ...built };
}

// A correction that is only a price goes to the open line with no price; code,
// not the model, picks that line (#1021 rule 5).
function findOpenDraftPrice(transcript: string, currentDrafts: CurrentDraftInput[]): OpenDraftPrice | null {
  const barePrice = readBareCorrectionPrice(transcript);
  if (barePrice === null) {
    return null;
  }
  const currentLines = currentDrafts.flatMap((draft) =>
    draft.lines.map((line) => ({
      itemName: line.itemName,
      direction: draft.direction,
      unitPrice: line.unitPrice,
      lineTotal: line.lineTotal,
      pack: line.unitMultiplier === null ? null : { size: line.unitMultiplier, baseUnit: line.unitBaseUnit ?? "pcs" },
    })),
  );
  return { ...barePrice, currentLines };
}

type PhotoOptions = {
  // A receipt or nota is PHOTO, a handwritten page is NOTEBOOK.
  source: "PHOTO" | "NOTEBOOK";
  image: AiImage;
  inputId: string | null;
  todayBusinessDate: string;
  // The store's saved items and people, for matching names and filling prices.
  saved?: SavedRecords;
};

// Spec §9 "Read photo" and "Read notebook page". The page's date, seller and
// printed total come from the image, so the model is told today's date to fill
// in a year the page leaves out.
export async function readPhoto(options: PhotoOptions): Promise<ReadResult> {
  const systemPrompt = options.source === "PHOTO" ? RECEIPT_SYSTEM_PROMPT : NOTEBOOK_SYSTEM_PROMPT;
  const parts: string[] = [];
  const businessContext = formatBusinessContext(options.saved?.businessTypes);
  if (businessContext !== null) parts.push(businessContext);
  const catalogContext = formatStoreCatalogContext(options.saved);
  if (catalogContext !== null) parts.push(catalogContext);
  parts.push(`Hari ini: ${options.todayBusinessDate}. Baca gambar ini.`);
  const userText = parts.join("\n");
  const reply = await callModel(
    { systemPrompt, userText, image: options.image },
    validateHeardPage,
  );
  if (!reply.isRead) {
    return reply;
  }
  const { lines, seller, date, totalText, clarifications } = reply.data;
  const built = buildDrafts({
    heardLines: lines,
    heardClarifications: clarifications,
    source: options.source,
    inputId: options.inputId,
    todayBusinessDate: options.todayBusinessDate,
    ...(options.saved === undefined ? {} : { saved: options.saved }),
    document: { seller, date, totalText },
  });
  return { isRead: true, model: reply.model, tokens: reply.tokens, ...built };
}

export type PriceListReadResult =
  | ({ isRead: true; model: string; tokens: number } & PriceListResult)
  | { isRead: false; failures: string[] };

// Spec §9 "Read price list": the items go to POST /items, not to a transaction.
export async function readPriceList(options: { image: AiImage }): Promise<PriceListReadResult> {
  const reply = await callModel(
    { systemPrompt: PRICE_LIST_SYSTEM_PROMPT, userText: "Baca daftar harga ini.", image: options.image },
    validateHeardPriceList,
  );
  if (!reply.isRead) {
    return reply;
  }
  return { isRead: true, model: reply.model, tokens: reply.tokens, ...buildPriceList(reply.data) };
}
