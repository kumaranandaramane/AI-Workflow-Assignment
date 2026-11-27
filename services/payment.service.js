const Payment = require("../models/Payment");
const { recordEvent } = require("./event.service");
const { analyzePaymentRisk } = require("./risk.service");
const { sendAlert } = require("./notification.service");
const { sendLateSuccessEmailToBank } = require("./bankEmail.service");
const { analyzeTransaction } = require("./ai/transactionAnalysis.service");

async function createPayment(data) {
  return Payment.create({
    transactionId: data.transactionId,
    amount: data.amount,
    currency: data.currency || "INR",
    customerReference: data.customerReference,
    gateway: data.gateway,
    gatewayStatus: "PROCESSING",
    initialPaymentStatus: "INITIATED"
  });
}

async function markTimeout(transactionId, reason) {
  const payment = await Payment.findOneAndUpdate(
    { transactionId, gatewayStatus: { $in: ["PROCESSING", "PENDING", "UNKNOWN"] } },
    {
      $set: {
        gatewayStatus: "PENDING",
        initialPaymentStatus: "TIMEOUT",
        timedOutAt: new Date()
      }
    },
    { new: true }
  );
  if (!payment) return Payment.findOne({ transactionId });

  await recordEvent({
    eventKey: `timeout:${transactionId}`,
    transactionId,
    type: "PAYMENT_TIMEOUT",
    source: "PAYMENT_BACKEND",
    payload: { reason }
  });
  return payment;
}

async function recordBankEnquiry(transactionId, responseStatus, responseCode) {
  const allowed = ["PENDING", "SUCCESS", "FAILED"];
  if (!allowed.includes(responseStatus)) throw new Error("Invalid bank enquiry status");

  const update = { bankEnquiryStatus: responseStatus, bankEnquiryCode: responseCode };
  if (responseStatus === "FAILED") update.bankRefundStatus = "AUTO_REFUND_EXPECTED";

  const payment = await Payment.findOneAndUpdate({ transactionId }, { $set: update }, { new: true });
  if (!payment) throw new Error("Payment not found");

  await recordEvent({
    eventKey: `bank-enquiry:${transactionId}:${Date.now()}`,
    transactionId,
    type: "BANK_ENQUIRY_RESPONSE",
    source: "BANK",
    payload: { responseStatus, responseCode }
  });
  return payment;
}

