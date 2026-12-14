/**
 * Purpose: mpesa Controller HTTP controller. Main declarations: getMpesaToken, stkPush, mpesaCallback, checkTransactionStatus, getBookingPayments.
 * Inline comments explain the purpose of important declarations and executable blocks.
 */
import { publicErrorMessage } from "../utils/publicError.js";
// Load ../tenancy/context.js so this module can use its exported dependencies.
import { mergeTenantFilter, requireTenantId } from "../tenancy/context.js";
// Load ../models/Booking.js so this module can use its exported dependencies.
import Booking from "../models/Booking.js";
// Load ../models/Payment.js so this module can use its exported dependencies.
import Payment from "../models/Payment.js";
// Load ../models/User.js so this module can use its exported dependencies.
import User from "../models/User.js";
// Load ../models/Notification.js so this module can use its exported dependencies.
import Notification from "../models/Notification.js";
// Load ../services/mpesaService.js so this module can use its exported dependencies.
import { initiateStkPush, generateAccessToken, normalizePhoneNumber } from "../services/mpesaService.js";
// Load ../services/paymentLifecycleService.js so this module can use its exported dependencies.
import { failBookingPayment, completeBookingPayment, getPayableBookingAmount } from "../services/paymentLifecycleService.js";
// Load ../services/hospitalityPaymentLifecycleService.js so this module can use its exported dependencies.
import { getHospitalityModel, failHospitalityPayment, completeHospitalityPayment } from "../services/hospitalityPaymentLifecycleService.js";
// Load ../services/mpesaCallbackPayload.js so this module can use its exported dependencies.
import { evaluateStkPaymentCallback, getCheckoutRequestId, getStkCallback } from "../services/mpesaCallbackPayload.js";
// Load ../services/settingsService.js so this module can use its exported dependencies.
import { getSystemSettings } from "../services/settingsService.js";
// Load ../services/paymentGatewayService.js so this module can use its exported dependencies.
import { getTenantMpesaConfig } from "../services/paymentGatewayService.js";
// Load ../utils/bookingPaymentAccess.js so this module can use its exported dependencies.
import { canAccessBookingPayment } from "../utils/bookingPaymentAccess.js";
// Load ../utils/mpesaPaymentAmount.js so this module can use its exported dependencies.
import { resolveMpesaPaymentAmount } from "../utils/mpesaPaymentAmount.js";

// Declare getMpesaToken for use by the surrounding module or function.
export const getMpesaToken = async (req, res) => res.status(501).json({ success: false, message: "Direct M-Pesa token access is disabled." });

// Fail closed before a Sandbox acceptance run can initiate an STK request. The
// response confirms only non-secret environment and OAuth state.
export const getMpesaSandboxReadiness = async (req, res, next) => {
  try {
    requireTenantId();
    const settings = await getSystemSettings(req);
    if (settings.enableMpesa === false) return res.status(409).json({ success: false, message: "M-Pesa is disabled for this tenant." });
    const gateway = await getTenantMpesaConfig();
    if (gateway.environment !== "sandbox") return res.status(409).json({ success: false, message: "Sandbox acceptance requires the tenant gateway to be explicitly configured for Sandbox." });
    let callback;
    try {
      callback = new URL(String(gateway.callbackUrl || ""));
    } catch {
      return res.status(409).json({ success: false, message: "Sandbox callback URL is missing or invalid." });
    }
    const requestHost = String(req.hostname || req.get("host") || "").trim().toLowerCase();
    if (callback.protocol !== "https:" || callback.hostname.toLowerCase() !== requestHost || callback.pathname !== "/api/mpesa/callback" || callback.username || callback.password || callback.search || callback.hash) {
      return res.status(409).json({ success: false, message: "Sandbox callback must use HTTPS and point to this API host's /api/mpesa/callback route." });
    }
    await generateAccessToken(gateway);
    return res.status(200).json({ success: true, data: { environment: "sandbox", enabled: true, oauthVerified: true, callbackVerified: true } });
  } catch (error) {
    return next(error);
  }
};

