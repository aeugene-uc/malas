import { Router } from "express";
import { requireAuth, requireConsent } from "../auth.js";
import * as analyticsController from "../controllers/analyticsController.js";

// Reads need a signed-in owner; alert writes also need consent (UU 27/2022).
export const analyticsRouter = Router();

analyticsRouter.get("/home", requireAuth, analyticsController.home);
analyticsRouter.get("/analytics/summary", requireAuth, analyticsController.summary);
analyticsRouter.get("/analytics/by-item", requireAuth, analyticsController.byItem);
analyticsRouter.get("/analytics/by-category", requireAuth, analyticsController.byCategory);
analyticsRouter.get("/analytics/by-weekday", requireAuth, analyticsController.byWeekday);
analyticsRouter.get("/alerts", requireAuth, analyticsController.alerts);
analyticsRouter.patch("/alerts/:id", requireAuth, requireConsent, analyticsController.updateAlert);
analyticsRouter.post("/alerts/mute-item", requireAuth, requireConsent, analyticsController.muteAlertItem);
