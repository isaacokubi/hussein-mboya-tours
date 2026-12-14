import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";

const blueprint = readFileSync(fileURLToPath(new URL("../../render.sandbox.yaml", import.meta.url)), "utf8");

test("Daraja sandbox blueprint is a separately named, manually deployed HTTPS API", () => {
  assert.match(blueprint, /name: hussein-mboya-tours-sandbox-api/);
  assert.match(blueprint, /autoDeploy: false/);
  assert.match(blueprint, /healthCheckPath: \/api\/health/);
});

test("Daraja sandbox blueprint is hard-pinned to the isolated test database", () => {
  assert.match(blueprint, /DEPLOYMENT_ENV[\s\S]*?value: staging/);
  assert.match(blueprint, /STAGING_DATABASE_NAME[\s\S]*?value: global_tours_test/);
  assert.match(blueprint, /MONGODB_URI\n\s+sync: false/);
  assert.doesNotMatch(blueprint, /husseindb/);
  assert.doesNotMatch(blueprint, /MPESA_CONSUMER_(?:KEY|SECRET)|MPESA_SHORTCODE|MPESA_PASSKEY|MPESA_CALLBACK_URL/);
  assert.match(blueprint, /ALLOW_SINGLE_TENANT_DEV_FALLBACK[\s\S]*?value: false/);
  assert.match(blueprint, /ALLOW_GLOBAL_MPESA_FALLBACK[\s\S]*?value: false/);
  assert.match(blueprint, /key: PLATFORM_HOST[\s\S]*?envVarKey: RENDER_EXTERNAL_HOSTNAME/);
});

test("sandbox blueprint keeps Daraja secrets out of source and pins sandbox endpoint", () => {
  assert.doesNotMatch(blueprint, /MPESA_CONSUMER_KEY|MPESA_CONSUMER_SECRET|MPESA_SHORTCODE|MPESA_PASSKEY|MPESA_CALLBACK_URL/);
  assert.match(blueprint, /MPESA_ENVIRONMENT\n\s+value: sandbox/);
  assert.match(blueprint, /https:\/\/sandbox\.safaricom\.co\.ke/);
  assert.doesNotMatch(blueprint, /MPESA_ENVIRONMENT\n\s+value: production/);
});
