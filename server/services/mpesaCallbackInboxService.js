import crypto from "node:crypto";
import MpesaCallbackEvent from "../models/MpesaCallbackEvent.js";
import Payment from "../models/Payment.js";
import SubscriptionPayment from "../models/SubscriptionPayment.js";
import { runWithTenant } from "../tenancy/context.js";

const canonical = (value) => {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  return value;
};
const hash = (value) => crypto.createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
const checkoutId = (body) => String(body?.Body?.stkCallback?.CheckoutRequestID || body?.Body?.stkCallback?.checkoutRequestID || body?.Body?.stkCallback?.checkoutRequestId || "").trim();
const withGlobalCallbackScope = (operation) => runWithTenant({ bypass: true }, operation);

export async function persistMpesaCallback(body) {
  const payload = body && typeof body === "object" ? body : { invalidPayload: String(body ?? "") };
  const payloadHash = hash(payload);
  const checkoutRequestID = checkoutId(payload);
  let payment = null;
  let subscriptionPayment = null;
  if (checkoutRequestID) {
    ({ payment, subscriptionPayment } = await runWithTenant({ bypass: true }, async () => {
      const payments = await Payment.find({ $or: [{ checkoutRequestID }, { checkoutRequestId: checkoutRequestID }] }).select("_id tenantId providerEnvironment merchantRequestID merchantRequestId").limit(2).lean();
      const subscriptions = payments.length ? [] : await SubscriptionPayment.find({ checkoutRequestID }).select("_id tenantId metadata").limit(2).lean();
      return {
        payment: payments.length === 1 ? payments[0] : null,
        subscriptionPayment: subscriptions.length === 1 ? subscriptions[0] : null,
        ambiguous: payments.length > 1 || subscriptions.length > 1 || (payments.length > 0 && subscriptions.length > 0),
      };
    }));
  }
  const validShape = Boolean(payload?.Body?.stkCallback && checkoutRequestID && Object.hasOwn(payload.Body.stkCallback, "ResultCode"));
  const state = !validShape ? "unverified" : payment || subscriptionPayment ? "received" : "unknown";
  const record = {
    eventKey: payloadHash,
    payloadHash,
    payload,
    tenantId: payment?.tenantId || subscriptionPayment?.tenantId || null,
    paymentId: payment?._id || null,
    subscriptionPaymentId: subscriptionPayment?._id || null,
    checkoutRequestID,
    merchantRequestID: String(payment?.merchantRequestID || payment?.merchantRequestId || ""),
    providerEnvironment: payment?.providerEnvironment || "",
    state,
    verified: false,
    nextRetryAt: state === "received" ? new Date() : null,
    history: [{ state, detail: state === "received" ? "Durably received; awaiting provider verification." : state === "unknown" ? "CheckoutRequestID is unknown or ambiguous across payment attempts." : "Malformed callback retained for review." }],
  };
  const existing = await withGlobalCallbackScope(() => MpesaCallbackEvent.findOne({ eventKey: payloadHash }));
  if (existing) return { event: existing, duplicate: true };
  let event;
  try { event = await withGlobalCallbackScope(() => MpesaCallbackEvent.findOneAndUpdate(
    { eventKey: payloadHash },
    { $setOnInsert: record },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  )); } catch (error) {
    if (error?.code !== 11000) throw error;
    event = await withGlobalCallbackScope(() => MpesaCallbackEvent.findOne({ eventKey: payloadHash }));
    if (!event) throw error;
    return { event, duplicate: true };
  }
  return { event, duplicate: false };
}