// Declare stkPush for use by the surrounding module or function.
export const stkPush = async (req, res) => {
  // Perform the side effect or state update expressed on the following line.
  requireTenantId();
  // Declare payment for use by the surrounding module or function.
  let payment;
  // Run this operation with a dedicated error-handling path for failures.
  try {
    // Declare tenantSettings for use by the surrounding module or function.
    const tenantSettings = await getSystemSettings(req);
    // Check the condition (tenantSettings.enableMpesa === false) and run the matching branch.
    if (tenantSettings.enableMpesa === false) return res.status(409).json({ success: false, message: "M-Pesa is disabled for this tenant." });
    // Declare { phoneNumber, phone, bookingId } for use by the surrounding module or function.
    const { phoneNumber, phone, bookingId } = req.body || {};
    // Check the condition (!bookingId || !(phoneNumber || phone)) and run the matching branch.
    if (!bookingId || !(phoneNumber || phone)) return res.status(400).json({ success: false, message: "Phone number and booking ID are required." });
    // Declare booking for use by the surrounding module or function.
    const booking = await Booking.findOne(mergeTenantFilter({ _id: bookingId }));
    // Check the condition (!booking) and run the matching branch.
    if (!booking) return res.status(404).json({ success: false, message: "Booking not found." });
    // Check the condition (!canAccessBookingPayment(booking, req.user)) and run the matching branch.
    if (!canAccessBookingPayment(booking, req.user)) return res.status(403).json({ success: false, message: "You do not have permission to pay this booking." });
    // Declare payableAmount for use by the surrounding module or function.
    const payableAmount = Number(getPayableBookingAmount(booking));
    // Check the condition (!Number.isFinite(payableAmount) || payableAmount <= 0) and run the matching branch.
    if (!Number.isFinite(payableAmount) || payableAmount <= 0) return res.status(400).json({ success: false, message: "This booking has no outstanding balance." });
    // Declare paymentAmount for use by the surrounding module or function.
    const paymentAmount = resolveMpesaPaymentAmount(req.body?.amount, payableAmount);
    // Declare existingPayment for use by the surrounding module or function.
    const existingPayment = await Payment.findOne(mergeTenantFilter({ booking: booking._id, provider: "MPESA", status: { $in: ["pending", "processing"] } }));
    // Check the condition (existingPayment) and run the matching branch.
    if (existingPayment) {
      // Check the condition (!existingPayment.checkoutRequestID && !existingPayment.checkoutRequest) and run the matching branch.
      if (!existingPayment.checkoutRequestID && !existingPayment.checkoutRequestId) return res.status(202).json({ success: true, message: "M-Pesa request status is uncertain. Do not retry until an administrator reconciles this attempt.", data: { amount: existingPayment.amount, status: existingPayment.status } });
      // Return the result of res.status(200).json() to the caller.
      return res.status(200).json({ success: true, message: "A payment request is already waiting for confirmation.", data: { CheckoutRequestID: existingPayment.checkoutRequestID || existingPayment.checkoutRequestId, checkoutRequestID: existingPayment.checkoutRequestID || existingPayment.checkoutRequestId, amount: existingPayment.amount, status: existingPayment.status } });
    }
    // Validate before creating a processing attempt so invalid input cannot
    // leave a stuck payment that blocks a later valid retry.
    // Declare customerPhone for use by the surrounding module or function.
    const customerPhone = normalizePhoneNumber(phoneNumber || phone || booking?.contact?.phone || booking?.customerSnapshot?.phone || req.user?.phone);
    // Declare gateway for use by the surrounding module or function.
    const gateway = await getTenantMpesaConfig();
    // Perform the side effect or state update expressed on the following line.
    await generateAccessToken(gateway);
    // Perform the side effect or state update expressed on the following line.
    payment = await Payment.create({ tenantId: booking.tenantId, booking: booking._id, user: booking.user || booking.customer || req.user._id, customer: booking.user || booking.customer || req.user._id, provider: "MPESA", method: "mpesa", paymentMethod: "MPESA", amount: paymentAmount, currency: String(tenantSettings.currency || "KES").toUpperCase(), phoneNumber: customerPhone, providerEnvironment: gateway.environment, status: "processing", activeAttempt: true, notes: "M-Pesa STK Push request pending." });
    // Declare response for use by the surrounding module or function.
    const response = await initiateStkPush({ phone: customerPhone, amount: paymentAmount, bookingId: booking._id.toString(), config: gateway, companyName: tenantSettings.companyName });
    // Perform the side effect or state update expressed on the following line.
    payment.merchantRequestID = response.MerchantRequestID;
    // Perform the side effect or state update expressed on the following line.
    payment.checkoutRequestID = response.CheckoutRequestID;
    // Perform the side effect or state update expressed on the following line.
    payment.status = "pending";
    // Perform the side effect or state update expressed on the following line.
    await payment.save();
    // Perform the side effect or state update expressed on the following line.
    booking.paymentMethod = "MPESA";
    // Perform the side effect or state update expressed on the following line.
    booking.paymentStatus = "pending";
    // Perform the side effect or state update expressed on the following line.
    await booking.save();
    // Return the result of res.status(200).json() to the caller.
    return res.status(200).json({ success: true, message: "M-Pesa prompt sent. Waiting for payment confirmation.", data: { CheckoutRequestID: response.CheckoutRequestID, MerchantRequestID: response.MerchantRequestID, amount: paymentAmount, status: "pending" } });
  } catch (error) {
    // Check the condition (error?.code === 11000 && !payment) and run the matching branch.
    if (error?.code === 11000 && !payment) return res.status(409).json({ success: false, message: "A M-Pesa payment attempt is already being processed for this booking." });
    // Check the condition (payment && error?.code === "MPESA_PROVIDER_REJECTED") and run the matching branch.
    if (payment && error?.code === "MPESA_PROVIDER_REJECTED") {
      // Perform the side effect or state update expressed on the following line.
      payment.status = "failed";
      // Perform the side effect or state update expressed on the following line.
      payment.failureReason = "Daraja rejected the STK Push request.";
      // Perform the side effect or state update expressed on the following line.
      payment.failedAt = new Date();
      // Perform the side effect or state update expressed on the following line.
      await payment.save().catch(() => {});
    }
    // Perform the side effect or state update expressed on the following line.
    console.error("STK PUSH ERROR:", { status: error?.status || 500, code: error?.code || "MPESA_REQUEST_FAILED" });
    // Return the result of res.status(error?.status || 500).json() to the caller.
    return res.status(error?.status || 500).json({ success: false, message: publicErrorMessage(error, "M-Pesa STK Push failed") });
  }
};

