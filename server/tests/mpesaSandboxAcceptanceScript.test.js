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
  assert.ok(source.indexOf("never the production host") < source.indexOf("fetch(endpoint"));
});

test("Sandbox acceptance runner refuses a production database name before making a request", () => {
  assert.match(source, /husseindb\|production\|prod/);
  assert.match(source, /cannot be production/);
  assert.ok(source.indexOf("cannot be production") < source.indexOf("fetch(endpoint"));
});
