import MpesaCallbackEvent from "../models/MpesaCallbackEvent.js";
import { persistMpesaCallback, recordMpesaCallbackReplay } from "../services/mpesaCallbackInboxService.js";
import { mergeTenantFilter } from "../tenancy/context.js";

export async function receiveMpesaCallback(req, res) {
  try {
    const { event } = await persistMpesaCallback(req.body);
    // Daraja's callback is acknowledged only after the exact payload is durable.
    // Business processing is asynchronous and never inferred from this response.
    return res.status(200).json({ ResultCode: 0, ResultDesc: event.state === "processed" ? "Already processed" : "Accepted for durable verification" });
  } catch (error) {
    console.error("M-Pesa callback inbox persistence failed:", { code: error?.code || "CALLBACK_INBOX_WRITE_FAILED" });
    return res.status(503).json({ ResultCode: 1, ResultDesc: "Callback was not durably recorded." });
  }
}

export async function listMpesaCallbackEvents(req, res, next) {
  try {
    const query = mergeTenantFilter(req, {});
    const events = await MpesaCallbackEvent.find(query).select("tenantId paymentId subscriptionPaymentId checkoutRequestID merchantRequestID providerEnvironment state verified retryCount maxRetries nextRetryAt lastError receivedAt processedAt history").sort({ receivedAt: -1 }).limit(100).lean();
    return res.json({ success: true, events });
  } catch (error) { return next(error); }
}

export async function replayMpesaCallbackEvent(req, res, next) {
  try {
    const event = await MpesaCallbackEvent.findOne(mergeTenantFilter(req, { _id: req.params.eventId }));
    if (!event) return res.status(404).json({ success: false, message: "Callback event not found." });
    if (!event.tenantId || !event.checkoutRequestID || !["failed", "dead_letter", "received"].includes(event.state)) return res.status(409).json({ success: false, message: "This callback event cannot be replayed." });
    await recordMpesaCallbackReplay(event, req.user?._id);
    await MpesaCallbackEvent.updateOne({ _id: event._id, tenantId: event.tenantId, state: { $in: ["failed", "dead_letter"] } }, {
      $set: { state: "failed", retryCount: 0, nextRetryAt: new Date(), leaseUntil: null },
      $push: { history: { state: "failed", at: new Date(), actorId: req.user?._id || null, detail: "Administrator requeued this event." } },
    });
    return res.status(202).json({ success: true, message: "Callback event queued for replay.", eventId: String(event._id) });
  } catch (error) { return next(error); }
}
