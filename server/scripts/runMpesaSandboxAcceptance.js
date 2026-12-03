const required = [
  "MPESA_SANDBOX_TEST_API_URL",
  "MPESA_SANDBOX_TEST_TOKEN",
  "MPESA_SANDBOX_TEST_BOOKING_ID",
  "MPESA_SANDBOX_TEST_PHONE",
  "MPESA_SANDBOX_TEST_AMOUNT_KES",
  "MPESA_SANDBOX_TEST_DATABASE_NAME",
  "MPESA_SANDBOX_ACCEPTANCE_CONFIRM",
];

const missing = required.filter((name) => !process.env[name]);
if (missing.length) {
  console.error(`Sandbox acceptance preflight blocked. Missing: ${missing.join(", ")}`);
  process.exit(2);
}

if (process.env.MPESA_SANDBOX_ACCEPTANCE_CONFIRM !== "I_CONFIRM_SANDBOX") {
  console.error("Sandbox acceptance preflight blocked. Set MPESA_SANDBOX_ACCEPTANCE_CONFIRM=I_CONFIRM_SANDBOX only for an authorized isolated Sandbox run.");
  process.exit(2);
}

const databaseName = process.env.MPESA_SANDBOX_TEST_DATABASE_NAME.toLowerCase();
if (!/(test|sandbox|disposable)/.test(databaseName) || /husseindb|production|prod/.test(databaseName)) {
  console.error("Sandbox acceptance preflight blocked. Database name must clearly identify an isolated test/sandbox database and cannot be production.");
  process.exit(2);
}

let apiUrl;
try {
  apiUrl = new URL(process.env.MPESA_SANDBOX_TEST_API_URL);
} catch {
  console.error("Sandbox acceptance preflight blocked. MPESA_SANDBOX_TEST_API_URL must be an absolute URL.");
  process.exit(2);
}

if (apiUrl.protocol !== "https:" || !/(sandbox|staging|test)/i.test(apiUrl.hostname) || /hussein-mboya-tours\.(onrender\.com|vercel\.app)$/i.test(apiUrl.hostname)) {
  console.error("Sandbox acceptance preflight blocked. API must be an isolated public HTTPS Sandbox/staging/test host, never the production host.");
  process.exit(2);
}

const amount = Number(process.env.MPESA_SANDBOX_TEST_AMOUNT_KES);
if (!Number.isSafeInteger(amount) || amount < 1) {
  console.error("Sandbox acceptance preflight blocked. Test amount must be a positive whole KES amount.");
  process.exit(2);
}

const endpoint = new URL("/api/mpesa/stkpush", apiUrl);
try {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.MPESA_SANDBOX_TEST_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      bookingId: process.env.MPESA_SANDBOX_TEST_BOOKING_ID,
      phoneNumber: process.env.MPESA_SANDBOX_TEST_PHONE,
      amount,
    }),
    signal: AbortSignal.timeout(30000),
  });
  const body = await response.json().catch(() => ({}));
  const data = body?.data || {};
  if (!response.ok || !data.CheckoutRequestID) {
    console.error(JSON.stringify({ result: "FAIL", stage: "stk_push", httpStatus: response.status, error: body?.message || "No checkout request ID returned." }));
    process.exit(1);
  }
  console.log(JSON.stringify({
    result: "STK_ACCEPTED_PENDING_CALLBACK",
    environment: "sandbox",
    amountKes: data.amount,
    checkoutRequestId: data.CheckoutRequestID,
    merchantRequestId: data.MerchantRequestID || "",
    status: data.status,
    message: "Daraja request accepted by the application. Complete the authorized Sandbox simulation and verify callback, receipt, booking, ledger, duplicate replay and tenant isolation separately.",
  }, null, 2));
} catch (error) {
  console.error(JSON.stringify({ result: "FAIL_OR_UNCERTAIN", stage: "stk_push", error: error?.name === "TimeoutError" ? "Request timed out; do not automatically retry." : "Unable to reach isolated Sandbox API; verify the persisted attempt before retrying." }));
  process.exit(1);
}
