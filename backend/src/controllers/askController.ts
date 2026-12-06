import { readAuth } from "../auth.js";
import { handleAsync } from "../errors.js";
import * as askService from "../services/askService.js";
import type { AskTurn } from "../services/tanya.js";
import { readBody, throwIfInvalid, type FieldErrors } from "./validate.js";

// POST /ai/ask {question, previousQuestion?, history?}, as F8 sends it (#183).

const MAX_QUESTION_LENGTH = 300;
const MAX_ANSWER_LENGTH = 500;
const MAX_HISTORY_TURNS = 6;

export const ask = handleAsync(async (req, res) => {
  const input = readAskBody(readBody(req));
  res.json(await askService.askForStore(readAuth(res).storeId, input));
});

export function readAskBody(body: Record<string, unknown>): {
  question: string;
  previousQuestion: string | null;
  history: AskTurn[];
} {
  const fields: FieldErrors = {};
  const question = typeof body.question === "string" ? body.question.trim() : "";
  if (question === "" || question.length > MAX_QUESTION_LENGTH) {
    fields.question = "Tulis pertanyaan";
  }
  const previous = body.previousQuestion ?? null;
  const previousQuestion = typeof previous === "string" ? previous.trim().slice(0, MAX_QUESTION_LENGTH) || null : null;
  if (previous !== null && typeof previous !== "string") {
    fields.previousQuestion = "Pertanyaan sebelumnya tidak valid";
  }
  const history = readHistory(body.history, fields);
  throwIfInvalid(fields);
  return { question, previousQuestion, history };
}

function readHistory(value: unknown, fields: FieldErrors): AskTurn[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value)) {
    fields.history = "Riwayat percakapan tidak valid";
    return [];
  }
  const turns: AskTurn[] = [];
  for (const raw of value.slice(-MAX_HISTORY_TURNS)) {
    if (typeof raw !== "object" || raw === null) {
      fields.history = "Riwayat percakapan tidak valid";
      return [];
    }
    const item = raw as Record<string, unknown>;
    const q = typeof item.question === "string" ? item.question.trim().slice(0, MAX_QUESTION_LENGTH) : "";
    const a = typeof item.answer === "string" ? item.answer.trim().slice(0, MAX_ANSWER_LENGTH) : "";
    if (q !== "") {
      turns.push({ question: q, answer: a });
    }
  }
  return turns;
}
