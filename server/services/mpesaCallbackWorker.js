import MpesaCallbackEvent from "../models/MpesaCallbackEvent.js";
import { claimMpesaCallbackEvent, resolveUnknownMpesaCallbackEvents, settleMpesaCallbackEvent } from "./mpesaCallbackInboxService.js";
import { resolveMpesaCallbackTenant } from "../middleware/resolveMpesaCallbackTenant.js";
import { verifyMpesaCallbackIntegrity } from "../middleware/mpesaCallbackIntegrity.js";
import { subscriptionMpesaCallback } from "../controllers/subscriptionMpesaCallbackController.js";
import { runWithTenant } from "../tenancy/context.js";

function invokeMiddleware(middleware, req, res) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const next = (error) => { if (settled) return; settled = true; error ? reject(error) : resolve(); };
    try {
      const returned = middleware(req, res, next);
      Promise.resolve(returned).then(() => { if (!settled) { settled = true; resolve(); } }, reject);
    } catch (error) { reject(error); }
  });
}

function responseRecorder() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

export async function processOneMpesaCallbackEvent({ eventId } = {}) {
  if (!eventId) await resolveUnknownMpesaCallbackEvents();
  const event = await claimMpesaCallbackEvent({ eventId });
  if (!event) return false;
  if (!event.tenantId || !event.checkoutRequestID) {
    await settleMpesaCallbackEvent(event, { error: "Callback attempt association is unavailable.", terminal: true });
    return true;
  }
  const req = { body: event.payload, tenantId: String(event.tenantId), params: {}, user: null };
  const res = responseRecorder();
  try {
    await runWithTenant({ tenantId: String(event.tenantId), bypass: false }, async () => {
      await invokeMiddleware(resolveMpesaCallbackTenant, req, res);
      await invokeMiddleware(verifyMpesaCallbackIntegrity, req, res);
      if (res.statusCode >= 400) return;
      await MpesaCallbackEvent.updateOne({ _id: event._id, state: "processing" }, { $set: { verified: true }, $push: { history: { state: "processing", at: new Date(), detail: "Provider state verified for persisted callback." } } });
      await subscriptionMpesaCallback(req, res);
    });
    if (res.statusCode >= 500 || res.statusCode === 409 || !res.body) {
      await settleMpesaCallbackEvent(event, { error: `Callback processor returned HTTP ${res.statusCode}.`, verified: res.statusCode === 200 });
    } else if (res.statusCode >= 400 || Number(res.body?.ResultCode) !== 0) {
      await settleMpesaCallbackEvent(event, { error: `Callback rejected with HTTP ${res.statusCode}.`, terminal: true });
    } else {
      await settleMpesaCallbackEvent(event, { success: true, verified: true });
    }
  } catch (error) {
    const current = await MpesaCallbackEvent.findById(event._id).select("retryCount maxRetries").lean().catch(() => null);
    await settleMpesaCallbackEvent({ ...event.toObject(), ...(current || {}) }, { error: error?.code || "CALLBACK_PROCESSING_FAILED" }).catch((persistError) => {
      console.error("M-Pesa callback retry state update failed:", { code: persistError?.code || "CALLBACK_STATE_WRITE_FAILED" });
    });
  }
  return true;
}

export async function processPendingMpesaCallbacks(limit = 5) {
  for (let index = 0; index < limit; index += 1) {
    if (!(await processOneMpesaCallbackEvent())) break;
  }
}
