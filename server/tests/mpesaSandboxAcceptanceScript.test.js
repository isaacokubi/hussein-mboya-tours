import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";

const script = fileURLToPath(new URL("../scripts/runMpesaSandboxAcceptance.js", import.meta.url));
const source = readFileSync(script, "utf8");

test("Sandbox acceptance preflight requires all explicit test inputs", () => {
  for (const name of ["MPESA_SANDBOX_TEST_API_URL", "MPESA_SANDBOX_TEST_TOKEN", "MPESA_SANDBOX_TEST_BOOKING_ID", "MPESA_SANDBOX_TEST_PHONE", "MPESA_SANDBOX_TEST_AMOUNT_KES", "MPESA_SANDBOX_TEST_DATABASE_NAME", "MPESA_SANDBOX_ACCEPTANCE_CONFIRM"]) {
    assert.match(source, new RegExp(`\\"${name}\\"`));
  }
  assert.match(source, /I_CONFIRM_SANDBOX/);
});

test("Sandbox acceptance runner refuses the production API hostname before making a request", () => {
  assert.match(source, /protocol !== "https:"/);
  assert.match(source, /never the production host/);
  assert.ok(source.indexOf("never the production host") < source.indexOf("const initiated = await request(endpoint"));
});

test("Sandbox acceptance runner refuses a production database name before making a request", () => {
  assert.match(source, /husseindb\|production\|prod/);
  assert.match(source, /cannot be production/);
  assert.ok(source.indexOf("cannot be production") < source.indexOf("const initiated = await request(endpoint"));
});

test("Sandbox acceptance confirms the connected API database before initiating STK", () => {
  assert.match(source, /\/api\/health/);
  assert.match(source, /String\(healthData\.databaseName \|\| ""\) !== expectedDatabaseName/);
  assert.ok(source.indexOf("Connected API database does not match") < source.indexOf('new URL("/api/mpesa/stkpush", apiUrl)'));
});

test("Sandbox acceptance verifies the tenant gateway environment and OAuth before STK", () => {
  const controller = readFileSync(fileURLToPath(new URL("../controllers/mpesaController.js", import.meta.url)), "utf8");
  const routes = readFileSync(fileURLToPath(new URL("../routes/mpesaRoutes.js", import.meta.url)), "utf8");
  assert.match(routes, /router\.get\("\/sandbox-readiness", protect, paymentInitiationLimit, getMpesaSandboxReadiness\)/);
  assert.match(controller, /gateway\.environment !== "sandbox"/);
  assert.match(controller, /await generateAccessToken\(gateway\)/);
  assert.match(controller, /oauthVerified: true/);
  assert.match(controller, /callback\.protocol !== "https:"/);
  assert.match(controller, /callback\.hostname\.toLowerCase\(\) !== requestHost/);
  assert.match(controller, /callbackVerified: true/);
  assert.match(source, /\/api\/mpesa\/sandbox-readiness/);
  assert.match(source, /readinessData\.callbackVerified !== true/);
  assert.ok(source.indexOf("Tenant Daraja Sandbox configuration or OAuth verification failed") < source.indexOf("const initiated = await request(endpoint"));
});

test("Sandbox acceptance waits for verified callback and persisted booking confirmation", () => {
  assert.match(source, /\/api\/mpesa\/status\//);
  assert.match(source, /VERIFIED_SANDBOX_PAYMENT/);
  assert.match(source, /payment\.providerEnvironment !== "sandbox"/);
  assert.match(source, /!payment\.mpesaReceiptNumber/);
  assert.match(source, /bookingState\.status \|\| ""\)\.toLowerCase\(\) !== "confirmed"/);
  assert.match(source, /Do not retry this booking/);
  assert.match(readFileSync(fileURLToPath(new URL("../controllers/mpesaController.js", import.meta.url)), "utf8"), /bookingNumber:payment\.booking\.bookingNumber,status:payment\.booking\.status/);
});