// A callback can beat the response handler that saves CheckoutRequestID on
// Payment. Keep that event eligible for correlation instead of stranding it
// permanently as unknown; the worker retries this lookup on subsequent ticks.
export async function resolveUnknownMpesaCallbackEvents(limit = 20) {
  const events = await withGlobalCallbackScope(() => MpesaCallbackEvent.find({ state: "unknown", checkoutRequestID: { $ne: "" } })
    .sort({ receivedAt: 1 }).limit(limit).select("_id checkoutRequestID").lean());
  for (const event of events) {
    const match = await runWithTenant({ bypass: true }, async () => {
      const payments = await Payment.find({ $or: [{ checkoutRequestID: event.checkoutRequestID }, { checkoutRequestId: event.checkoutRequestID }] })
        .select("_id tenantId providerEnvironment merchantRequestID merchantRequestId").limit(2).lean();
      const subscriptions = payments.length ? [] : await SubscriptionPayment.find({ checkoutRequestID: event.checkoutRequestID })
        .select("_id tenantId").limit(2).lean();
      if (payments.length === 1 && !subscriptions.length) return { payment: payments[0] };
      if (!payments.length && subscriptions.length === 1) return { subscriptionPayment: subscriptions[0] };
      return null;
    });
    if (!match) continue;
    const payment = match.payment;
    const subscriptionPayment = match.subscriptionPayment;
    await withGlobalCallbackScope(() => MpesaCallbackEvent.updateOne({ _id: event._id, state: "unknown" }, {
      $set: {
        tenantId: payment?.tenantId || subscriptionPayment?.tenantId,
        paymentId: payment?._id || null,
        subscriptionPaymentId: subscriptionPayment?._id || null,
        merchantRequestID: String(payment?.merchantRequestID || payment?.merchantRequestId || ""),
        providerEnvironment: payment?.providerEnvironment || "",
        state: "received",
        nextRetryAt: new Date(),
        lastError: "",
      },
      $push: { history: { state: "received", at: new Date(), detail: "Late payment association resolved; queued for verification." } },
    }));
  }
}

export async function claimMpesaCallbackEvent({ eventId, now = new Date() } = {}) {
  const filter = eventId
    ? { _id: eventId, state: { $in: ["received", "failed", "dead_letter"] } }
    : {
      nextRetryAt: { $lte: now },
      $or: [
        { state: { $in: ["received", "failed"] }, $or: [{ leaseUntil: null }, { leaseUntil: { $lte: now } }] },
        { state: "processing", leaseUntil: { $lte: now } },
      ],
    };
  return withGlobalCallbackScope(() => MpesaCallbackEvent.findOneAndUpdate(filter, {
    $set: { state: "processing", leaseUntil: new Date(now.getTime() + 60_000), lastError: "" },
    $push: { history: { state: "processing", at: now, detail: eventId ? "Authorized replay started." : "Worker claimed event." } },
  }, { new: true, sort: { receivedAt: 1 } }));
}

export async function settleMpesaCallbackEvent(event, { success, error = "", verified = false, terminal = false } = {}) {
  const retries = Number(event.retryCount || 0) + (success ? 0 : 1);
  const dead = !success && (terminal || retries >= Number(event.maxRetries || 8));
  const state = success ? "processed" : dead ? "dead_letter" : "failed";
  const delay = Math.min(60 * 60_000, 5_000 * (2 ** Math.min(retries, 9)));
  return withGlobalCallbackScope(() => MpesaCallbackEvent.findOneAndUpdate({ _id: event._id, state: "processing" }, {
    $set: {
      state,
      verified: Boolean(event.verified || verified),
      retryCount: retries,
      nextRetryAt: success || dead ? null : new Date(Date.now() + delay),
      leaseUntil: null,
      processedAt: success ? new Date() : null,
      lastError: String(error || "").slice(0, 500),
    },
    $push: { history: { state, at: new Date(), detail: success ? "Callback lifecycle completed." : String(error || (dead ? "Retry limit reached." : "Processing failed.")).slice(0, 500) } },
  }, { new: true }));
}

export async function recordMpesaCallbackReplay(event, actorId) {
  return MpesaCallbackEvent.updateOne({ _id: event._id, tenantId: event.tenantId }, {
    $push: { history: { state: "processing", at: new Date(), actorId: actorId || null, detail: "Authorized administrator requested replay." } },
  });
}