async function handleGatewayCallback(data) {
  const payment = await Payment.findOne({ transactionId: data.transactionId });
  if (!payment) throw new Error("Payment not found");

  if (Number(data.amount) !== Number(payment.amount) || (data.currency && data.currency !== payment.currency)) {
    throw new Error("Gateway callback amount/currency does not match payment");
  }

  const eventKey = `gateway:${data.eventId || `${data.transactionId}:${data.status}:${data.gatewayTransactionId || ""}`}`;
  const existingEvent = await recordEvent({
    eventKey,
    transactionId: data.transactionId,
    type: `GATEWAY_${data.status}`,
    source: "GATEWAY",
    payload: data
  });

  if (!existingEvent) return { payment, duplicateCallback: true };

  if (data.status === "SUCCESS") {
    const isLate = payment.initialPaymentStatus === "TIMEOUT" ||
      payment.gatewayStatus === "PENDING" ||
      payment.bankEnquiryStatus === "FAILED";

    payment.gatewayStatus = "SUCCESS";
    payment.gatewayTransactionId = data.gatewayTransactionId || payment.gatewayTransactionId;
    payment.gatewaySucceededAt = new Date();
    if (isLate) {
      payment.lateSuccessDetected = true;
      payment.investigationStatus = "OPEN";
    }
    const risk = analyzePaymentRisk(payment);
    payment.riskLevel = risk.riskLevel;
    payment.riskReasons = risk.reasons;
    await payment.save();

    if (isLate) {
      await recordEvent({
        eventKey: `late-success:${payment.transactionId}`,
        transactionId: payment.transactionId,
        type: "LATE_SUCCESS_DETECTED",
        source: "RISK_ENGINE",
        payload: { risk }
      });
      await sendAlert(
        `[${risk.riskLevel}] Late payment success: ${payment.transactionId}`,
        `Transaction: ${payment.transactionId}\nAmount: ${payment.amount} ${payment.currency}\nGateway: SUCCESS\nBank enquiry: ${payment.bankEnquiryStatus}\nRefund: ${payment.bankRefundStatus}\n\nRisk analysis: ${risk.summary}\n\nAction: Verify with the bank immediately. Do not assume refund completion without bank confirmation.`
      );

      // Groq LLM analysis runs only after deterministic rules detect late SUCCESS.
      // Failure is recorded separately and must not fail the gateway callback.
      try {
        const aiAnalysis = await analyzeTransaction(payment.toObject(), risk);
        console.log("Groq AI analysis completed:", payment.transactionId);
      } catch (aiError) {
        console.error("Groq AI analysis failed:", aiError.message);
        await sendAlert(
          `[WARNING] Groq AI analysis failed: ${payment.transactionId}`,
          `Late-success transaction ${payment.transactionId} was detected, but Groq analysis failed: ${aiError.message}. The deterministic risk assessment and bank notification flow continue.`
        );
      }

      // Automatic outgoing bank email. It is skipped safely until the official
      // bank recipient and enable flag are configured in .env.
      try {
        await sendLateSuccessEmailToBank(payment);
      } catch (emailError) {
        console.error("Automatic bank email failed:", emailError.message);
        await sendAlert(
          `[URGENT] Bank email delivery failed: ${payment.transactionId}`,
          `Late-success transaction ${payment.transactionId} was detected, but the bank email could not be sent. Error: ${emailError.message}. Contact the bank manually.`
        );
      }
    }
  } else if (data.status === "FAILED") {
    payment.gatewayStatus = "FAILED";
    await payment.save();
  } else if (data.status === "PENDING") {
    payment.gatewayStatus = "PENDING";
    await payment.save();
  } else {
    throw new Error("Unsupported gateway status");
  }

  const AIAnalysis = require("../models/AIAnalysis");
  const aiAnalysis = await AIAnalysis.findOne({ transactionId: payment.transactionId });

  return { payment, aiAnalysis, duplicateCallback: false };
}

async function confirmBankRefund(data) {
  const BankRefundConfirmation = require("../models/BankRefundConfirmation");
  const payment = await Payment.findOne({ transactionId: data.transactionId });
  if (!payment) throw new Error("Payment not found");
  if (Number(data.amount) !== Number(payment.amount)) throw new Error("Refund amount does not match payment");

  const confirmation = await BankRefundConfirmation.create({
    transactionId: data.transactionId,
    amount: data.amount,
    bankRefundReference: data.bankRefundReference,
    emailMessageId: data.emailMessageId,
    confirmedAt: data.confirmedAt || new Date(),
    source: data.source || "MANUAL_VERIFIED_EMAIL",
    verificationStatus: "PENDING_REVIEW"
  });

  // Do not mark a bank email as verified automatically. An authorized reviewer must verify it.
  return confirmation;
}

async function verifyBankRefund(confirmationId) {
  const BankRefundConfirmation = require("../models/BankRefundConfirmation");
  const confirmation = await BankRefundConfirmation.findById(confirmationId);
  if (!confirmation) throw new Error("Refund confirmation not found");

  confirmation.verificationStatus = "VERIFIED";
  await confirmation.save();

  const payment = await Payment.findOne({ transactionId: confirmation.transactionId });
  if (!payment) throw new Error("Payment not found");

  payment.bankRefundStatus = "REFUNDED";
  payment.bankRefundConfirmedAt = confirmation.confirmedAt;
  if (payment.gatewayStatus === "SUCCESS") {
    payment.riskLevel = "CRITICAL";
    payment.riskReasons = [
      ...(payment.riskReasons || []),
      "Bank refund confirmed while gateway transaction is SUCCESS."
    ];
    payment.investigationStatus = "REFUND_CONFIRMED";
    await sendAlert(
      `[CRITICAL] Bank refund confirmed with gateway success: ${payment.transactionId}`,
      `Transaction ${payment.transactionId}: gateway SUCCESS and bank refund CONFIRMED. Amount: ${payment.amount} ${payment.currency}. Review accounting/merchant settlement and customer communication.`
    );
  }
  await payment.save();
  return { confirmation, payment };
}

module.exports = {
  createPayment,
  markTimeout,
  recordBankEnquiry,
  handleGatewayCallback,
  confirmBankRefund,
  verifyBankRefund
};
