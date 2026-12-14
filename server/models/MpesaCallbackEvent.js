import mongoose from "mongoose";
import { tenantPlugin } from "../tenancy/tenantPlugin.js";

const historySchema = new mongoose.Schema({
  state: { type: String, required: true },
  at: { type: Date, default: Date.now },
  actorId: { type: mongoose.Schema.Types.ObjectId, default: null },
  detail: { type: String, default: "", maxlength: 500 },
}, { _id: false, strict: true });

const mpesaCallbackEventSchema = new mongoose.Schema({
  eventKey: { type: String, required: true, immutable: true },
  payloadHash: { type: String, required: true, immutable: true },
  payload: { type: mongoose.Schema.Types.Mixed, required: true, immutable: true },
  // These associations can arrive after the callback when Daraja responds
  // before the STK initiation request has persisted its CheckoutRequestID.
  tenantId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", default: null },
  paymentId: { type: mongoose.Schema.Types.ObjectId, ref: "Payment", default: null },
  subscriptionPaymentId: { type: mongoose.Schema.Types.ObjectId, ref: "SubscriptionPayment", default: null },
  checkoutRequestID: { type: String, default: "", immutable: true },
  merchantRequestID: { type: String, default: "" },
  providerEnvironment: { type: String, enum: ["sandbox", "production", ""], default: "" },
  state: { type: String, enum: ["received", "processing", "processed", "failed", "dead_letter", "unverified", "unknown"], default: "received", index: true },
  verified: { type: Boolean, default: false },
  retryCount: { type: Number, default: 0, min: 0 },
  maxRetries: { type: Number, default: 8, min: 1 },
  nextRetryAt: { type: Date, default: Date.now, index: true },
  leaseUntil: { type: Date, default: null },
  lastError: { type: String, default: "", maxlength: 500 },
  receivedAt: { type: Date, default: Date.now, immutable: true },
  processedAt: { type: Date, default: null },
  history: { type: [historySchema], default: [] },
}, { timestamps: true, strict: true });

mpesaCallbackEventSchema.index({ eventKey: 1 }, { unique: true });
mpesaCallbackEventSchema.index({ tenantId: 1, receivedAt: -1 });
mpesaCallbackEventSchema.index({ state: 1, nextRetryAt: 1, leaseUntil: 1 });
mpesaCallbackEventSchema.plugin(tenantPlugin);

export default mongoose.models.MpesaCallbackEvent || mongoose.model("MpesaCallbackEvent", mpesaCallbackEventSchema);
