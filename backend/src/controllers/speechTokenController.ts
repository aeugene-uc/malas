import { readAuth } from "../auth.js";
import { ApiError, handleAsync } from "../errors.js";
import * as speechTokenService from "../services/speechTokenService.js";
import { SpeechTokenLimiter } from "../services/speechTokenService.js";

const speechTokenLimiter = new SpeechTokenLimiter();

export const issueSpeechToken = handleAsync(async (_req, res) => {
  const { storeId } = readAuth(res);
  if (!speechTokenLimiter.isAllowed(storeId, Date.now())) {
    throw new ApiError({ code: "TOO_MANY_ATTEMPTS", message: "Terlalu banyak permintaan suara, coba sebentar lagi" });
  }
  res.json(await speechTokenService.mintSpeechToken());
});
