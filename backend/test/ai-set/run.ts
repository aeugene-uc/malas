import { readFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import { config } from "../../src/config.js";
import type { ClarificationField } from "../../src/ai/readPrompt.js";
import type { CurrentDraftInput } from "../../src/ai/revisePrompt.js";
import { readVoiceTranscript } from "../../src/services/aiRead.js";
import { SetTally, scoreCase, toSavedRecords, type ExpectedDraft, type SavedSeed } from "./score.js";

// S15 (#15): the AI test set, read live through the real model and scored by
// spec §2's bar: at least 90% of lines fully correct (item, quantity, amount).
// Run with `npm run eval:ai`, or `npm run eval:ai -- 3` to read every case three
// times, since the model does not answer the same way every time. It needs
// GEMMA_API_KEY in backend/.env. It is not a *.test.ts, because it calls the
// model and gives a score rather than a pass or fail.

type VoiceCase = {
  id: string;
  note: string;
  transcript: string;
  saved?: SavedSeed;
  currentDrafts?: CurrentDraftInput[];
  drafts: ExpectedDraft[];
  expectClarificationFields?: ClarificationField[];
};
type VoiceSet = { today: string; cases: VoiceCase[] };

// The free tier allows about 15 requests a minute.
const PAUSE_BETWEEN_READS_MS = 4_000;

const runs = Number(process.argv[2] ?? 1);
if (config.gemmaApiKey === "") {
  throw new Error("GEMMA_API_KEY is not set. Put your AI Studio key in backend/.env.");
}
const voiceSet = JSON.parse(await readFile(new URL("./voice.json", import.meta.url), "utf8")) as VoiceSet;
const tally = new SetTally();

for (let run = 1; run <= runs; run++) {
  for (const voiceCase of voiceSet.cases) {
    const startedAt = Date.now();
    const result = await readVoiceTranscript({
      transcript: voiceCase.transcript,
      inputId: null,
      todayBusinessDate: voiceSet.today,
      saved: toSavedRecords(voiceCase.saved),
      ...(voiceCase.currentDrafts === undefined ? {} : { currentDrafts: voiceCase.currentDrafts }),
    });
    const seconds = (Date.now() - startedAt) / 1000;
    const label = `${voiceCase.id} run ${run}`;
    if (result.isRead) {
      tally.addRead(
        label,
        voiceCase.note,
        scoreCase(voiceCase.drafts, result.drafts, {
          ...(voiceCase.expectClarificationFields === undefined ? {} : { expectedClarificationFields: voiceCase.expectClarificationFields }),
          actualClarifications: result.clarifications,
        }),
        seconds,
      );
    } else {
      tally.addFailedRead(label, voiceCase.drafts, seconds, result.failures);
    }
    await wait(PAUSE_BETWEEN_READS_MS);
  }
}

tally.printSummary();
