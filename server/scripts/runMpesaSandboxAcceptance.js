import "dotenv/config";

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

const expectedDatabaseName = process.env.MPESA_SANDBOX_TEST_DATABASE_NAME.trim();
if (!/(test|sandbox|disposable)/i.test(expectedDatabaseName) || /husseindb|production|prod/i.test(expectedDatabaseName)) {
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

const phone = String(process.env.MPESA_SANDBOX_TEST_PHONE).trim().replace(/[\s()-]/g, "");
if (!/^(?:254[17]\d{8}|0[17]\d{8})$/.test(phone)) {
  console.error("Sandbox acceptance preflight blocked. Test phone must be a valid Kenyan mobile number authorized for the Daraja Sandbox.");
  process.exit(2);
}

const request = async (url, { method = "GET", body } = {}) => {
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.MPESA_SANDBOX_TEST_TOKEN}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(30000),
  });
  const payload = await response.json().catch(() => ({}));
  return { response, payload };
};

// Check the API's live MongoDB name before any payment request is sent. This
// makes the database-name input an assertion against the running application,
// not merely a caller-provided label.
try {
  const health = await fetch(new URL("/api/health", apiUrl), { signal: AbortSignal.timeout(15000) });
  const healthData = await health.json().catch(() => ({}));
  if (!health.ok || healthData.status !== "healthy" || healthData.database !== "connected") {
    console.error(JSON.stringify({ result: "FAIL", stage: "database_preflight", httpStatus: health.status, error: "Sandbox API is not healthy and database-connected." }));
    process.exit(1);
  }
  if (String(healthData.databaseName || "") !== expectedDatabaseName) {
    console.error(JSON.stringify({ result: "FAIL", stage: "database_preflight", error: "Connected API database does not match MPESA_SANDBOX_TEST_DATABASE_NAME." }));
    process.exit(1);
  }

  const readiness = await request(new URL("/api/mpesa/sandbox-readiness", apiUrl));
  const readinessData = readiness.payload?.data || {};
  if (!readiness.response.ok || readinessData.environment !== "sandbox" || readinessData.oauthVerified !== true || readinessData.callbackVerified !== true) {
    console.error(JSON.stringify({ result: "FAIL", stage: "daraja_preflight", httpStatus: readiness.response.status, error: "Tenant Daraja Sandbox configuration, OAuth, or same-host HTTPS callback verification failed. No STK request was sent." }));
    process.exit(1);
  }

  const bookingUrl = new URL(`/api/mpesa/verify/${encodeURIComponent(process.env.MPESA_SANDBOX_TEST_BOOKING_ID)}`, apiUrl);
  const bookingCheck = await request(bookingUrl);
  const bookingData = bookingCheck.payload?.data || {};
  const booking = bookingData.booking || {};
  if (!bookingCheck.response.ok || String(booking._id || "") !== String(process.env.MPESA_SANDBOX_TEST_BOOKING_ID)) {
    console.error(JSON.stringify({ result: "FAIL", stage: "booking_preflight", httpStatus: bookingCheck.response.status, error: "Isolated test booking could not be verified." }));
    process.exit(1);
  }
  if (bookingCheck.payload?.data?.payment) {
    console.error(JSON.stringify({ result: "FAIL", stage: "booking_preflight", error: "Use a fresh isolated booking with no prior payment attempt; this runner will not risk charging twice." }));
    process.exit(1);
  }
  if (String(booking.paymentStatus || "").toLowerCase() === "paid" || Number(booking.balanceAmount) !== amount) {
    console.error(JSON.stringify({ result: "FAIL", stage: "booking_preflight", error: "Test amount must equal the fresh booking's full outstanding balance." }));
    process.exit(1);
  }

  const endpoint = new URL("/api/mpesa/stkpush", apiUrl);
  const initiated = await request(endpoint, {
    method: "POST",
    body: {
      bookingId: process.env.MPESA_SANDBOX_TEST_BOOKING_ID,
      phoneNumber: phone,
      amount,
    },
  });
  const initiationData = initiated.payload?.data || {};
  if (!initiated.response.ok || !initiationData.CheckoutRequestID || Number(initiationData.amount) !== amount) {
    console.error(JSON.stringify({ result: "FAIL", stage: "stk_push", httpStatus: initiated.response.status, error: initiated.payload?.message || "No checkout request ID returned." }));
    process.exit(1);
  }

  const checkoutRequestId = initiationData.CheckoutRequestID;
  const checkoutStatusUrl = new URL(`/api/mpesa/status/${encodeURIComponent(checkoutRequestId)}`, apiUrl);
  const deadline = Date.now() + 5 * 60 * 1000;
  let finalState = null;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    const statusResponse = await request(checkoutStatusUrl);
    if (!statusResponse.response.ok) continue;
    finalState = statusResponse.payload?.data || null;
    const paymentStatus = String(finalState?.payment?.status || finalState?.status || "").toLowerCase();
    if (["completed", "failed", "cancelled", "refunded"].includes(paymentStatus)) break;
  }

  if (!finalState) {
    console.error(JSON.stringify({ result: "FAIL_OR_UNCERTAIN", stage: "callback_wait", checkoutRequestId, error: "No readable payment status arrived before timeout. Do not retry this booking; reconcile the stored attempt." }));
    process.exit(2);
  }

  const payment = finalState.payment || {};
  const bookingState = finalState.booking || {};
  const paymentStatus = String(payment.status || finalState.status || "").toLowerCase();
  if (paymentStatus !== "completed") {
    console.error(JSON.stringify({ result: "FAIL", stage: "payment_result", checkoutRequestId, paymentStatus, bookingPaymentStatus: bookingState.paymentStatus || "", error: finalState.failureReason || payment.failureReason || "Daraja did not confirm a successful payment." }));
    process.exit(1);
  }
  if (payment.providerEnvironment !== "sandbox" || Number(payment.amount) !== amount || !payment.mpesaReceiptNumber) {
    console.error(JSON.stringify({ result: "FAIL", stage: "payment_verification", checkoutRequestId, error: "Persisted payment environment, amount, or receipt did not match the sandbox attempt." }));
    process.exit(1);
  }
  if (String(bookingState.paymentStatus || "").toLowerCase() !== "paid" || String(bookingState.status || "").toLowerCase() !== "confirmed" || Number(bookingState.balanceAmount) !== 0) {
    console.error(JSON.stringify({ result: "FAIL", stage: "booking_confirmation", checkoutRequestId, paymentStatus, bookingStatus: bookingState.status || "", bookingPaymentStatus: bookingState.paymentStatus || "", bookingBalance: bookingState.balanceAmount, error: "Payment completed but the booking is not confirmed and fully paid; inspect its persisted state." }));
    process.exit(1);
  }

  console.log(JSON.stringify({
    result: "VERIFIED_SANDBOX_PAYMENT",
    environment: payment.providerEnvironment,
    databaseName: healthData.databaseName,
    checkoutRequestId,
    amountKes: payment.amount,
    receiptNumber: payment.mpesaReceiptNumber,
    paymentStatus: payment.status,
    bookingId: bookingState._id,
    bookingStatus: bookingState.status,
    bookingPaymentStatus: bookingState.paymentStatus,
    bookingBalance: bookingState.balanceAmount,
  }, null, 2));
} catch (error) {
  console.error(JSON.stringify({ result: "FAIL_OR_UNCERTAIN", stage: "sandbox_acceptance", error: error?.name === "TimeoutError" ? "Request timed out; do not automatically retry." : "Sandbox acceptance request failed; inspect the existing attempt before retrying." }));
  process.exit(1);
}