// Declare mpesaCallback for use by the surrounding module or function.
export const mpesaCallback = async (req,res) => { try { const stkCallback=getStkCallback(req.body); if(!stkCallback)return res.status(400).json({ResultCode:1,ResultDesc:"Malformed callback."}); const checkoutRequestID=getCheckoutRequestId(stkCallback); if(!checkoutRequestID)return res.status(400).json({ResultCode:1,ResultDesc:"Missing CheckoutRequestID."}); const payment=await Payment.findOne(mergeTenantFilter(req,{$or:[{checkoutRequestID},{checkoutRequestId:checkoutRequestID}]})); if(!payment)return res.status(503).json({ResultCode:1,ResultDesc:"Payment attempt was not found; retry delivery."}); if(["completed","failed","cancelled","refunded"].includes(String(payment.status).toLowerCase()))return res.json({ResultCode:0,ResultDesc:"Already processed"}); payment.callbackResponse=stkCallback; payment.callbackReceivedAt=payment.callbackReceivedAt||new Date(); await payment.save(); const callback=evaluateStkPaymentCallback(stkCallback,payment.amount); if(callback.state==="completed"){let expectedPhone="",receivedPhone="";try{expectedPhone=normalizePhoneNumber(payment.phoneNumber||payment.phone||"");receivedPhone=normalizePhoneNumber(callback.phoneNumber||"");}catch{}if(!receivedPhone||receivedPhone!==expectedPhone){callback.state="phone_mismatch";callback.reason="M-Pesa callback phone number did not match the initiated payment attempt.";}} const {paidAmount,receiptNumber:mpesaReceiptNumber}=callback;
    // Check the condition (payment.hospitalityBooking && payment.hospitalityType) and run the matching branch.
    if(payment.hospitalityBooking && payment.hospitalityType){ const Model=getHospitalityModel(payment.hospitalityType); const booking=Model?await Model.findOne({tenantId:payment.tenantId,_id:payment.hospitalityBooking}):null; if(!booking)return res.status(503).json({ResultCode:1,ResultDesc:"Hospitality booking association could not be resolved; retry delivery."}); if(callback.state==="provider_failed"){await failHospitalityPayment({payment,booking,reason:callback.reason,paymentData:{checkoutRequestID,callbackResponse:stkCallback}});return res.json({ResultCode:0,ResultDesc:"Accepted"});} if(callback.state==="invalid_amount"){await failHospitalityPayment({payment,booking,reason:callback.reason,paymentData:{callbackResponse:stkCallback}});return res.json({ResultCode:0,ResultDesc:"Accepted"});} if(callback.state==="amount_mismatch"){await failHospitalityPayment({payment,booking,reason:callback.reason,paymentData:{amount:paidAmount,callbackResponse:stkCallback}});return res.json({ResultCode:0,ResultDesc:"Accepted"});} if((callback.state==="missing_receipt"||callback.state==="phone_mismatch")){await failHospitalityPayment({payment,booking,reason:callback.reason,paymentData:{amount:paidAmount,callbackResponse:stkCallback}});return res.json({ResultCode:0,ResultDesc:"Accepted"});} await completeHospitalityPayment({payment,booking,paymentData:{amount:paidAmount,phoneNumber:callback.phoneNumber||payment.phoneNumber||"",mpesaReceiptNumber,merchantRequestID:stkCallback.MerchantRequestID||stkCallback.merchantRequestID||payment.merchantRequestID||"",checkoutRequestID,transactionDate:callback.transactionDate,paymentMethod:"MPESA",callbackResponse:stkCallback}}); return res.json({ResultCode:0,ResultDesc:"Accepted"}); }
    // Declare booking for use by the surrounding module or function.
    const booking=await Booking.findOne(mergeTenantFilter(req,{_id:payment.booking})); if(!booking)return res.status(503).json({ResultCode:1,ResultDesc:"Booking association could not be resolved; retry delivery."}); if(callback.state==="provider_failed"){await failBookingPayment({payment,booking,failureReason:callback.reason,paymentData:{checkoutRequestID,callbackResponse:stkCallback}});return res.json({ResultCode:0,ResultDesc:"Accepted"});} if(callback.state==="invalid_amount"){await failBookingPayment({payment,booking,failureReason:callback.reason,paymentData:{callbackResponse:stkCallback}});return res.json({ResultCode:0,ResultDesc:"Accepted"});} if(callback.state==="amount_mismatch"){await failBookingPayment({payment,booking,failureReason:callback.reason,paymentData:{amount:paidAmount,callbackResponse:stkCallback}});return res.json({ResultCode:0,ResultDesc:"Accepted"});} if(callback.state==="missing_receipt"||callback.state==="phone_mismatch"){await failBookingPayment({payment,booking,failureReason:callback.reason,paymentData:{amount:paidAmount,callbackResponse:stkCallback}});return res.json({ResultCode:0,ResultDesc:"Accepted"});} const lifecycleResult=await completeBookingPayment({payment,booking,paymentData:{amount:paidAmount,phoneNumber:callback.phoneNumber||payment.phoneNumber||"",mpesaReceiptNumber,merchantRequestID:stkCallback.MerchantRequestID||stkCallback.merchantRequestID||payment.merchantRequestID||"",checkoutRequestID,transactionDate:callback.transactionDate,paymentMethod:"MPESA",callbackResponse:stkCallback}}); try { const managers=await User.find(mergeTenantFilter(req,{$or:[{role:{$in:["admin","super_admin","superadmin","manager","tour_manager","tourmanager"]}},{legacyRole:{$in:["admin","super_admin","superadmin","manager","tour_manager","tourmanager"]}}]})).select("_id"); if(managers.length)await Notification.insertMany(managers.map(manager=>({tenantId:booking.tenantId,recipient:manager._id,user:manager._id,title:lifecycleResult?.booking?.paymentStatus==="paid"?"Booking Fully Paid":"Booking Payment Received",message:`Booking ${booking.bookingNumber||booking._id} received a payment of KES ${paidAmount.toLocaleString()}.`,type:"booking"}))); } catch(notificationError){console.error("M-Pesa notification error:",notificationError.message);} return res.json({ResultCode:0,ResultDesc:"Accepted"}); } catch(error){console.error("MPESA CALLBACK ERROR:",{code:error?.code||"CALLBACK_PROCESSING_FAILED"});return res.status(503).json({ResultCode:1,ResultDesc:"Callback processing failed; retry delivery."});} };

