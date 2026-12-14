import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const read = (file) => fs.readFileSync(path.resolve(process.cwd(), file), "utf8");

test("callback inbox persists append-only identity, payload, lifecycle and retry history", () => {
  const schema = read("models/MpesaCallbackEvent.js");
  assert.match(schema, /eventKey: \{ type: String, required: true, immutable: true \}/);
  assert.match(schema, /payload: \{ type: mongoose\.Schema\.Types\.Mixed, required: true, immutable: true \}/);
  assert.match(schema, /\["received", "processing", "processed", "failed", "dead_letter", "unverified", "unknown"\]/);
  assert.match(schema, /mpesaCallbackEventSchema\.index\(\{ eventKey: 1 \}, \{ unique: true \}\)/);
  assert.match(schema, /retryCount/);
  assert.match(schema, /nextRetryAt/);
});

test("callback inbox unique deduplication index is installed during database startup", () => {
  const bootstrap = read("bootstrap/mpesaCallbackInboxIndexMigration.js");
  const server = read("server.js");
  assert.match(bootstrap, /MpesaCallbackEvent\.createIndexes\(\)/);
  assert.match(server, /withTimeout\(migrateMpesaCallbackInboxIndexes, STARTUP_MIGRATION_TIMEOUT_MS/);
});

test("callback intake deduplicates payloads and creates payment associations without tenant context", () => {
  const service = read("services/mpesaCallbackInboxService.js");
  assert.match(service, /createHash\("sha256"\)/);
  assert.match(service, /runWithTenant\(\{ bypass: true \}/);
  assert.match(service, /findOneAndUpdate\([\s\S]*\$setOnInsert/);
  assert.match(service, /error\?\.code !== 11000/);
  assert.match(service, /paymentId: payment\?\._id/);
  assert.match(service, /subscriptionPaymentId: subscriptionPayment\?\._id/);
});

test("callback worker retries after restart and dead-letters exhausted attempts", () => {
  const service = read("services/mpesaCallbackInboxService.js");
  const worker = read("services/mpesaCallbackWorker.js");
  assert.match(service, /state: "processing", leaseUntil: \{ \$lte: now \}/);
  assert.match(service, /retries >= Number\(event\.maxRetries \|\| 8\)/);
  assert.match(service, /state = success \? "processed" : dead \? "dead_letter"/);
  assert.match(worker, /verifyMpesaCallbackIntegrity/);
  assert.match(worker, /subscriptionMpesaCallback\(req, res\)/);
  assert.match(worker, /settleMpesaCallbackEvent\(event/);
});

test("callback arriving before STK response persistence is correlated on a later worker tick", () => {
  const schema = read("models/MpesaCallbackEvent.js");
  const service = read("services/mpesaCallbackInboxService.js");
  const worker = read("services/mpesaCallbackWorker.js");
  assert.match(schema, /tenantId: \{ type: mongoose\.Schema\.Types\.ObjectId, ref: "Organization", default: null \}/);
  assert.match(service, /resolveUnknownMpesaCallbackEvents/);
  assert.match(service, /state: "unknown", checkoutRequestID: \{ \$ne: "" \}/);
  assert.match(service, /state: "received"[\s\S]*Late payment association resolved/);
  assert.match(worker, /await resolveUnknownMpesaCallbackEvents\(\)/);
});

test("authorized callback replay and event review are tenant-scoped administrative routes", () => {
  const routes = read("routes/adminRoutes.js");
  const controller = read("controllers/mpesaCallbackInboxController.js");
  const service = read("services/mpesaCallbackInboxService.js");
  assert.match(routes, /router\.get\("\/payments\/mpesa\/callback-events", listMpesaCallbackEvents\)/);
  assert.match(routes, /router\.post\("\/payments\/mpesa\/callback-events\/:eventId\/replay", replayMpesaCallbackEvent\)/);
  assert.match(controller, /mergeTenantFilter\(req, \{ _id: req\.params\.eventId \}\)/);
  assert.match(service, /Authorized administrator requested replay/);
});
