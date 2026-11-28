import { readFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import { config } from "../../src/config.js";
import { readPhoto } from "../../src/services/aiRead.js";
import { SetTally, scoreCase, toSavedRecords, type ExpectedDraft, type SavedSeed } from "./score.js";

// S15 (#15), the photo half: receipts and notebook pages read live through the
// real model and scored like the voice set in run.ts. Run with
// `npm run eval:photo`, or `npm run eval:photo -- 3` for three runs. It needs
// GEMMA_API_KEY in backend/.env. The files in photos/ are JPEGs at the app's
// upload size (1600 px wide, JPEG 70). The first three are drawn test pages, and
// real receipt photos join them as cases.

type PhotoCase = { id: string; note: string; file: string; source: "PHOTO" | "NOTEBOOK"; saved?: SavedSeed; drafts: ExpectedDraft[] };
type PhotoSet = { today: string; cases: PhotoCase[] };

// The free tier allows about 15 requests a minute.
const PAUSE_BETWEEN_READS_MS = 4_000;

const runs = Number(process.argv[2] ?? 1);
if (config.gemmaApiKey === "") {
  throw new Error("GEMMA_API_KEY is not set. Put your AI Studio key in backend/.env.");
}
const photoSet = JSON.parse(await readFile(new URL("./photo.json", import.meta.url), "utf8")) as PhotoSet;
const tally = new SetTally();

for (let run = 1; run <= runs; run++) {
  for (const photoCase of photoSet.cases) {
    const photo = await readFile(new URL(`./photos/${photoCase.file}`, import.meta.url));
    const startedAt = Date.now();
    const result = await readPhoto({
      source: photoCase.source,
      image: { mimeType: "image/jpeg", base64: photo.toString("base64") },
      inputId: null,
      todayBusinessDate: photoSet.today,
      saved: toSavedRecords(photoCase.saved),
    });
    const seconds = (Date.now() - startedAt) / 1000;
    const label = `${photoCase.id} run ${run}`;
    if (result.isRead) {
      tally.addRead(label, photoCase.note, scoreCase(photoCase.drafts, result.drafts), seconds);
    } else {
      tally.addFailedRead(label, photoCase.drafts, seconds, result.failures);
    }
    await wait(PAUSE_BETWEEN_READS_MS);
  }
}

tally.printSummary();