// Declare checkTransactionStatus for use by the surrounding module or function.
export const checkTransactionStatus = async(req,res,next)=>{try{const payment=await Payment.findOne(mergeTenantFilter(req,{_id:req.params.id})).populate("booking").populate("user","name email phone").populate("customer","name email phone");if(!payment)return res.status(404).json({success:false,message:"Payment not found"});return res.status(200).json({success:true,payment});}catch(error){next(error);}};
// Declare getBookingPayments for use by the surrounding module or function.
export const getBookingPayments = async(req,res,next)=>{try{const bookingId=req.params.bookingId||req.params.id;const booking=await Booking.findOne(mergeTenantFilter(req,{_id:bookingId}));if(!booking)return res.status(404).json({success:false,message:"Booking not found"});if(!canAccessBookingPayment(booking,req.user))return res.status(403).json({success:false,message:"You do not have permission to view these payments."});const payments=await Payment.find(mergeTenantFilter(req,{booking:booking._id})).populate("user","name email phone").populate("customer","name email phone").sort({createdAt:-1});return res.status(200).json({success:true,count:payments.length,payments});}catch(error){next(error);}};
// Declare getAllPayments for use by the surrounding module or function.
export const getAllPayments = async(req,res,next)=>{try{const {status,provider,page=1,limit=20}=req.query;const filter={};if(status)filter.status=status;if(provider)filter.provider=provider;const safeLimit=Math.min(Math.max(Number(limit)||20,1),100);const safePage=Math.max(Number(page)||1,1);const tenantFilter=mergeTenantFilter(req,filter);const payments=await Payment.find(tenantFilter).populate("booking","bookingNumber status paymentStatus totalAmount amountPaid balanceAmount").populate("user","name email phone").populate("customer","name email phone").sort({createdAt:-1}).skip((safePage-1)*safeLimit).limit(safeLimit);const total=await Payment.countDocuments(tenantFilter);return res.status(200).json({success:true,count:payments.length,pagination:{total,page:safePage,pages:Math.ceil(total/safeLimit)},payments});}catch(error){next(error);}};
// Declare getPaymentByReceipt for use by the surrounding module or function.
export const getPaymentByReceipt=async(req,res,next)=>{try{const payment=await Payment.findOne(mergeTenantFilter(req,{mpesaReceiptNumber:req.params.receipt})).populate("booking").populate("user","name email phone").populate("customer","name email phone");if(!payment)return res.status(404).json({success:false,message:"Payment not found"});return res.status(200).json({success:true,payment});}catch(error){next(error);}};
// Declare handleRefundResult for use by the surrounding module or function.
export const handleRefundResult=async(req,res)=>res.json({ResultCode:0,ResultDesc:"Accepted"});
// Declare handleRefundTimeout for use by the surrounding module or function.
export const handleRefundTimeout=async(req,res)=>res.json({ResultCode:0,ResultDesc:"Accepted"});
// Declare checkCheckoutStatus for use by the surrounding module or function.
export const checkCheckoutStatus=async(req,res,next)=>{try{const checkoutRequestId=String(req.params.checkoutRequestId||"").trim();if(!checkoutRequestId)return res.status(400).json({success:false,message:"Checkout request ID is required"});const payment=await Payment.findOne(mergeTenantFilter(req,{$or:[{checkoutRequestID:checkoutRequestId},{checkoutRequestId}]})).populate("booking").lean();if(!payment)return res.status(404).json({success:false,message:"Payment request not found"});if(!payment.booking)return res.status(404).json({success:false,message:"Booking not found"});if(!canAccessBookingPayment(payment.booking,req.user))return res.status(403).json({success:false,message:"You do not have permission to view this payment."});return res.status(200).json({success:true,data:{status:payment.status,failureReason:payment.failureReason||"",booking:{_id:payment.booking._id,bookingNumber:payment.booking.bookingNumber,status:payment.booking.status,paymentStatus:payment.booking.paymentStatus,balanceAmount:payment.booking.balanceAmount},payment:{amount:payment.amount,currency:payment.currency||"KES",status:payment.status,mpesaReceiptNumber:payment.mpesaReceiptNumber||"",phoneNumber:payment.phoneNumber?`${String(payment.phoneNumber).slice(0,5)}••••${String(payment.phoneNumber).slice(-2)}`:"",providerEnvironment:payment.providerEnvironment||"",failureReason:payment.failureReason||""}}});}catch(error){next(error);}};
// Declare verifyBookingPayment for use by the surrounding module or function.
export const verifyBookingPayment=async(req,res,next)=>{try{const booking=await Booking.findOne(mergeTenantFilter(req,{_id:req.params.bookingId})).lean();if(!booking)return res.status(404).json({success:false,message:"Booking not found"});if(!canAccessBookingPayment(booking,req.user))return res.status(403).json({success:false,message:"You do not have permission to view this booking payment."});const payment=await Payment.findOne(mergeTenantFilter(req,{booking:booking._id})).sort({createdAt:-1}).lean();return res.status(200).json({success:true,data:{booking:{_id:booking._id,bookingNumber:booking.bookingNumber,status:booking.status,paymentStatus:booking.paymentStatus,balanceAmount:booking.balanceAmount},payment:payment?{amount:payment.amount,currency:payment.currency||"KES",status:payment.status,mpesaReceiptNumber:payment.mpesaReceiptNumber||"",providerEnvironment:payment.providerEnvironment||"",failureReason:payment.failureReason||""}:null,paymentStatus:booking.paymentStatus}});}catch(error){next(error);}};
